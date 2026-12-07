/**
 * Fetching ruleset source over HTTP gives up after a timeout instead of
 * hanging forever when the host accepts the connection but never answers
 * (#614).
 */

import test from "ava";
import * as http from "http";
import { AddressInfo } from "net";
import { fetchKrl } from "../src/RulesetRegistryLoaderFs";

test("fetchKrl times out on a host that never responds", async (t) => {
  const server = http.createServer(() => {
    // accept the request and never answer
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/never.krl`;
  try {
    const started = Date.now();
    const err = await t.throwsAsync(fetchKrl(url, 300));
    t.regex(err!.message, /Timed out after 0\.3s fetching ruleset source/);
    t.true(err!.message.includes(url));
    t.true(Date.now() - started < 5000);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("fetchKrl still returns the source from a host that answers", async (t) => {
  const server = http.createServer((req, res) => {
    res.end("ruleset ok {}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    t.is(await fetchKrl(`http://127.0.0.1:${port}/ok.krl`, 300), "ruleset ok {}");
  } finally {
    server.close();
  }
});
