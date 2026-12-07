# schedule

Scheduled events allow you to raise an event at a point in time or on a recurring schedule.  Scheduled events function like a raised event and are scheduled for the current pico

## Postlude Statements

### One time events

```
schedule <domain> event <eventtype> at <ISO8601 DateTime> [attributes <expr>] [setting(<var>)]
```

The name or type of the event &lt;eventtype> can be any KRL &lt;expr> that evaluates to a string

The time expression can be any expression that evaluates to a future ISO8601 DateTime. For example, in the following example, the [time library](/krl/libraries/time) is used to create a time 5 minutes in the future

```
schedule notification event "remind5" at time:add(time:now(), {"minutes": 5})
```

There are 2 components to this time expression: time:now() selects the current time; time:add() takes the current time and calculates the time in 5 minutes.  By using the native [time module](/krl/libraries/time) expressions, you can avoid some of the headache of converting between localtime and UTC.

`attributes` uses the familiar KRL modifier syntax to allow you to pass a map to the raised event

```javascript
schedule notification event "remind5" at time:add(time:now(), {"minutes": 5})
  attributes event:attrs
```

The `setting(<var>)` clause binds `<var>` to the scheduled event, a map like the ones [`schedule:list()`](#schedulelist) returns. Its `id` is what [`schedule:get`](#schedulegetid) and [`schedule:remove`](#scheduleremoveid) take, so use `<var>{"id"}`, not the whole map.

`<var>` is a variable for the current rule and goes out of scope when the rule ends, so use it in the postlude where the event is scheduled. To cancel the event later, save its id in an entity variable:

```krl
rule set_reminder {
  select when reminder requested
  fired {
    schedule notification event "remind5" at time:add(time:now(), {"minutes": 5})
      attributes event:attrs setting(reminder);
    ent:reminder_id := reminder{"id"}
  }
}

rule cancel_reminder {
  select when reminder cancelled
  if ent:reminder_id then schedule:remove(ent:reminder_id)
  fired { clear ent:reminder_id }
}
```

### Recurring events

The format is the same as for single events; however the keyword **repeat** (instead of **at**) requires &lt;timespec> to be a [CRON style](https://github.com/node-schedule/node-schedule#unsupported-cron-features) time specification (see below).

```
schedule <domain> event <eventtype> repeat <timespec> [attributes <expr>] [setting(<var>)]
```

The name or type of the event &lt;eventtype> can be any KRL &lt;expr> that evaluates to a string

#### Time Specifications

The cron format consists of:

```
*    *    *    *    *    *
┬    ┬    ┬    ┬    ┬    ┬
│    │    │    │    │    |
│    │    │    │    │    └ day of week (0 - 7) (0 or 7 is Sun)
│    │    │    │    └───── month (1 - 12)
│    │    │    └────────── day of month (1 - 31)
│    │    └─────────────── hour (0 - 23)
│    └──────────────────── minute (0 - 59)
└───────────────────────── second (0 - 59, OPTIONAL)
```

*Notice that there is no field for year.  Recurring events operate on a yearly cycle.  If you want to schedule an event to be raised every 16 months, calculate the next few occurrences and schedule several single events*

A '*' in a field will match any value

Complex expressions can be defined with a &lt;timespec>. The extent of the CRON format is beyond the scope of this article, but some examples of recurring events that can be expressed through a cron &lt;timespec> are

```
*   42  * * * *     run when the minute is 42 (e.g. 19:42, 20:42, etc.).
*/5  *  * * * *     run every 5 seconds
     5  0 * * *     run five minutes after midnight, every day
    15 14 1 * *     run at 2:15pm on the first of every month
     0 22 * * 1-5   run at 10 pm on weekdays
     5  4 * * 0     run at 5 after 4 every Sunday
23 0-23/2 * * *     run 23 minutes after midn, 2am, 4am ..., everyday
```

For example, the following will cause the event `notification:repeating_event` every `period` seconds:

```
schedule notification event "repeating_event"
        repeat << */#{period} * * * * * >>  attributes { } setting(id);
```

## Functions

### `schedule:list()`

Returns an array of the events scheduled by the ruleset it runs in, on the current pico. Each entry is the same map that `setting(<var>)` binds. A one-time event has `type: "at"` and `time` (milliseconds since the epoch); a recurring event has `type: "repeat"` and `timespec`. For example:

```javascript
[
  {
    id: "cj2j53ckp0000vgdx7p8rxw0o",
    type: "at",
    time: 1798156800000,
    event: {eci: "…", domain: "holiday", name: "christmas", data: {attrs: {}}}
  },
  {
    id: "cj2j54qpc0002vgdxdbqe2cwj",
    type: "repeat",
    timespec: "*/1 * * * * *",
    event: {eci: "…", domain: "every", name: "1second", data: {attrs: {}}}
  }
]
```

### `schedule:get(<id>)`

Returns the scheduled event with that id, or `null` if this ruleset has no such event.

### `schedule:history(<id>)`

Not yet implemented

## Actions

### `schedule:remove(id)`

Takes the id of a scheduled event, from `schedule:list()` or from `<var>{"id"}` after `setting(<var>)`, and removes that event. Pass the id string, not the whole map. A ruleset can only remove events it scheduled; the others are left alone.

```krl
if ent:reminder_id then schedule:remove(ent:reminder_id)
```

### `schedule:clear()`

Removes every event this ruleset has scheduled on the current pico.

---

<small>Ported from the [Pico Labs wiki](https://picolabs.atlassian.net/wiki/spaces/docs/pages/32839058) (last edited there 2021-03-28).</small>
