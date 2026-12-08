import * as cuid from "cuid";
import fetch from "cross-fetch";
import { PicoFramework } from "pico-framework";
import { IdentityStore } from "./store";
import type { PeerSubscriptionRecord } from "./types";
import type { DidCommPlainMessage, IdentityService } from "./IdentityService";
import {
  SKY_EVENT,
  SKY_QUERY,
  SKY_QUERY_RESPONSE,
  parseSkyEventBody,
  parseSkyQueryBody,
} from "./skyProtocol";
import { packDidCommMessage } from "./veramoDidComm";
import { IdentityError } from "./errors";

export interface CrossPicoEventInput {
  domain: string;
  name: string;
  attrs?: Record<string, unknown>;
  eid?: string;
}

export interface CrossPicoQueryInput {
  rid: string;
  name: string;
  args?: Record<string, unknown>;
}

export interface CrossPicoDeps {
  store: IdentityStore;
  pf: PicoFramework;
  getBaseUrl: () => string;
  identity: IdentityService;
}

function remotePeerDid(sub: PeerSubscriptionRecord): string {
  const did = sub.remotePeerDid || sub.remoteDid || sub.remoteWebvhDid;
  if (!did) {
    throw new IdentityError("Subscription missing remote peer DID", 400);
  }
  return did;
}

function remoteTxHost(sub: PeerSubscriptionRecord, fallback: string): string {
  const host = sub.remoteTxHost || fallback;
  return host.replace(/\/$/, "");
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/$/, "");
}

/** Peer lives on another engine when identity store says so (post-move rotate). */
function peerOnRemoteEngine(
  sub: PeerSubscriptionRecord,
  localBaseUrl: string
): boolean {
  if (!sub.remoteTxHost) {
    return false;
  }
  return normalizeBaseUrl(sub.remoteTxHost) !== normalizeBaseUrl(localBaseUrl);
}

export async function usesLocalDispatch(
  store: IdentityStore,
  pf: PicoFramework,
  fromPicoId: string,
  toPicoId: string,
  sub: PeerSubscriptionRecord,
  localBaseUrl: string
): Promise<boolean> {
  if (peerOnRemoteEngine(sub, localBaseUrl)) {
    return false;
  }
  const fromMesh = await store.getMeshRootId(fromPicoId);
  const toMesh = await store.getMeshRootId(toPicoId);
  if (!fromMesh || !toMesh || fromMesh !== toMesh) {
    return false;
  }
  if (sub.remoteMeshRootId && sub.remoteMeshRootId !== fromMesh) {
    return false;
  }
  return pf.loadedPicos().some((p) => p.id === toPicoId);
}

export async function resolveRecipientPicoId(
  store: IdentityStore,
  pf: PicoFramework,
  fromPicoId: string,
  subscriptionId: string,
  localBaseUrl: string
): Promise<string | undefined> {
  const sub = await store.getPeerSubscription(fromPicoId, subscriptionId);
  if (!sub) {
    return undefined;
  }
  const remoteEngine = peerOnRemoteEngine(sub, localBaseUrl);
  const remotePeer = sub.remotePeerDid || sub.remoteDid;
  if (remotePeer && !remoteEngine) {
    const byPeer = await store.findPicoIdByLocalPeerDid(remotePeer);
    if (byPeer && pf.loadedPicos().some((p) => p.id === byPeer)) {
      return byPeer;
    }
  }
  if (sub.remoteWebvhDid && !remoteEngine) {
    const byWebvh = await store.findPicoIdByWebvhDid(sub.remoteWebvhDid);
    if (byWebvh && pf.loadedPicos().some((p) => p.id === byWebvh)) {
      return byWebvh;
    }
  }
  return undefined;
}

