# Running the Pico Engine

There are four ways to run the pico engine. They all run the same engine and keep picos the same way, so you can start with one and move to another later.

| Way | Use it when | You need |
|-----|-------------|----------|
| [1. Install with npm](#_1-install-with-npm) | You're learning, writing KRL, or running an engine on your own machine | Node.js 20 or later |
| [2. Docker on your machine](#_2-docker-on-your-machine) | You want the engine in a container, several engines side by side, or to try a checkout before you deploy it | Docker and a pico-engine checkout |
| [3. The published image](#_3-the-published-image) | You're deploying a release to a server or to AWS (ECS and Fargate) | Docker, or an AWS account |
| [4. From source](#_4-from-source) | You're changing the engine itself, or need a fix that isn't released yet | Node.js 20 or 22, git |

The rest of the page applies to all four: the [data directory](#the-data-directory), [more than one engine](#more-than-one-engine), [the base URL and HTTPS](#the-base-url-and-https), [stopping and recovering](#stopping-and-recovering), and [connecting the dev MCP](#connecting-the-dev-mcp). The [operator guide](/pico-engine) is the reference for every configuration setting.

## Three things every engine has

- **A data directory**, `PICO_ENGINE_HOME`, `~/.pico-engine` by default. It holds the picos, channels, passkeys, and ruleset cache. It's the engine's state: keep it, and the engine picks up where it left off.
- **A port**, `PORT`, 3000 by default.
- **A base URL**, `PICO_ENGINE_BASE_URL`, `http://localhost:3000` by default. It's the address the engine believes it has. Passkeys, DIDs, and links are built from it, so it has to match the address in the browser.

You can set these with environment variables, as on this page, or in a config file (`~/.config/pico-engine/config.json`, or one named with `pico-engine -c`). When both set the same thing, the file wins. See [Config file vs data directory](/pico-engine#config-file-vs-data-directory).

## 1. Install with npm

```sh
npm install -g pico-engine
pico-engine
```

Open <http://localhost:3000>. The first visit registers a passkey and creates your root pico. The engine runs until you stop it with Control-C; starting it again picks up where it left off.

**Why this way.** It's the shortest path to a running engine, and the one the [Quickstart](/developing/quickstart) and the lessons use. The engine runs on your machine, so it can read rulesets from `file://` URLs in your editor's folders, and **Flush** rereads them. The dev MCP (`pico-engine mcp --stdio`) comes with it.

### Update, check the version, and remove

```sh
npm install -g pico-engine            # install, or update to the latest
npm install -g pico-engine@<version>  # a specific version
npm view pico-engine versions         # versions you can install
pico-engine --version                 # which version is this?
npm ls -g --depth 0 pico-engine       # what npm has installed
npm rm -g pico-engine                 # remove the engine (not your picos)
```

The version also appears at the bottom of the developer UI's root page.

<img src="/developing/_media/31544297-version.png" alt="The developer UI footer: Powered by pico-engine, with the version number" width="50%">

Back up the data directory before you update, and especially before you *downgrade*. An older engine may not read what a newer one wrote.

### If the install fails

The engine stores picos in LevelDB, which is native code. npm downloads a prebuilt copy for most systems. If none matches your operating system and Node.js version, npm compiles it with [node-gyp](https://github.com/nodejs/node-gyp#installation), which needs Python 3 and a C++ compiler (`xcode-select --install` on a Mac, `build-essential` on Ubuntu, "Development Tools" on Amazon Linux). Install those and try again.

Don't run `npm install -g pico-engine` from a folder that contains a folder named `pico-engine`; it can fail in confusing ways.

### Windows

Run the engine in WSL 2 (a Linux environment on Windows). If a browser on Windows can't reach it, the usual cause is the port not being forwarded between Windows and the WSL virtual machine. Also check that the base URL matches the address the browser uses.

## 2. Docker on your machine

A pico-engine checkout has a Docker Compose file that builds an image from that checkout (`Dockerfile.local`: engine, developer UI, and pico-framework) and runs it on port 3001:

```sh
git clone https://github.com/Picolab/pico-engine.git
cd pico-engine
docker compose build
docker compose up -d       # http://localhost:3001
docker compose logs -f     # watch the log
docker compose down        # stop
```

The data directory is `./docker/pico-image` in the checkout (`/var/pico-image` in the container), so picos survive rebuilds.

For two engines that talk to each other, such as the cross-engine relationship and [pico move](/cookbook/moving_picos/) demos, there's a second Compose file. Each engine gets its own config file from `docker/config/` and its own data directory:

```sh
docker compose -f docker-compose.cross-engine.yml build
docker compose -f docker-compose.cross-engine.yml up -d   # http://localhost:3001 and :3002
```

In that file, `baseUrl` uses `host.docker.internal` so the containers can fetch each other's DID logs, while `webauthn.origin` uses `localhost:3001` and `:3002` because that's what the browser opens.

**Why this way.** The engine is isolated from your machine: no global npm install, and nothing outside the data directory changes. You can run several engines at once, each in its own container. And because the image is built from your checkout, it's how you try an unreleased engine, or your own changes, the way it will run when deployed. Rebuild the image after you change engine code (`docker compose build`).

The trade-off: rulesets on your disk aren't visible inside the container unless you mount them, so host them at an `https://` URL, mount a folder and use a `file://` path inside the container, or use the **Browse…** button on the Rulesets tab.

## 3. The published image

Each release is published to Amazon ECR Public at [`public.ecr.aws/f0m0d1a1/pico-engine`](https://gallery.ecr.aws/f0m0d1a1/pico-engine). `latest` is the current release, and version tags such as `1.10.2` name a specific one. The image is built for **Linux ARM64**. It runs natively on Apple silicon Macs and AWS Graviton; on an Intel or AMD machine use [Docker on your machine](#_2-docker-on-your-machine) to build your own.

```sh
docker run -p 3001:3000 \
  -v ~/images/pico-image:/var/pico-image \
  -e PICO_ENGINE_HOME=/var/pico-image \
  -e PICO_ENGINE_BASE_URL=http://localhost:3001 \
  public.ecr.aws/f0m0d1a1/pico-engine:latest
```

The same with Docker Compose:

```yaml
services:
  pico-engine:
    image: public.ecr.aws/f0m0d1a1/pico-engine:latest
    ports:
      - "3001:3000"
    environment:
      PICO_ENGINE_HOME: /var/pico-image
      PICO_ENGINE_BASE_URL: http://localhost:3001
    volumes:
      - pico-engine-data:/var/pico-image

volumes:
  pico-engine-data:
```

Always mount a volume for the data directory. Without one, the picos live inside the container and disappear with it.

**Why this way.** It's a tested release you don't have to build, and the same image runs on a laptop, on a server, and on AWS. Use it for an engine other people will reach.

### On AWS ECS and Fargate

Fargate tasks have no lasting disk of their own, so put the data directory on **Amazon EFS**. Fargate's managed EBS volumes are deleted when the task stops, so every deploy would start with an empty engine.

Task definition:

| Setting | Value |
|---------|-------|
| Image | `public.ecr.aws/f0m0d1a1/pico-engine:<version>` (ARM64, so the task's CPU architecture is `ARM64`) |
| Container port | `3000` |
| EFS mount | `containerPath`: `/var/pico-image` |
| `PICO_ENGINE_HOME` | `/var/pico-image` |
| `PICO_ENGINE_BASE_URL` | The public **HTTPS** address people use, such as `https://picos.example.com`. Required for passkeys and DIDs |
| `PICO_ENGINE_LOG_FILE` | `stdout`, so logs go to CloudWatch |
| `PICO_ENGINE_LOG_MIRROR` | `0`, so the engine doesn't also write `pico-engine.log` on EFS (or `logMirror: false` in a config file) |
| `stopTimeout` | `120` seconds, so the engine can close its database |

Service:

| Setting | Value | Why |
|---------|-------|-----|
| `desiredCount` | `1` | One engine per data directory |
| `minimumHealthyPercent` | `0` | Stop the old task before starting the new one |
| `maximumPercent` | `100` | Never two tasks on the same volume during a deploy |
| `healthCheckGracePeriodSeconds` | `60`–`120` | Give the engine time to start |

Put TLS in front of the task with an ALB, Cloudflare, or another reverse proxy; the engine listens on plain HTTP port 3000.

To deploy a new release, register a new task definition revision that names the new tag. A task definition pinned to an image digest (`@sha256:…`) won't pick up a tag that was pushed again. After the deploy, check the footer of the developer UI for the version.

Checklist:

- [ ] EFS mounted at `/var/pico-image`
- [ ] `PICO_ENGINE_BASE_URL` is the public HTTPS address
- [ ] One task per EFS volume
- [ ] `stopTimeout` of at least 60 seconds, and deploys stop the old task first

## 4. From source

```sh
git clone https://github.com/Picolab/pico-engine.git
cd pico-engine
npm run setup     # not `npm i`: lerna links the packages to each other
npm run build     # parser, stdlib, core, engine, and the developer UI bundle
PICO_ENGINE_HOME=~/.pico-engine-dev npm start
```

`npm start` compiles the engine's TypeScript in watch mode and restarts the engine when the compiled code changes. Changes to the developer UI need `npm run build` at the repo root (or `npm run dev` in `packages/pico-engine-ui` for the Vite dev server). Changes to the parser, compiler, or stdlib need `npm run build` too. Use Node.js 20 or 22; Node 24 breaks the krl-parser tests.

Give a source engine its **own data directory**, as above. Otherwise it uses `~/.pico-engine`, the same one as an engine installed with npm, and the two will compete for it.

**Why this way.** It's the only way to change the engine and see the result at once, and the way to run a fix or feature that's on `master` but not released. To work on the engine's demos while it runs, set `PICO_ENGINE_DEMOS_DIR` to the checkout's `demos/` folder. If you're contributing, see [Contributing](/contributing) and the repo's `CLAUDE.md`.

## The data directory

Everything the engine knows is in `PICO_ENGINE_HOME`:

| Folder or file | What's in it |
|----------------|--------------|
| `db/` | Picos, channels, passkeys, identity |
| `rulesets-db/` | Which URL each ruleset came from (rebuildable) |
| `rulesets/` | Compiled rulesets (rebuildable) |
| `pico-engine.log` | The log, unless you log to standard output (see [Reading the engine's log files](/developing/engine-log-files)) |
| `internal-token` | The token the dev MCP uses to reach this engine |

**Back it up** before you update or downgrade the engine. Stop the engine first, or copy from a stopped container's volume.

**Start over** by stopping the engine and deleting the directory. On your next visit you register a new passkey and get a new root pico:

```sh
rm -r ~/.pico-engine
```

> **There is no undo.** Deleting `db/` deletes your picos. Deleting only `rulesets-db/` and `rulesets/` is harmless: they're rebuilt when rulesets are installed again.

**Keep projects apart** by giving each its own data directory. Each one is a complete engine state you can return to:

```sh
PICO_ENGINE_HOME=~/.game_image pico-engine
PICO_ENGINE_HOME=~/.iot_image pico-engine
```

## More than one engine

Several engines can run on one machine at once. Give each its own port, data directory, and matching base URL:

```sh
PORT=3001 PICO_ENGINE_HOME=~/.pico-engine-a PICO_ENGINE_BASE_URL=http://localhost:3001 pico-engine
PORT=3002 PICO_ENGINE_HOME=~/.pico-engine-b PICO_ENGINE_BASE_URL=http://localhost:3002 pico-engine
```

Or give each a config file with its own `home`, `port`, `baseUrl`, and `webauthn.origin`, and start it with `pico-engine -c engine-a.json`. The package includes examples in `config.instances.example/`.

**Never point two running engines at the same data directory**, in any of the four ways. The database allows one writer; two engines on one directory corrupt it or refuse to start. That includes two containers sharing a volume, and an npm engine and a source engine both using `~/.pico-engine`.

## The base URL and HTTPS

The engine reads its base URL once, at startup, and gives it to KRL as `meta:host`. To reach the engine by a machine name or a domain, set it:

```sh
PICO_ENGINE_BASE_URL=http://my-machine.local:3000 pico-engine
```

**Passkeys are bound to it.** A passkey only works at the address the engine had when you registered. If you open the engine at a different host name, sign-in fails. In a config file, `webauthn.origin` must match the address in the browser too (see `webauthn` in the [operator guide](/pico-engine#config-json-fields)).

**DIDs embed it.** Each pico's `did:webvh` includes the base URL, so set it before creating picos you'll relate to picos on other engines, and keep it stable.

**The engine doesn't do TLS.** For HTTPS, put a reverse proxy (nginx, Caddy, an AWS load balancer, Cloudflare) in front of the engine's port and set the base URL to the public `https://` address. Requests that come through a proxy are never treated as local, so the developer UI behind a proxy needs a passkey sign-in, and an MCP client needs OAuth (see [AI tools over MCP](/developing/mcp-ai-tools)).

## Stopping and recovering

The engine closes its HTTP server and its databases cleanly on Control-C (SIGINT) and on SIGTERM, which is what `docker stop` and ECS send. Give it time: a container stop timeout of a minute or more.

If the engine was killed without that chance, LevelDB can leave a stale `LOCK` file. The engine removes it at startup and repairs the database if it can. If it still won't start:

1. Make sure nothing else is using the data directory (no other engine, task, or container), then start it again.
2. As a last resort, delete `db/` and `rulesets-db/` and start fresh. That deletes your picos; back up the directory first.

The engine also refuses to start if its port is in use (`Port N is already in use`), and exits.

## Connecting the dev MCP

`pico-engine mcp --stdio` connects an AI coding assistant on the same machine to an engine. It finds the engine through that engine's data directory, where it reads `internal-token`. Point it at the right one:

| Way | Set `PICO_ENGINE_HOME` (or `PICO_ENGINE_CONFIG`) for the MCP to |
|-----|----------------------------------------------------------------|
| npm | The same data directory the engine uses (`~/.pico-engine` by default) |
| Docker on your machine | The host side of the volume, such as `./docker/pico-image` in the checkout |
| Published image | The host directory you mounted |
| From source | The data directory you gave the source engine |

To connect a remote client such as Claude to an engine on a server, use OAuth instead: see [AI tools over MCP](/developing/mcp-ai-tools).

## Where the settings are

Every config field and environment variable, the security settings, and the HTTP paths the engine serves are in the [operator guide](/pico-engine). `pico-engine --help` lists the command-line options.
