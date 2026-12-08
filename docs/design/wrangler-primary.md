# Wrangler is primary; the developer UI is optional (#575)

Status: design, 2026-12-07. Implemented by three Worklist items, in order: `issue-575-wrangler-setup-event`, `issue-575-child-without-ui`, `issue-575-engine-ui-optional`.

**Goal.** Wrangler is the pico OS. A pico must work with wrangler (and the rulesets wrangler installs: PDS, subscription) and **without** `io.picolabs.pico-engine-ui`. The developer UI is an application of wrangler: it depends on wrangler, never the reverse, and the engine treats it as the developer UI's own concern.

Already done: the name has one owner, wrangler (#549/#567, `8eda36be`); deleting a pico goes through wrangler (#511, `ee659ce8`).

## Live check (2026-12-07, master at `898c2ed5`)

Script: a built engine in a temp home with `autoCreateRootPico`. Root → children A and B, B → grandchild B1. Then the UI was uninstalled from A and B with `wrangler uninstall_ruleset_request`, wrangler events were raised on them, and the engine was restarted on the same home. A control run did the same without the uninstall.

| Step | Pico without the UI | Control (with the UI) |
|---|---|---|
| `uninstall_ruleset_request` for the UI | works; wrangler, PDS, subscription stay | n/a |
| `new_channel_request`, `name()`, `channels()` | work | work |
| `new_child_request` | **fails**: `TypeError … "url" argument must be of type string. Received null` (`bootstrapNewChild` looks up the parent's UI ruleset). No child is created. | works |
| `subscription` to another pico | request delivered (A outbound, B inbound pending) | same |
| `child_deletion_request` (B deletes B1) | works | works |
| Root's Picos page (`box().children`) | still lists A and B (from `ent:child_ui_ecis`; their UI channels survive the uninstall) | lists them |
| Restart on the same home | **the UI comes back** on A and B (`refreshAllUiChannelPolicies`). Its state is gone: A's UI box says name `"Pico"` while wrangler says `"A"`, and layout and color are reset. | UI state intact |

**A separate bug, found by the control run (not #575):** on every restart of a home whose root has a child, the root's `engine started` transaction fails:

```
Not allowed by channel policy: query io.picolabs.pico-engine-ui/needsStartupLayout on channel <child UI eci>
```

`spread_children_on_startup` queries the child's `needsStartupLayout` over the child's UI channel, and neither copy of the UI channel query policy (`src/uiChannelPolicies.ts`, and `uiChannelQueryPolicy` in the UI ruleset) allows it. The error aborts the root's `engine started` event, so the root rules that come after it may not run. It's fixed in its own Worklist item (`ui-startup-layout-query-policy`), not here.

**Also learned:** the engine sends `engine started` only to the **root**, on its UI channel (`src/index.ts`). No ruleset forwards it, so `select when engine started` rules never run on a non-root pico. Nothing below relies on `engine started` below the root.

## What ties wrangler and the engine to the UI today

1. **Wrangler setup on a UI event.** `pico_root_created`, `ensure_discovery_channel_on_setup` and `didcomm_init_routes_on_setup` are selected by `engine_ui setup`. The `discovery` channel is also ensured on `wrangler pico_initialized`, on wrangler's own `ruleset_installed`, and on `engine started`. The root identity and the DIDComm trust-ping routes are set **only** on `engine_ui setup`.
2. **Child creation.** `bootstrapNewChild` installs the parent's UI ruleset in the child, waits (`ctx:eventQuery`) on the child's `engine_ui setup` for its `uiECI`, and sends the child's UI `engine_ui box` (name, color, `parentUiEci`). `src/subtreeWrangler.ts` does the same for imports.
3. **The engine.**
   - `provisionRoot` installs every bundled ruleset directly, UI first. It creates the root's UI channel and raises `engine_ui setup` on it. An optional bootstrap ruleset is installed through `engine_ui install` (on the UI channel), so that `ruleset_installed` fires.
   - `refreshAllUiChannelPolicies` installs the UI ruleset on **every** loaded pico at each start.
   - `engine started` goes to the root's UI channel.
4. **The root's UI channel** carries OAuth account naming (`index.ts` `onAccountClaimed`), mesh sign-in (`server.ts`) and `getUiECI`. These are features of the developer UI and the engine's own sign-in; they stay (see "The engine").

## Decisions

### 1. Wrangler's setup event: `wrangler pico_setup`

- **Name:** `wrangler pico_setup`. It fits `pico_created`, `pico_initialized` and `pico_imported`, and isn't confused with the UI's `engine_ui setup`.
- **The rules that move:** `pico_root_created`, `ensure_discovery_channel_on_setup` and `didcomm_init_routes_on_setup` are selected by `wrangler pico_setup` instead of `engine_ui setup`: their `select when` names the new event. Their guards stay, so each is idempotent: the root-identity guard (no `ent:id`, no `ent:parent_eci`), the discovery null check, and `addRoute`, which overwrites.
- **`engine_ui setup` no longer selects any wrangler rule**, with no transition period. Layering says wrangler can't depend on a UI event.
- **Who raises it:**
  - **Children and imports: wrangler itself.** `initialize_child_after_creation` (on `wrangler pico_created`) ends its `fired` with `raise wrangler event "pico_setup"`. Every child gets `pico_created`, both from `bootstrapNewChild` and from `subtreeWrangler.ts` for imports. So neither the parent nor the engine has to raise anything, and the setup can't be skipped. `ent:parent_eci` is set earlier in the same postlude, so `pico_root_created` stays a no-op on children.
  - **Root: the engine.** `provisionRoot` raises `wrangler pico_setup` on the root's `system,self` channel, not the UI channel. That's a family channel; the implementer confirms `pf.eventWait` on it isn't refused by a policy, and otherwise passes the root as the sender (the `fromPicoId` argument, as `subtreeWrangler.ts` does). `provisionRoot` keeps raising `engine_ui setup` for the UI ruleset, which is the developer UI's own step.
- **Existing picos** need no migration. Every existing pico already ran these rules through `engine_ui setup` when it was created; the identity, the channel and the routes are stored. (An `engine started` path couldn't cover them anyway, since only the root gets that event.)

### 2. Child creation without the UI

Alternatives for who puts the UI on a child:

- (a) Wrangler keeps installing the UI when the parent has it. That's still wrangler knowing about the UI. Rejected.
- (b) The engine installs it from a `new_child_created` hook. That moves the UI's concern into engine TypeScript. Rejected.
- (c) **The parent's UI ruleset installs itself in the child, on `wrangler new_child_created`.** [chosen] The dependency points the right way: the UI follows wrangler, and a parent without the UI simply has no rule to run.

**Wrangler (`bootstrapNewChild`):**

- Call `ctx:newPico` with wrangler's own URL only (`ctx:rid_url`), then send `ctx:event` `wrangler pico_created` with the attributes.
- Drop the UI ruleset lookup, `parentUiEci`, the `uiECI` query and `engine_ui box`.
- Return `{"eci": newEci}`. `new_child_created` still carries `eci`, `name` and the passed-through attributes (including `backgroundColor`), but no `uiEci`.

**UI ruleset (on the parent), `remember_child_ui_eci` reworked**, still selected by `wrangler new_child_created`:

1. Send the child `wrangler install_ruleset_request` with the URL and config of the parent's own installed copy of the UI ruleset, read from `ctx:rulesets`. This is the same lookup `bootstrapNewChild` does today, moved into the UI ruleset. Send it with `ctx:event` on the family ECI.
2. Wait on `ctx:eventQuery(eci=familyEci, domain="engine_ui", name="setup", rid=ctx:rid, queryName="uiECI")`. The child's queue is FIFO, so the setup runs after the install (and after `pico_created` and the PDS and subscription installs it raises).
3. Store `ent:child_ui_ecis{[familyEci]}` and send `engine_ui box` to the child's UI with the layout as today (x, y, width, height, color, `parentUiEci`). The box carries **no name**.

**The child's UI name** comes from wrangler:

- The UI ruleset gets `use module io.picolabs.wrangler`, and its `setup` rule sets `ent:name := wrangler:name()` when `ent:name` is null.
- That's a module call on the same pico, not a same-pico `ctx:query` (postmortem E6). It also fixes the live check's `"Pico"` after a reinstall.
- `follow_wrangler_name` keeps the copy current after that.

**Policy and imports:**

- **A parent without the UI** gets children without the UI, and `new_child_created` selects nothing on it for that purpose.
- **A child of a UI parent always gets the UI.** That's the developer experience today, and the Picos page needs it to draw the tree.
- **Import (`subtreeWrangler.ts`)** follows the same path. It creates the child with wrangler only, sends `pico_created`, waits for PDS and subscription as now, and sends `new_child_created` to the parent without `uiEci`. The parent's UI does the rest.
- **Unchanged:** the remaining UI startup rules (`backfill_child_ui_eci`, `prune_stale_child_ui_ecis`, `forget_child_ui_eci`). `backfill_child_ui_eci` already copes with a child that has no UI: its query returns nothing, and the child is left out of the map.

### 3. The engine

**Root provisioning:**

- Install wrangler (and PDS, subscription) first, then raise `wrangler pico_setup`.
- Then do the developer UI's own step: install the UI ruleset, ensure the UI channel, and raise `engine_ui setup`.
- The root always gets the UI. The engine serves the developer UI, and the root's UI channel is its anchor.

**The bootstrap ruleset** goes through `wrangler install_ruleset_request` on the root's `system,self` channel, not `engine_ui install`. Wrangler still raises `ruleset_installed`, which bootstrap rulesets depend on.

**`refreshAllUiChannelPolicies`:**

- It installs the current UI ruleset, and refreshes the UI channel policy, **only on picos that already have `io.picolabs.pico-engine-ui` installed**.
- A pico whose UI was uninstalled stays without it.
- Rename it (e.g. `refreshInstalledUi`) and say so in its doc comment.

**`engine started`** goes to the root on its `system,self` channel instead of the UI channel. The event belongs to the engine; it may select rules in any ruleset. Keeping it below the root is out of scope.

**What stays on the root's UI channel, and why that's allowed:**

- OAuth account naming, mesh sign-in and `getUiECI`. These are the developer UI and the engine's own sign-in, not the pico OS. The engine serves both, so they can rely on the UI being on the root.
- Nothing in **wrangler** depends on them.
- A root without the UI isn't a supported configuration.

### 4. Ordering and races

Child creation is a cascade across picos. The hang postmortem (E2, E2b) warns against a wait that goes down the tree while something waits back up.

| Step | Kind | Waits on |
|---|---|---|
| Parent wrangler `ctx:newPico` | synchronous create | nothing on another queue |
| Parent wrangler → child `pico_created` | `ctx:event` (queued) | nothing |
| Child `pico_created` → `install_ruleset_request` ×2, `pico_setup`, `pico_initialized` | `raise` (same child txn) | nothing |
| Child → parent `child_initialized` | `event:send` (queued) | nothing |
| Parent UI → child `install_ruleset_request` (UI) | `ctx:event` (queued) | nothing |
| Parent UI → child `engine_ui setup`, read `uiECI` | `ctx:eventQuery` | **the child's queue** (down the tree) |
| Parent UI → child `engine_ui box` | `ctx:event` (queued) | nothing |

**The parent waits only on the child, the child waits on no one, so it can't deadlock.** This is the same down-the-tree wait `bootstrapNewChild` does today, moved from the parent's wrangler rule to the parent's UI rule, inside the same transaction: `new_child_created` is raised from `createChild`'s postlude. Nothing the child runs in these transactions waits on the parent; `child_initialized` is `event:send`.

**Rule for the implementer:** don't add an `eventWait`, `ctx:eventQuery` or `ctx:query` from the child (or a child UI rule) back to the parent anywhere in this cascade.

**Why not events and callbacks?** The callback form would have the child's UI send `engine_ui child_ui_ready` to the parent. The parent would then have to map the child's pico ID back to its family ECI, and there would be a window in which the Picos page shows a child with no box. The bounded wait is what ships today, and moving it keeps the layout tests meaningful. [chosen: keep the wait]

### 5. Migration

- Existing engines flush `io.picolabs.wrangler` and `io.picolabs.pico-engine-ui` (bundled rulesets reload from the engine's `krl/` on restart anyway).
- Existing children keep their UI. Nothing is removed from existing picos. `ent:child_ui_ecis` is unchanged.
- A pico whose UI someone uninstalls now stays without it across restarts. This is the one behavior change an operator can see; it goes in the changelog.

### 6. Tests

**`issue-575-wrangler-setup-event`:**

- On a pico with **only wrangler** (create it with `pf`/`parent.newPico` and wrangler's URL), raise `wrangler pico_created`. It gets a `discovery` channel and the DIDComm trust-ping routes (`identity.getRoutes`), with no `engine_ui setup` anywhere.
- A fresh root has its identity (`ent:id`, `ent:eci`, name `"Pico"`), a `discovery` channel and the routes.
- Stay green: `pdsChannel`, `didcommIngress`, `discovery`, `wranglerNewChildName`, `picoNameSingleSource`, `uiChildLayout`, `deleteCancelsRelationships`, the identity and layer2 suites.

**`issue-575-child-without-ui`:**

- **A UI parent:** the child has the UI, `child_ui_ecis` has it, the layout is as before (`uiChildLayout`), the name agrees in wrangler and the UI (given and generated; `wranglerNewChildName`, `picoNameSingleSource`), and deleting it still works (`deleteCancelsRelationships`).
- **A parent with the UI uninstalled:** `new_child_request` creates a working child (wrangler, PDS, subscription, `discovery`) with no UI. This is the failing row of the live check.
- **Reinstalling the UI on a pico** shows wrangler's name, not `"Pico"`.
- **Import:** `portableSubtreeRuleset` and the portable move tests stay green, and an imported child under a UI parent is laid out.
- `tryItDemos` stays green.

**`issue-575-engine-ui-optional`:**

- New `test/picoWithoutUi.ts` (`test:pico-without-ui`):
  - Uninstall the UI from a child, restart on the same home. The UI is still gone; wrangler, channels and relationships work; the child can create children (without the UI).
  - A fresh home provisions a root with wrangler and the UI, as today.
  - The bootstrap ruleset still gets `ruleset_installed`.
- The full `pico-engine` suite exits 0.

## The split into items

The three follow-on items stand, with these corrections to their drafts:

- **`issue-575-wrangler-setup-event`:**
  - Children get `pico_setup` from wrangler itself, so `subtreeWrangler.ts` and `uiChannelPolicies.ts` aren't touched; they come out of its files.
  - The root's event goes on `system,self`.
- **`issue-575-child-without-ui`:**
  - The UI installs itself with `install_ruleset_request` and a bounded `ctx:eventQuery` on `engine_ui setup`.
  - The UI takes its name from `wrangler:name()` (module use).
  - The box carries no name.
- **`issue-575-engine-ui-optional`:**
  - `provisionRoot` already installs wrangler directly. What changes is the order, the bootstrap ruleset path (`install_ruleset_request` on `system,self`), the refresh (only picos with the UI), and `engine started` on `system,self`.

A fourth item, outside #575: **`ui-startup-layout-query-policy`**, which allows `needsStartupLayout` on the UI channel query policy (both copies) and adds a restart test that the root's `engine started` has no error.
