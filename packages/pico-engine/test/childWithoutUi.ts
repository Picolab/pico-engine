/**
 * The developer UI is optional in new children (#575, docs/design/wrangler-primary.md
 * §2). wrangler:new_child_request installs io.picolabs.pico-engine-ui when its
 * install_ui attribute says so, or, with install_ui omitted, when the parent has it.
 */

import test from "ava";
import * as path from "path";
import { startIsolatedEngine } from "./helpers/isolatedEngine";
import { uiECIForPico } from "../src/provisionRoot";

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

async function allowAll(root: any): Promise<string> {
  return (
    await root.newChannel({
      tags: ["allow-all"],
      eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
      queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
    })
  ).id;
}

async function newChild(pe: Engine, eci: string, attrs: Record<string, any>) {
  const root = pe.pf.rootPicos()[0];
  const before = new Set(root.toReadOnly().children);
  await pe.pf.eventWait({ eci, domain: "wrangler", name: "new_child_request", data: { attrs }, time: 0 });
  const familyEci = root.toReadOnly().children.find((c: string) => !before.has(c));
  if (!familyEci) throw new Error("no child was created");
  return { familyEci, child: pe.pf.lookupChannel(familyEci).pico };
}

/** wrangler, PDS, relationships and a discovery channel: a working child. */
async function assertWorkingChild(t: any, child: any) {
  t.true(WR in child.rulesets, "wrangler");
  const rids = await poll(() => Object.keys(child.rulesets), (r) => r.includes(PDS) && r.includes(SUBS));
  t.true(rids.includes(PDS), "pds");
  t.true(rids.includes(SUBS), "subscription");
  t.true(
    await poll(() => child.toReadOnly().channels.some((c: any) => c.tags.includes("discovery")), (v) => v),
    "discovery channel"
  );
}

async function uiBoxName(pe: Engine, pico: any) {
  const uiEci = uiECIForPico(pico);
  if (!uiEci) throw new Error("no UI channel");
  return (await pe.pf.query({ eci: uiEci, rid: UI, name: "box" })).name;
}

test("default, parent with the UI: the child gets it and shows wrangler's name", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const { familyEci, child } = await newChild(pe, await allowAll(root), { name: "Kid" });
    t.true(UI in child.rulesets);
    await assertWorkingChild(t, child);
    t.is(await child.getEnt(WR, "name"), "Kid");
    t.is(await uiBoxName(pe, child), "Kid");
    const childUis = (await root.getEnt(UI, "child_ui_ecis")) || {};
    t.is(childUis[familyEci], uiECIForPico(child));
  } finally {
    await pe.shutdown();
  }
});

test("install_ui false on a parent with the UI: a working child without it", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const eci = await allowAll(root);
    const { familyEci, child } = await newChild(pe, eci, { name: "Bare", install_ui: false });
    t.false(UI in child.rulesets);
    t.is(uiECIForPico(child), null, "no UI channel");
    await assertWorkingChild(t, child);
    t.is(await child.getEnt(WR, "name"), "Bare");

    // the parent's Picos page: no box for the child, and nothing breaks
    const childUis = (await root.getEnt(UI, "child_ui_ecis")) || {};
    t.is(childUis[familyEci], "");
    const rootUi = uiECIForPico(root) as string;
    const box = await pe.pf.query({ eci: rootUi, rid: UI, name: "box" });
    t.deepEqual(box.children, []);

    // a restart doesn't query the child's (missing) UI
    await t.notThrowsAsync(
      pe.pf.eventWait({ eci, domain: "engine", name: "started", data: { attrs: {} }, time: 0 })
    );
    t.is(((await root.getEnt(UI, "child_ui_ecis")) || {})[familyEci], "");

    // and it can still be deleted
    await pe.pf.eventWait({
      eci,
      domain: "wrangler",
      name: "child_deletion_request",
      data: { attrs: { eci: familyEci } },
      time: 0,
    });
    t.deepEqual(root.toReadOnly().children, []);
  } finally {
    await pe.shutdown();
  }
});

test("install_ui as the string \"false\" (an HTTP attr) also leaves the UI out", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const { child } = await newChild(pe, await allowAll(root), { install_ui: "false" });
    t.false(UI in child.rulesets);
  } finally {
    await pe.shutdown();
  }
});

test("default, parent without the UI: new_child_request works and the child has none", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const eci = await allowAll(root);
    await root.uninstall(UI);
    const { child } = await newChild(pe, eci, { name: "Orphan" });
    t.false(UI in child.rulesets);
    await assertWorkingChild(t, child);
    t.is(await child.getEnt(WR, "name"), "Orphan");
  } finally {
    await pe.shutdown();
  }
});

test("install_ui true on a parent without the UI: the child gets the bundled UI", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const eci = await allowAll(root);
    await root.uninstall(UI);
    const { child } = await newChild(pe, eci, { name: "WithUi", install_ui: true });
    t.true(UI in child.rulesets);
    const url: string = child.rulesets[UI].config.url;
    t.is(path.basename(url), `${UI}.krl`);
    t.is(path.dirname(url), path.dirname(child.rulesets[WR].config.url), "wrangler's sibling");
    await assertWorkingChild(t, child);
    t.truthy(uiECIForPico(child));
    t.is(await uiBoxName(pe, child), "WithUi");
  } finally {
    await pe.shutdown();
  }
});

test("a reinstalled UI shows wrangler's name, not \"Pico\"", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const { child } = await newChild(pe, await allowAll(root), { name: "Again" });
    const { rs, config } = { rs: (await pe.rsRegistry.load(child.rulesets[UI].config.url)).ruleset, config: child.rulesets[UI].config };
    await child.uninstall(UI);
    await child.install(rs, config);
    t.is(await uiBoxName(pe, child), "Again");
  } finally {
    await pe.shutdown();
  }
});
