/**
 * Deleting a pico cancels the relationships of it and its descendants first,
 * so the other picos don't keep relationships to picos that no longer exist
 * (#511). Covers wrangler:child_deletion_request and the developer UI's
 * engine_ui:del, and Layer 2 relationships inside the waiting chain.
 */

import test from "ava";
import { startIsolatedEngine } from "./helpers/isolatedEngine";
import { establishLayer2Sub } from "./helpers/layer2Sub";
import { resetVeramoAgentForTests } from "../src/identity/veramoDidComm";

type Engine = Awaited<ReturnType<typeof startIsolatedEngine>>;

const allowAll = {
  tags: ["allow-all"],
  eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
  queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
};

const SUBS = "io.picolabs.subscription";

async function newChild(pe: Engine, parentId: string, name: string) {
  const parent = pe.pf.getPico(parentId);
  const chann = await parent.newChannel(allowAll);
  const before = new Set(parent.toReadOnly().children);
  await pe.pf.eventWait({
    eci: chann.id,
    domain: "wrangler",
    name: "new_child_request",
    data: { attrs: { name } },
    time: 0,
  });
  const childId = parent.toReadOnly().children.find((c) => !before.has(c))!;
  const child = pe.pf.getPico(childId);
  const childChann = await child.newChannel(allowAll);
  return { pico: child, eci: childChann.id };
}

async function subs(pe: Engine, eci: string, name: string) {
  return (await pe.pf.query({ eci, rid: SUBS, name, args: {} })) as Array<{
    Id: string;
  }>;
}

