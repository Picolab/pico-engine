/**
 * One name per pico (#549, #567): wrangler owns it, the developer UI's copy
 * follows wrangler:name_changed, and a rename from the UI goes through wrangler.
 */

import test from "ava";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

const UI = "io.picolabs.pico-engine-ui";
const WR = "io.picolabs.wrangler";

async function poll<T>(read: () => Promise<T>, done: (v: T) => boolean): Promise<T> {
  let v = await read();
  for (let i = 0; i < 50 && !done(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await read();
  }
  return v;
}

async function setup(pe: any) {
  const root = pe.pf.rootPicos()[0];
  const chan = (pico: any, tag: string) =>
    Object.values(pico.channels as Record<string, any>).find((c) => c.tags.includes(tag))!.id as string;
  const rootUi = chan(root, "ui");
  const allowAllEci = (await root.newChannel({
    tags: ["allow-all"],
    eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
    queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
  })).id as string;
  const send = (eci: string, domain: string, name: string, attrs: Record<string, unknown> = {}) =>
    pe.pf.eventWait({ eci, domain, name, data: { attrs }, time: 0 });
  const picoOf = (familyEci: string) => pe.pf.lookupChannel(familyEci).pico;
  const uiBox = async (familyEci: string) => {
    const pico = picoOf(familyEci);
    return (await pe.pf.query({ eci: chan(pico, "ui"), rid: UI, name: "box", args: {} })) as any;
  };
  const wrName = (familyEci: string) => picoOf(familyEci).getEnt(WR, "name") as Promise<unknown>;
  const parentEntry = async (familyEci: string) => {
    const kids = (await pe.pf.query({
      eci: allowAllEci, rid: WR, name: "children", args: {},
    })) as any[];
    return kids.find((k) => k.eci === familyEci);
  };
  const newChild = async (attrs: Record<string, unknown>) => {
    const before = root.toReadOnly().children.length;
    await send(rootUi, "wrangler", "new_child_request", attrs);
    const kids = root.toReadOnly().children;
    return kids[before] as string;
  };
  return { root, rootUi, chan, send, picoOf, uiBox, wrName, parentEntry, newChild };
}

test("UI rename goes through wrangler and all three views agree", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const s = await setup(pe);
    const child = await s.newChild({ name: "Kitchen" });
    t.is(await poll(() => s.wrName(child), (n) => n === "Kitchen"), "Kitchen");
    await s.send(s.chan(s.picoOf(child), "ui"), "engine_ui", "box", { name: "Pantry" });
    t.is(await poll(() => s.wrName(child), (n) => n === "Pantry"), "Pantry");
    t.is((await poll(() => s.uiBox(child), (b) => b.name === "Pantry")).name, "Pantry");
    t.is((await poll(() => s.parentEntry(child), (e) => e?.name === "Pantry"))?.name, "Pantry");
  } finally {
    await pe.shutdown();
  }
});

test("wrangler name_changed on the child updates the UI copy", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const s = await setup(pe);
    const child = await s.newChild({ name: "Kitchen" });
    await s.send(s.chan(s.picoOf(child), "ui"), "wrangler", "name_changed", { name: "Scullery" });
    t.is(await poll(() => s.wrName(child), (n) => n === "Scullery"), "Scullery");
    t.is((await poll(() => s.uiBox(child), (b) => b.name === "Scullery")).name, "Scullery");
  } finally {
    await pe.shutdown();
  }
});

test("new children end with equal names, given or generated", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const s = await setup(pe);
    const given = await s.newChild({ name: "Kitchen" });
    t.is((await poll(() => s.uiBox(given), (b) => b.name === "Kitchen")).name, "Kitchen");
    t.is(await s.wrName(given), "Kitchen");

    const generated = await s.newChild({});
    const gen = await poll(() => s.wrName(generated), (n) => typeof n === "string" && n !== "Pico" && n !== "");
    const ui = await poll(() => s.uiBox(generated), (b) => b.name === gen);
    t.not(gen, "Pico");
    t.is(ui.name, gen);
  } finally {
    await pe.shutdown();
  }
});

test("engine started repairs a drifted name once, UI name wins", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const s = await setup(pe);
    const child = await s.newChild({ name: "Kitchen" });
    await poll(() => s.uiBox(child), (b) => b.name === "Kitchen");
    const pico = s.picoOf(child);
    const ui = s.chan(pico, "ui");
    // the drifted state: UI says one thing, wrangler another, flag not yet set
    await pico.putEnt(UI, "name", "Seen in UI");
    await pico.putEnt(UI, "name_synced_to_wrangler", null);
    await s.send(ui, "engine", "started");
    t.is(await poll(() => s.wrName(child), (n) => n === "Seen in UI"), "Seen in UI");
    t.is((await s.uiBox(child)).name, "Seen in UI");
    t.is(await pico.getEnt(UI, "name_synced_to_wrangler"), true);
    // second run changes nothing
    await pico.putEnt(WR, "name", "Renamed by wrangler");
    await s.send(ui, "engine", "started");
    t.is(await s.wrName(child), "Renamed by wrangler");
  } finally {
    await pe.shutdown();
  }
});