export async function crossPicoEvent(
  deps: CrossPicoDeps,
  fromPicoId: string,
  toPicoId: string | undefined,
  subscriptionId: string,
  event: CrossPicoEventInput
): Promise<{ eid: string; responses: unknown[] }> {
  const sub = await deps.store.getPeerSubscription(fromPicoId, subscriptionId);
  if (!sub || !sub.rxEci) {
    throw new IdentityError(`Unknown subscription ${subscriptionId}`, 404);
  }

  const callerDid = await deps.store.getWebvhDid(fromPicoId);
  const attrs = { ...(event.attrs || {}), callerDid: callerDid || undefined };

  const localBase = deps.getBaseUrl();
  const to =
    toPicoId ||
    (await resolveRecipientPicoId(
      deps.store,
      deps.pf,
      fromPicoId,
      subscriptionId,
      localBase
    ));

  if (
    to &&
    (await usesLocalDispatch(
      deps.store,
      deps.pf,
      fromPicoId,
      to,
      sub,
      localBase
    ))
  ) {
    const rxEci = await resolveRecipientRxEci(deps, to, subscriptionId);
    if (rxEci) {
      const localEvent = {
        eci: rxEci,
        domain: event.domain,
        name: event.name,
        data: { attrs },
        time: 0,
      };
      if (isRemovalNotification(event.name)) {
        // Queue removal notices; don't wait on the other pico. The sender may
        // be cancelling while an ancestor waits on it (wrangler deletion,
        // #511), and waiting on that ancestor would deadlock both queues
        // (same pattern as E2 in docs/design/engine-hang-postmortem-2026-10.md).
        const eid = await deps.pf.event(localEvent, fromPicoId);
        return { eid, responses: [] };
      }
      return deps.pf.eventWait(localEvent, fromPicoId);
    }
  }

  try {
    return await sendSkyEvent(deps, fromPicoId, sub, event, attrs);
  } catch (err) {
    if (isRemovalNotification(event.name)) {
      return { eid: "none", responses: [] };
    }
    throw err;
  }
}

function isRemovalNotification(name: string): boolean {
  return (
    name === "inbound_removal" ||
    name === "outbound_removal" ||
    name === "established_removal"
  );
}

export async function crossPicoQuery(
  deps: CrossPicoDeps,
  fromPicoId: string,
  toPicoId: string | undefined,
  subscriptionId: string,
  query: CrossPicoQueryInput
): Promise<unknown> {
  const sub = await deps.store.getPeerSubscription(fromPicoId, subscriptionId);
  if (!sub || !sub.rxEci) {
    throw new IdentityError(`Unknown subscription ${subscriptionId}`, 404);
  }

  const localBase = deps.getBaseUrl();
  const to =
    toPicoId ||
    (await resolveRecipientPicoId(
      deps.store,
      deps.pf,
      fromPicoId,
      subscriptionId,
      localBase
    ));

  if (
    to &&
    (await usesLocalDispatch(
      deps.store,
      deps.pf,
      fromPicoId,
      to,
      sub,
      localBase
    ))
  ) {
    const rxEci = await resolveRecipientRxEci(deps, to, subscriptionId);
    if (rxEci) {
      return deps.pf.query(
        {
          eci: rxEci,
          rid: query.rid,
          name: query.name,
          args: query.args || {},
        },
        fromPicoId
      );
    }
  }

  return sendSkyQuery(deps, fromPicoId, sub, query);
}

function deliveryEci(
  pf: PicoFramework,
  picoId: string,
  preferred?: string
): string {
  if (preferred) {
    return preferred;
  }
  const pico = pf.loadedPicos().find((p) => p.id === picoId);
  if (!pico) {
    throw new IdentityError(`Pico ${picoId} not loaded`, 404);
  }
  for (const ch of Object.values(pico.channels)) {
    const ro = ch.toReadOnly();
    if (ro.tags.includes("wellKnown_Rx")) {
      return ro.id;
    }
  }
  for (const ch of Object.values(pico.channels)) {
    const ro = ch.toReadOnly();
    if (ro.tags.includes("allow-all")) {
      return ro.id;
    }
  }
  const first = Object.keys(pico.channels)[0];
  if (!first) {
    throw new IdentityError("Pico has no channel for cross-pico delivery", 404);
  }
  return first;
}

/** Resolve Rx ECI on the recipient for local dispatch (identity store, then inbound bus). */
async function resolveRecipientRxEci(
  deps: CrossPicoDeps,
  toPicoId: string,
  subscriptionId: string
): Promise<string | undefined> {
  const recipientSub = await deps.store.getPeerSubscription(
    toPicoId,
    subscriptionId
  );
  if (recipientSub?.rxEci) {
    return recipientSub.rxEci;
  }

  try {
    const queryEci = deliveryEci(deps.pf, toPicoId, recipientSub?.rxEci);
    const inbound = (await deps.pf.query(
      {
        eci: queryEci,
        rid: "io.picolabs.subscription",
        name: "inbound",
        args: {},
      },
      toPicoId
    )) as Array<{ Id?: string; Rx?: string }>;
    const bus = inbound.find((b) => b.Id === subscriptionId);
    if (typeof bus?.Rx === "string" && bus.Rx.length > 0) {
      return bus.Rx;
    }
  } catch {
    // fall through to DIDComm or no-op
  }

  return undefined;
}

