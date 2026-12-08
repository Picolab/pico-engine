/**
 * wrangler:new_child_request with no name still creates a child, named with a
 * random word, instead of silently doing nothing (#526). A given name is used
 * as before.
 */

import test from "ava";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

/**
 * Poll the child's ent:name until `done` accepts it; return the last value
 * read. A new child is briefly named "Pico": it handles engine_ui setup (where
 * pico_root_created sets the default) before wrangler:pico_created sets the
 * real name, so the first name read may not be the final one.
 */
async function childName(
  pe: any,
  childEci: string,
  done: (name: unknown) => boolean
): Promise<unknown> {
  let name: unknown = null;
  for (let i = 0; i < 50; i++) {
    const { pico } = pe.pf.lookupChannel(childEci);
    name = await pico.getEnt("io.picolabs.wrangler", "name");
    if (done(name)) return name;
    await new Promise((r) => setTimeout(r, 100));
  }
  return name;
}

const isGeneratedName = (name: unknown) =>
  typeof name === "string" && name.length > 0 && name !== "Pico";

test("wrangler new_child_request names the child when no name is given", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const ui = Object.values(root.channels).find((c) => c.tags.includes("ui"));
    t.truthy(ui);
    const request = async (attrs: Record<string, unknown>) => {
      const before = root.toReadOnly().children.length;
      await pe.pf.eventWait({
        eci: ui!.id,
        domain: "wrangler",
        name: "new_child_request",
        data: { attrs },
        time: 0,
      });
      const children = root.toReadOnly().children;
      t.is(children.length, before + 1, "a child was created");
      return children.slice(-1)[0];
    };

    const unnamed = await request({});
    const unnamedName = await childName(pe, unnamed, isGeneratedName);
    t.true(isGeneratedName(unnamedName), `generated name, got ${unnamedName}`);

    const empty = await request({ name: "" });
    const emptyName = await childName(pe, empty, isGeneratedName);
    t.true(isGeneratedName(emptyName), `generated name, got ${emptyName}`);

    const named = await request({ name: "Kitchen" });
    t.is(await childName(pe, named, (n) => n === "Kitchen"), "Kitchen");
  } finally {
    await pe.shutdown();
  }
});

test("a child added in the developer UI without a name gets a generated name, not its parent's", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const ui = Object.values(root.channels).find((c) => c.tags.includes("ui"));
    t.truthy(ui);
    // name the parent, so there is a name a child could wrongly inherit
    const parentName = "Parent";
    await pe.pf.eventWait({
      eci: ui!.id,
      domain: "engine_ui",
      name: "box",
      data: { attrs: { name: parentName } },
      time: 0,
    });
    t.is(await root.getEnt("io.picolabs.pico-engine-ui", "name"), parentName);
    const add = async (attrs: Record<string, unknown>) => {
      const before = root.toReadOnly().children.length;
      await pe.pf.eventWait({
        eci: ui!.id,
        domain: "engine_ui",
        name: "new",
        data: { attrs },
        time: 0,
      });
      const children = root.toReadOnly().children;
      t.is(children.length, before + 1, "a child was created");
      return children.slice(-1)[0];
    };
    const isGenerated = (n: unknown) => isGeneratedName(n) && n !== parentName;

    for (const attrs of [{}, { name: "" }]) {
      const child = await add(attrs);
      const name = await childName(pe, child, isGenerated);
      t.true(isGenerated(name), `generated name, got ${name}`);
      // the UI copy follows wrangler's
      let uiName: unknown = null;
      for (let i = 0; i < 50 && uiName !== name; i++) {
        uiName = await pe.pf
          .lookupChannel(child)
          .pico.getEnt("io.picolabs.pico-engine-ui", "name");
        if (uiName !== name) await new Promise((r) => setTimeout(r, 100));
      }
      t.is(uiName, name);
    }

    const named = await add({ name: "Kitchen" });
    t.is(await childName(pe, named, (n) => n === "Kitchen"), "Kitchen");
  } finally {
    await pe.shutdown();
  }
});
