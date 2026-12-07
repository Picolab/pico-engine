/**
 * wrangler:new_child_request with no name still creates a child, named with a
 * random word, instead of silently doing nothing (#526). A given name is used
 * as before.
 */

import test from "ava";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

async function childName(pe: any, childEci: string): Promise<unknown> {
  // the child sets ent:name when it handles wrangler:pico_created
  for (let i = 0; i < 50; i++) {
    const { pico } = pe.pf.lookupChannel(childEci);
    const name = await pico.getEnt("io.picolabs.wrangler", "name");
    if (name) return name;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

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
    const unnamedName = await childName(pe, unnamed);
    t.is(typeof unnamedName, "string");
    t.true((unnamedName as string).length > 0);

    const empty = await request({ name: "" });
    const emptyName = await childName(pe, empty);
    t.is(typeof emptyName, "string");
    t.true((emptyName as string).length > 0);

    const named = await request({ name: "Kitchen" });
    t.is(await childName(pe, named), "Kitchen");
  } finally {
    await pe.shutdown();
  }
});
