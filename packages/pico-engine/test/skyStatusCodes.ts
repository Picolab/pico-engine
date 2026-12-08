/**
 * HTTP status codes on /sky/event, /sky/query and /sky/cloud (#520): an
 * unknown ECI is 404 and a channel-policy refusal is 403, each with an
 * `{error}` body. Everything else, including a KRL runtime error, is still
 * 200 with an `{error}` body. The policy message names what was refused and
 * the channel.
 */

import test from "ava";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import fetch from "cross-fetch";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

const RID = "io.picolabs.test.sky_status";

const SRC = `ruleset ${RID} {
  meta {
    shares ok, hidden, boom
  }
  global {
    ok = function() { "fine" }
    hidden = function() { "secret" }
    boom = function() { 1 / 0 + [].head().foo.bar }
  }
  rule stay {
    select when nav stay
    send_directive("here", {"ok": true})
  }
  rule go {
    select when nav go
    send_directive("went", {"ok": true})
  }
}
`;

test("/sky/* status codes: 404 unknown ECI, 403 policy refusal, 200 otherwise", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sky-status-"));
  const file = path.join(dir, RID + ".krl");
  fs.writeFileSync(file, SRC);
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  const origError = console.error;
  console.error = () => {};
  try {
    const root = pe.pf.rootPicos()[0];
    const ui = Object.values(root.channels).find((c) => c.tags.includes("ui"));
    t.truthy(ui);
    const eci = "sky-status-test";
    const uiQuery = { eci: ui!.id, rid: "io.picolabs.pico-engine-ui", name: "pico", args: {} };
    await pe.pf.eventQuery(
      {
        eci: ui!.id,
        domain: "engine_ui",
        name: "new_channel",
        data: {
          attrs: {
            id: eci,
            tags: ["test"],
            eventPolicy: { allow: [{ domain: "nav", name: "stay" }], deny: [] },
            queryPolicy: {
              allow: [
                { rid: RID, name: "ok" },
                { rid: RID, name: "boom" },
              ],
              deny: [],
            },
          },
        },
        time: 0,
      },
      uiQuery
    );
    await pe.pf.eventQuery(
      {
        eci: ui!.id,
        domain: "engine_ui",
        name: "install",
        data: { attrs: { url: "file://" + file } },
        time: 0,
      },
      uiQuery
    );

    const base = pe.base_url;
    const get = async (p: string) => {
      const r = await fetch(base + p);
      return { status: r.status, body: await r.json() };
    };

    // 200 for good requests
    const goodE = await get(`/sky/event/${eci}/none/nav/stay`);
    t.is(goodE.status, 200);
    t.truthy(goodE.body.directives);
    for (const kind of ["query", "cloud"]) {
      const goodQ = await get(`/sky/${kind}/${eci}/${RID}/ok`);
      t.is(goodQ.status, 200);
      t.is(goodQ.body, "fine");
    }

    // 404 for an unknown ECI
    for (const p of [
      "/sky/event/nope-eci/none/nav/stay",
      `/sky/query/nope-eci/${RID}/ok`,
      `/sky/cloud/nope-eci/${RID}/ok`,
    ]) {
      const r = await get(p);
      t.is(r.status, 404, p + JSON.stringify(r.body));
      t.regex(r.body.error, /ECI not found nope-eci/, p);
    }

    // 403 for a policy refusal, naming the event/query and the channel
    const badE = await get(`/sky/event/${eci}/none/nav/go`);
    t.is(badE.status, 403);
    t.regex(badE.body.error, /Not allowed by channel policy/);
    t.regex(badE.body.error, /event nav:go/);
    t.regex(badE.body.error, new RegExp("channel " + eci));
    for (const kind of ["query", "cloud"]) {
      const badQ = await get(`/sky/${kind}/${eci}/${RID}/hidden`);
      t.is(badQ.status, 403);
      t.regex(badQ.body.error, /Not allowed by channel policy/);
      t.regex(badQ.body.error, new RegExp(`query ${RID}/hidden`));
      t.regex(badQ.body.error, new RegExp("channel " + eci));
    }

    // a KRL runtime error in a query stays 200 with an {error} body
    const boom = await get(`/sky/query/${eci}/${RID}/boom`);
    t.is(boom.status, 200);
    t.truthy(boom.body.error);
  } finally {
    console.error = origError;
    await pe.shutdown();
  }
});