async function waitFor(
  label: string,
  check: () => Promise<boolean>,
  tries = 50
) {
  for (let i = 0; i < tries; i++) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function wellKnownTx(pe: Engine, eci: string): Promise<string> {
  const rx = await pe.pf.query({
    eci,
    rid: SUBS,
    name: "wellKnown_Rx",
    args: {},
  });
  const id = typeof rx === "string" ? rx : (rx as { id: string }).id;
  if (!id) {
    throw new Error("no wellKnown_Rx");
  }
  return id;
}

function subscribe(pe: Engine, fromEci: string, toWellKnown: string, name: string) {
  return pe.pf.eventWait({
    eci: fromEci,
    domain: "wrangler",
    name: "subscription",
    data: {
      attrs: {
        wellKnown_Tx: toWellKnown,
        name,
        Tx_role: "peer",
        Rx_role: "peer",
        channel_type: "Tx_Rx",
      },
    },
    time: 0,
  });
}

/**
 * root ─┬─ doomed ── grandchild
 *       └─ peer
 * grandchild ↔ peer: one established relationship, one pending request each way.
 */
async function setup() {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  const root = pe.pf.rootPicos()[0];
  const rootChann = await root.newChannel(allowAll);

  const doomed = await newChild(pe, root.id, "doomed");
  const peer = await newChild(pe, root.id, "peer");
  const grandchild = await newChild(pe, doomed.pico.id, "grandchild");

  const peerWellKnown = await wellKnownTx(pe, peer.eci);
  const grandWellKnown = await wellKnownTx(pe, grandchild.eci);

  // established: grandchild asks, peer approves
  await subscribe(pe, grandchild.eci, peerWellKnown, "established-one");
  await waitFor("peer inbound", async () => (await subs(pe, peer.eci, "inbound")).length === 1);
  const [inb] = await subs(pe, peer.eci, "inbound");
  await pe.pf.eventWait({
    eci: peer.eci,
    domain: "wrangler",
    name: "pending_subscription_approval",
    data: { attrs: { Id: inb.Id } },
    time: 0,
  });
  await waitFor("established both sides", async () =>
    (await subs(pe, peer.eci, "established")).length === 1 &&
    (await subs(pe, grandchild.eci, "established")).length === 1
  );

  // pending both ways
  await subscribe(pe, grandchild.eci, peerWellKnown, "pending-from-grandchild");
  await subscribe(pe, peer.eci, grandWellKnown, "pending-from-peer");
  await waitFor("pending requests", async () =>
    (await subs(pe, peer.eci, "inbound")).length === 1 &&
    (await subs(pe, peer.eci, "outbound")).length === 1 &&
    (await subs(pe, grandchild.eci, "inbound")).length === 1
  );

  const doomedUiEci = (await pe.pf.query({
    eci: doomed.eci,
    rid: "io.picolabs.pico-engine-ui",
    name: "uiECI",
    args: {},
  })) as string;

  return { pe, root, rootChann, doomed, peer, grandchild, doomedUiEci };
}

async function assertPeerClean(
  t: any,
  pe: Engine,
  peerEci: string
) {
  await waitFor("peer relationships cancelled", async () => {
    const all = [
      ...(await subs(pe, peerEci, "established")),
      ...(await subs(pe, peerEci, "inbound")),
      ...(await subs(pe, peerEci, "outbound")),
    ];
    return all.length === 0;
  }).catch(() => undefined);
  t.deepEqual(await subs(pe, peerEci, "established"), []);
  t.deepEqual(await subs(pe, peerEci, "inbound"), []);
  t.deepEqual(await subs(pe, peerEci, "outbound"), []);
}

test("wrangler:child_deletion_request cancels the subtree's relationships", async (t) => {
  const { pe, root, rootChann, doomed, peer, grandchild } = await setup();
  const doomedFamilyEci = root
    .toReadOnly()
    .children.find((c) => pe.pf.getPico(c).id === doomed.pico.id)!;

  await pe.pf.eventWait({
    eci: rootChann.id,
    domain: "wrangler",
    name: "child_deletion_request",
    data: { attrs: { eci: doomedFamilyEci } },
    time: 0,
  });

  t.false(root.toReadOnly().children.includes(doomedFamilyEci));
  t.throws(() => pe.pf.getPico(grandchild.pico.id));
  await assertPeerClean(t, pe, peer.eci);

  await pe.pf.db.close();
});

test("engine_ui:del (developer UI) cancels the subtree's relationships", async (t) => {
  const { pe, root, rootChann, doomed, peer, grandchild, doomedUiEci } =
    await setup();
  const childrenBefore = root.toReadOnly().children.length;

  await pe.pf.eventWait({
    eci: rootChann.id,
    domain: "engine_ui",
    name: "del",
    data: { attrs: { eci: doomedUiEci } },
    time: 0,
  });

  t.is(root.toReadOnly().children.length, childrenBefore - 1);
  t.throws(() => pe.pf.getPico(doomed.pico.id));
  t.throws(() => pe.pf.getPico(grandchild.pico.id));
  await assertPeerClean(t, pe, peer.eci);

  await pe.pf.db.close();
});

function within<T>(ms: number, label: string, p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}: no answer in ${ms}ms`)), ms)
    ),
  ]);
}

/**
 * Layer 2 removal notices to local picos go through dido:crossPicoEvent. The
 * deleting parent waits on the child while the child cancels its relationship
 * with that parent; the notice must be queued, not waited on, or both picos
 * wedge.
 */
test("deleting a child with Layer 2 relationships to its parent and child completes", async (t) => {
  resetVeramoAgentForTests();
  const { pe, root, rootChann, child, childChann } = await establishLayer2Sub(
    await startIsolatedEngine({ autoCreateRootPico: true })
  );
  const childFamilyEci = root
    .toReadOnly()
    .children.find((c) => pe.pf.getPico(c).id === child.id)!;

  // grandchild ↔ child, Layer 2, inside the subtree being deleted
  const grandchild = await newChild(pe, child.id, "layer2-grandchild");
  const childWebvh = (await pe.identity.getWebvhDid(child.id))!;
  await pe.pf.eventWait({
    eci: childChann.id,
    domain: "wrangler",
    name: "set_public_intro",
    data: { attrs: { enabled: true } },
    time: 0,
  });
  await pe.pf.eventWait({
    eci: grandchild.eci,
    domain: "wrangler",
    name: "subscription",
    data: {
      attrs: {
        layer2: true,
        target_did: childWebvh,
        name: "layer2-family",
        Tx_role: "member",
        Rx_role: "community",
        channel_type: "Tx_Rx",
      },
    },
    time: 0,
  });
  await waitFor("child inbound", async () => (await subs(pe, childChann.id, "inbound")).length === 1);
  const [inb] = await subs(pe, childChann.id, "inbound");
  await pe.pf.eventWait({
    eci: childChann.id,
    domain: "wrangler",
    name: "pending_subscription_approval",
    data: { attrs: { Id: inb.Id } },
    time: 0,
  });
  await waitFor("grandchild established", async () =>
    (await subs(pe, grandchild.eci, "established")).length === 1
  );
  t.is((await subs(pe, rootChann.id, "established")).length, 1);

  await within(
    15000,
    "child_deletion_request",
    pe.pf.eventWait({
      eci: rootChann.id,
      domain: "wrangler",
      name: "child_deletion_request",
      data: { attrs: { eci: childFamilyEci } },
      time: 0,
    })
  );

  t.throws(() => pe.pf.getPico(child.id));
  t.throws(() => pe.pf.getPico(grandchild.pico.id));
  await waitFor("root relationship cancelled", async () =>
    (await within(5000, "root query", subs(pe, rootChann.id, "established"))).length === 0
  ).catch(() => undefined);
  t.deepEqual(await within(5000, "root query", subs(pe, rootChann.id, "established")), []);
  t.deepEqual(await within(5000, "root query", subs(pe, rootChann.id, "inbound")), []);
  t.deepEqual(await within(5000, "root query", subs(pe, rootChann.id, "outbound")), []);

  await pe.pf.db.close();
});
