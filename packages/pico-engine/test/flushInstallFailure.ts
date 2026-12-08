/**
 * Flushing a ruleset whose new KRL compiles but can't be installed in the pico,
 * because it uses a module the pico doesn't have (#569), fails visibly and
 * leaves the pico running the previous version.
 *
 * The engine_ui flush event fails with "Dependant module not loaded: <rid>".
 * Over HTTP that becomes {error: ...}, which the developer UI's Rulesets tab
 * shows under the flush button.
 */

import test from "ava";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

const RID = "io.picolabs.test.flush_module";
const OLD_SRC = `ruleset ${RID} { rule r { select when a b } }\n`;

test("flush with a missing module fails visibly and keeps the old version", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flush-module-"));
  const file = path.join(dir, RID + ".krl");
  const url = "file://" + file;
  fs.writeFileSync(file, OLD_SRC);
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  try {
    const root = pe.pf.rootPicos()[0];
    const ui = Object.values(root.channels).find((c) => c.tags.includes("ui"))!;
    const uiQuery = { eci: ui.id, rid: "io.picolabs.pico-engine-ui", name: "pico", args: {} };
    await pe.pf.eventQuery(
      { eci: ui.id, domain: "engine_ui", name: "install", data: { attrs: { url } }, time: 0 },
      uiQuery
    );

    // installed elsewhere but not in this pico, and not a ruleset at all
    for (const mod of ["io.picolabs.wrangler.not_here", "io.picolabs.test.does_not_exist"]) {
      fs.writeFileSync(
        file,
        `ruleset ${RID} { meta { use module ${mod} } rule r { select when a b } }\n`
      );
      const err = await t.throwsAsync(
        pe.core.eventWait({
          eci: ui.id,
          domain: "engine_ui",
          name: "flush",
          data: { attrs: { url } },
          time: 0,
        })
      );
      t.regex(err!.message, new RegExp("Dependant module not loaded: " + mod.replace(/\./g, "\\.")));

      const pico: any = await pe.pf.query(uiQuery);
      const installed = pico.rulesets.find((r: any) => r.rid === RID);
      t.truthy(installed, "the ruleset is still installed");
      t.is(installed.meta.krl, OLD_SRC, "the pico still runs the previous version");
    }
  } finally {
    await pe.shutdown();
  }
});
