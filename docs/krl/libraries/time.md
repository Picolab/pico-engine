# time

The `time` library creates, converts, and formats time values.

**Every time is UTC unless you name a zone.** A time string with no offset (such as `"2010-08-08T05:00:00"`) is read as UTC, whatever zone the machine running the engine is in, and `time:strftime` prints UTC unless you ask for another zone. Zones are named with [IANA time zone names](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), such as `"America/Denver"` or `"Australia/Sydney"`, and are passed in an optional `opts` map: `{"tz": "America/Denver"}`. The zone database is the one that ships with the engine's `moment-timezone` package. An unknown zone name is an error.

The functions are:

- **`time:now()`** – the current time as an ISO 8601 string.
- **`time:new()`** – a UTC time string from a string in any ISO 8601 form (or a number of milliseconds since the epoch).
- **`time:add()`** – adds (or subtracts) units of time to a time string.
- **`time:strftime()`** – formats a time string following POSIX strftime conventions.

Comparing two times that are both in the `time:new()` form (`2010-08-08T00:00:00.000Z`) is a string comparison, so [`cmp`](/krl/krl-expression-language/operators/string-operators) works on them directly.

### time:now()

`time:now(opts)` returns the current date and time as an ISO 8601 string. The optional `opts` map takes `tz`.

```javascript
time:now()                                   // 2021-03-11T23:09:40.334Z
time:now({"tz": "America/Denver"})           // 2021-03-11T16:09:40.334-07:00
time:now({"tz": "Australia/Sydney"})         // 2021-03-12T10:09:40.334+11:00
```

Without `tz` the result is UTC and ends in `Z`. With `tz` it carries that zone's offset for the current moment, including daylight saving. Both forms name the same instant, and either can be given to `time:new`, `time:add`, `time:strftime`, or `schedule … at`.

### time:new()

`time:new(date, opts)` returns a new UTC time string, `YYYY-MM-DDTHH:mm:ss.SSSZ`, from a string formatted as described in ISO 8601, or from a number of milliseconds since 1970-01-01T00:00:00Z. A string with no offset is read as UTC.

```javascript
time:new("2010-08-08")            // 2010-08-08T00:00:00.000Z (date only: defaults to 00:00)
time:new("1967342")               // 1967-12-08T00:00:00.000Z (year and day of year)
time:new("2011W206T1345-0600")    // 2011-05-21T19:45:00.000Z (year, week of year, day of week)
time:new("083023Z")               // today's date at 08:30:23 (time only: defaults to today)
time:new(1967342000)              // 1970-01-23T18:29:02.000Z (milliseconds)
```

The optional `opts` map takes `tz`. With `tz`, a string that has no offset is read as **wall-clock time in that zone**, and the result is the UTC instant it denotes. A string that carries its own offset or `Z` ignores `tz`, and so does a number.

```javascript
time:new("2010-10-31", {"tz": "America/Denver"})              // 2010-10-31T06:00:00.000Z
time:new("2010-10-31T09:00:00", {"tz": "America/Denver"})     // 2010-10-31T15:00:00.000Z
time:new("2010-10-31T00:00:00Z", {"tz": "America/Denver"})    // 2010-10-31T00:00:00.000Z (Z wins)
```

A time-only string is given today's date in that zone. The valid forms are in [ISO 8601 (v2000)](http://www.probabilityof.com/iso/8601v2000.pdf).

### time:add()

`time:add(date, spec)` adds (or subtracts) units of time to a time string, assuming UTC unless the string has an offset. It returns a UTC time string. `spec` is a map of unit to number; the units are `years`, `months`, `weeks`, `days`, `hours`, `minutes`, `seconds`, and `milliseconds` (or `ms`).

```javascript
time:add("2011W206T1345-0600", {"days": -65})    // 2011-03-17T19:45:00.000Z
time:add("2010-08-08", {"weeks": 5})             // 2010-09-12T00:00:00.000Z
time:add("1967342", {"hours": 3})                // 1967-12-08T03:00:00.000Z
time:add("1970-01-01", {"seconds": 1286388924})  // 2010-10-06T18:15:24.000Z
time:add("1967342", {"ms": 5})                   // 1967-12-08T00:00:00.005Z
```

Unrecognized units are ignored. The exact rules can get complicated considering leap years, different month lengths, and adding (or subtracting) several units at once versus one after another. See <http://momentjs.com/docs/#/manipulating/add/>. UTC has no daylight saving time, so adding `{"days": 1}` always adds 24 hours.

`time:add` has no `tz` option, because the arithmetic is on instants. To add to a wall-clock time, build the instant with `time:new(…, {"tz": …})` first.

### time:strftime()

