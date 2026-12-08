/**
 * A pico works without the developer UI, and the engine no longer puts it back
 * (#575, docs/design/wrangler-primary.md §3). The root always gets the UI.
 */

import test from "ava";
import * as fs from "fs";
import * as path from "path";
import { startIsolatedEngine, tmpHome } from "./helpers/isolatedEngine";
import { provisionRoot, selfECIForPico, uiECIForPico } from "../src/provisionRoot";
import { toFileUrl } from "../src/utils/toFileUrl";

const WR = "io.picolabs.wrangler";
const UI = "io.picolabs.pico-engine-ui";
const PDS = "io.picolabs.pds";
const SUBS = "io.picolabs.subscription";

type Engine = Awaited<ReturnType<typeof startIsolatedEngine>>;

async function poll<T>(read: () => Promise<T> | T, done: (v: T) => boolean): Promise<T> {
  let v = await read();
  for (let i = 0; i < 50 && !done(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await read();
  }
  return v;
}

async function allowAll(pico: any): Promise<string> {
  const existing = Object.values(pico.channels).find((c: any) => c.tags.includes("allow-all")) as any;
  if (existing) return existing.id;
  return (
    await pico.newChannel({
      tags: ["allow-all"],
      eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
      queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
    })
  ).id;
}

async function newChild(pe: Engine, parent: any, attrs: Record<string, any>) {
  const before = new Set(parent.toReadOnly().children);
  await pe.pf.eventWait({
    eci: await allowAll(parent),
    domain: "wrangler",
    name: "new_child_request",
    data: { attrs },
    time: 0,
  });
  const familyEci = parent.toReadOnly().children.find((c: string) => !before.has(c));
  if (!familyEci) throw new Error("no child was created");
  return { familyEci, child: pe.pf.lookupChannel(familyEci).pico };
}

test("a pico whose UI was uninstalled stays without it across a restart, and still works", async (t) => {
  const home = tmpHome();
  let pe = await startIsolatedEngine({ home, autoCreateRootPico: true });
  let childId: string;
  try {
    const root = pe.pf.rootPicos()[0];
    const { child } = await newChild(pe, root, { name: "Kid" });
    t.true(UI in child.rulesets);
    t.true(await poll(() => PDS in child.rulesets && SUBS in child.rulesets, (v) => v), "child set up");
    await child.uninstall(UI);
    t.false(UI in child.rulesets);
    childId = child.id;
  } finally {
    await pe.shutdown();
  }

  pe = await startIsolatedEngine({ home, autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const child = pe.pf.getPico(childId);
    t.false(UI in child.rulesets, "the restart did not put the UI back");
    t.true(UI in root.rulesets, "the root keeps its UI");
    for (const rid of [WR, PDS, SUBS]) t.true(rid in child.rulesets, rid);

    // the root's startup rules skip a child whose UI is gone (the engine doesn't
    // wait on engine:started, so send it again and wait)
    await t.notThrowsAsync(
      pe.pf.eventWait(
        { eci: selfECIForPico(root), domain: "engine", name: "started", data: { attrs: {} }, time: 0 },
        root.id
      )
    );
    const familyEci = root.toReadOnly().children[0];
    t.is(((await root.getEnt(UI, "child_ui_ecis")) || {})[familyEci], "", "the parent forgot the child's UI");

    // wrangler still works: name, channels
    t.is(await child.getEnt(WR, "name"), "Kid");
    const eci = await allowAll(child);
    await pe.pf.eventWait({
      eci,
      domain: "wrangler",
      name: "new_channel_request",
      data: {
        attrs: {
          tags: ["made-after-restart"],
          eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
          queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
        },
      },
      time: 0,
    });
    t.true(child.toReadOnly().channels.some((c: any) => c.tags.includes("made-after-restart")));
    t.true(child.toReadOnly().channels.some((c: any) => c.tags.includes("discovery")));

    // relationships: the child asks the root for one, and both sides see it
    const rootEci = await allowAll(root);
    await pe.pf.eventWait({
      eci,
      domain: "wrangler",
      name: "subscription",
      data: { attrs: { wellKnown_Tx: (await pe.pf.query({ eci: rootEci, rid: SUBS, name: "wellKnown_Rx" })).id, Rx_role: "kid", Tx_role: "parent" } },
      time: 0,
    });
    const outbound = await poll(
      async () => (await pe.pf.query({ eci, rid: SUBS, name: "outbound" })) || [],
      (e: any[]) => e.length > 0
    );
    t.is(outbound.length, 1, "the child's outbound request");
    const inbound = await poll(
      async () => (await pe.pf.query({ eci: rootEci, rid: SUBS, name: "inbound" })) || [],
      (e: any[]) => e.length > 0
    );
    t.is(inbound.length, 1, "the root's inbound request");

    // and it creates its own children, without the UI (its parent has none)
    const { child: grandchild } = await newChild(pe, child, { name: "Grandkid" });
    t.false(UI in grandchild.rulesets);
    t.true(await poll(() => SUBS in grandchild.rulesets && PDS in grandchild.rulesets, (v) => v));
    t.is(await grandchild.getEnt(WR, "name"), "Grandkid");
  } finally {
    await pe.shutdown();
  }
});

test("the engine sends engine:started to the root on its system,self channel", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    // the UI's sync_name_to_wrangler_once runs once on the startup event
    t.true(
      await poll(() => root.getEnt(UI, "name_synced_to_wrangler"), (v) => v === true),
      "a rule selected by engine:started ran on the root"
    );
    // the channel it goes to: the family channel, usable only by the root itself
    t.is(selfECIForPico(root), root.id);
    await t.notThrowsAsync(
      pe.pf.eventWait(
        { eci: selfECIForPico(root), domain: "engine", name: "started", data: { attrs: {} }, time: 0 },
        root.id
      )
    );
  } finally {
    await pe.shutdown();
  }
});

test("a fresh root gets wrangler and the UI, and a bootstrap ruleset still gets ruleset_installed", async (t) => {
  const pe = await startIsolatedEngine({});
  const krl = path.join(pe.home, "test.bootstrap575.krl");
  fs.writeFileSync(
    krl,
    `ruleset test.bootstrap575 {
  rule on_installed {
    select when wrangler ruleset_installed where event:attr("rids") >< meta:rid
    fired { ent:installed := true }
  }
}
`
  );
  try {
    const { root, uiECI } = await provisionRoot(pe.pf, pe.core, {
      name: "Fresh",
      bootstrapUrl: toFileUrl(krl),
    });
    for (const rid of [WR, PDS, SUBS, UI]) t.true(rid in root.rulesets, rid);
    t.is(uiECIForPico(root), uiECI);
    t.true("test.bootstrap575" in root.rulesets);
    t.true(await poll(() => root.getEnt("test.bootstrap575", "installed"), (v) => v === true));
    t.is(await root.getEnt(WR, "name"), "Fresh");
    const box = await pe.pf.query({ eci: uiECI, rid: UI, name: "box" });
    t.is(box.name, "Fresh");
  } finally {
    await pe.shutdown();
  }
});
