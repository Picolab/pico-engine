# pico-engine

[![Node version](https://img.shields.io/node/v/pico-engine.svg)](https://nodejs.org/en/download/)

The Node.js runtime for **picos** (persistent compute objects): actors with their own identity, state, and channels that communicate by events and queries. Pico behavior is written in **KRL**, which the engine compiles to JavaScript. Documentation: https://docs.picolabs.io/

## Quick start

```sh
npm install -g pico-engine
pico-engine
```

Open `http://localhost:3000` — a root pico and UI channel are created on first run. Operator settings (port, data dir, policy ceiling) live in **`~/.config/pico-engine/config.json`**; copy [`config.example.json`](https://github.com/Picolab/pico-engine/blob/master/packages/pico-engine/config.example.json). See the [engine guide](https://docs.picolabs.io/#/pico-engine).

**AI coding assistants:** `pico-engine mcp --stdio` runs an MCP server against the same engine (status, picos, channels, events, queries, KRL validation, and the Try It! demos: `list_try_it_demos`, `run_try_it_demo`, `try_it_status`). It also serves the cookbook and Developing with Picos docs as `pico://docs/...` resources. Machine-readable docs: [`llms.txt`](https://docs.picolabs.io/llms.txt) and [`llms-full.txt`](https://docs.picolabs.io/llms-full.txt). Repo conventions for agents: [`CLAUDE.md`](https://github.com/Picolab/pico-engine/blob/master/CLAUDE.md).

## Running the engine

[Running the Pico Engine](https://docs.picolabs.io/#/developing/running) covers every way to run it: with npm, in Docker on your machine, from the published image (including AWS ECS and Fargate), and from source. It also covers updating, more than one engine, HTTPS, and recovering after a crash. New to picos? Start with the [Quickstart](https://docs.picolabs.io/#/developing/quickstart).

Every configuration setting and environment variable is in the [operator guide](https://docs.picolabs.io/#/pico-engine). `pico-engine --help` lists them too.

## Authentication

The developer UI uses **passkeys** (WebAuthn). On first visit you register a passkey, which creates your account and root pico. Sign in again with the same passkey; add more passkeys or invite others from **Settings** (gear icon).

When self-signup is disabled, **Settings → Invite someone** can include an optional **bootstrap ruleset URL** (`file://` or `https://`). The engine validates the URL when the invite is created; when the invitee registers, that ruleset is installed on their new root after the base OS rulesets (e.g. a Manifold bootstrap KRL). The invite **label** pre-fills the invitee's mesh name (editable before registering). WebAuthn `user.name` is set to the mesh name so password managers (e.g. 1Password) show it alongside the site hostname.

- **`/c/*`** — internal/UI API. Requires a passkey session cookie, or the dev MCP's `X-Pico-Internal` token (`$PICO_ENGINE_HOME/internal-token`, rewritten each startup). A direct loopback bypass exists only when `PICO_ENGINE_ALLOW_LOCALHOST_C=1`.
- **`/auth/*`** — registration, login, session management.

## OAuth

OAuth protects external access to the mesh on **`/sky/*`**. The UI and in-engine loops continue to use passkey sessions on **`/c/*`**.

Two grant types can coexist in the same mesh:

| Grant | Use case | Client ID | Scope |
|-------|----------|-----------|-------|
| **Client Credentials** | Inbound webhooks (Stripe, GitHub, …) | Channel **ECI** | Single channel only |
| **Authorization Code + PKCE** | Apps like Home Assistant | `app_…` | Whole mesh (root + descendants) |

An MCP client discovers this server without a pre-registered app. `GET /.well-known/oauth-authorization-server` describes the authorization server. `GET /.well-known/oauth-protected-resource/mcp/{eci}` describes that channel's MCP URL. `/mcp/{eci}` answers a missing bearer token with `401` and `WWW-Authenticate: Bearer resource_metadata="…"`.

A client can use an https URL as its `client_id`. The engine fetches that URL as a Client ID Metadata Document. The document's `client_id` must equal the URL, and its `redirect_uris` must include the request's `redirect_uri`. The approval screen shows the client's name, logo, page, and host, plus the mesh and the scopes requested. These clients are public: S256 PKCE and no client secret. Pre-registered apps still work.

### Mesh lock

Install the optional ruleset **`io.picolabs.oauth`** on the **root pico** to require a Bearer token on most **`/sky/*`** requests for that mesh. Without it, open channels work as before (channel policy only); channels tagged **`oauth-webhook`** always require Bearer.

From the Rulesets tab, install `io.picolabs.oauth` (KRL source: `packages/pico-engine/krl/io.picolabs.oauth.krl`). Removing the ruleset unlocks the mesh again.

Ruleset queries (install `io.picolabs.oauth` on the root): `meshEnabled()`, `meshRequiresOAuth(eci)`, `channelStatus(eci)`, `createChannelSecret(eci)`, … — see `krl/io.picolabs.oauth.krl`.

**Bearer evaluation order** (engine `skyRequiresBearer`):

| Condition | `/sky/*` Bearer required? |
|-----------|---------------------------|
| Channel tags `didcomm` + `ingress` | No (DIDComm ingress) |
| Channel tag `oauth-webhook` | **Yes** (Client Credentials) |
| Channel tag **`mesh-oauth-exempt`** | **No** (opt out of mesh lock) |
| Root has `io.picolabs.oauth` | **Yes** (mesh lock) |
| Otherwise | No |

Use **`mesh-oauth-exempt`** on inbound webhook channels that cannot send `Authorization` (e.g. LoRa/Helium POST to `/sky/event/...`) while mesh OAuth stays enabled for integrators (Home Assistant ACG). Tight **event policy** on those channels still applies. If a channel has both `oauth-webhook` and `mesh-oauth-exempt`, **`oauth-webhook` wins** (Bearer required).

When mesh OAuth is enabled, the **Channels → New Channel** form offers a one-click **`mesh-oauth-exempt`** tag. Existing channels: add the tag under **Edit channel** → Tags.

### Webhook credentials (Client Credentials)

For channels tagged **`oauth-webhook`** at creation time:

1. Open the channel in the **Channels** tab.
2. **Create credentials** — `client_id` is the channel ECI; copy the `client_secret` (shown once).
3. Mint a test token in the UI, or call `POST /oauth/token`:

```http
POST /oauth/token
Content-Type: application/json

{
  "grant_type": "client_credentials",
  "client_id": "<channel-eci>",
  "client_secret": "<secret>"
}
```

The returned **`oat_…`** access token works only on **`/sky/*`** URLs for **that ECI**.

Family, subscription, and system channels are not eligible.

### OAuth apps (Authorization Code)

For integrators that need access across the mesh (e.g. Home Assistant):

1. Install **`io.picolabs.oauth`** on the root pico (mesh lock).
2. **Settings → OAuth apps** — register an app (name, redirect URIs, public vs confidential client). The **client ID** (`app_…`) is not secret; a confidential client’s **secret** is shown once.
3. The app sends the user to authorize; after passkey consent, the app exchanges the code for tokens.

**Authorize** (browser; user must be signed in):

```http
GET /oauth/authorize?client_id=app_…&redirect_uri=…&response_type=code&code_challenge=…&code_challenge_method=S256&scope=mesh
```

Unauthenticated users are redirected to sign in and then returned to authorize (`/?oauth_return=…`).

**Token exchange** (must be **POST**, not a browser GET with query params):

```http
POST /oauth/token
Content-Type: application/json

{
  "grant_type": "authorization_code",
  "code": "oac_…",
  "redirect_uri": "…",
  "client_id": "app_…",
  "code_verifier": "…"
}
```

PKCE is S256 only: `code_challenge` is the base64url SHA-256 of `code_verifier`. Send the same `resource` on the authorize request and the token request (`{base}/sky` for Sky, `{base}/mcp/{eci}` for that channel's MCP URL, or `{base}/mcp/mesh/{eci}` for the whole-mesh endpoint). A token is accepted only at the resource it names. Tokens issued with no `resource` still work on `/sky/*`. `mesh:read` is required for queries and `mesh:act` for events.

**Refresh:**

```http
POST /oauth/token
Content-Type: application/json

{
  "grant_type": "refresh_token",
  "refresh_token": "ort_…",
  "client_id": "app_…"
}
```

Each refresh returns a new access token and a new refresh token. The previous refresh token no longer works. Sending it again revokes the replacement as well. A public client (no secret, including a Client ID Metadata Document) gets an access token that lasts one hour. A confidential app's access token lasts 24 hours. The refresh token lasts 90 days, and a successful refresh starts that clock again. Send the same `resource` the grant was issued with.

**Use the access token** on any channel ECI in the mesh:

```http
GET /sky/query/<eci>/io.picolabs.wrangler/name
Authorization: Bearer oat_…
```

### Token prefixes

| Prefix | Meaning |
|--------|---------|
| `oac_` | Authorization code (single-use, ~10 min) — exchange at `/oauth/token`, not a Bearer token |
| `oat_` | Access token — use on **`/sky/*`** |
| `ort_` | Refresh token — use at `/oauth/token` only |

### OAuth HTTP endpoints

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `POST` | `/oauth/token` | Public | Client credentials, authorization code, refresh token |
| `GET` | `/oauth/token` | Public | Dev-friendly alias (query params); prefer POST |
| `GET` | `/oauth/authorize` | Passkey session | Authorization code + PKCE; consent page |
| `POST` | `/oauth/approve` | Passkey session | Consent form handler |
| `GET/POST/DELETE` | `/oauth/apps` | Passkey session | Register/list/revoke OAuth apps |
| `GET/POST/DELETE` | `/oauth/channels/:eci/*` | Passkey session | Webhook credential management |

### Building the UI

Repo root `npm run build` includes the UI bundle (via `lerna run build`), copied into `packages/pico-engine/public/`. Restart the engine and hard-refresh the browser after a build.

For UI development, run the engine and `npm run dev` in `packages/pico-engine-ui` in separate terminals.

### OAuth tests

```sh
cd packages/pico-engine
npm run test:oauth    # webhook Client Credentials
npm run test:acg      # authorization code + refresh
npm run test:http     # /c/* vs /sky/* surface + mesh lock
npm run test:auth     # passkeys
```

Tests use isolated temp homes and ephemeral ports; they do not require stopping a running engine.

## Layer 2 identity and relationships (1.6)

Every pico has a portable **did:webvh** identity. **DID-based relationships** (Layer 2) use **`layer2: true`** and a **`target_did`** (did:webvh) instead of the legacy **`wellKnown_Tx`** ECI handshake. After intro, remote traffic uses **did:peer** DIDs and SKY over **DIDComm** when picos are on different meshes or engines. Prefer **`wrangler:relationship`** and **`use module io.picolabs.subscription alias relationship`** in new rulesets; legacy *subscription* event names remain supported.

- **Same engine:** intra-mesh queries/events stay local when roots share a mesh.
- **Cross-engine:** set a peer-reachable **`PICO_ENGINE_BASE_URL`** on each engine (for local demos, two processes on `localhost:3001` and `:3002` — see below).
- **Developer UI:** **Relationships** tab (DID-based create, inbound approval, established relationships with `Tx_did` / `Rx_did`). A pico cannot target itself (`target_did` / `wellKnown_Tx` checks).
- **Legacy ECI relationships** are unchanged.

**Deprecated:** `io.picolabs.did-o` and `dido:prepareQuery` — use **`wrangler:picoQuery`** and **`event:send({ did: … })`**.

Full guide: [Layer 2 relationships](https://docs.picolabs.io/#/guides/layer2-subscriptions) · Release notes: [1.6](https://docs.picolabs.io/#/release/1.6) · [CHANGELOG.md](https://github.com/Picolab/pico-engine/blob/master/CHANGELOG.md) (1.6.4 mesh-oauth-exempt + KRL directory UI; 1.6.3 fixes)

**Dependency:** `pico-framework` is `packages/pico-framework` in this repo and is versioned with the engine. `krl-stdlib`, `pico-engine-core`, and `pico-engine` depend on it.

### Layer 2 tests

```sh
cd packages/pico-engine
npm run test:epic9          # release regression matrix
npm run test:cross-engine   # two engines, intro + query + event
npm run test:layer2-wrangler
npm run test:layer2-policy
```

### Cross-engine demo (two processes on one machine)

Use separate data directories and ports so each engine is an independent mesh. `PICO_ENGINE_BASE_URL` defaults to `http://localhost:$PORT`, which works for passkeys and for peer DID fetch (same as `npm run test:cross-engine`).

```sh
# terminal 1
PICO_ENGINE_HOME=/tmp/pico-engine-a PORT=3001 npm start

# terminal 2 (from repo root)
PICO_ENGINE_HOME=/tmp/pico-engine-b PORT=3002 npm start
```

Open http://localhost:3001 and http://localhost:3002 — register on both, then form a Layer 2 relationship A→B. See [Layer 2 relationships](https://docs.picolabs.io/#/guides/layer2-subscriptions). Test/demo homes live under **`/tmp`** (not `~/.pico-engine`).

## Contributing

See the repository [root readme](https://github.com/Picolab/pico-engine#readme)

## Changelog

To view details about versions: [CHANGELOG.md](https://github.com/Picolab/pico-engine/blob/master/CHANGELOG.md)

## License

MIT
