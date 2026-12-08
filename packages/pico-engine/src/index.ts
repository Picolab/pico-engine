import { krl, KrlLogger, makeKrlLogger } from "krl-stdlib";
import * as _ from "lodash";
import * as makeDir from "make-dir";
import * as path from "path";
import type { Server } from "http";
import { PicoEngineCore, RulesetRegistry, warmPdsSecretLog } from "pico-engine-core";
import {
  EventPolicyRule,
  PicoDbKey,
  PicoFramework,
  PolicyCeiling,
  QueryPolicyRule,
} from "pico-framework";
import { AuthService, WebAuthnAdapter, makeWebAuthnAdapter } from "./auth";
import {
  IdentityStore,
  IdentityService,
  initDidoModule,
  createSubtreePortableHooks,
} from "./identity";
import { registerWebvhRoutes } from "./identity/webvhRoutes";
import { OAuthService, initOAuthModule } from "./oauth";
import {
  picoLogEntries,
  makeEngineLogWriter,
  resolveEngineLogFilePath,
  resolvePicoLogsReadPath,
} from "./logging";
import { openClassicLevelWithRecovery } from "./levelDb";
import { provisionRoot, selfECIForPico, uiECIForRoot } from "./provisionRoot";
import { createRulesetRegistryLoaderFs } from "./RulesetRegistryLoaderFs";
import { resolveBundledKrlUrl } from "./bundledKrl";
import { wranglerSubtreeImportServices } from "./subtreeWrangler";
import { writeInternalToken } from "./internalAccess";
import { server } from "./server";
import {
  installEngineRuntimeSettings,
  resolveEngineSettings,
  ShowTryItMenu,
} from "./engineConfig";
const charwise = require("charwise");
const safeJsonCodec = require("level-json-coerce-null");

const version = require("../package.json").version;

/**
 * Configuration options that may be set by the user
 */
export interface PicoEngineConfiguration {
  /**
   * The absolute path to the folder where the engine should store the database and logs.
   *
   * Default: "~/.pico-engine/"
   */
  home?: string;

  /**
   * The port number the http server should listen on.
   *
   * If you want an available port assigned to you, set it to 0
   *
   * Default: 3000
   */
  port?: number;

  /**
   * The base url others should use when addressing your engine.
   *
   * Default: "http://localhost:3000"
   */
  base_url?: string;

  /**
   * Provide any custom krl modules
   */
  modules?: { [domain: string]: krl.Module };

  /**
   * Trust event.time input. Used for testing
   */
  useEventInputTime?: boolean;

  log?: KrlLogger;

  /**
   * WebAuthn relying-party id (a registrable domain). Defaults to the hostname
   * of `base_url` (e.g. "localhost").
   */
  rpID?: string;

  /**
   * Human-friendly relying-party name shown by the OS passkey UI.
   */
  rpName?: string;

  /**
   * Expected WebAuthn origin (scheme://host[:port]). Defaults to the origin of
   * `base_url`.
   */
  origin?: string;

  /**
   * When true, anyone may register additional accounts/roots after bootstrap.
   * When false (default), only bootstrap (zero accounts), legacy claim, or a valid
   * invite may create a new account.
   */
  allowSelfSignup?: boolean;

  /**
   * When true, a direct loopback connection may call `/c/*`, `/api/dev/local`,
   * and `/api/try-it` without a passkey or the internal token. Default false.
   * Proxied requests and a spoofed Host header never qualify.
   */
  allowLocalhostChannelBypass?: boolean;

  /**
   * Where the developer UI shows the Try It! tab: "off", "root_only" (default),
   * or "all". Config file key: show_tryit_menu.
   */
  showTryItMenu?: ShowTryItMenu;

  /**
   * Override the WebAuthn ceremony/verification implementation. Intended for
   * testing with a deterministic authenticator.
   */
  webauthn?: WebAuthnAdapter;

  /**
   * When true, boot auto-creates a single root (historical behavior). Defaults
   * to false — fresh engines start with zero roots until passkey registration.
   * Tests may set this to true.
   */
  autoCreateRootPico?: boolean;

  /** Default max channel policy for root picos (1.8 policy ceiling). */
  defaultRootPolicyCeiling?: PolicyCeiling;

  /** Engine-wide event denies on every channel ECI (1.8). */
  globalEventDeny?: EventPolicyRule[];

  /** Engine-wide query denies on every channel ECI (1.8). */
  globalQueryDeny?: QueryPolicyRule[];
}

export interface PicoEngine {
  version: string;

  home: string;
  port: number;
  base_url: string;

  pf: PicoFramework;
  core: PicoEngineCore;
  /** UI channel for the session root; null when no roots exist yet at boot. */
  uiECI: string | null;
  rsRegistry: RulesetRegistry;
  auth: AuthService;
  oauth: OAuthService;
  identity: IdentityStore;
  identityService: IdentityService;

  /** Stop HTTP and close LevelDB stores (for container SIGTERM). */
  shutdown(): Promise<void>;
}

