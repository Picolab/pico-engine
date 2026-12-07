/**
 * wrangler:channels(tags) normalizes the tags it looks up the same way the
 * framework normalizes them when a channel is created (#611).
 */

import test from "ava";
import { startIsolatedEngine } from "./helpers/isolatedEngine";
import { allowAllChannelConf } from "./helpers/startTestEngine";

test("wrangler:channels finds a channel by a tag that was normalized on create", async (t) => {
  const pe = await startIsolatedEngine({ autoCreateRootPico: true });
  const root = pe.pf.rootPicos()[0];
  const eci = (await root.newChannel(allowAllChannelConf)).id;

  const channels = (tags?: any) =>
    pe.pf.query({
      eci,
      rid: "io.picolabs.wrangler",
      name: "channels",
      args: tags === undefined ? {} : { tags },
    });

  const before = await channels();

  await pe.pf.eventWait({
    eci,
    domain: "wrangler",
    name: "new_channel_request",
    data: {
      attrs: {
        tags: ["io.picolabs.foo"],
        eventPolicy: { allow: [{ domain: "*", name: "*" }], deny: [] },
        queryPolicy: { allow: [{ rid: "*", name: "*" }], deny: [] },
      },
    },
    time: 0,
  });

  const all = await channels();
  t.is(all.length, before.length + 1);

  for (const tags of ["io.picolabs.foo", ["io.picolabs.foo"], "io-picolabs-foo"]) {
    const found = await channels(tags);
    t.is(found.length, 1, JSON.stringify(tags));
    t.deepEqual(found[0].tags, ["io-picolabs-foo"], JSON.stringify(tags));
  }
});