async function sendSkyEvent(
  deps: CrossPicoDeps,
  fromPicoId: string,
  sub: PeerSubscriptionRecord,
  event: CrossPicoEventInput,
  attrs: Record<string, unknown>
): Promise<{ eid: string; responses: unknown[] }> {
  const message = deps.identity.generateMessage({
    type: SKY_EVENT,
    from: sub.peerDid,
    to: [remotePeerDid(sub)],
    body: {
      sky_version: "1.0",
      eid: event.eid || "none",
      domain: event.domain,
      name: event.name,
      attrs,
    },
  });
  const jwe = await packDidCommMessage(
    fromPicoId,
    message,
    sub.peerDid,
    remotePeerDid(sub),
    deps.store,
    { resolveDid: (did) => deps.identity.resolveDid("", did) }
  );
  const endpoint = await resolveRemoteDidcommEndpoint(deps, sub);
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/didcomm-encrypted+json",
    },
    body: jwe,
  });
  if (!res.ok) {
    throw new IdentityError(
      `DIDComm event delivery failed: HTTP ${res.status}`,
      res.status
    );
  }
  const data = await res.json();
  return {
    eid: data.eid || "none",
    responses: data.responses || data.directives || [],
  };
}

async function sendSkyQuery(
  deps: CrossPicoDeps,
  fromPicoId: string,
  sub: PeerSubscriptionRecord,
  query: CrossPicoQueryInput
): Promise<unknown> {
  const queryId = cuid();
  const message = deps.identity.generateMessage({
    type: SKY_QUERY,
    from: sub.peerDid,
    to: [remotePeerDid(sub)],
    body: {
      sky_version: "1.0",
      rid: query.rid,
      name: query.name,
      args: query.args || {},
    },
  });
  message.id = queryId;
  const jwe = await packDidCommMessage(
    fromPicoId,
    message,
    sub.peerDid,
    remotePeerDid(sub),
    deps.store,
    { resolveDid: (did) => deps.identity.resolveDid("", did) }
  );
  const endpoint = await resolveRemoteDidcommEndpoint(deps, sub);
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/didcomm-encrypted+json",
    },
    body: jwe,
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new IdentityError(
      `DIDComm query delivery failed: HTTP ${res.status} ${detail}`,
      res.status
    );
  }
  const data = await res.json();
  if (data.result !== undefined) {
    return data.result;
  }
  if (data.status === "error") {
    throw new IdentityError(data.error?.message || "Remote query failed", 502);
  }
  return data;
}

async function resolveRemoteDidcommEndpoint(
  deps: CrossPicoDeps,
  sub: PeerSubscriptionRecord
): Promise<string> {
  if (sub.remoteDidcommEndpoint) {
    return sub.remoteDidcommEndpoint;
  }
  if (sub.remoteWebvhDid) {
    try {
      const doc = await deps.identity.resolveDid("", sub.remoteWebvhDid);
      return extractDidcommEndpoint(doc);
    } catch {
      // fall through
    }
  }
  const remoteDid = remotePeerDid(sub);
  const doc = await deps.identity.resolveDid("", remoteDid);
  return extractDidcommEndpoint(doc);
}

export function extractDidcommEndpoint(doc: Record<string, unknown>): string {
  const services = doc.service as Array<Record<string, unknown>> | undefined;
  if (!services || services.length === 0) {
    throw new IdentityError("DID document has no service endpoints", 404);
  }
  const svc = services.find(
    (s) =>
      s.type === "DIDCommMessaging" ||
      s.type === "Messaging" ||
      s.type === "did-communication"
  );
  const endpoint = svc?.serviceEndpoint;
  if (typeof endpoint === "string") {
    return endpoint;
  }
  if (
    endpoint &&
    typeof endpoint === "object" &&
    typeof (endpoint as { uri?: string }).uri === "string"
  ) {
    return (endpoint as { uri: string }).uri;
  }
  const fallback = services[0].serviceEndpoint;
  if (typeof fallback === "string") {
    return fallback;
  }
  throw new IdentityError("Could not extract DIDComm service endpoint", 404);
}

export function buildQueryResponseMessage(
  identity: IdentityService,
  fromPeerDid: string,
  toPeerDid: string,
  thid: string,
  result: unknown
): DidCommPlainMessage {
  return identity.generateMessage({
    type: SKY_QUERY_RESPONSE,
    from: fromPeerDid,
    to: [toPeerDid],
    thid,
    body: {
      sky_version: "1.0",
      status: "ok",
      result,
    },
  });
}

export function buildQueryErrorResponseMessage(
  identity: IdentityService,
  fromPeerDid: string,
  toPeerDid: string,
  thid: string,
  message: string,
  code = "query_failed"
): DidCommPlainMessage {
  return identity.generateMessage({
    type: SKY_QUERY_RESPONSE,
    from: fromPeerDid,
    to: [toPeerDid],
    thid,
    body: {
      sky_version: "1.0",
      status: "error",
      error: { code, message },
    },
  });
}
