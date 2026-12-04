# Tips

Practical notes for writing KRL on this engine. Technique pages (from the old Patterns and tips / KRL Cookbook) are indexed further down. To install, update, run, or deploy the engine itself, see [Running the Pico Engine](/developing/running).

## Hosting, flushing, and checking rulesets

### Host the source where the engine can reach it

The engine installs a ruleset from a URL and remembers it:

- **Your own files**, while you work: `file:///path/to/my.ruleset.krl` (three slashes). The engine must be on the same machine.
- **GitHub:** use the *raw* URL, `https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<path>.krl`, not the page that displays the file. GitHub caches raw files for a few minutes. For a private repository the engine needs a URL that includes an access token.
- **The engine's own:** `http://<engine>/krl/<rid>.krl` for rulesets that ship with it, and `/krl/demos/...` for demos.
- **S3 or any static host:** make sure the URL is readable by the engine.

### Flush after every change

The engine compiles each ruleset once and caches it. After you change the source, flush it so the engine fetches and compiles it again:

- **From the UI.** On the pico's **Rulesets** tab, click **flush** next to the ruleset.
- **From a rule.** `raise wrangler event "rulesets_need_flushing"` re-fetches every ruleset installed in the pico and then raises `wrangler:rulesets_flushed`.

<img src="/developing/_media/31544297-flush.png" alt="The Rulesets tab with hello_world installed, and its flush and uninstall buttons" width="50%">

If the changed source doesn't compile, the flush fails and the error appears next to the ruleset:

<img src="/developing/_media/31544297-flush-error.png" alt="The Rulesets tab showing a ParseError next to hello_world after a flush" width="50%">

Flushing is by URL. The engine keeps one compiled version per URL, so every pico with that ruleset gets the update. Flushing does **not** raise `wrangler:ruleset_installed` again, so rules that run on install don't run. If you change what such a rule sets up (for example a channel's policy), run that rule again yourself. The [Bootstrap and channels](/cookbook/bootstrap/) demo shows how.

The UI uses `/api/flush?url=<ruleset url>`, which needs the signed-in browser session, so it doesn't work from a plain `curl`; use the UI or the wrangler event instead.

### Check your KRL before the engine sees it

```sh
npm install -g krl-compiler
krl-check my.ruleset.krl
```

`krl-check` parses and compiles, and lints doc comments and views. It exits with status 1 on an error and prints warnings to stderr. With no file, it reads standard input. Keep `krl-compiler` at the same version as your engine.

<img src="/developing/_media/31544297-screen-shot-2020-11-16-at-11.31.18-am.png" alt="Editor with krl-check validation output before flushing a ruleset" width="50%">

A Git pre-commit hook that checks the *staged* version of each `.krl` file:

```sh
#!/bin/sh
status=0
for f in $(git diff --cached --name-only --diff-filter=ACM -- '*.krl'); do
  if ! git show ":$f" | krl-check >/dev/null; then
    echo "krl-check failed: $f"
    status=1
  fi
done
exit $status
```

Save it as `.git/hooks/pre-commit` and make it executable. `git show ":$f"` is the staged copy, so a fix you haven't staged yet doesn't hide an error. See also [Programming Workflow](/developing/workflow).

## Writing and debugging

### Use the Testing and Logging tabs

