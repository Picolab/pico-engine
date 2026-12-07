/**
 * meta:host is the engine's base URL wherever it is read: at query time, and
 * in a ruleset's global block after install, after flush, and after an engine
 * restart (#597). Before the fix, the core only learned its base URL after the
 * HTTP server was listening, so rulesets loaded at startup saw null in global.
 *
 * The engine is given an explicit base URL, as a deployment behind a proxy is.
 * (With port 0 and no base URL, the URL can only be known after listen, so
 * global still sees null at startup in that test-only setup.)
 */

import test from "ava";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { startIsolatedEngine, tmpHome } from "./helpers/isolatedEngine";

const RID = "io.picolabs.test.meta_host";
const ECI = "meta-host-test";
const BASE_URL = "https://picos.example.test";

const SRC = `ruleset ${RID} {
  meta { shares atGlobal, atQuery }
  global {
    host_at_global = meta:host
    atGlobal = function(){ host_at_global }
    atQuery = function(){ meta:host }
  }
}
`;

async function hosts(pe: any) {
  const get = (name: string) => pe.pf.query({ eci: ECI, rid: RID, name, args: {} });
  return { atGlobal: await get("atGlobal"), atQuery: await get("atQuery") };
}

function uiChannel(pe: any) {
  const root = pe.pf.rootPicos()[0];
  const ui: any = Object.values(root.channels).find((c: any) => c.tags.includes("ui"));
  return {
    eci: ui.id,
    query: { eci: ui.id, rid: "io.picolabs.pico-engine-ui", name: "pico", args: {} },
  };
}

test("meta:host is the base URL in global after install, flush and restart", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meta-host-"));
  const file = path.join(dir, RID + ".krl");
  fs.writeFileSync(file, SRC);
  const home = tmpHome();
  const expected = { atGlobal: BASE_URL, atQuery: BASE_URL };

  let pe = await startIsolatedEngine({ home, base_url: BASE_URL, autoCreateRootPico: true });
  try {
    t.is(pe.base_url, BASE_URL);
    const ui = uiChannel(pe);
    await pe.pf.eventQuery(
      {
        eci: ui.eci,
        domain: "engine_ui",
        name: "new_channel",
        data: {
          attrs: {
            id: ECI,
            tags: ["test"],
            eventPolicy: { allow: [], deny: [] },
            queryPolicy: { allow: [{ rid: RID, name: "*" }], deny: [] },
          },
        },
        time: 0,
      },
      ui.query
    );
    await pe.pf.eventQuery(
      { eci: ui.eci, domain: "engine_ui", name: "install", data: { attrs: { url: "file://" + file } }, time: 0 },
      ui.query
    );
    t.deepEqual(await hosts(pe), expected, "after install");

    await pe.pf.eventQuery(
      { eci: ui.eci, domain: "engine_ui", name: "flush", data: { attrs: { url: "file://" + file } }, time: 0 },
      ui.query
    );
    t.deepEqual(await hosts(pe), expected, "after flush");
  } finally {
    await pe.shutdown();
  }

  // Restart on the same home: the installed ruleset is loaded at startup.
  pe = await startIsolatedEngine({ home, base_url: BASE_URL, autoCreateRootPico: true });
  try {
    t.deepEqual(await hosts(pe), expected, "after restart");
  } finally {
    await pe.shutdown();
  }
});
