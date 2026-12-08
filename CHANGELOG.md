# Unreleased

* **Wrangler** — wrangler has its own setup event, `wrangler pico_setup`: a pico's root identity, `discovery` channel and DIDComm trust-ping routes no longer depend on the developer UI's `engine_ui setup`. Wrangler raises it in every new child (and import) from `pico_created`, and the engine raises it for the root. Flush `io.picolabs.wrangler` in existing picos; picos that already exist were set up when they were created and need nothing else (#575, see `docs/design/wrangler-primary.md`).
* **Wrangler** — the developer UI is optional in new children. `wrangler new_child_request` takes an optional `install_ui` attribute: `true` installs `io.picolabs.pico-engine-ui` in the child, `false` leaves it out, and omitted the child gets it when its parent has it. A parent without the UI can create children again (it used to fail with a null ruleset URL), and imports follow the same default. A child's UI now shows wrangler's name, so a reinstalled UI no longer shows "Pico". Flush `io.picolabs.wrangler` and `io.picolabs.pico-engine-ui` in existing picos (#575, see `docs/design/wrangler-primary.md` §2).
* **Engine** — a pico no longer needs the developer UI ruleset. The engine reinstalls `io.picolabs.pico-engine-ui` at startup only on picos that have it, so a pico whose UI you uninstall stays without it across restarts (it used to come back with its state reset), and its parent's Picos page stops showing it. The root pico always gets the UI. On a new root, wrangler, subscription and PDS are installed and set up first, the developer UI second, and a bootstrap ruleset is installed through `wrangler install_ruleset_request`. `engine started` now goes to the root on its `system,self` channel instead of its UI channel. Flush `io.picolabs.pico-engine-ui` in existing picos (#575, see `docs/wrangler/wrangler.md`).
* **Fix** — on restart, the root pico's `engine started` no longer fails once it has a child: the developer UI channel now allows the `needsStartupLayout` query its startup layout rule makes. The rules after it (child layout, UI channel backfill, and others) run again. Flush `io.picolabs.pico-engine-ui` in existing picos (bundled rulesets also reload on restart).

# 1.10.4 - December 7, 2026

* **Upgrade** — flush `io.picolabs.wrangler` and `io.picolabs.pico-engine-ui` in existing picos to get the wrangler and developer UI fixes below. See [1.10.4 release notes](docs/release/1.10.4.md).
* **Fix** — installing or flushing a ruleset that doesn't compile no longer crashes the engine process (an unhandled rejection in the compile cache since 1.10.1).
* **KRL `time:`** — UTC unless a zone is named: `time:strftime` no longer uses the server's zone, its `{"tz": …}` option works (daylight saving, `%z`, `%Z`), `time:now({"tz": …})` returns an offset string, and `time:new(date, {"tz": …})` reads wall-clock time in a zone. The time docs are rewritten, with recipes for the classic engine's time predicates (#557).
* **One pico name** — wrangler owns it; the developer UI renames through `wrangler name_changed` and follows it. A pico whose names had drifted takes the UI's name once (#549, #567).
* **HTTP** — an unknown ECI now gets 404 and a channel-policy refusal gets 403 (both were 200 with an `{error}` body). The body is unchanged, and the policy message names the event or query and the channel it was refused on (#520).
* **Fix** — `schedule:remove` no longer erases the other scheduled events of the ruleset (#669).
* **KRL** — redeclaring a `setting(...)` name in `pre` or `foreach` is a compile error (#590). `.as("RegExp")` reads the `re#…#flags` form (#211). `random:number()` and `random:integer()` with no bounds give 0..1 again (#600). The `.put` hint is given only for `put(key, value)` (#446).
* **Wrangler** — deleting a pico cancels its subtree's relationships first (#511); `new_child_request` without a name creates a child with a generated name (#526); `wrangler:channels(tags)` normalizes the tags it looks for (#611).
* **Engine** — `/sky/event` sends a redirect or JSON, never both (#566); ruleset source fetches time out after 30s (#614); `meta:host` is set at startup (#597); a query to an unshared function says so (#606).
* **Developer UI** — an open card scrolls again; the browser tab shows the root pico's name; a child added without a name gets a generated name instead of its parent's; About clears the name after adding (#496) and offers delete only for a child with no children (#495); a flush needing a missing module says so (#569); non-JSON server answers give a readable error (#661); Testing sends text fields as typed (#627).
* **Docs** — `schedule` (#662), `time` (#557), `choose` (#443), wrangler names, and the 404/403 responses in the Event and Query pages.

# 1.10.3 - December 5, 2026

* **Developer UI** — the Picos page shows at most 10 children per pico by default; a **Children n/m** control chooses all, some, or none, subtrees load only when visible, and the choice is kept per browser. Large meshes no longer wait for a full tree walk (#565). Dragged cards keep their position.
* **Developer UI** — inactive tab links in an open pico are black or white depending on the pico's background color, like the pico name (#668).
* **Developer UI** — About resolves parent and child names from the loaded mesh; Testing sends a free-form event (domain, name, JSON attributes) on the selected channel; tab data loads only while that tab is open.
* **KRL** — the annotation lint compares only documented `@attr` tags across rules that select the same event, so an attribute documented on one rule is not a type conflict.
* **Docs** — Running the engine page (npm, Docker, public ECR image); release reports for 1.4 through 1.10; Dockerfile and Compose comments, with Compose building `picolabs/pico-engine:local`. See [1.10.3 release notes](docs/release/1.10.3.md).

# 1.10.2 - November 23, 2026

* **Security** — MCP tool arguments built from a pico schema cap arrays at 1000 elements. `zod` is `^4.6.7`, which rejects an oversized array before it reads the elements (GHSA-mrhx-c7xc-m3w5, Dependabot #21). See [1.10.2 release notes](docs/release/1.10.2.md).

# 1.10.1 - November 17, 2026

* **Fix** — startup compiles each ruleset cache file once. The JavaScript is written to a temporary file in the same directory and renamed into place. Every other pico waits for that compile instead of writing the same path. A cold start on a new compiler version no longer deletes a half-written module while another pico is loading it.

# 1.10.0 - November 17, 2026

* **Secure remote access for agents.** See [1.10.0 release notes](docs/release/1.10.0.md).
* **Try It!** — the dev MCP server (`pico-engine mcp --stdio`) runs the demos: `list_try_it_demos`, `run_try_it_demo` (creates the child, installs the bootstrap, waits for ready, returns the links), and `try_it_status`. It serves the cookbook and Developing with Picos pages as `pico://docs/...` resources, bundled into the package at pack time. The Try It! tab warns that the demos may not load data on a mesh with OAuth turned on.
* **Try It!** — the bootstrap rulesets choose between installing the views runtime and going straight to the app with one condition in the action block (`if not has_xmlui then noop()`) and `fired` / `else` / `finally` postludes, instead of `if` guards on each `raise`. Two picos does the same for its `both_ready` raise.
* **Fix** — the root pico now gets its `pds` and `wellknown_rx` channels. At engine start, a developer UI rule queried the root's (nonexistent) parent, and the error stopped the startup rules of `io.picolabs.subscription` and `io.picolabs.pds` from running. `io.picolabs.pds` also never found an existing `pds` channel (it looked for a `name` channels don't have), and now checks for it at engine start too.
* **Fix** — importing a portable subtree while the adopting parent is busy handling an event (the import creates the child directly in that case) now gives the new pico a `did:webvh`, as creating it through wrangler does. Before, the import's relocation was skipped. `identityPortable` failed intermittently because of this.
* **KRL libraries** — `csv` (`from_array`, `to_array`), `uri` (`escape`, `unescape`), `ical` (`from_array`), `rss` (`parse`, `version`, `items`, `first`, `last`, `index`, `random`, `channel`, `item`; RSS 2.0, RSS 1.0, and Atom), and `telnet` (`connect`, `sendCMD`, `disconnect`, `query`, `parameters`, `host`, and `telnet:*` events; one connection per pico) are built in, as the classic engine had them. Their manual pages describe the new versions. Test: `npm run test:libraries`.
* **KRL** — a `query()` operator finds values in maps and arrays with JSONPath (RFC 9535, via [json-p3](https://github.com/jg-rp/json-p3)) and always returns an array: `fleet.query("$.vehicles[*].trips[?@.miles > 5].miles")`. It replaces the classic engine's `pick()`. A ruleset's own `query` declaration still takes precedence. A new **Try It!** demo, **Querying JSON** (`demos/json_query/`), shows a fleet's data and runs four canned queries on it, or one you type.
* **Removed** — the undocumented `ursa` module (Indy wire-format pack and unpack, unused), with core's `bs58`, `tweetnacl`, and `libsodium-wrappers` dependencies. A ruleset that used `ursa:*` fails to run.
* **Docs** — the library index lists only what the engine has, plus a new `oauth` page. Removed the pages for `indy`, `engine`, and the retired `dido` library and `io.picolabs.did-o` ruleset (the engine's `dido` module is internal to wrangler and relationships), the `pick()` and `query()` operators (not in this engine), and Flow Control; the Rulesets overview now explains how a rule runs.
* **Docs** — **Wrangler** (`docs/wrangler/`), from the Pico Labs Confluence docs and updated for this engine: an overview of Wrangler, the wrangler ruleset, managing channels, relationships, and the pico data store, plus guides to the optional rulesets `io.picolabs.xmlui`, `io.picolabs.oauth`, and `io.picolabs.portable_subtree`. The generated API references in `docs/rulesets/` link to them.
* **Docs** — **Event Exchange Protocol** (`docs/exp/`): overview (event-query model, meta-API, Sky as the current version), Event API, and Query API, from the Confluence EXP / Event-Query / Sky Event / Sky Query pages and the old HTTP tip, updated for this engine (`/sky/query` preferred over `/sky/cloud`, response shape, policy, OAuth).
* **Docs** — **Programming lessons** (`docs/lessons/`): Quickstart through Relationships, plus Scatter-Gather and a Gossip Lab pointer, from the Confluence Pico Programming Lessons. Updated for passkeys, `/sky/query`, relationships (not subscriptions), wrangler child events, and pico views in place of the Angular SPA lesson. Cookbook demos are linked as runnable parallels.
* **Docs** — **Developing with Picos** (`docs/developing/`): Programming Workflow, Event Loop Introduction, Tips (Developer Tips merged with the old Patterns and tips / KRL Cookbook pages; hosting and `krl-check` live on the Tips page), Event and Query URLs with Postman, and KRL misconceptions. Sidebar places that section under Persistent Compute Objects, then the KRL Manual and Pico Engine (with Bundled rulesets under it).
* **Docs** — Confluence images for the migrated EXP, lessons, and developing pages are in `docs/{exp,lessons,developing}/_media/` and linked from those pages (diagrams and key screenshots).
* **Dev MCP** — tools that send events (`raise_event`, `install_ruleset`, `flush_ruleset`, `create_pico`, `delete_pico`, `create_channel`) flag failures as errors: a refusal the engine answers with an `error` body (such as a channel policy refusal), and an install or flush that raises `wrangler:ruleset_install_failed` or `ruleset_flush_failed`.

# 1.9.5 - November 13, 2026

* **Views** — `PicoTheme` pads its content (`$space-3`) so buttons and tables don't sit against the panel edge in dark themes.
* **Try It!** — a developer UI tab that runs cookbook demos. Engine config `show_tryit_menu` (`off`, `root_only` (default), `all`; env `PICO_ENGINE_SHOW_TRYIT_MENU`) decides where it appears. The tab lists the demos; a demo's window runs it in a new child, lists the running copies, and shows each ruleset's code and path on disk with **Flush**, to edit, flush, and watch. `PICO_ENGINE_DEMOS_DIR` serves another directory as `demos/`, such as a checkout's. A demo is one bootstrap ruleset (`demos/<folder>/<rid>.bootstrap.krl`) that sets up everything on a new child pico and shares `tryIt()` for progress and links. The engine ships `demos/`, serves it at `/krl/demos/…`, and lists bootstrap rulesets at `GET /api/try-it`. First demo: Thermostat.
* **Try It! demos** — four more, each in its own `demos/` folder with a bootstrap, a README, and a cookbook overview and instructions: Echo (events and directives), Score tracker (a leaderboard behind a narrow app channel), Child pico tasks (work handed to children that report back and delete themselves), and Two picos talking (a relationship and `subscription:queryOnSub`). Then four from the Pico Labs best practices: Guard rules (idempotent requests, and a gate rule with `last`), Layered rulesets (add-ons that change a pico without editing its base ruleset), Collection (members by relationship role), and Configuration and secrets (install configuration or an event, and where secrets stay visible). Bootstrap and channels (installing an app in dependency order with configuration, and a channel made on install from the ruleset's schema and updated in place). And KBlog, a new version of the 2011 blog written in KRL: pages, data, posting, and configuration rulesets joined by an event hierarchy, with reader and author channels and the event path shown after each post. `demos/try-it-order.json` sets the order the tab lists them in, and each demo's `try-it.md` fills the window's **What to look for and try** section.
* **Docs** — **Patterns and tips** (`docs/patterns_and_tips/`): the Pico Labs KRL Cookbook's tips and best practices that still apply and didn't become demos, checked against this engine and updated, with an index grouped by topic. (Later folded into Developing with Picos.)
* **Docs** — `ui:query` needs `opts.rid` (`meta:rid`); the pico views guide said it defaulted to the calling ruleset, but inside the module `meta:rid` is `io.picolabs.xmlui`.
* **Demos** — `demos/moving_picos/` (the portable move demo) is now in the repository. Each demo folder has a README; overviews and instructions are in the docs cookbook.

# 1.9.4 - November 12, 2026

* **Views** — `@component`: a shared function that returns a reusable XMLUI component, served as `components/<Name>.xmlui` but not a page. The engine looks in the app ruleset, then `io.picolabs.xmlui`, then one other ruleset, and never serves a built-in XMLUI name. `krl check` warns on built-in names; a function cannot be both `@view` and `@component`. Schemas carry `component: { name }`.
* **Views** — `io.picolabs.xmlui` provides `PicoTheme`, `PicoSettings`, `PicoThemeField`, and `PicoAccessTokenField`. `ui:create_app_channel` allows component queries, and on a schema change existing app channels get the component queries they lack.
* **Demos** — the thermostat dashboard uses its own `ReadingHistory` component and the shared settings and theme components.
* **Flush** — a pico runs the new source as soon as `engine_ui:flush` finishes. Before, the reinstall that follows a flush could load the pre-flush ruleset from a 100 ms cache, so the pico ran one flush behind until a restart. Loads are no longer cached across a content change, and `flush` shares a fetch only with flushes already in progress.

# 1.9.3 - November 12, 2026

* **npm** — `pico-engine` only. New description and keywords (picos as persistent actors, KRL, MCP server), homepage https://docs.picolabs.io/, and README links that work on npm (absolute docs and GitHub URLs). No code changes; the other packages stay at 1.9.2.

# 1.9.2 - November 12, 2026

* **Views** — XMLUI runtime 0.14.28 (`/xmlui/0.14.28.js`). Flush `io.picolabs.xmlui` on a pico to move its views to it. `/xmlui/0.12.7.js` still ships for picos that have not been flushed. `npm run vendor:xmlui` copies only the standalone runtime for the version it names.
* **Views** — the app shell sets `layout="vertical-sticky"` and no longer sets `scrollWholePage="false"`. In 0.14 that attribute made each `Table` header as tall as the table and hid every row.
* **Developer UI** — Logging tab filters stay set when you switch tabs and come back (kept for the browser tab). EVENT labels are gold and QUERY labels blue, matching the Testing tab's buttons.

# 1.9.1 - November 11, 2026

* **Wrangler** — `ruleset_installed` is raised only when the rid is new on the pico. A flush still reinstalls the source and does not raise that event, so an install-time rule does not run again.
* **Views** — `ui:app_url` selects the newest channel that has every requested tag. Extra tags, including `oauth-webhook`, still match.

# 1.9.0 - November 9, 2026

* **Logging tab** — a per-pico in-memory ring (`PICO_ENGINE_LOG_RING`, default 200) of events, queries, rules, policy decisions, entity writes, sends, and directives. Two-pane inspector, live stream, and filters. Wrangler, PDS, subscription, and the developer UI stay hidden until checked. A `ctx:query` on this engine nests under the caller. See [1.9.0 release notes](docs/release/1.9.0.md).
* **XMLUI views** — a shared function tagged `@view` is a page. `/ui/{eci}/{rid}/` serves it, and the developer UI shows View when a ruleset has views.
* **Owner console** — function expressions (for example `.map` callbacks).
* **Ruleset cache** — recompile when cached JavaScript is missing `init`. Schema lookup uses the normalized ruleset URL.
* **Developer UI** — Logging refresh and tab-gated loads. The Testing split and ruleset choice stay set across tabs. Child creation keeps the chosen box color.
* Requires **krl-compiler** `^1.6.1`. Flush `io.picolabs.pico-engine-ui` after upgrade so `logs()` returns the transaction list.

# 1.8.1 - October 28, 2026 (not published)

* Versioned in git and never tagged or published. The owner console, ruleset cache, and developer UI fixes in that commit shipped in 1.9.0. npm was last at 1.8.0.

# 1.8.0 - October 26, 2026

* **Pico schemas** — doc annotations on rules and shared functions become a schema. `wrangler:picoSchema`, `rulesetSchema`, and `channelSchema` expose it, and `krl-check` lints it. The Testing tab and Docs UI render from it. See [1.8.0 release notes](docs/release/1.8.0.md).
* **Channel policy** — deny overrides permit. Parents can set a policy ceiling on children, operators can set global deny lists, and `wildcardSkyRequireBearer` can require a validated bearer on wildcard `/sky/*` channels. The default root UI channel stays permissive for the owner.
* **MCP** — a dev stdio server (`pico-engine mcp --stdio`) and mesh Streamable HTTP at `/mcp/:eci` with an OAuth bearer.
* **Operator config** — `~/.config/pico-engine/config.json`, `pico-engine -c`, and `PICO_ENGINE_CONFIG`. The config file wins over `PORT` and `PICO_ENGINE_HOME` when both are set.
* **Install and flush** — `ctx:validate` runs before an install or a flush. Failures raise `ruleset_install_failed` or `ruleset_flush_failed`. Annotated rules report fired, not fired, or not selected on event-wait responses.
* Requires **pico-framework** `^0.8.2`.

# 1.7.0 - October 10, 2026

* **Identity portability** — **did:peer:4** for new Layer 2 relationships; TypeScript did-peer-4 port; matching and epic9 matrix updated (peer:2 subs unchanged).
* **Portable move** — **`exportPortableSubtree` / `importPortableSubtree`** with identity pack, ECI remap, webvh relocation, SKY rotate + peer subscription notify; **`io.picolabs.portable_subtree`** KRL; **`IdentityService`** orchestration; E2E **`portableMoveDemo`** (multi-mesh, two engines).
* **Ruleset / subtree state** — **`ctx:exportRulesetState` / `ctx:importRulesetState`**; subtree export includes schedules, channels, ruleset configs, Layer 2 identity snapshots.
* **Wrangler / subscription** — portable import hooks, subscription entity sync helpers, community link preservation on export; **`relationship_*`** aliases (continued from 1.6.x).
* **Developer UI** — **`reinstall_after_flush`** on **`engine_ui:flush`** when the flushed URL matches an installed RID on that pico.
* **Tests** — portable move demo, identity portable, local peer reconcile, portable subtree ruleset, peer Did4, webvh relocation, sky rotation extensions.
* Requires **pico-framework** `^0.8.1`.

# 1.6.4 - September 15, 2026

* **OAuth** — Channel tag **`mesh-oauth-exempt`** skips mesh-wide `/sky/*` Bearer requirement when `io.picolabs.oauth` is on the root (for inbound webhooks that cannot send `Authorization`, e.g. LoRa/Helium). `oauth-webhook` still requires Bearer. API: `GET /api/oauth/mesh-enabled`.
* **OAuth** — **`io.picolabs.oauth`** install blocked on non-root picos (KRL guard + Rulesets UI).
* **Developer UI** — **Rulesets** tab browses bundled engine KRL (`GET /api/krl-sources`); one-click install; installed rulesets hidden from the pick list.
* **Developer UI** — **New Channel** shows one-click **`mesh-oauth-exempt`** when mesh OAuth is enabled.
* **Wrangler / subscription** — **`relationship_*`** lifecycle event aliases alongside legacy **`subscription_*`** names (KRL + tests).
* **Engine** — LevelDB stale `LOCK` recovery and repair on unclean shutdown; expanded bundled KRL registry.
* **Design** — delegated admin relationship doc (`docs/design/delegated-admin-relationship.md`).
* **Tests** — `httpSurface.ts` (mesh-oauth-exempt, oauth root guard), `bundledKrl.ts`, `levelDbRecovery.ts`, `relationshipLifecycle.ts`.

# 1.6.3 - August 13, 2026

* **Fix** — Cancelling **outbound pending** DID-based relationships no longer fails with `Recipient subscription … missing rxEci`; local dispatch falls back to the peer's inbound `Rx` channel when needed, and removal notifications degrade gracefully.
* **Self-relationship guard** — A pico cannot form a relationship with itself: KRL blocks `target_did == myDid` and legacy `wellKnown_Tx == wellKnown_Rx`; `sendSkyIntro` rejects self-target; Developer UI validates before POST.
* **Tests** — `relationshipSelf.ts`; extended `layer2Cancellation.ts` for root→child outbound cancel via `outbound_relationship_cancellation`.

# 1.6.2 - August 13, 2026

* **Developer UI** — **Subscriptions** tab renamed to **Relationships**; user-facing copy uses *relationship*; forms POST to `wrangler/relationship`, `pending_relationship_approval`, `relationship_cancellation`, and `outbound_relationship_cancellation`. Tab URL is `/relationships` (legacy `/subscriptions` still opens the tab). Forest graph store/helpers renamed internally (`fetchRelationships`, `relationshipLines`).
* **KRL docs (embedded)** — `event.md` and `discovery.md` use *relationship* terminology with legacy `subscription` module notes.
* **Wrangler event aliases** — `wrangler:relationship`, `pending_relationship_approval`, `relationship_cancellation`, `inbound_relationship_rejection`, and `outbound_relationship_cancellation` are accepted alongside legacy `subscription_*` names. Ruleset RID **`io.picolabs.subscription`** and entity keys unchanged.
* **Tests** — `relationshipAlias.ts` verifies layer2 formation via `wrangler:relationship`.

# 1.6.1 - August 11, 2026

* **Developer UI** — Subscriptions tab uses **DID-based** / **ECI-based** labels instead of “Layer 2” / “legacy”; badges show **DID** / **ECI**; help text references **did:webvh** at create time; “Raw subscription record” replaces “Raw bus record”.
* **KRL docs (embedded)** — `event:send` module docs aligned with the same terminology (`layer2` field unchanged in API).

# 1.6.0 - August 11, 2026

* **Layer 2 identity** — every pico gets a portable **did:webvh** identity (`/picos/{picoId}/did.jsonl`); root picos default **`publicIntro: true`** for unsolicited SKY intro.
* **Layer 2 subscriptions** — form subscriptions with **`layer2: true`** and **`target_did`** (did:webvh) instead of legacy **`wellKnown_Tx`** ECI; established subs store **`Tx_did`** / **`Rx_did`** (did:peer num_algo 2) for remote traffic.
* **SKY intro / DIDComm** — cross-mesh and cross-engine intro, query, and events over encrypted DIDComm to **`/sky/event/.../dido/didcomm_message`** ingress; intra-mesh traffic stays local when roots share a mesh.
* **Wrangler** — `myDid`, `publicIntro` / `set_public_intro`, `picoQuery` accepts did:webvh or did:peer; **`event:send({ did: ... })`** for remote picos.
* **Developer UI** — **Subscriptions** tab: identity panel, Layer 2 create, established/inbound/outbound with DID fields and **subscription name** in lists, Rx policy preview, movable **Off Engine** node for cross-engine subs; **Channels** tab: optional custom **channel id (ECI)** at creation, **`?focus=`** deep link for policy editing.
* **Passkeys** — WebAuthn **`user.name`** / display name and default rpName include **`host:port`** so multiple engines on one machine are distinguishable in password managers.
* **Layout** — forest pico positions persist across **engine restart** (startup grid layout only for picos without saved coordinates).
* **Cross-engine** — two engines resolve peer did:webvh logs when **`PICO_ENGINE_BASE_URL`** is reachable; local demo: two processes on `localhost:3001` / `:3002` (see **`docs/guides/layer2-subscriptions.md`**).
* **Deprecated** — **`io.picolabs.did-o`** ruleset and **`dido:prepareQuery`**; use **`wrangler:picoQuery`** and **`event:send`** with DIDs.
* **Breaking / migration** — **new Layer 2 subscriptions require a 1.6-capable peer**; legacy ECI subscriptions unchanged; engines need stable **`PICO_ENGINE_BASE_URL`** for portable DIDs (existing picos keep URL from creation).
* **Tests** — `npm run test:epic9` (release matrix), `npm run test:cross-engine`, layer2 wrangler/policy, webvh, sky-intro, didcomm.
* Requires **pico-framework** `^0.8.1` (custom channel id at creation, `eciIsTaken`, policy helpers for Layer 2 UI paths).

# 1.5.2 - July 16, 2026

* **Invites** — optional bootstrap ruleset URL on registration invites; validated (compile/load) when the invite is created; installed on the new root via wrangler (raises `ruleset_installed`) when the invite is accepted. Supports `file://` and `https://` URLs.
* **Settings UI** — bootstrap ruleset URL field on invite creation; invite peek shows derived ruleset id to the invitee.
* **Invite UX** — invite label pre-fills the invitee's mesh name (editable); WebAuthn `user.name` uses the mesh name so password managers show it alongside the site hostname.
* **Invite UX** — clear `?invite=` (and `?oauth_return=`) from the URL after successful registration, claim, or login, including params on hash routes; consumed invites no longer block the main UI or force logout on refresh.
* **Child layout** — new picos from `new_child_request` get a grid offset from the parent and distinct palette colors (fixes bootstrap stacks).
* **Developer UI** — re-fetch the pico tree after load so bootstrap rulesets that create children asynchronously (e.g. owner, manifold) appear without a manual refresh.
* **Tests** — invite bootstrap install and invalid URL rejection.

# 1.5.1 - July 14, 2026

* **Channel editing** — developer UI lets you update tags and event/query policies on existing external channels (including adding `oauth-webhook` for Client Credentials).
* **Wrangler** — `updateChannel` defaction and `channel_update_request` / `channel_updated` events for programmatic channel updates.
* **Migration** — on startup, reinstall `io.picolabs.pico-engine-ui` on every loaded pico and apply UI channel policies directly via `putChannel` (fixes missed picos and stale policies blocking `update_channel`).
* **ctx:putChannel** — returns the updated channel map (matches `newChannel`).
* **Tests** — `uiChannelUpdate.ts`, `wranglerChannel.ts`.

# 1.5.0 - July 13, 2026

* **Passkey authentication (WebAuthn)** — register, sign-in, sessions, and UI gate; one root pico per account; legacy mesh claim and invite-gated registration.
* **OAuth external API** — Client Credentials for `oauth-webhook` channels; Authorization Code + PKCE for mesh-wide integrators; optional `io.picolabs.oauth` ruleset for mesh lock.
* **HTTP surface split** — passkey session on **`/c/*`** (UI/internal); Bearer tokens on **`/sky/*`** when required; localhost bypass configurable via `PICO_ENGINE_ALLOW_LOCALHOST_C`.
* **Developer UI** — Auth gate, Settings (passkeys, invites, OAuth apps), Channels webhook OAuth panel; rebuild UI bundle included.
* **KRL** — `io.picolabs.oauth` ruleset for mesh OAuth queries and credential management (moved from wrangler).
* **Breaking / migration** — engines boot with zero roots until passkey registration; legacy single-root databases use one-time "Claim with passkey"; **`/c/*`** requires a session for external callers (localhost bypass on by default).
* **Configuration** — `PICO_ENGINE_BASE_URL` (passkeys and OAuth redirects), `PICO_ENGINE_ALLOW_SELF_SIGNUP` (default off), `PICO_ENGINE_ALLOW_LOCALHOST_C`; see `packages/pico-engine/README.md`.
* Requires **pico-framework** `^0.8.0` (multi-root: `rootPicos()`, `createRootPico()`, `autoCreateRootPico`).

# 1.4.0 - June 19, 2026

* Default-install `io.picolabs.pds` on the root pico and on every child at creation.
* Fix developer UI forest-loading deadlocks. Fixes issue [#493](https://github.com/Picolab/pico-engine/issues/493)
* Cancel scheduled jobs when a pico is deleted. Fixes issue [#578](https://github.com/Picolab/pico-engine/issues/578)
* Reject module dependency cycles at flush time instead of crashing the engine. Fixes issue [#577](https://github.com/Picolab/pico-engine/issues/577)
* Disable Helmet `upgrade-insecure-requests` so the developer UI works over plain HTTP (e.g. local Docker).
* Add `Dockerfile.local` for building a release image from source.

# 1.3.0 - July 29, 2023

* Fix arithmetic. (PR #637)
* Add DIDComm. (PR #631)
* Add sub as an option for event:send. (PR #623)
* Add bit operations. (PR #621)
* Every event raised is logged. (PR #607)

# 1.2.0 - Jan 4, 2022

* Update line colors in engine-UI to deemphasize parent-child relationships. Fixes issue #576
* Fixes the typescript errors. Errors types are now treated as unknown rather than any. (PR #581)
* Switched node-sass to sass b/c node-sass is deprecated and is a native module
* Updated some other dependencies 

# 1.1.1 - July 31, 2021

* Updated Docker instructions
* make krl-compiler more robust in the presences of compile-time errors

# 1.1.0 - March 31, 2021

* add wrangler:name_changed for pico name change
* pass thru developer-supplied attributes when creating a child pico
* allow query to return HTML
* support for setting cookies and redirecting from send_directive
* UI fix to make box rule behave better for Testing tab
* Dockerfile

# 1.0.10 - February 24, 2021

* new wrangler function `picoQuery` (deprecating `skyQuery`)
* define `meta:eci` inside a query as well as an event
* CORS preflight
* fixes issues: 543 and 546

# 1.0.9 - February 18, 2021

* provide CORS headers; fixes issue 543

# 1.0.8 - February 16, 2021

* make ruleset installation more robust (e.x., the URL can contain a blank)
* fixes issues: 539 and 540

# 1.0.7 - February 13, 2021

* fix `klog` display in the Logging tab of the developer UI

# 1.0.6 - February 11, 2021

* entries for the Logging tab are now prepared in KRL code
* fixes for issues: 536 and 533

# 1.0.5 - January 22, 2021

* fix for issue: 532 add `meta:rulesetConfig`

# 1.0.3 - January 16, 2021

* provide line/col numbers for krl-compiler errors
* fixes for issues: 530, 527

# 1.0.2 - January 12, 2021

* streamline Logging tab entries
* fix broken subscriptions
* fixes for issues: 529, 509, 523, 509, 492, 508, 504, 479, 478, 515
* new route /api/flush?url=
* new wrangler event `wrangler:rulesets_need_flushing` for a pico
* `schedule event ... at` now working
* remove package for `pico-engine-browser` no longer used
* improved look of parent/child lines in the developer UI
* made `klog` operator work in a function context

# 1.0.1 - January 5, 2021

* functions can be queried requesting either HTML or plain text results (per [docs](https://picolabs.atlassian.net/wiki/spaces/docs/pages/358154241/Content+negotiation+with+HTTP))
* `event:send` which allows ruleset evaulation to continue even if the ECI is not found
* new Subscriptions tab in the developer UI and dashed magenta lines between subscription pico pairs
* new built-in `meta` library to match the one in 0.52.4, with [docs](https://picolabs.atlassian.net/wiki/spaces/docs/pages/1189924/meta)
* new built-in property `ctx:picoId`
* fixes for issues 488, 490, 473, 489, 486, 501, 480, 491, 500, 502, 487, 513, 512, 503, and 518
* the `io.picolabs.subscription` ruleset installed in all picos
* command line `--version` option for `pico-engine` command
* new and simplified `io.picolabs.wrangler` ruleset in all picos
* show line/col numbers for parse and compile errors
* allow access to event attributes within functions (when called from an event context)
* `ursa` module for cryptographic needs of DIDs, and its dependencies

# 1.0.0 - December 7, 2020

* Ruleset versioning by url to facilitate decentralized code sharing.
* A more pico-centric architecture that makes pico's easier to transfer between hosts.
* Better channel policies.
* A new UI written in React and only uses pico channels to render.
* Built on top of [pico-framework](https://www.npmjs.com/package/pico-framework) and [select-when](https://www.npmjs.com/package/select-when).
* For more on v1.0.0 see [the picolabs wiki](https://picolabs.atlassian.net/wiki)

# 0.52.4 - February 20, 2020

* Improvements to ruleset editor and agent tab - see [more](https://github.com/Picolab/pico-engine/compare/73156ecd..90020b00)
* Better error: &lt;type> is not a function - see [697a386b](https://github.com/Picolab/pico-engine/commit/697a386b)


# 0.52.3 - January 15, 2020

* Agent tab improvements - see [more](https://github.com/Picolab/pico-engine/compare/f7c5c421..b9eb840b)
* Parse error for when no action is after if..then - see [c6ba1ec2](https://github.com/Picolab/pico-engine/commit/c6ba1ec2)

# 0.52.2 - January 2, 2020

* Ability to view and diff ruleset versions

# 0.52.1 - December 23, 2019

* Fixing KRL editor to use the new parser

# 0.52.0 - December 20, 2019

* New KRL parser - see [464](https://github.com/Picolab/pico-engine/pull/464) for change notes
* Ability to run Pico Engine in a web browser - see [pico-engine-browser](https://github.com/Picolab/pico-engine/tree/master/packages/pico-engine-browser)
* Allow Agent UI to remove router - see [22ff28b7](https://github.com/Picolab/pico-engine/commit/22ff28b7)

# 0.51.1 - August 6, 2019

* dynamic raise statement - see [460](https://github.com/Picolab/pico-engine/pull/460) and [15](https://github.com/Picolab/pico-engine/issues/15)
* optional colon for domain:type in event expressions - see [18150b01](https://github.com/Picolab/pico-engine/commit/18150b01)
* faster logging - see [4cf96486](https://github.com/Picolab/pico-engine/commit/4cf96486)
* UI and agent improvements

# 0.51.0 - July 26, 2019

* added `engine:registerRulesetFromSrc` - see [456](https://github.com/Picolab/pico-engine/issues/456)
* added `engine:doesKRLParse` - see [456](https://github.com/Picolab/pico-engine/issues/456)
* added `io.picolabs.test` for testing KRL rulesets - see [456](https://github.com/Picolab/pico-engine/issues/456)
* added `io.picolabs.ds` and `io.picolabs.wrangler.profile` for general purpose datastore and replacement for `io.picolabs.pds` - see [456](https://github.com/Picolab/pico-engine/issues/456)
* updated `io.picolabs.collection` - see [456](https://github.com/Picolab/pico-engine/issues/456)
* use owner pico name as title - see [457](https://github.com/Picolab/pico-engine/issues/457)
* fixed `ent:map{..}` semantics to match `map{..}` - see [458](https://github.com/Picolab/pico-engine/issues/458)

### BREAKING CHANGES

* Wrangler API changes - see [Picolab/wrangler#139](https://github.com/Picolab/wrangler/issues/139) and [456](https://github.com/Picolab/pico-engine/issues/456)

# 0.50.0 - May 23, 2019

Pico Sovrin Agents are now available!

* New KRL module: `indy:*`
* New UI tab for Agent Picos
* Added `meta:rulesetLogging` to indicate the ruleset `logging` setting. Defaults to `false`
* `time:now(date)` can be given the number of milliseconds since the UNIX epoch.
* Bugfix: `.reduce()` on a single item properly gives all 4 arguments to the reducer function.
* Added `autosend` to `http:*` to send an event when the http response is received.
* Updated leveldb modules.

# 0.49.2 - February 22, 2019

* added additional `math:*` functions - see [437](https://github.com/Picolab/pico-engine/issues/437)
* reregister modules - see [442](https://github.com/Picolab/pico-engine/issues/442)
* allow dangling commas for Arrays and Maps - see [438](https://github.com/Picolab/pico-engine/issues/438)

# 0.49.1 - February 8, 2019

* logging tab now streams from log files - see [435](https://github.com/Picolab/pico-engine/issues/435)
* dot operator syntax for module functions - see [428](https://github.com/Picolab/pico-engine/issues/428)

# 0.49.0 - November 29, 2018

* user defined `.` operators i.e. `a.b(c)` is syntax sugar for `b(a, c)` - see [171](https://github.com/Picolab/pico-engine/issues/171)
* performance optimization for `ent:v := ent:v.append(..)` - see [425](https://github.com/Picolab/pico-engine/issues/425)
* compiler performance hint for `ent:v := ent:v.put(..)` - see [425](https://github.com/Picolab/pico-engine/issues/425)
* `/api/db-dump` is gone! The UI scales better now - see [424](https://github.com/Picolab/pico-engine/issues/424)
* enhance subscriptions tab - see [7a4ccc31](https://github.com/Picolab/pico-engine/commit/7a4ccc31)
* Add redirect directive - see [ebeb516d](https://github.com/Picolab/pico-engine/commit/ebeb516d)

# 0.48.1 - November 9, 2018

* [6ebe6cc7](https://github.com/Picolab/pico-engine/commit/6ebe6cc7) - fixing `system:online` event

# 0.48.0 - November 6, 2018

* system started event - see [419](https://github.com/Picolab/pico-engine/pull/419)
* wrangler system online event - see [420](https://github.com/Picolab/pico-engine/pull/420)
* fix so a well-known channel is created with subscription - see [421](https://github.com/Picolab/pico-engine/pull/421)
* renamed event `pico:intent_to_orphan` to `wrangler:garbage_collection` - see [422](https://github.com/Picolab/pico-engine/pull/422)

# 0.47.0 - September 29, 2018

* added `data = engine:exportPico(pico_id)` - see [414](https://github.com/Picolab/pico-engine/pull/414)
* added `engine:importPico(parent_id, data) setting(newPicoId)` - see [415](https://github.com/Picolab/pico-engine/pull/415)
* added `engine:setPicoStatus(pico_id, isLeaving, movedToHost)` - see [414](https://github.com/Picolab/pico-engine/pull/414)
* added `status = engine:getPicoStatus(pico_id)` - see [414](https://github.com/Picolab/pico-engine/pull/414)

### BREAKING CHANGES

* All pico-engine-core API's now use promises rather than callbacks. Including 3rd party modules and `compileAndLoadRuleset`.

# 0.46.1 - September 1, 2018

* added `math:hmac(algorithm, key, message [, encoding])` - see [413](https://github.com/Picolab/pico-engine/issues/413)
* added `.isEmpty()` - see [310](https://github.com/Picolab/pico-engine/issues/310)
* added `.trimLeading()` `.trimTrailing()` `.trim()` `.startsWith(target)` `.endsWith(target)` `.contains(target)` - see [405](https://github.com/Picolab/pico-engine/issues/405)
* Several fixes for event expressions with duplicate matches - see [406](https://github.com/Picolab/pico-engine/issues/406), [268](https://github.com/Picolab/pico-engine/issues/268), [273](https://github.com/Picolab/pico-engine/issues/273)

# 0.46.0 - August 3, 2018

* [#408](https://github.com/Picolab/pico-engine/pull/408) Install Rulesets Validation
* [#397](https://github.com/Picolab/pico-engine/pull/397) Subscription cleanup

### BREAKING CHANGES

* We now only support node 8+

### Notes

* Compiled rulesets now use async+await to simulate synchronous krl code. [#411](https://github.com/Picolab/pico-engine/pull/411)


# 0.45.6 - June 29, 2018

* DID login
* started io.picolabs.cookies.
* [367](https://github.com/Picolab/pico-engine/issues/367) - Array indices should be numbers not strings
* [390](https://github.com/Picolab/pico-engine/issues/390) - fixing pvars index issues
* [394](https://github.com/Picolab/pico-engine/issues/394) - engine:remove\* should not throw up if the item was already removed
* [396](https://github.com/Picolab/pico-engine/issues/396) - fixing ent var Array/Map index detection
* [399](https://github.com/Picolab/pico-engine/issues/399) - engine:\* functions return null when an id is not found
* [401](https://github.com/Picolab/pico-engine/issues/401) - adding find and replace to krl editor

# 0.45.5 - May 27, 2018

* [fcb3a438](https://github.com/Picolab/pico-engine/commit/fcb3a438) - .replace() support a replacer function - resolves [#377](https://github.com/Picolab/pico-engine/issues/377)
* [de83ff75](https://github.com/Picolab/pico-engine/commit/de83ff75) - special handling for GIF
* [fe83de54](https://github.com/Picolab/pico-engine/commit/fe83de54) - improve Logging tab performance
* [621e6f29](https://github.com/Picolab/pico-engine/commit/621e6f29) - subscriptions Id
* [9bf913c9](https://github.com/Picolab/pico-engine/commit/9bf913c9) - persist wellknown policy
* [46f45711](https://github.com/Picolab/pico-engine/commit/46f45711) - provide headers rather than just cookies
* [c3a0dffd](https://github.com/Picolab/pico-engine/commit/c3a0dffd) - use cookie-parser package
* [80ef8094](https://github.com/Picolab/pico-engine/commit/80ef8094) - initial cookies parsing
* [19777521](https://github.com/Picolab/pico-engine/commit/19777521) - initial policy ruleset
* [d6451ef2](https://github.com/Picolab/pico-engine/commit/d6451ef2) - initial policies tab
* [e1881d1f](https://github.com/Picolab/pico-engine/commit/e1881d1f) - allow pending_subscription events
* [a225c716](https://github.com/Picolab/pico-engine/commit/a225c716) - policy for wellknown channel.

# 0.45.4 - March 29, 2018

* CLI tool for `schedule:list` and `schedule:remove` - [be64ef7e](https://github.com/Picolab/pico-engine/commit/be64ef7e) [62b424fc](https://github.com/Picolab/pico-engine/commit/62b424fc)
* `val.as("RegExp")` will now coerce any val to a string - [ca1c703f](https://github.com/Picolab/pico-engine/commit/ca1c703f)
* Starting UI for policy - [4e243a15](https://github.com/Picolab/pico-engine/commit/4e243a15) [72cc2eec](https://github.com/Picolab/pico-engine/commit/72cc2eec) [0b285bdf](https://github.com/Picolab/pico-engine/commit/0b285bdf)
* UI fixes - [96e4a933](https://github.com/Picolab/pico-engine/commit/96e4a933) [5ac1542d](https://github.com/Picolab/pico-engine/commit/5ac1542d) [44aedb9c](https://github.com/Picolab/pico-engine/commit/44aedb9c)

# 0.45.3 - March 19, 2018

* Fixed `event:send` with empty attributes - [#371](https://github.com/Picolab/pico-engine/issues/371)
* `last` should only stop evaluating the current ruleset - [#366](https://github.com/Picolab/pico-engine/issues/366)
* [86f4c623](https://github.com/Picolab/pico-engine/commit/86f4c623) and [348f0c9b](https://github.com/Picolab/pico-engine/commit/348f0c9b) bug fix for subscriptions
* [3f69e709](https://github.com/Picolab/pico-engine/commit/3f69e709) initial UI work for policies

# 0.45.2 - March 12, 2018

* Guess the `meta:host` rather than defaulting to localhost - [#370](https://github.com/Picolab/pico-engine/issues/370)
* [85f2d35e](https://github.com/Picolab/pico-engine/commit/85f2d35e) display outbound DID
* [bf3efbe0](https://github.com/Picolab/pico-engine/commit/bf3efbe0) a bit more subscriptions UI
* [c4492a81](https://github.com/Picolab/pico-engine/commit/c4492a81) more subscriptions UI
* [9b9d5655](https://github.com/Picolab/pico-engine/commit/9b9d5655) UI to propose new subscription

# 0.45.1 - March 8, 2018

* Fixing string to number coercion described in [#368](https://github.com/Picolab/pico-engine/issues/368). Fixes date compare issue [#369](https://github.com/Picolab/pico-engine/issues/369)
* [b74dabb](https://github.com/Picolab/pico-engine/commit/b74dabb) - more consistent tab UX
* [fbcc843](https://github.com/Picolab/pico-engine/commit/fbcc843) - initial attempt UI to delete subscription
* [32bab20](https://github.com/Picolab/pico-engine/commit/32bab20) - fixing edge case for core.db.getStateMachine
* [e200d6c](https://github.com/Picolab/pico-engine/commit/e200d6c) - first attempt at Subscriptions tab
* [f747228](https://github.com/Picolab/pico-engine/commit/f747228) - first cut of UI work for subscriptions


# 0.45.0 - February 23, 2018

* Automated migration from `io.picolabs.pico` to `io.picolabs.wrangler` - [4c64693](https://github.com/Picolab/pico-engine/commit/4c64693c3dee9d4ccebffd1d89880d418d9c3e1d)
* Several fixes to `select .. setting() where ..` variable scope - [#362](https://github.com/Picolab/pico-engine/pull/362), [#329](https://github.com/Picolab/pico-engine/issues/329), [#358](https://github.com/Picolab/pico-engine/issues/358), [#359](https://github.com/Picolab/pico-engine/issues/359)
* Fixing type coercion behavior to be consistent especially for numbers and comparison operators - [#357](https://github.com/Picolab/pico-engine/issues/357), [#361](https://github.com/Picolab/pico-engine/pull/361)
* KRL editor `ctrl+S` binding - [#356](https://github.com/Picolab/pico-engine/issues/356)
* `schedule:remove(id)` returns true/false instead of throwing an error - [#363](https://github.com/Picolab/pico-engine/issues/363)
* KRL editor syntax highlight fix - [#355](https://github.com/Picolab/pico-engine/issues/355)
* Removing unused syntax - [#291](https://github.com/Picolab/pico-engine/issues/291), [#293](https://github.com/Picolab/pico-engine/issues/293)
* Prevent ruleset dependency cycles - [#260](https://github.com/Picolab/pico-engine/issues/260), [#261](https://github.com/Picolab/pico-engine/issues/261)
* `event:send` now signals the event right away instead of waiting for the rules to complete - [#364](https://github.com/Picolab/pico-engine/pull/364)
* UI fixes - [9647717](https://github.com/Picolab/pico-engine/commit/9647717f9fae11f169820720b2747715d935ae38), [fa506d1](https://github.com/Picolab/pico-engine/commit/fa506d1733cb6c48c21396225e37c6167028f649), [94c1b63](https://github.com/Picolab/pico-engine/commit/94c1b63e001568a5b0701a0664e9595ecf0b0438), [a7ad98d](https://github.com/Picolab/pico-engine/commit/a7ad98d0a22b5278899115dbbddb5722cd8ad982), [97f7d5d](https://github.com/Picolab/pico-engine/commit/97f7d5ded3fbc4fabbe38d5829af9e5f940dd3000)
* Store password as one way hash [5954b41](https://github.com/Picolab/pico-engine/commit/5954b41f05858cfab62b94831dd730c711561293)

# 0.44.1 - January 15, 2018

### Bug Fixes

* spaces in file:// urls - ([see #352](https://github.com/Picolab/pico-engine/issues/352))


# 0.44.0 - January 10, 2018

### New Features

* Making the shell log output more human friendly ([see #313](https://github.com/Picolab/pico-engine/pull/313))
* Storing pico-engine log file. Json encoded for easy parsing, and stored in `$PICO_ENGINE_HOME/pico-engine.log` ([see #313](https://github.com/Picolab/pico-engine/pull/313))
* Channel policies. Right now it defaults to allow-all. ([see #350](https://github.com/Picolab/pico-engine/pull/350))
* allow path rewriting as directed by root pico ([see commit](https://github.com/Picolab/pico-engine/commit/a2255507f6da3b6adb7486f20b34f6d04383ac00))
* Switching to new wrangler and subscriptions. ([see #351](https://github.com/Picolab/pico-engine/pull/351))

### Upgrade notes

Because we changed `io.picolabs.pico` to `io.picolabs.wrangler`.
* Uninstall `io.picolabs.pico` from the Root Pico. (open the root pico -> Rulesets tab -> click `del` on `io.picolabs.pico`).
* For the other picos install wrangler then uninstall the old pico ruleset.


# 0.43.0 - December 11, 2017

### Deprecations

* `event:attrs()` in favor of `event:attrs`
* `keys:<name>()` in favor of `keys:<name>`
* Map key access using `.` operator

### New Features

* signed subscriptions
* encrypted subscriptions
* better type checking on `engine:*` function arguments
* new KRL editor with inline compiler warnings and errors

### Bug Fixes

* `select when` matching falsy event attributes
* More forgiving handling of ruleset initialization errors on startup (i.e. breaking compiler changes)
* [see issues](https://github.com/picolab/pico-engine/issues?utf8=%E2%9C%93&q=is%3Aissue+0.43) for more

# 0.42.0 - November 1, 2017

### BREAKING CHANGES

* we now only support node 6+, recommended you use the LTS version (v8)

### New Features

* persistent variable indexes by using path expressions i.e. `ent:foo{key}`

# 0.41.0 - October 31, 2017

# 0.13.0 - September 13, 2017

### Wrangler rewrite (krl/io.picolabs.pico.krl)

Wrangler provides a lot of the engine module functionality. It aims for easy, programmatically management of registering, installing, uninstalling, and listing rulesets, creation, deletion and listing of channels, as well as creation, deletion and listing of children picos. Wrangler allows you to write code to do everything that a user would us the UI for.

### New Features

* added testing for wrangler (see src/tests.js)
* every pico now has an "admin" channel. To get it use `engine:getAdminECI(pico_id)`
* `engine:newPico(pico_id)` now sets the parent id to `pico_id` creates an admin channel for you.
* added `engine:getParent(pico_id)` and `engine:listChildren(pico_id)`
* added `engine:listInstalledRIDs(pico_id)`
* all `engine:*` functions that have a `pico_id` argument now defaults to `meta:picoId`
* channel ECIs' are now sovrin DIDs.

### Bug Fixes

* sharing `defaction` between rulesets now return the right value
* system rulesets (those in `krl/`) now are loaded by dependency ordering.
* error handling on infinite recursion


# 0.12.5 - June 5, 2017

### Bug Fixes

* `.put()` should create nested maps, even if keys are numeric - see issue [#204](https://github.com/Picolab/pico-engine/issues/204)

# 0.12.4 - June 2, 2017

### Bug Fixes

* fixing race condition with `schedule .. at` - see issue [#203](https://github.com/Picolab/pico-engine/issues/203)

# 0.12.3 - June 2, 2017

### Bug Fixes

* fixing race condition with `schedule .. at` - see issue [#203](https://github.com/Picolab/pico-engine/issues/203)
* better error handling for `/sky/cloud/..` - see issue [#32](https://github.com/Picolab/pico-engine/issues/32)

# 0.12.2 - May 31, 2017

### New Features

* infix operators: `like`, `<=>`, `cmp` - see issue [#183](https://github.com/Picolab/pico-engine/issues/183)


### Bug Fixes

* better startup error handling - see issue [#112](https://github.com/Picolab/pico-engine/issues/112)
* consistent casting of key paths - see issue [#152](https://github.com/Picolab/pico-engine/issues/152)
* better `as("Number")` - see issue [#173](https://github.com/Picolab/pico-engine/issues/173)
* better string concatenation rules - see issues [#185](https://github.com/Picolab/pico-engine/issues/185) and [#155](https://github.com/Picolab/pico-engine/issues/155)
* report error when action used in `pre` block - see issues [#187](https://github.com/Picolab/pico-engine/issues/187)
* using `keys:<key>` in global - see issues [#132](https://github.com/Picolab/pico-engine/issues/132)


# 0.12.1 - May 26, 2017

### New Features

* `random:uuid()` - return a globally unique id (using [cuid](https://www.npmjs.com/package/cuid))
* `random:word()` - return a random english word
* `random:integer(lower = 0, upper = 1)` - return a random integer between `lower` and `upper`
* `random:number(lower = 0, upper = 1)` - return a random number (float) between `lower` and `upper`

* if event.eid == "none" or is not given, it will default to a uuid

* `event:send(event, host = null)` - now when given a `host` string, it will send an async http sky/event request to that engine

* better syntax for `choose` making the action block syntax consistent.
```
ActionBlock ->
      (if <expr> then)? <Actions>

Actions ->
      <action> ;
    | every         { <action 0> ; <action 1> ; ... }
    | sample        { <action 0> ; <action 1> ; ... }
    | choose <expr> { <action 0> ; <action 1> ; ... }
```

### Bug Fixes

* `event:attr(name)` - see issue [#179](https://github.com/Picolab/pico-engine/issues/179)




# 0.12.0 - May 25, 2017

### New Features

* defaction can return values (expose values to `setting(..)`)
```krl
<name> = defaction(<params...>){
     <declaration 0>
     <declaration 1>
     ...

     <action block (i.e. anything you would put in a rule action)>

    returns <expr 0>, <expr 1>, ...
}
```
NOTE: `returns` is optional

For example
```krl
global {
    foo = defaction(){

        send_directive("foobar")

        returns 1, 2, 3
    }
}
rule bar {
    select when ...

    foo() setting(a, b, c)

    fired {
        //a = 1, b = 2, c = 3
    }
}
```

Another example
```krl
global {
    foo = defaction(){
        every {
            http:get(...) setting(resp)
        }
        return resp["content"].decode()["msg"]
    }
}
rule bar {
    select when ...

    foo() setting(message)
}
```

* new action block type: `sample` This will randomly select an action to run.
```krl
rule bar {
    select when ...

    //randomly pick one of these 3 actions to run
    sample {
        send_directive("foo")

        send_directive("bar")

        send_directive("baz")
    }
}
```

* action block syntax. The semi-colons are optional.
```
ActionBlock ->
      <action> ;
    | if <expr> then <action> ;
    | if <expr> then every  { <action 0> ; <action 1> ; ... }
    | if <expr> then sample { <action 0> ; <action 1> ; ... }
    | every  { <action 0> ; <action 1> ; ... }
    | sample { <action 0> ; <action 1> ; ... }
    | choose <expr> { <action 0> ; <action 1> ; ... }
```


### BREAKING CHANGES

* `with` is no longer used for named arguments. Both for **functions** and **actions**.
```krl
//OLD WAY
foo(1, 2) with a = 3 and b = 4

//NEW WAY
foo(1, 2, a = 3, b = 4)
```

* `with` is no longer used on `raise`/`schedule`
```krl
//OLD WAY
raise domain event "type" with foo = 1 and bar = 2

//NEW WAY
raise domain event "type" attributes {"foo": 1, "bar": 2}
```

* `send_directive` no longer uses `with` it's now `send_directive(name, options = {})`
```krl
//OLD WAY
send_directive("name") with foo = x and bar = y

//NEW WAY
send_directive("name", {"foo": x, "bar": y})
```

* No optional semi-colon after `select when ...`
```krl
//OLD WAY
select when foo bar;

//NEW WAY
select when foo bar
```

### Bug Fixes

* syntax ambiguities caused by `with`










# 0.11.0 - May 20, 2017

### New Features

* defaction can do anything a rule action can
```krl
<name> = defaction(<params...>){
     <declaration 0>
     <declaration 1>
     ...
     <action block (i.e. anything you would put in a rule action)>
}
```

For example
```krl
chooser = defaction(val){

    baz = "hello"
    qux = "bye"

    choose val {
        asdf =>
            foo(val)
        fdsa =>
            bar(val, "ok", "done")
    }
}
```

* default parameters for function and defaction (no more `configure using`)

```krl
foo = function(bar = 2, baz = bar + 3){
    bar + baz
}

//-or- when it gets too long
foo = function(
    bar = 2,
    baz = bar + 3,
    qux = 4,
    quux = blah(qux),
){
   ...
}


//defaction parameters work the same way as functions
```

### BREAKING CHANGES

* You can no longer use actions as functions

```krl
//the following are now actions and cannot be used as a function
engine:newPico
engine:removePico
engine:newChannel
engine:removeChannel
engine:registerRuleset
engine:unregisterRuleset
engine:installRuleset
engine:uninstallRuleset
event:send
schedule:remove
```

### Bug Fixes

* re-registering rulesets breaks the schedule order