/** Integration harnesses (e.g. manifold-api Docker tests): boot with one root, no passkey. */
function autoCreateRootFromEnv(): boolean | undefined {
  const v = process.env.PICO_ENGINE_AUTO_CREATE_ROOT;
  if (typeof v !== "string" || v.trim().length === 0) {
    return undefined;
  }
  const s = v.trim().toLowerCase();
  if (s === "1" || s === "true" || s === "yes") {
    return true;
  }
  if (s === "0" || s === "false" || s === "no") {
    return false;
  }
  return undefined;
}

export async function startEngine(
  configuration: PicoEngineConfiguration = {}
): Promise<PicoEngine> {
  const settings = resolveEngineSettings({
    home: configuration.home,
    port: configuration.port,
    base_url: configuration.base_url,
    rpID: configuration.rpID,
    rpName: configuration.rpName,
    origin: configuration.origin,
    allowSelfSignup: configuration.allowSelfSignup,
    allowLocalhostChannelBypass: configuration.allowLocalhostChannelBypass,
    showTryItMenu: configuration.showTryItMenu,
    defaultRootPolicyCeiling: configuration.defaultRootPolicyCeiling,
    globalEventDeny: configuration.globalEventDeny,
    globalQueryDeny: configuration.globalQueryDeny,
  });
  installEngineRuntimeSettings(settings);

  const home = settings.home;
  let port = configuration.port ?? settings.port;
  const baseUrlFromCaller = configuration.base_url;
  /** Filled after listen when using port 0 or when config baseUrl port does not match. */
  let base_url: string | undefined = baseUrlFromCaller;
  if (base_url == null && port > 0) {
    base_url = settings.baseUrl;
  }
  await makeDir(home);

  const logFilePath = resolveEngineLogFilePath(home);
  const log = configuration.log
    ? configuration.log
    : makeKrlLogger(makeEngineLogWriter(logFilePath, home));

  const db = await openClassicLevelWithRecovery<PicoDbKey, any>(
    path.resolve(home, "db"),
    {
      keyEncoding: charwise,
      valueEncoding: safeJsonCodec,
    },
    log
  );
  const rulesetLoaderHandle = await createRulesetRegistryLoaderFs(home, log);

  // The base URL is usually settled before the server listens. Give it to the
  // core now so rulesets loaded at startup see meta:host in their global
  // blocks (#597). With port 0 it's only known after listen, below.
  const baseUrlBeforeListen =
    typeof base_url === "string" &&
    !(
      baseUrlFromCaller == null &&
      (configuration.port === 0 || port !== settings.port)
    )
      ? base_url
      : undefined;

  const core = new PicoEngineCore({
    db,
    rsRegLoader: rulesetLoaderHandle.loader,
    log,
    base_url: baseUrlBeforeListen,
    modules: configuration.modules,
    useEventInputTime: configuration.useEventInputTime,
    autoCreateRootPico:
      configuration.autoCreateRootPico ??
      autoCreateRootFromEnv() ??
      false,
    defaultRootPolicyCeiling:
      configuration.defaultRootPolicyCeiling ??
      settings.defaultRootPolicyCeiling,
    globalEventDeny: configuration.globalEventDeny ?? settings.globalEventDeny,
    globalQueryDeny: configuration.globalQueryDeny ?? settings.globalQueryDeny,
    getPicoLogs(picoId) {
      return Promise.resolve(picoLogEntries(picoId));
    },
  });
  const pf = core.picoFramework;
  core.resolveBundledRulesetUrl = resolveBundledKrlUrl;
  core.subtreeImportServices = wranglerSubtreeImportServices(core.rsRegistry, (picoId, ctx) =>
    onPicoCreated(picoId, ctx)
  );
  const identity = new IdentityStore({ db: pf.db });
  let identityService!: IdentityService;
  const onPicoCreated = async (
    picoId: string,
    ctx: { isRoot: boolean; parentPicoId: string }
  ) => {
    if (core.base_url) {
      await identityService.ensureWebvhDid(picoId, { isRoot: ctx.isRoot });
    }
  };
  identityService = new IdentityService({
    store: identity,
    getBaseUrl: () => core.base_url || base_url || "",
    pf,
    rsRegistry: core.rsRegistry,
    resolveBundledRulesetUrl: resolveBundledKrlUrl,
    reloadImportedSchedules: (picoIds) => core.reloadImportedSchedules(picoIds),
    firePicoImported: async (result) => {
      const importedRoot = pf.getPico(result.newRootPicoId);
      if (!importedRoot) {
        return;
      }
      await importedRoot.event({
        eci: result.newRootEci,
        domain: "wrangler",
        name: "pico_imported",
        data: {
          attrs: {
            oldRootPicoId: result.oldRootPicoId,
            newRootPicoId: result.newRootPicoId,
            eciMap: result.eciMap,
            picoIdMap: result.picoIdMap,
            portableIdentity: true,
          },
        },
        time: Date.now(),
      });
    },
  });
  core.onPicoCreated = onPicoCreated;
  core.subtreePortableHooks = createSubtreePortableHooks(identity, pf);
  core.modules["dido"] = initDidoModule(identityService);

  try {
    await core.start();
  } catch (err) {
    log.error("Engine startup failed", { error: err });
    await rulesetLoaderHandle.close().catch(() => undefined);
    await db.close().catch(() => undefined);
    throw err;
  }
  const rsRegistry = core.rsRegistry;

  // Fresh engines boot with zero roots. Adopt + (re)provision only when roots
  // already exist (test harness with autoCreateRootPico, or a migrated DB).
  let uiECI: string | null = null;
  const existingRoots = pf.rootPicos();
  if (existingRoots.length > 0) {
    const provisioned = await provisionRoot(pf, core, { root: existingRoots[0] });
    uiECI = provisioned.uiECI;
  }

  const auth = new AuthService({
    db: pf.db,
    webauthn: configuration.webauthn || makeWebAuthnAdapter(),
    getBaseUrl: () => core.base_url,
    rpID: configuration.rpID,
    rpName: configuration.rpName,
    origin: configuration.origin,
    allowSelfSignup:
      configuration.allowSelfSignup ?? settings.allowSelfSignup,
    flushBootstrapUrl: async (url) => {
      const flushed = await rsRegistry.flush(url);
      return { rid: flushed.rid };
    },
    provisionRoot: async (opts) => {
      const { root, uiECI } = await provisionRoot(pf, core, opts);
      if (core.base_url) {
        await identityService.ensureWebvhDid(root.id, { isRoot: true });
      }
      return { rootPicoId: root.id, uiECI };
    },
    getUiECI: (rootPicoId: string) => uiECIForRoot(pf, rootPicoId),
    getPrimaryRootPicoId: () => {
      try {
        return pf.rootPico.id;
      } catch {
        return null;
      }
    },
    onAccountClaimed: async (rootPicoId, displayName) => {
      const uiChannel = uiECIForRoot(pf, rootPicoId);
      if (!uiChannel || !displayName.trim()) {
        return;
      }
      await pf.eventWait({
        eci: uiChannel,
        domain: "engine_ui",
        name: "box",
        data: { attrs: { name: displayName.trim() } },
        time: 0,
      });
    },
  });

  const oauth = new OAuthService({
    db: pf.db,
    pf,
    getBaseUrl: () => core.base_url,
  });
  core.modules["oauth"] = initOAuthModule(oauth);

  await warmPdsSecretLog(core);
  const internalToken = writeInternalToken(home);
  const app = server(core, uiECI, auth, oauth, identityService, internalToken);

  if ((!port || !_.isInteger(port) || port < 1) && port !== 0) {
    port = process.env.NODE_ENV === "test" ? 0 : 3000;
  }
  let httpServer: Server | undefined;
  let listening = false;
  try {
    await new Promise<void>((resolve, reject) => {
      httpServer = app.listen(port, () => {
        listening = true;
        if (httpServer) {
          const addr = httpServer.address();
          if (addr && typeof addr !== "string" && _.isInteger(addr.port)) {
            // Get the actual port i.e. if they set port to 0 nodejs will assign you an available port
            port = addr.port;
          }
        }
        resolve(undefined);
      });
      // listen failures are an 'error' event. With no listener, Node throws.
      httpServer.on("error", (err: NodeJS.ErrnoException) => {
        if (!listening) {
          reject(err);
          return;
        }
        log.error("HTTP server error", { error: err });
      });
    });
  } catch (err) {
    const coded = err as NodeJS.ErrnoException;
    if (coded.code === "EADDRINUSE") {
      log.error(`Port ${port} is already in use`);
    } else {
      log.error("HTTP server failed to listen", { error: err, port });
    }
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
    await rulesetLoaderHandle.close().catch(() => undefined);
    await db.close().catch(() => undefined);
    throw err;
  }
  if (typeof base_url !== "string") {
    base_url = `http://localhost:${port}`;
  } else if (
    baseUrlFromCaller == null &&
    (configuration.port === 0 || port !== settings.port)
  ) {
    base_url = `http://localhost:${port}`;
  }
  core.base_url = base_url;

  await identityService.ensureWebvhForAllLoadedPicos();

  log.info(`Listening at ${base_url}`);

  // engine:started belongs to the engine, not the developer UI: send it to the
  // root on its system,self family channel, as the root (#575).
  const startedRoot = pf.rootPicos()[0];
  if (startedRoot) {
    pf.event(
      {
        eci: selfECIForPico(startedRoot),
        domain: "engine",
        name: "started",
        data: { attrs: {} },
        time: 0, // TODO remove this typescript requirement
      },
      startedRoot.id
    ).catch((error) => {
      log.error("Error signaling engine:started event", { error });
    });
  }

  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    log.info("Shutting down pico-engine");
    await new Promise<void>((resolve, reject) => {
      if (!httpServer) {
        resolve(undefined);
        return;
      }
      httpServer.close((err) => (err ? reject(err) : resolve(undefined)));
    });
    await rulesetLoaderHandle.close();
    await db.close();
    log.info("Shutdown complete");
  }

  return {
    version,

    home,
    port,
    base_url,

    pf,
    core,
    uiECI,
    rsRegistry,
    auth,
    oauth,
    identity,
    identityService,
    shutdown,
  };
}
