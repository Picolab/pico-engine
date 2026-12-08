import { krl } from "krl-stdlib";
const moment = require("moment-timezone");
const strftime = require("strftime");

/**
 * Read the optional `tz` from an opts map. Returns the IANA zone name, or
 * null when none was given. Throws on a non-map opts or an unknown zone.
 */
function getZone(fnName: string, opts: any): string | null {
  if (opts === undefined || opts === null) {
    return null;
  }
  if (!krl.isMap(opts)) {
    throw new TypeError(
      "time:" +
        fnName +
        " was given " +
        krl.toString(opts) +
        " instead of an opts map"
    );
  }
  if (opts.tz === undefined || opts.tz === null || opts.tz === "") {
    return null;
  }
  const zone = krl.toString(opts.tz);
  if (!moment.tz.zone(zone)) {
    throw new Error(
      "time:" + fnName + " was given an unknown time zone (" + zone + ")"
    );
  }
  return zone;
}

// Zone-less strings are UTC, unless a zone is given: then they are wall-clock
// time in that zone.
function newDate(dateStr: string, zone: string | null = null) {
  var parse = function (str: string) {
    return zone
      ? moment.tz(str, moment.ISO_8601, zone)
      : moment.utc(str, moment.ISO_8601);
  };
  var d = parse(dateStr);
  if (!d.isValid()) {
    // a time with no date is today's date, in the zone when one is given
    var today = zone
      ? moment.tz(zone).format("YYYY-MM-DD")
      : new Date().toISOString().split("T")[0];
    d = parse(today + "T" + dateStr);
    if (!d.isValid()) {
      d = parse(today.replace(/-/g, "") + "T" + dateStr);
    }
  }
  if (!d.isValid()) {
    return null; // invalid date string dateStr
  }
  return d;
}

const time: krl.Module = {
  now: krl.Function(["opts"], function (opts: any) {
    const zone = getZone("now", opts);
    if (zone) {
      return moment().tz(zone).format("YYYY-MM-DDTHH:mm:ss.SSSZ");
    }
    return moment().toISOString();
  }),

  new: krl.Function(["date", "opts"], function (date: string, opts: any) {
    if (!date) {
      throw new Error("time:new needs a date string");
    }
    const zone = getZone("new", opts);

    var dateStr = krl.toString(date);
    var d = krl.isNumber(date) ? new Date(date) : newDate(dateStr, zone);
    if (d === null) {
      if (krl.isString(date)) {
        throw new Error(
          "time:new was given an invalid date string (" + dateStr + ")"
        );
      }
      throw new TypeError(
        "time:new was given " +
          krl.toString(dateStr) +
          " instead of a date string"
      );
    }
    return d.toISOString();
  }),

  add: krl.Function(["date", "spec"], (date: string, spec: any) => {
    if (!date) {
      throw new Error("time:add needs a date string");
    }
    if (!spec) {
      throw new Error("time:add needs a spec map");
    }

    var dateStr = krl.toString(date);
    var d = newDate(dateStr);
    if (d === null) {
      if (krl.isString(date)) {
        throw new Error(
          "time:add was given an invalid date string (" + dateStr + ")"
        );
      }
      throw new TypeError(
        "time:add was given " +
          krl.toString(dateStr) +
          " instead of a date string"
      );
    }

    if (!krl.isMap(spec)) {
      throw new TypeError(
        "time:add was given " + krl.toString(spec) + " instead of a spec map"
      );
    }

    d.add(spec);

    return d.toISOString();
  }),

  strftime: krl.Function(["date", "fmt", "opts"], function (date, fmt, opts) {
    if (!date) {
      throw new Error("time:strftime needs a date string");
    }
    if (!fmt) {
      throw new Error("time:strftime needs a fmt string");
    }

    var dateStr = krl.toString(date);
    var d = newDate(dateStr);
    if (d === null) {
      if (krl.isString(date)) {
        throw new Error(
          "time:strftime was given an invalid date string (" + dateStr + ")"
        );
      }
      throw new TypeError(
        "time:strftime was given " +
          krl.toString(dateStr) +
          " instead of a date string"
      );
    }

    if (!krl.isString(fmt)) {
      throw new TypeError(
        "time:strftime was given " +
          krl.toString(fmt) +
          " instead of a fmt string"
      );
    }

    const zone = getZone("strftime", opts);
    if (!zone) {
      return strftime.utc()(fmt, d.toDate());
    }
    // strftime's own %Z would show the host's zone name, so fill it in here
    const abbr = moment.tz(d.valueOf(), zone).format("z");
    const fmt2 = fmt.replace(/%[%Z]/g, (m: string) =>
      m === "%Z" ? abbr.replace(/%/g, "%%") : m
    );
    const offset = moment.tz(d.valueOf(), zone).utcOffset();
    return strftime.timezone(offset)(fmt2, d.toDate());
  }),
};

export default time;
