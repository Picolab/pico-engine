/**
 * KRL time module builtins.
 */

// Prove the module does not depend on the host's zone
process.env.TZ = "America/Denver";

import test from "ava";
import { KrlCtx } from "krl-stdlib";
import time from "../../src/modules/time";
import makeCoreAndKrlCtx from "../helpers/makeCoreAndKrlCtx";

test("time module", async function (t) {
  t.not(new Date(0).getTimezoneOffset(), 0, "TZ env took effect");
  const { krlCtx: ctx } = await makeCoreAndKrlCtx();

  async function terr(method: string, ctx: KrlCtx, args: any, error: string) {
    try {
      await time[method](ctx, args);
      t.fail("should have thrown");
    } catch (err) {
      t.is(err + "", error);
    }
  }

  var now0 = await time.now(ctx, []);
  var now1 = await time.now(ctx, [{ tz: "Australia/Sydney" }]);
  t.truthy(/^\d\d\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d\d\dZ$/.test(now0));
  t.truthy(
    /^\d\d\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d\d\d[+-]1[01]:00$/.test(now1),
    now1,
  );
  t.true(Math.abs(Date.parse(now1) - Date.parse(now0)) < 5000);

  await terr(
    "now",
    ctx,
    [[]],
    "TypeError: time:now was given [Array] instead of an opts map"
  );

  t.is(
    await time["new"](ctx, ["2010-08-08"]),
    "2010-08-08T00:00:00.000Z",
    "Date only-defaults to 00:00"
  );

  t.is(
    await time["new"](ctx, ["1967342"]),
    "1967-12-08T00:00:00.000Z",
    "Year DayOfYear"
  );

  t.is(
    await time["new"](ctx, [1967342000]),
    "1970-01-23T18:29:02.000Z",
    "Year DayOfYear"
  );

  t.is(
    await time["new"](ctx, ["2011W206T1345-0600"]),
    "2011-05-21T19:45:00.000Z",
    "Year WeekOfYear DayOfWeek"
  );

  t.is(
    await time["new"](ctx, ["083023Z"]),
    new Date().toISOString().split("T")[0] + "T08:30:23.000Z",
    "Time only-defaults to today"
  );

  await terr("new", ctx, [], "Error: time:new needs a date string");
  await terr(
    "new",
    ctx,
    ["67342"],
    "Error: time:new was given an invalid date string (67342)"
  );

  t.is(
    await time["add"](ctx, ["2017-01-01", { years: -2017 }]),
    "0000-01-01T00:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, ["2017-01-01", { months: -22 }]),
    "2015-03-01T00:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, ["2010-08-08", { weeks: 5 }]),
    "2010-09-12T00:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, ["2010-08-08T05:00:00", { hours: 3 }]),
    "2010-08-08T08:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, ["2017-01-01", { days: -10 }]),
    "2016-12-22T00:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, ["2017-01-01", { minutes: 2, seconds: 90 }]),
    "2017-01-01T00:03:30.000Z"
  );

  t.is(
    await time["add"](ctx, [1967342, { seconds: "five" }]),
    "1967-12-08T00:00:00.000Z"
  );
  t.is(
    await time["add"](ctx, [1967342, { secondz: 5 }]),
    "1967-12-08T00:00:00.000Z"
  );

  await terr("add", ctx, { spec: {} }, "Error: time:add needs a date string");
  await terr("add", ctx, [67342], "Error: time:add needs a spec map");
  await terr(
    "add",
    ctx,
    [67342, 5],
    "TypeError: time:add was given 67342 instead of a date string"
  );
  await terr(
    "add",
    ctx,
    ["67342", 5],
    "Error: time:add was given an invalid date string (67342)"
  );
  await terr(
    "add",
    ctx,
    ["2017-01-01", []],
    "TypeError: time:add was given [Array] instead of a spec map"
  );

  var xTime = "2010-10-06T18:25:55";
  t.is(await time["strftime"](ctx, [xTime, "%F %T"]), "2010-10-06 18:25:55");
  t.is(
    await time["strftime"](ctx, [xTime, "%A %d %b %Y"]),
    "Wednesday 06 Oct 2010"
  );
  t.is(await time["strftime"](ctx, [xTime, "year month"]), "year month");

  await terr("strftime", ctx, [], "Error: time:strftime needs a date string");
  await terr(
    "strftime",
    ctx,
    [67342],
    "Error: time:strftime needs a fmt string"
  );
  await terr(
    "strftime",
    ctx,
    [67342, "%F %T"],
    "TypeError: time:strftime was given 67342 instead of a date string"
  );
  await terr(
    "strftime",
    ctx,
    ["67342", "%F %T"],
    "Error: time:strftime was given an invalid date string (67342)"
  );
  await terr(
    "strftime",
    ctx,
    ["1967342", ["%A %d %b %Y"]],
    "TypeError: time:strftime was given [Array] instead of a fmt string"
  );

  // zones
  t.is(
    await time["new"](ctx, ["2010-10-31", { tz: "America/Denver" }]),
    "2010-10-31T06:00:00.000Z"
  );
  t.is(
    await time["new"](ctx, ["2010-10-31T00:00:00Z", { tz: "America/Denver" }]),
    "2010-10-31T00:00:00.000Z",
    "an offset in the string wins over tz"
  );
  t.is(
    await time["new"](ctx, ["2010-10-31T01:00:00", { tz: "UTC" }]),
    "2010-10-31T01:00:00.000Z"
  );
  await terr(
    "new",
    ctx,
    ["2010-10-31", { tz: "Mars/Olympus" }],
    "Error: time:new was given an unknown time zone (Mars/Olympus)"
  );
  await terr(
    "now",
    ctx,
    [{ tz: "Mars/Olympus" }],
    "Error: time:now was given an unknown time zone (Mars/Olympus)"
  );
  await terr(
    "strftime",
    ctx,
    ["2010-10-31", "%F", { tz: "Mars/Olympus" }],
    "Error: time:strftime was given an unknown time zone (Mars/Olympus)"
  );
  await terr(
    "strftime",
    ctx,
    ["2010-10-31", "%F", []],
    "TypeError: time:strftime was given [Array] instead of an opts map"
  );

  // the cookie case from #557: UTC no matter the host zone
  t.is(
    await time["strftime"](ctx, [
      "2021-03-11T23:09:40.334Z",
      "%a, %d %b %Y %T GMT",
    ]),
    "Thu, 11 Mar 2021 23:09:40 GMT"
  );
  // a zone-less string is the same instant in new and strftime
  t.is(await time["strftime"](ctx, ["2021-03-11T23:09:40", "%H"]), "23");
  t.is(
    await time["new"](ctx, ["2021-03-11T23:09:40"]),
    "2021-03-11T23:09:40.000Z"
  );

  const denver = { tz: "America/Denver" };
  t.is(
    await time["strftime"](ctx, [
      "2021-01-15T19:30:00Z",
      "%F %H:%M %z %Z",
      denver,
    ]),
    "2021-01-15 12:30 -0700 MST"
  );
  t.is(
    await time["strftime"](ctx, [
      "2021-07-15T19:30:00Z",
      "%F %H:%M %z %Z",
      denver,
    ]),
    "2021-07-15 13:30 -0600 MDT"
  );
  t.is(
    await time["strftime"](ctx, ["2021-07-15T03:30:00Z", "%A %%Z", denver]),
    "Wednesday %Z",
    "date rolls back a day; %% is kept"
  );
  t.is(
    await time["strftime"](ctx, [
      "2021-03-11T23:09:40Z",
      "%Y%m%dT%H%M%S%z",
      { tz: "UTC" },
    ]),
    "20210311T230940+0000"
  );
  t.is(
    await time["strftime"](ctx, [
      "2021-01-15T19:30:00Z",
      "%H:%M %z",
      { tz: "Asia/Kolkata" },
    ]),
    "01:00 +0530"
  );
});
