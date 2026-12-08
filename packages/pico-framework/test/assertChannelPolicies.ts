/**
 * Channel policy assertion helpers: assertEventPolicy, assertQueryPolicy,
 * allows*.
 */

import test from "ava";
import {
  allowsEventPolicy,
  allowsQueryPolicy,
  assertEventPolicy,
  assertQueryPolicy,
  EventPolicy,
  QueryPolicy
} from "../src/Channel";

test("policy = assertEventPolicy(policy)", function(t) {
  function wrapPolicy(eventPolicy: EventPolicy) {
    return function(domain: string, name: string) {
      try {
        assertEventPolicy(eventPolicy, {
          eci: "",
          domain: domain,
          name: name,
          data: { attrs: {} },
          time: 0
        });
        return true;
      } catch (err) {
        // strip the ": event d:n" / ": query r/n" detail; asserted separately below
        return (err + "").replace(/: (event|query) .*$/, "");
      }
    };
  }

  let policy = wrapPolicy({ allow: [], deny: [] });
  t.is(policy("foo", "bar"), "Error: Not allowed by channel policy");
  t.is(policy("*", "*"), "Error: Not allowed by channel policy");

  policy = wrapPolicy({ allow: [{ domain: "*", name: "*" }], deny: [] });
  t.is(policy("foo", "bar"), true);
  t.is(policy("bar", "foo"), true);

  policy = wrapPolicy({ allow: [{ domain: "foo", name: "*" }], deny: [] });
  t.is(policy("foo", "bar"), true);
  t.is(policy("bar", "foo"), "Error: Not allowed by channel policy");

  policy = wrapPolicy({
    allow: [{ domain: "foo", name: "*" }],
    deny: [{ domain: "*", name: "bar" }]
  });
  t.is(policy("foo", "ba"), true);
  t.is(policy("foo", "bar"), "Error: Denied by channel policy");
  t.is(policy("foo", "barr"), true);

  policy = wrapPolicy({
    allow: [],
    deny: [{ domain: "admin", name: "*" }]
  });
  t.is(policy("foo", "bar"), "Error: Not allowed by channel policy");
  t.is(policy("admin", "bar"), "Error: Denied by channel policy");
});

test("policy = assertQueryPolicy(policy)", function(t) {
  function wrapPolicy(queryPolicy: QueryPolicy) {
    return function(rid: string, name: string) {
      try {
        assertQueryPolicy(queryPolicy, {
          eci: "",
          rid,
          name,
          args: {}
        });
        return true;
      } catch (err) {
        // strip the ": event d:n" / ": query r/n" detail; asserted separately below
        return (err + "").replace(/: (event|query) .*$/, "");
      }
    };
  }

  let policy = wrapPolicy({ allow: [], deny: [] });
  t.is(policy("foo", "bar"), "Error: Not allowed by channel policy");
  t.is(policy("*", "*"), "Error: Not allowed by channel policy");

  policy = wrapPolicy({ allow: [{ rid: "*", name: "*" }], deny: [] });
  t.is(policy("foo", "bar"), true);
  t.is(policy("bar", "foo"), true);

  policy = wrapPolicy({ allow: [{ rid: "foo", name: "*" }], deny: [] });
  t.is(policy("foo", "bar"), true);
  t.is(policy("bar", "foo"), "Error: Not allowed by channel policy");

  policy = wrapPolicy({
    allow: [{ rid: "foo", name: "*" }],
    deny: [{ rid: "*", name: "bar" }]
  });
  t.is(policy("foo", "ba"), true);
  t.is(policy("foo", "bar"), "Error: Denied by channel policy");
  t.is(policy("foo", "barr"), true);

  policy = wrapPolicy({
    allow: [],
    deny: [{ rid: "admin", name: "*" }]
  });
  t.is(policy("foo", "bar"), "Error: Not allowed by channel policy");
  t.is(policy("admin", "bar"), "Error: Denied by channel policy");
});

test("allowsEventPolicy returns boolean without throwing", function(t) {
  const allowAll: EventPolicy = {
    allow: [{ domain: "*", name: "*" }],
    deny: []
  };
  t.true(allowsEventPolicy(allowAll, { domain: "foo", name: "bar" }));
  t.false(
    allowsEventPolicy({ allow: [], deny: [] }, { domain: "foo", name: "bar" })
  );
  t.false(
    allowsEventPolicy(
      {
        allow: [{ domain: "*", name: "*" }],
        deny: [{ domain: "foo", name: "bar" }]
      },
      { domain: "foo", name: "bar" }
    )
  );
});

test("allowsQueryPolicy returns boolean without throwing", function(t) {
  const allowAll: QueryPolicy = {
    allow: [{ rid: "*", name: "*" }],
    deny: []
  };
  t.true(allowsQueryPolicy(allowAll, { rid: "foo", name: "bar" }));
  t.false(
    allowsQueryPolicy({ allow: [], deny: [] }, { rid: "foo", name: "bar" })
  );
  t.false(
    allowsQueryPolicy(
      {
        allow: [{ rid: "*", name: "*" }],
        deny: [{ rid: "foo", name: "bar" }]
      },
      { rid: "foo", name: "bar" }
    )
  );
});

test("policy errors name what was refused and carry a code", function(t) {
  const e1: any = t.throws(() =>
    assertEventPolicy(
      { allow: [], deny: [] },
      { eci: "", domain: "d", name: "n", data: { attrs: {} }, time: 0 },
      "eci123"
    )
  );
  t.is(e1.message, "Not allowed by channel policy: event d:n on channel eci123");
  t.is(e1.code, "POLICY_DENIED");
  const e2: any = t.throws(() =>
    assertQueryPolicy(
      { allow: [{ rid: "*", name: "*" }], deny: [{ rid: "r", name: "*" }] },
      { eci: "", rid: "r", name: "q", args: {} },
      "eci123"
    )
  );
  t.is(e2.message, "Denied by channel policy: query r/q on channel eci123");
  t.is(e2.code, "POLICY_DENIED");
});
