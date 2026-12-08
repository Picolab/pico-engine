/**
 * Wrangler's own setup event, wrangler:pico_setup (#575). Root identity, the
 * discovery channel and the DIDComm trust-ping routes come from it, not from the
 * developer UI's engine_ui:setup. See docs/design/wrangler-primary.md.
 */

import test from "ava";
import * as path from "path";
import { startIsolatedEngine } from "./helpers/isolatedEngine";
import { toFileUrl } from "../src/utils/toFileUrl";

const WR = "io.picolabs.wrangler";
const UI = "io.picolabs.pico-engine-ui";
const PING = "https://didcomm.org/trust_ping/2.0/ping";
const PING_RESPONSE = "https://didcomm.org/trust_ping/2.0/ping_response";

async function poll<T>(read: () => Promise<T> | T, done: (v: T) => boolean): Promise<T> {
  let v = await read();
  for (let i = 0; i < 50 && !done(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await read();
  }
  return v;
}

const hasTag = (pico: any, tag: string) =>
  pico.toReadOnly().channels.some((c: any) => c.tags.includes(tag));

test("a pico with only wrangler sets itself up on pico_created, without engine_ui setup", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const url = toFileUrl(path.resolve(__dirname, "..", "krl", "io.picolabs.wrangler.krl"));
    const { ruleset } = await pe.rsRegistry.load(url);
    const familyEci = await root.newPico({ rulesets: [{ rs: ruleset, config: { url, config: {} } }] } as any);
    const child = pe.pf.lookupChannel(familyEci).pico;
    t.false(UI in child.rulesets, "the child has no developer UI");

    await pe.pf.eventWait(
      { eci: familyEci, domain: "wrangler", name: "pico_created", data: { attrs: { name: "Bare" } }, time: 0 },
      root.id
    );

    t.true(await poll(() => hasTag(child, "discovery"), (v) => v), "discovery channel");
    const routes: any = (await pe.identity.getRoutes(child.id)) || {};
    t.deepEqual(routes[PING], { domain: "dido", name: "receive_trust_ping" });
    t.deepEqual(routes[PING_RESPONSE], { domain: "dido", name: "receive_trust_ping_response" });
    // pico_root_created does nothing on a child
    t.is(await child.getEnt(WR, "name"), "Bare");
    t.truthy(await child.getEnt(WR, "parent_eci"));
  } finally {
    await pe.shutdown();
  }
});

test("a fresh root gets its identity, discovery channel and routes from pico_setup", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    t.is(await root.getEnt(WR, "id"), root.id);
    t.is(await root.getEnt(WR, "eci"), root.id, "the system,self channel");
    t.is(await root.getEnt(WR, "name"), "Pico");
    t.true(hasTag(root, "discovery"));
    const routes: any = (await pe.identity.getRoutes(root.id)) || {};
    t.truthy(routes[PING]);
    t.truthy(routes[PING_RESPONSE]);
  } finally {
    await pe.shutdown();
  }
});

test("a child created through wrangler has its discovery channel and routes", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const allow = (await root.newChannel({
      tags: ["allow-all"],
      eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
      queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
    })).id;
    await pe.pf.eventWait({ eci: allow, domain: "wrangler", name: "new_child_request", data: { attrs: { name: "Kid" } }, time: 0 });
    const child = pe.pf.lookupChannel(root.toReadOnly().children[0]).pico;
    t.true(await poll(() => hasTag(child, "discovery"), (v) => v));
    const routes = await poll(async () => ((await pe.identity.getRoutes(child.id)) || {}) as any, (r: any) => !!r[PING]);
    t.truthy(routes[PING]);
  } finally {
    await pe.shutdown();
  }
});