- The **Testing** tab builds a form for each event and query a ruleset offers, using the ruleset's doc comments (`@attr`, `@param`, `@example`). Document your rules and shared functions and the forms write themselves.
- The **Logging** tab shows what the pico did for each event or query: the channel and its policy decision, the attributes, which rules were selected and which fired, directives, raised events, and `klog` output. Use the filters to narrow it to a ruleset, an event, or errors. It keeps recent transactions per pico in memory (200 by default, `PICO_ENGINE_LOG_RING`), so a restart clears it. The log file on disk keeps the full record; see [Reading the engine's log files](/developing/engine-log-files).
- `.klog("label: ")` returns the value it's applied to, so you can add it in the middle of an expression without changing the code.

### "Not allowed by channel policy"

This is the most common surprise when calling a pico from outside. The channel you used doesn't permit that event or query. Try another channel on the **Channels** tab, or give the channel a policy that allows what you need. See [Managing channels](/wrangler/channels).

### Initialize a ruleset when it's installed

Rulesets often need setup: default values for entity variables, a scheduled event, a channel. Wrangler raises `wrangler:ruleset_installed` when a ruleset is installed in a pico, and a rule in your ruleset can select on that event. Always check that the ruleset that was installed is yours, or the rule runs every time *any* ruleset is installed:

```krl
rule initialize_ruleset {
  select when wrangler ruleset_installed where event:attr("rids") >< meta:rid
  if ent:heartbeat_period.isnull() then noop()
  fired {
    ent:heartbeat_period := event:attr("heartbeat_period") || 60;
    ent:emitter_state := "running"
  }
}
```

Two cautions:

- The event isn't raised again on a flush, so a change to this rule's setup doesn't take effect on picos that already have the ruleset.
- Guard each initialization with `isnull()` so you never overwrite state that has accumulated.

More: [Initializing entity variables](/developing/initializing-entity-variables) and [Bootstrap and channels](/cookbook/bootstrap/).

### Wrangler, not `ctx`, in application rulesets

For children, channels, ruleset installation, and queries between picos, use wrangler's events and functions (`wrangler:new_child_request`, `wrangler:picoQuery`, and so on). The engine's lower-level `ctx:*` actions exist for wrangler and the platform to use. See [Wrangler](/wrangler/).

## Technique tips

Short techniques for writing KRL and working with picos, checked against this engine. For runnable examples, see the [Cookbook](/cookbook/) and the **Try It!** tab. Event and query URLs live in the [Event Exchange Protocol](/exp/).

### Working with data

| Page | What it covers |
|------|----------------|
| [Initializing entity variables](/developing/initializing-entity-variables) | `defaultsTo`, a guard rule, or a rule that runs on install |
| [Arrays and maps](/developing/arrays-and-maps) | Loops with `reduce`, flattening, and sorting arrays of maps by one key or two |
| [Decoding form-encoded data](/developing/decoding-form-data) | Turning `a=1&b=2` into a map, keeping repeated names, and decoding `+` and `%xx` |
| [Importing tables and CSV](/developing/tabular-data) | Tab- and comma-separated exports to arrays and maps, fetched with `http:get` |
| [Converting time formats](/developing/converting-time-formats) | RSS (RFC 2822) dates to the RFC 3339 form the time library uses |
| [What's in a name?](/developing/names-and-scope) | KRL's separate kinds of names, and how a `pre` declaration shadows a global |

### HTTP and the outside world

| Page | What it covers |
|------|----------------|
| [Cookies and redirects](/developing/cookies-and-redirects) | The `_cookie` and `_redirect` directives, reading cookies, and a URL shortener |
| [Events from email](/developing/events-from-email) | A mail webhook to an event, routing by address, and turning message lines into events |
| [Reading the engine's log files](/developing/engine-log-files) | Where the logs are, how they rotate, and one pico's history with `grep` and `jq` |
| [Event and Query URLs with Postman](/developing/postman) | Building Sky requests in Postman or `curl` |

### Picos working together

| Page | What it covers |
|------|----------------|
| [Querying another pico](/developing/querying-another-pico) | `wrangler:picoQuery`, which channel to use, why a pico can't query itself, and `http:get` |
| [Accepting relationship requests](/developing/accepting-relationship-requests) | An approving rule, wrangler's auto-accept configuration, and a ruleset that accepts later and removes itself |
| [One pico per resource](/developing/singleton-picos) | Giving a device or account its own pico, so requests can't collide |

### Patterns that became demos

| Pattern | Demo |
|---------|------|
| Idempotency and guard rules; authorize, then use | [Guard rules](/cookbook/guard_rules/) |
| Splitting rules for clarity and extensibility; layering functionality with rulesets; semantic translation | [Layered rulesets](/cookbook/layered_rulesets/) |
| Collection picos | [Collection](/cookbook/collection/) |
| Access tokens and other secrets; keeping keys safe | [Configuration and secrets](/cookbook/secrets/) |
| Installing a multi-ruleset application; creating a channel for a ruleset | [Bootstrap and channels](/cookbook/bootstrap/) |
| An echo server | [Echo](/cookbook/echo/) |
| A score tracker | [Score tracker](/cookbook/score_tracker/) |
| A child pico for an asynchronous task | [Child pico tasks](/cookbook/child_tasks/) |
| Automatic replies to relationship requests; querying over a relationship | [Two picos talking](/cookbook/two_picos/) |
| An event hierarchy across rulesets | [KBlog](/cookbook/kblog/) |

### In the KRL manual

- [Persistent variables](/krl/persistent-variables/)
- [User-defined actions](/krl/krl-expression-language/user-defined-actions)

### Left out of the old cookbook

- **Sending secure messages** used `engine:signChannelMessage` and its relatives, which are gone. Relationships can use DIDComm; see [Relationships](/wrangler/relationships).
- **Shorter URL for a query or event** used `io.picolabs.rewrite` on the root pico, removed in engine 1.0. A ruleset can do the same with `_redirect`: see [Cookies and redirects](/developing/cookies-and-redirects).
- **Account management using the root pico** described owner picos from before engine 1.0.
- **Generate an image with KRL**, **Using Foursquare data**, **Using Wovyn sensors**, **Using Git**, and **Using a Google sheet** are about particular services rather than KRL.
- **Proposals, experiments, and proofs of concept** were experiments on earlier engines.

---

<small>Merges the [Developer Tips](https://picolabs.atlassian.net/wiki/spaces/docs/pages/31544297) wiki page (last edited there 2021-04-12) with the Patterns and tips / KRL Cookbook pages that still apply, updated for this engine.</small>
