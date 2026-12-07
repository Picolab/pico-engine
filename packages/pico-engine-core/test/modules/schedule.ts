/**
 * KRL schedule module: at, cron, and cancelForPico.
 */

import test from "ava";
import * as _ from "lodash";
import { Scheduler } from "../../src/modules/schedule";
import makeCoreAndKrlCtx from "../helpers/makeCoreAndKrlCtx";

test("Scheduler - at", async t => {
  let timeoutHandler: any = null;
  let currentNow = 0;

  const scheduler = new Scheduler(
    (timespec, handler) => ({ handler, cancel() {} }),
    (handler, time) => (timeoutHandler = handler),
    () => (timeoutHandler = null),
    () => currentNow
  );

  let log: string[] = [];

  scheduler.addFuture("foo", 100, () => log.push("foo"));
  scheduler.addFuture("bar", 200, () => log.push("bar"));
  scheduler.addFuture("baz", 100, () => log.push("baz"));

  t.deepEqual(log, []);

  currentNow = 99;
  timeoutHandler();
  scheduler.update();
  t.deepEqual(log, []);

  currentNow = 100;
  timeoutHandler();
  t.deepEqual(log, ["foo", "baz"]);

  currentNow = 200;
  scheduler.addFuture("qux", 123, () => log.push("qux"));
  t.deepEqual(log, ["foo", "baz"]);
  timeoutHandler();
  t.deepEqual(log, ["foo", "baz", "qux", "bar"]);

  currentNow = 999;
  scheduler.update();
  t.is(timeoutHandler, null, "no events, so no timeout");

  log = [];
  scheduler.addFuture("quux", 800, () => log.push("quux"));
  scheduler.addFuture("missed", 800, () => log.push("missed"));
  scheduler.addFuture("future", 123456, () => log.push("future"));
  scheduler.remove("missed");
  t.deepEqual(log, []);
  timeoutHandler();
  t.deepEqual(log, ["quux"]);
  currentNow = 123456789;
  scheduler.update();
  timeoutHandler();
  t.deepEqual(log, ["quux", "future"]);
});

test("Scheduler - cron", async t => {
  let log: string[] = [];
  let currentNow = 0;
  let cronHandlers: any = {};

  const scheduler = new Scheduler(
    (timespec, handler) => {
      cronHandlers[timespec] = handler;
      return {
        handler,
        cancel() {
          log.push("canceled " + timespec);
        }
      };
    },
    () => null,
    () => null,
    () => currentNow
  );

  function addCron(id: string) {
    scheduler.addCron(id, id, () => {
      log.push("run " + id);
    });
  }

  addCron("one");
  addCron("two");
  addCron("three");

  cronHandlers["three"]();
  scheduler.remove("two");
  scheduler.remove("too");

  t.deepEqual(log, ["run three", "canceled two"]);
});

test("Scheduler - cancelForPico removes cron and future jobs", async t => {
  let log: string[] = [];
  let currentNow = 0;

  const scheduler = new Scheduler(
    (timespec, handler) => {
      return {
        handler,
        cancel() {
          log.push("canceled " + timespec);
        },
      };
    },
    (handler, time) => {
      log.push("timeout set");
      handler();
    },
    () => null,
    () => currentNow
  );

  scheduler.registerJob("pico-a", "cron-1");
  scheduler.addCron("cron-1", "every-minute", () => log.push("cron fired"));

  scheduler.registerJob("pico-a", "future-1");
  scheduler.addFuture("future-1", 100, () => log.push("future fired"));

  scheduler.registerJob("pico-b", "cron-2");
  scheduler.addCron("cron-2", "other", () => log.push("other fired"));

  t.true(scheduler.hasJob("cron-1"));
  t.true(scheduler.hasJob("future-1"));

  scheduler.cancelForPico("pico-a");

  t.false(scheduler.hasJob("cron-1"));
  t.false(scheduler.hasJob("future-1"));
  t.true(scheduler.hasJob("cron-2"));
  t.deepEqual(log, ["timeout set", "canceled every-minute"]);
});

test("schedule:remove keeps other scheduled events (#669)", async t => {
  const { core, krlCtx: ctx } = await makeCoreAndKrlCtx();
  const mod: any = (core as any).modules["schedule"];
  const eci = "no-such-eci";
  const future = Date.now() + 1000 * 60 * 60 * 24;

  const a = await mod.at(ctx, [future, eci, "d", "a", {}]);
  const b = await mod.at(ctx, [future + 1000, eci, "d", "b", {}]);
  t.is((await mod.list(ctx, [])).length, 2);

  await mod.remove(ctx, [a.id]);

  const left = await mod.list(ctx, []);
  t.deepEqual(
    left.map((e: any) => e.id),
    [b.id]
  );
  t.is(await mod.get(ctx, [a.id]), null);

  await mod.clear(ctx, []);
});
