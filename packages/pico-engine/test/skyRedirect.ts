/**
 * /sky/event honors a `_redirect` directive: it sends the redirect (with any
 * `_cookie` directives as Set-Cookie headers) and nothing else. Without a
 * `_redirect` it still answers with the event's JSON. See #566: the handler
 * used to send the redirect and then try to send JSON too, which failed with
 * ERR_HTTP_HEADERS_SENT.
 */

import test from "ava";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import fetch from "cross-fetch";
import { startIsolatedEngine } from "./helpers/isolatedEngine";

const RID = "io.picolabs.test.sky_redirect";

const SRC = `ruleset ${RID} {
  rule go {
    select when nav go
    every {
      send_directive("_cookie", {"cookie": "landed=yes; Path=/"});
      send_directive("_redirect", {"url": "/landing"});
      send_directive("_redirect", {"url": "/second"})
    }
  }
  rule stay {
    select when nav stay
    send_directive("here", {"ok": true})
  }
}
`;

test("/sky/event sends a _redirect directive's redirect, not JSON as well", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sky-redirect-"));
  const file = path.join(dir, RID + ".krl");
  fs.writeFileSync(file, SRC);
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  const errors: string[] = [];
  const origError = console.error;
  console.error = (...args: any[]) => {
    errors.push(args.map(String).join(" "));
    origError(...args);
  };
  try {
    const root = pe.pf.rootPicos()[0];
    const ui = Object.values(root.channels).find((c) => c.tags.includes("ui"));
    t.truthy(ui);
    const eci = "sky-redirect-test";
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
            eventPolicy: { allow: [{ domain: "nav", name: "*" }], deny: [] },
            queryPolicy: { allow: [], deny: [] },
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

    const go = await fetch(`${pe.base_url}/sky/event/${eci}/none/nav/go`, {
      redirect: "manual",
    });
    t.is(go.status, 302);
    t.regex(go.headers.get("location") || "", /\/landing$/);
    t.regex(go.headers.get("set-cookie") || "", /landed=yes/);
    await go.text();

    const stay = await fetch(`${pe.base_url}/sky/event/${eci}/none/nav/stay`);
    t.is(stay.status, 200);
    const body = await stay.json();
    const here = (body.directives || []).find((d: { name: string }) => d.name === "here");
    t.truthy(here);

    await new Promise((r) => setTimeout(r, 100));
    t.deepEqual(
      errors.filter((e) => /HEADERS_SENT|headers after they are sent/i.test(e)),
      []
    );
  } finally {
    console.error = origError;
    await pe.shutdown();
  }
});