`time:strftime(date, fmt, opts)` returns a time string in a given format, following [POSIX strftime conventions](http://pubs.opengroup.org/onlinepubs/9699919799/functions/strftime.html). `date` is a time string, read as UTC if it has no offset. If the format string has no directives, it is returned as is.

By default the result is in UTC. The optional `opts` map takes `tz`, and the result is then the wall-clock time in that zone **at that instant**, so daylight saving is right for the date you pass:

```javascript
xTime = "2010-10-06T18:25:55Z"

time:strftime(xTime, "%F %T")           // 2010-10-06 18:25:55
time:strftime(xTime, "%F")              // 2010-10-06
time:strftime(xTime, "%A %d %b %Y")     // Wednesday 06 Oct 2010
time:strftime(xTime, "%s")              // 1286389555 (seconds since the epoch)
time:strftime(xTime, "%a, %d %b %Y %T GMT")    // Wed, 06 Oct 2010 18:25:55 GMT (an HTTP date)

time:strftime(xTime, "%F %T %z %Z", {"tz": "America/Los_Angeles"})
                                        // 2010-10-06 11:25:55 -0700 PDT
time:strftime("2021-01-15T19:30:00Z", "%H:%M %z %Z", {"tz": "America/Denver"})
                                        // 12:30 -0700 MST
time:strftime("2021-07-15T19:30:00Z", "%H:%M %z %Z", {"tz": "America/Denver"})
                                        // 13:30 -0600 MDT
```

`%z` is the zone's offset at that instant (`+0000` for UTC), and `%Z` is the zone's abbreviation (`GMT` for UTC). Zones with no common abbreviation show a numeric one, such as `-03` for `America/Sao_Paulo`; `Australia/Sydney` shows `AEDT` or `AEST`. `time:strftime(…, "%Y%m%dT%H%M%S%z", {"tz": "UTC"})` gives a compact ISO 8601 form that ends in `+0000`.

## Recipes

The classic pico engine had built-in time predicates (`time:morning()`, `time:weekend()`, `time:date_between()`, and so on), a `time:atom()` function, and a `time:timezone()` test based on the caller's IP address, and read a reserved `_timezone` event attribute. This engine has none of those. Each of them is a short expression over the functions above, and the zone is something you pass, so the same ruleset gives the same answer on any machine.

All of the recipes below go in a ruleset's `global` block and take the zone name `tz` as an argument.

### Time of day

`"%H%M"` is the 24-hour clock as four digits (`0930`, `1305`), and `.as("Number")` makes it a number you can compare. The classic hour ranges are kept here: a range includes its start and excludes its end.

```krl
global {
  // 9:30 am is 930, 1:05 pm is 1305
  hhmm = function(tz) {
    time:strftime(time:now(), "%H%M", {"tz": tz}).as("Number")
  }
  in_range = function(tz, from, to) {
    n = hhmm(tz);
    from <= n && n < to
  }
  morning         = function(tz) { in_range(tz, 600, 1200) }
  afternoon       = function(tz) { in_range(tz, 1200, 1700) }
  evening         = function(tz) { in_range(tz, 1700, 2000) }
  night           = function(tz) { in_range(tz, 2000, 2400) }
  lunch_time      = function(tz) { in_range(tz, 1130, 1300) }
  late_morning    = function(tz) { in_range(tz, 1000, 1200) }
  early_afternoon = function(tz) { in_range(tz, 1200, 1500) }
  late_afternoon  = function(tz) { in_range(tz, 1500, 1700) }
}
```

`in_range` is also the classic `time_between`, with the start and end as `HHMM` numbers: `in_range("America/Denver", 930, 1745)` is 9:30 am to 5:45 pm Mountain time. To test a time other than now, pass it in place of `time:now()`.

### Day of the week

`"%A"` is the day's name (`Monday`) and `"%u"` is its number, 1 for Monday through 7 for Sunday.

```krl
global {
  day_name = function(tz) { time:strftime(time:now(), "%A", {"tz": tz}) }
  isoday   = function(tz) { time:strftime(time:now(), "%u", {"tz": tz}).as("Number") }
  weekend  = function(tz) { isoday(tz) >= 6 }
  weekday  = function(tz) { isoday(tz) < 6 }
  // day_of_week is day_name(tz) == "Friday"
  // today_is takes a list of day names
  today_is = function(tz, names) { names >< day_name(tz) }
}
```

For example, `today_is("America/Denver", ["Saturday", "Sunday"])` is the same as `weekend("America/Denver")`.

### Dates

`"%F"` is the date as `YYYY-MM-DD`. Strings in that form sort in date order, so `cmp` (which returns -1, 0, or 1) compares dates.

```krl
global {
  today = function(tz) { time:strftime(time:now(), "%F", {"tz": tz}) }
  // on or after first, e.g. date_start("America/Denver", "2026-03-01")
  date_start = function(tz, first) { today(tz).cmp(first) >= 0 }
  // first and last are included
  date_between = function(tz, first, last) {
    d = today(tz);
    d.cmp(first) >= 0 && d.cmp(last) <= 0
  }
}
```

### Local wall time to an instant

The classic `time:atom("2010-10-31", {"tz": "America/Denver"})` is `time:new` with the same option. It is what you need to schedule something at "9 am in the user's zone":

```krl
rule remind_at_nine {
  select when reminder requested
  pre {
    tz = event:attr("tz") || "UTC"
    nine = time:new(event:attr("date") + "T09:00:00", {"tz": tz})
  }
  always {
    schedule reminder event "due" at nine attributes event:attrs
  }
}
```

With `date` `"2010-10-31"` and `tz` `"America/Denver"`, `nine` is `2010-10-31T15:00:00.000Z`. [`schedule … at`](/krl/libraries/schedule) accepts any of the time strings this library returns, including the offset form from `time:now({"tz": …})`.

### The caller's zone

The engine does not guess a zone from an IP address. This replaces classic `time:timezone("MST")` and the `_timezone` attribute: the client that raises the event or makes the query sends its zone as an ordinary attribute, such as `tz`, and your rules pass it on to the functions above. A browser gets it from `Intl.DateTimeFormat().resolvedOptions().timeZone`. A rule that needs it later can keep it in an entity variable.

```krl
rule save_zone {
  select when user zone
  always {
    ent:tz := event:attr("tz") || "UTC"
  }
}
```

```krl
rule glee_check {
  select when pageview loaded
  if time:strftime(time:now(), "%H", {"tz": event:attr("tz") || "UTC"}).as("Number") >= 19 then
    send_directive("Glee alert", {"say": "Glee started at 7pm"})
}
```

---

<small>Originally ported from the [Pico Labs wiki](https://picolabs.atlassian.net/wiki/spaces/docs/pages/1189927) (2017); rewritten for the current engine.</small>
