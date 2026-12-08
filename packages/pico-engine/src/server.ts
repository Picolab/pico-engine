import * as bodyParser from "body-parser";
import * as express from "express";
import { Express, Request, Response } from "express";
import { IncomingMessage, ServerResponse } from "http";
import * as fs from "fs";
import helmet from "helmet";
import * as _ from "lodash";
import * as path from "path";
import {
  bundledKrlDir,
  listEngineKrlSources,
  listTryItDemos,
  resolveEngineKrlFile,
} from "./bundledKrl";
import {
  assembleLogTransactions,
  isRoutineQueryError,
  PicoEngineCore,
  RawLogEntry,
} from "pico-engine-core";
import { PicoFramework } from "pico-framework";
import { AuthCookieNames, AuthError, AuthService, authCookieNames } from "./auth";
import {
  OAuthError,
  OAuthService,
  parseApproveBody,
  parseAuthorizeQuery,
  renderConsentHtml,
  rootHasOAuthMeshRuleset,
} from "./oauth";
import { isClientMetadataUrl } from "./oauth/cimd";
import {
  MCP_CHANNEL_SCOPE,
  authorizationServerMetadata,
  bearerChallengeHeader,
  canonicalBaseUrl,
  protectedResourceMetadata,
  protectedResourceMetadataUrl,
} from "./oauth/discovery";
import { uiECIForRoot } from "./provisionRoot";
import { attachRawBody, attachRequestCookies, channelSchemaForEci } from "pico-engine-core";
import {
  contentTypeForUiPath,
  isXmluiCodeBehindPath,
  isXmluiSpaClientRoute,
  parseComponentXmluiPath,
  queryForComponentFile,
  XMLUI_EMPTY_CODE_BEHIND,
} from "./xmluiRuntime";
import { IdentityService } from "./identity/IdentityService";
import { registerWebvhRoutes } from "./identity/webvhRoutes";
import { registerDidcommIngressRoutes } from "./identity/didcommIngressRoutes";

import { getEngineRuntimeSettings } from "./engineConfig";
import {
  headersForKrl,
  internalTokenAccepted,
  isDirectLoopbackRequest,
} from "./internalAccess";
import {
  picoLogEntries,
  resolveEngineLogFilePath,
  resolvePicoLogsReadPath,
  subscribePicoLogRing,
} from "./logging";
import { stageKrlContent } from "./stageKrl";

const engineVersion = require("../package.json").version;

function mergeGetPost(req: Request) {
  // give preference to post body params. Credential headers never reach KRL.
  return _.assign({}, req.query, req.body, { _headers: headersForKrl(req.headers) });
}

function withRequestCookies<T extends object>(req: Request, target: T): T {
  attachRequestCookies(target, req.headers.cookie);
  return target;
}

/** Buffer captured while parsing, only for a channel that keeps the raw body. */
const RAW_BODY_BUF = Symbol("pico.rawBodyBuf");

function eciFromEventPath(url: string | undefined): string | null {
  if (!url) {
    return null;
  }
  const pathOnly = url.split("?")[0];
  const sky = pathOnly.match(/^\/sky\/event\/([^/]+)\//);
  if (sky) {
    return decodeURIComponent(sky[1]);
  }
  const internal = pathOnly.match(/^\/c\/([^/]+)\/event(?:\/|$)/);
  if (internal) {
    return decodeURIComponent(internal[1]);
  }
  return null;
}

function parseCookies(req: Request): { [name: string]: string } {
  const header = req.headers.cookie;
  const out: { [name: string]: string } = {};
  if (typeof header !== "string") {
    return out;
  }
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) {
      continue;
    }
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) {
      out[name] = decodeURIComponent(value);
    }
  }
  return out;
}

export function server(
  core: PicoEngineCore,
  uiECI: string | null,
  auth?: AuthService,
  oauth?: OAuthService,
  identity?: IdentityService,
  internalToken = ""
): Express {
  const pf = core.picoFramework;
  const app = express();
  // Captured per engine. A later startEngine() in this process must not
  // change an engine that is already listening.
  const localhostBypass = getEngineRuntimeSettings().allowLocalhostChannelBypass;

  function allowInternal(req: Request): boolean {
    const presented = req.headers["x-pico-internal"];
    if (internalTokenAccepted(presented, internalToken)) {
      return true;
    }
    return localhostBypass && isDirectLoopbackRequest(req);
  }
  function cookies(): AuthCookieNames {
    return auth
      ? authCookieNames(auth.rp().origin)
      : authCookieNames("http://localhost:3000");
  }

  app.use(function(req, res, next) {
    // /auth routes need a specific credentialed CORS origin (below), not "*".
    if (req.path.indexOf("/auth") === 0) {
      return next();
    }
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
    next();
  });
  app.use('*',(req,res,next) =>{
    if (req.path.indexOf("/auth") === 0) {
      return next();
    }
    if (req.method == "OPTIONS") {
      res.header("Allow", "POST, GET, OPTIONS");
      res.header("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
      res.status(200);
      res.send();
    }else{
      next();
    }
  });
  // Helmet 7+ CSP defaults include upgrade-insecure-requests, which breaks the
  // UI on plain HTTP (browser upgrades /api/* to https and TLS fails).
  // OAuth consent pages must not use form-action 'self' — after Allow, the
  // browser follows a redirect to the app's redirect_uri (external origin).
  const defaultHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "upgrade-insecure-requests": null,
      },
    },
  });
  app.use(function (req, res, next) {
    if (req.path === "/oauth/authorize" || req.path === "/oauth/approve") {
      return helmet({ contentSecurityPolicy: false })(req, res, next);
    }
    // XMLUI view shells use small inline scripts (__PUBLIC_PATH, startApp).
    if (req.path === "/ui" || req.path.startsWith("/ui/")) {
      return helmet({ contentSecurityPolicy: false })(req, res, next);
    }
    return defaultHelmet(req, res, next);
  });
  app.use(express.static(path.resolve(__dirname, "..", "public")));

  if (identity) {
    registerWebvhRoutes(app, identity);
  }

  function channelKeepsRawBody(eci: string): boolean {
    try {
      return pf.lookupChannel(eci).rawBody === true;
    } catch {
      return false;
    }
  }

  // Hold the raw bytes only when this channel opted in. Other requests drop
  // them with the parser.
  function rememberRawBody(
    req: IncomingMessage,
    _res: ServerResponse,
    buf: Buffer
  ): void {
    const eci = eciFromEventPath(req.url);
    if (!eci || !channelKeepsRawBody(eci)) {
      return;
    }
    Object.defineProperty(req, RAW_BODY_BUF, {
      value: Buffer.from(buf),
      enumerable: false,
      configurable: true,
    });
  }

  function withRawBody<T extends object>(req: Request, eci: string, target: T): T {
    const buf = (req as Request & { [RAW_BODY_BUF]?: Buffer })[RAW_BODY_BUF];
    if (Buffer.isBuffer(buf) && channelKeepsRawBody(eci)) {
      attachRawBody(target, buf.toString("utf8"));
    }
    return target;
  }

  app.use(
    bodyParser.json({
      type: [
        "application/json",
        "application/octet-stream",
        "application/ssi-agent-wire",
        "application/didcomm-encrypted+json",
      ],
      verify: rememberRawBody,
    })
  );
  app.use(
    bodyParser.urlencoded({
      limit: "512mb",
      type: "application/x-www-form-urlencoded",
      extended: false,
      verify: rememberRawBody,
    })
  );

  if (identity) {
    registerDidcommIngressRoutes(app, identity);
  }

  if (auth) {
    registerAuthRoutes(app, auth, cookies);
  }

  function isEciInRootTree(rootPicoId: string, eci: string): boolean {
    try {
      let pico = pf.getPico(eci);
      while (pico) {
        if (pico.id === rootPicoId) {
          return true;
        }
        if (!pico.parent) {
          return false;
        }
        pico = pf.getPico(pico.parent);
      }
    } catch (_e) {
      return false;
    }
    return false;
  }

  function requireAuthSession(
    req: Request,
    res: Response,
    next: express.NextFunction
  ) {
    if (!auth) {
      next();
      return;
    }
    const token = parseCookies(req)[cookies().session] || "";
    auth
      .getSession(token)
      .then((session) => {
        if (!session) {
          res.status(401).json({ error: "Not authenticated" });
          return;
        }
        const eci = req.params.eci;
        if (eci && !isEciInRootTree(session.rootPicoId, eci)) {
          res.status(403).json({ error: "Not authorized for this pico" });
          return;
        }
        (req as any).picoSession = session;
        next();
      })
      .catch(next);
  }

  /**
   * `/c/*` is internal. Accept the startup internal token, a passkey session
   * for this mesh, or (only when the operator opted in) a direct loopback
   * connection. The Host header is not a credential.
   */
  function requireChannelSession(
    req: Request,
    res: Response,
    next: express.NextFunction
  ) {
    if (!auth) {
      next();
      return;
    }
    if (allowInternal(req)) {
      next();
      return;
    }
    requireAuthSession(req, res, next);
  }

  /** Session, internal token, or an opted-in direct loopback connection. */
  function requireSessionOrInternal(
    req: Request,
    res: Response,
    next: express.NextFunction
  ) {
    if (allowInternal(req)) {
      next();
      return;
    }
    requireAuthSession(req, res, next);
  }

  /** External Sky API: Bearer when channel is oauth-webhook or mesh has OAuth ruleset. */
  function requireSkyBearerIfOAuth(
    req: Request,
    res: Response,
    next: express.NextFunction
  ) {
    if (!oauth) {
      next();
      return;
    }
    const eci = req.params.eci;
    if (!eci) {
      next();
      return;
    }
    oauth
      .skyRequiresBearer(eci)
      .then((required) => {
        if (!required) {
          next();
          return;
        }
        const header = req.headers.authorization;
        if (typeof header !== "string" || !header.startsWith("Bearer ")) {
          res.status(401).json({ error: "Bearer token required" });
          return;
        }
        const token = header.slice("Bearer ".length).trim();
        return oauth.validateSkyBearerToken(token, eci).then((valid) => {
          if (!valid) {
            res.status(401).json({ error: "Invalid or expired token" });
            return;
          }
          next();
        });
      })
      .catch(next);
  }

  if (oauth) {
    registerOAuthRoutes(
      app,
      oauth,
      auth,
      requireAuthSession,
      parseCookies,
      cookies
    );
  }

  app.get("/api/ui-sky-context", function (req, res, next) {
    const eci =
      typeof req.query.eci === "string" ? req.query.eci.trim() : "";
    if (!eci) {
      res.status(400).json({ error: "eci query parameter required" });
      return;
    }
    if (!oauth) {
      res.json({ bearerRequired: false });
      return;
    }
    oauth
      .skyRequiresBearer(eci)
      .then((bearerRequired) => {
        res.json({ bearerRequired });
      })
      .catch(next);
  });

  app.get("/api/oauth/mesh-enabled", requireAuthSession, function (_req, res) {
    const roots = pf.rootPicos();
    const meshOAuthEnabled =
      roots.length > 0 &&
      roots.some((root) => rootHasOAuthMeshRuleset(pf, root.id));
    res.json({ meshOAuthEnabled });
  });

  app.get("/api/mesh-context", function (req, res, next) {
    if (!oauth) {
      res.status(503).json({ error: "OAuth not enabled" });
      return;
    }
    const header = req.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) {
      res.status(401).json({ error: "Bearer token required" });
      return;
    }
    const token = header.slice("Bearer ".length).trim();
    oauth
      .resolveMeshBearerToken(token)
      .then((ctx) => {
        if (!ctx) {
          res.status(401).json({ error: "Invalid or expired token" });
          return;
        }
        const rootUiEci = uiECIForRoot(pf, ctx.rootPicoId);
        if (!rootUiEci) {
          res.status(503).json({ error: "Mesh UI channel not found" });
          return;
        }
        let baseUrl = core.base_url;
        if (!baseUrl) {
          baseUrl = `${req.protocol}://${req.get("host") || "localhost"}`;
        }
        baseUrl = baseUrl.replace(/\/$/, "");
        res.json({
          baseUrl,
          rootUiEci,
          oauth: {
            authorize: `${baseUrl}/oauth/authorize`,
            token: `${baseUrl}/oauth/token`,
          },
          scope: ctx.scope,
        });
      })
      .catch(next);
  });

  app.get("/api/krl-sources", function (req, res, next) {
    try {
      let baseUrl = core.base_url;
      if (!baseUrl) {
        baseUrl = `${req.protocol}://${req.get("host") || "localhost"}`;
      }
      res.json({ sources: listEngineKrlSources(baseUrl.replace(/\/$/, "")) });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/try-it", requireSessionOrInternal, function (req, res, next) {
    try {
      let baseUrl = core.base_url;
      if (!baseUrl) {
        baseUrl = `${req.protocol}://${req.get("host") || "localhost"}`;
      }
      const show = getEngineRuntimeSettings().showTryItMenu;
      res.json({ show, demos: show === "off" ? [] : listTryItDemos(baseUrl) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/stage-krl", function (req, res, next) {
    try {
      const content = req.body?.content;
      const filename =
        typeof req.body?.filename === "string" ? req.body.filename : "staged.krl";
      if (typeof content !== "string" || content.length > 2_000_000) {
        res.status(400).json({ error: "content required (max 2MB)" });
        return;
      }
      const url = stageKrlContent(content, filename);
      res.json({ url });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.get(/^\/krl\/(.+\.krl)$/, function (req, res, next) {
    const suffix = req.params[0];
    if (typeof suffix !== "string" || !suffix.endsWith(".krl")) {
      res.status(404).end();
      return;
    }
    const filePath = resolveEngineKrlFile(suffix);
    if (!filePath) {
      res.status(404).end();
      return;
    }
    fs.readFile(filePath, { encoding: "utf8" }, function (err, data) {
      if (err) {
        next(err);
        return;
      }
      res.type("text/plain").send(data);
    });
  });

  // Pre-login bootstrap. Version, hasRoots, allowSelfSignup, and showTryItMenu
  // are public. The ui ECI is added only when the passkey cookie is valid.
  // This route does not use the localhost bypass (1.10 §1 review).
  app.get("/api/ui-context", function (req, res, next) {
    const hasRoots = pf.rootPicos().length > 0;
    const base: any = {
      version: engineVersion,
      hasRoots,
      allowSelfSignup: auth ? auth.allowSelfSignup() : false,
      showTryItMenu: getEngineRuntimeSettings().showTryItMenu,
    };
    if (!auth) {
      base.eci = uiECI;
      res.json(base);
      return;
    }
    const token = parseCookies(req)[cookies().session] || "";
    auth
      .needsAuthMigration()
      .then((needsAuthMigration) => {
        base.needsAuthMigration = needsAuthMigration;
        return auth.whoami(token);
      })
      .then((who) => {
        base.session = who;
        if (who.authenticated && who.uiECI) {
          base.eci = who.uiECI;
        }
        res.json(base);
      })
      .catch(next);
  });

  /**
   * Pushes each finished transaction for this pico. Owner session only,
   * same gate as the rest of the developer UI.
   */
  app.get("/api/picos/:eci/logs/live", requireAuthSession, function (req, res) {
    let picoId: string;
    try {
      picoId = pf.getPico(req.params.eci).id;
    } catch (_e) {
      res.status(404).json({ error: "Unknown pico" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": ok\n\n");
    let closed = false;
    const unsubscribe = subscribePicoLogRing((id, txnId) => {
      if (closed || id !== picoId) return;
      const entries = picoLogEntries(picoId).filter(
        (entry) => entry.txnId === txnId
      );
      const [txn] = assembleLogTransactions(entries as RawLogEntry[]);
      if (!txn) return;
      try {
        res.write(`data: ${JSON.stringify(txn)}\n\n`);
      } catch (_err) {
        closed = true;
        unsubscribe();
      }
    });
    const beat = setInterval(() => {
      if (closed) return;
      res.write(": ping\n\n");
    }, 25000);
    req.on("close", () => {
      closed = true;
      clearInterval(beat);
      unsubscribe();
    });
  });

  /**
   * Dev MCP context: root UI ECI and log paths. Internal token, or an opted-in
   * direct loopback connection. A browser session is not enough; this returns
   * the data directory.
   */
  app.get("/api/dev/local", function (req, res) {
    if (!allowInternal(req)) {
      res.status(403).json({ error: "internal only" });
      return;
    }
    const roots = pf.rootPicos();
    const rootPico = roots[0];
    const rootUiEci = rootPico ? uiECIForRoot(pf, rootPico.id) : null;
    let baseUrl = core.base_url;
    if (!baseUrl) {
      baseUrl = `${req.protocol}://${req.get("host") || "localhost"}`;
    }
    const settings = getEngineRuntimeSettings();
    const primaryLogFile = resolveEngineLogFilePath(settings.home);
    const picoLogsReadPath = resolvePicoLogsReadPath(settings.home);
    const mirrorDisabled = settings.logToStdout && settings.logMirror === false;
    res.json({
      version: engineVersion,
      hasRoots: roots.length > 0,
      rootUiEci,
      baseUrl: baseUrl.replace(/\/$/, ""),
      logging: {
        home: settings.home,
        logToStdout: settings.logToStdout,
        logMirror: settings.logMirror,
        logFileSetting: settings.logFile ?? null,
        primaryLogFile,
        /** File `getPicoLogs` reads (mirrors under stdout-only unless PICO_ENGINE_LOG_MIRROR=0). */
        picoLogsReadPath,
        picoLogsForDeveloperUi: true,
        logMirrorDisabled: mirrorDisabled,
        logRing: true,
        hint:
          "Logging tab reads the in-memory ring (last N transactions per pico, PICO_ENGINE_LOG_RING, default 200). A restart clears it. The log file remains the operator record.",
      },
    });
  });

  app.all("/api/flush", requireAuthSession, function (req, res, next) {
    const attrs = mergeGetPost(req);
    const url = attrs["url"];
    if (typeof url !== "string") {
      next(new TypeError("Expected `url`"));
    } else {
      core.rsRegistry
        .flush(url)
        .then((rs) => {
          res.json({
            url: rs.url,
            rid: rs.rid,
            hash: rs.hash,
            flushed: rs.flushed,
            compiler: rs.compiler,
          });
        })
        .catch(next);
    }
  });

  app.all("/c/:eci/event/:domain/:name", requireChannelSession, function (req, res, next) {
    core
      .event(withRawBody(req, req.params.eci, withRequestCookies(req, {
        eci: req.params.eci,
        domain: req.params.domain,
        name: req.params.name,
        data: { attrs: mergeGetPost(req) },
        time: 0, // TODO remove this typescript requirement
      })))
      .then((eid) => {
        res.json(eid);
      })
      .catch(next);
  });

  app.all("/c/:eci/event-wait/:domain/:name", requireChannelSession, function (req, res, next) {
    core
      .eventWait(withRawBody(req, req.params.eci, withRequestCookies(req, {
        eci: req.params.eci,
        domain: req.params.domain,
        name: req.params.name,
        data: { attrs: mergeGetPost(req) },
        time: 0, // TODO remove this typescript requirement
      })))
      .then((data) => {
        res.json(data);
      })
      .catch(next);
  });

  app.all("/sky/event/:eci/:eid/:domain/:type", requireSkyBearerIfOAuth, function (req, res, next) {
    const attrs = mergeGetPost(req);
    if (req.params.eid !== "none" && !attrs.hasOwnProperty("__eid")) {
      attrs.__eid = req.params.eid;
    }
    core
      .eventWait(withRawBody(req, req.params.eci, withRequestCookies(req, {
        eci: req.params.eci,
        domain: req.params.domain,
        name: req.params["type"],
        data: { attrs },
        time: 0, // TODO remove this typescript requirement
      })))
      .then((data) => {
        const directives: any[] = data.directives || [];
        for (const d of directives) {
          if (d.name === "_cookie" && d.options && d.options.cookie) {
            res.append("Set-Cookie", d.options.cookie);
          }
        }
        // Send either the first _redirect or the JSON, never both (#566).
        const redirect = directives.find(
          (d) => d.name === "_redirect" && d.options && d.options.url
        );
        if (redirect) {
          res.redirect(redirect.options.url);
          return;
        }
        res.json(data);
      })
      .catch(next);
  });

  app.all(
    "/c/:eci/event/:domain/:name/query/:rid/:qname",
    requireChannelSession,
    function (req, res, next) {
      const attrs = mergeGetPost(req);
      core
        .eventQuery(
          withRawBody(req, req.params.eci, withRequestCookies(req, {
            eci: req.params.eci,
            domain: req.params.domain,
            name: req.params.name,
            data: { attrs },
            time: 0, // TODO remove this typescript requirement
          })),
          withRequestCookies(req, {
            eci: req.params.eci,
            rid: req.params.rid,
            name: req.params.qname,
            args: attrs,
          })
        )
        .then((data) => {
          res.json(data);
        })
        .catch(next);
    }
  );

  function handleSkyQuery(req: Request, res: Response, next: express.NextFunction) {
    const funcPart = req.params["function"].split(".");
    core
      .query(withRequestCookies(req, {
        eci: req.params.eci,
        rid: req.params.rid,
        name: funcPart[0],
        args: mergeGetPost(req),
      }))
      .then((data: any) => {
        if (funcPart[1] === "html") {
          res.header("Content-Type", "text/html");
          res.end(data);
        } else if (funcPart[1] === "txt") {
          res.header("Content-Type", "text/plain");
          res.end(data);
        } else {
          res.json(data);
        }
      })
      .catch(next);
  }

  app.all("/c/:eci/query/:rid/:name", requireChannelSession, function (req, res, next) {
    const funcPart = req.params.name.split(".");
    core
      .query(withRequestCookies(req, {
        eci: req.params.eci,
        rid: req.params.rid,
        name: funcPart[0],
        args: mergeGetPost(req),
      }))
      .then((data: any) => {
        if (funcPart[1] === "html") {
          res.header("Content-Type", "text/html");
          res.end(data);
        } else if (funcPart[1] === "txt") {
          res.header("Content-Type", "text/plain");
          res.end(data);
        } else {
          res.json(data);
        }
      })
      .catch(next);
  });

  const XMLUI_FILE_RID = "io.picolabs.xmlui";

  function respondXmluiQueryFailure(
    err: unknown,
    res: Response,
    next: express.NextFunction
  ): boolean {
    if (!isRoutineQueryError(err)) {
      return false;
    }
    const message = err + "";
    if (!res.headersSent) {
      if (/channel policy/i.test(message)) {
        res.status(403).type("text/plain").end(message);
      } else {
        res.status(404).type("text/plain").end("Not found");
      }
    }
    return true;
  }

  async function serveXmluiFile(
    req: Request,
    res: Response,
    next: express.NextFunction,
    eci: string,
    appRid: string,
    filePath: string
  ) {
    const rel = (filePath || "index.html").replace(/^\/+/, "") || "index.html";
    try {
      if (isXmluiCodeBehindPath(rel)) {
        res
          .status(200)
          .setHeader("Content-Type", contentTypeForUiPath(rel))
          .end(XMLUI_EMPTY_CODE_BEHIND);
        return;
      }

      let data: unknown;
      const componentName = appRid ? parseComponentXmluiPath(rel) : null;
      if (componentName) {
        const { pico } = pf.lookupChannel(eci);
        const channelSchema = channelSchemaForEci(
          pico,
          core.rsRegistry,
          (channelEci) => pf.lookupChannel(channelEci),
          eci
        );
        const source = queryForComponentFile(
          channelSchema.queries,
          appRid,
          componentName
        );
        if (!source) {
          res.status(404).type("text/plain").end("Not found");
          return;
        }
        data = await core.query({
          eci,
          rid: source.rid,
          name: source.name,
          args: {},
        });
      } else {
        data = await core.query({
          eci,
          rid: XMLUI_FILE_RID,
          name: "file",
          args: { rid: appRid, path: rel },
        });
      }
      if (data == null && appRid && isXmluiSpaClientRoute(rel)) {
        data = await core.query({
          eci,
          rid: XMLUI_FILE_RID,
          name: "file",
          args: { rid: appRid, path: "index.html" },
        });
      }
      if (data == null) {
        res.status(404).type("text/plain").end("Not found");
        return;
      }
      if (
        typeof data === "object" &&
        data !== null &&
        "error" in (data as Record<string, unknown>)
      ) {
        const message = String((data as Record<string, unknown>).error);
        res.status(404).type("text/plain").end(message);
        return;
      }
      const servedPath =
        rel === "index.html" || !isXmluiSpaClientRoute(rel) ? rel : "index.html";
      const contentType = contentTypeForUiPath(servedPath);
      res.setHeader("Content-Type", contentType);
      if (contentType.startsWith("application/json") && typeof data === "object") {
        res.json(data);
        return;
      }
      res.end(typeof data === "string" ? data : JSON.stringify(data));
    } catch (err) {
      if (respondXmluiQueryFailure(err, res, next)) {
        return;
      }
      next(err);
    }
  }

  app.get("/ui/:eci", function (req, res, next) {
    void serveXmluiFile(req, res, next, req.params.eci, "", "index.html");
  });

  app.get("/ui/:eci/:rid", function (req, res, next) {
    void serveXmluiFile(req, res, next, req.params.eci, req.params.rid, "index.html");
  });

  app.get("/ui/:eci/:rid/*", function (req, res, next) {
    const rest = (req.params as { 0?: string })[0] || "index.html";
    void serveXmluiFile(req, res, next, req.params.eci, req.params.rid, rest);
  });

  app.all("/sky/query/:eci/:rid/:function", requireSkyBearerIfOAuth, handleSkyQuery);
  // Legacy alias; prefer /sky/query/ per Sky Query API docs.
  app.all("/sky/cloud/:eci/:rid/:function", requireSkyBearerIfOAuth, handleSkyQuery);

  // MCP authorization discovery (RFC 8414, RFC 9728). Unauthenticated.
  function discoveryOrigin(req: Request): string {
    return canonicalBaseUrl(core.base_url, req);
  }
  function knownChannel(eci: string): boolean {
    try {
      pf.lookupChannel(eci);
      return true;
    } catch (_e) {
      return false;
    }
  }
  app.get("/.well-known/oauth-authorization-server", function (req, res) {
    res.json(authorizationServerMetadata(discoveryOrigin(req)));
  });
  // Claude inserts the MCP path into this well-known URL. A 404 there makes
  // it skip the root document and report that client registration is missing.
  function pathAuthorizationServer(req: Request, res: Response) {
    if (!knownChannel(req.params.eci)) {
      res.status(404).json({ error: "Unknown channel ECI" });
      return;
    }
    res.json(authorizationServerMetadata(discoveryOrigin(req)));
  }
  app.get("/.well-known/oauth-authorization-server/mcp/mesh/:eci", function (req, res) {
    pathAuthorizationServer(req, res);
  });
  app.get("/.well-known/oauth-authorization-server/mcp/:eci", function (req, res) {
    pathAuthorizationServer(req, res);
  });
  app.get("/.well-known/openid-configuration", function (req, res) {
    res.json(authorizationServerMetadata(discoveryOrigin(req)));
  });
  app.get("/.well-known/openid-configuration/mcp/mesh/:eci", function (req, res) {
    pathAuthorizationServer(req, res);
  });
  app.get("/.well-known/openid-configuration/mcp/:eci", function (req, res) {
    pathAuthorizationServer(req, res);
  });
  app.get(
    "/.well-known/oauth-protected-resource/mcp/mesh/:eci",
    function (req, res) {
      if (!knownChannel(req.params.eci)) {
        res.status(404).json({ error: "Unknown channel ECI" });
        return;
      }
      res.json(protectedResourceMetadata(discoveryOrigin(req), req.params.eci, "mesh"));
    }
  );
  app.get("/.well-known/oauth-protected-resource/mcp/:eci", function (req, res) {
    if (!knownChannel(req.params.eci)) {
      res.status(404).json({ error: "Unknown channel ECI" });
      return;
    }
    res.json(protectedResourceMetadata(discoveryOrigin(req), req.params.eci, "channel"));
  });

  // Mesh MCP (Streamable HTTP, OAuth bearer scoped to :eci)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { registerMeshMcpRoutes } = require("../mcp/meshHttp.js") as {
    registerMeshMcpRoutes: (
      app: Express,
      core: PicoEngineCore,
      oauth: OAuthService | undefined,
      wwwAuthenticate: (
        eci: string,
        error: "invalid_token" | "insufficient_scope" | undefined,
        req: Request,
        surface: "channel" | "mesh",
        scope?: string
      ) => string
    ) => void;
  };
  registerMeshMcpRoutes(app, core, oauth, (eci, error, req, surface, scope) =>
    bearerChallengeHeader(
      protectedResourceMetadataUrl(discoveryOrigin(req), eci, surface),
      scope || MCP_CHANNEL_SCOPE,
      error
    )
  );

  app.use(function (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof OAuthError) {
      res.status(err.statusCode).json({ error: err.oauthError, error_description: err.message });
      return;
    }
    let message = err + "";
    const policyNoise =
      process.env.NODE_ENV === "test" &&
      (isRoutineQueryError(err) ||
        /not allowed by channel policy/i.test(message));
    if (!policyNoise) {
      console.error(err);
    }
    if (err?.krl_compiler?.loc?.start) {
      message +=
        " [at line " +
        err.krl_compiler.loc.start.line +
        " col " +
        err.krl_compiler.loc.start.column;
      if (
        err.krl_compiler.loc.end &&
        err.krl_compiler.loc.end.line !== err.krl_compiler.loc.start.line
      ) {
        message +=
          " to line " +
          err.krl_compiler.loc.end.line +
          " col " +
          err.krl_compiler.loc.end.column;
      }
      message += "]";
    } else if (err?.where?.filename) {
      message += ` [at line ${err.where.line} col ${err.where.col}]`;
    }
    // #520: an unknown ECI is 404 and a channel-policy refusal is 403, but only
    // for the channel the request names. The same errors from inside a rule
    // (a ctx:query to another pico, a channel lookup) stay 200 with an {error}
    // body, like every other error raised while rules run.
    const requestEci = /^\/(?:sky\/(?:event|query|cloud)|c)\/([^/]+)/.exec(
      req.path
    )?.[1];
    if (requestEci && err?.eci === requestEci) {
      if (err.code === "ECI_NOT_FOUND") {
        res.status(404);
      } else if (err.code === "POLICY_DENIED") {
        res.status(403);
      }
    }
    res.json({ error: message });
  });

  return app;
}

function registerAuthRoutes(
  app: Express,
  auth: AuthService,
  cookies: () => AuthCookieNames
) {
  function setSessionCookie(res: Response, token: string, expiry: number) {
    res.cookie(cookies().session, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: auth.isSecure(),
      path: "/",
      expires: new Date(expiry),
    });
  }

  function setCeremonyCookie(res: Response, ceremonyId: string) {
    res.cookie(cookies().ceremony, ceremonyId, {
      httpOnly: true,
      sameSite: "lax",
      secure: auth.isSecure(),
      path: "/",
      maxAge: 5 * 60 * 1000,
    });
  }

  function clearCeremonyCookie(res: Response) {
    res.clearCookie(cookies().ceremony, { path: "/" });
  }

  // WebAuthn requires a specific, credentialed origin — never "*".
  app.use("/auth", function (req, res, next) {
    res.header("Access-Control-Allow-Origin", auth.rp().origin);
    res.header("Access-Control-Allow-Credentials", "true");
    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept"
    );
    res.header(
      "Access-Control-Allow-Methods",
      "POST, GET, DELETE, OPTIONS"
    );
    res.header("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  function requireSession(req: Request, res: Response, next: express.NextFunction) {
    const token = parseCookies(req)[cookies().session] || "";
    auth
      .getSession(token)
      .then((session) => {
        if (!session) {
          res.status(401).json({ error: "Not authenticated" });
          return;
        }
        (req as any).picoSession = session;
        next();
      })
      .catch(next);
  }

  app.post("/auth/register/options", function (req, res, next) {
    auth
      .registerNewAccountOptions({
        displayName: req.body && req.body.displayName,
        invite: req.body && req.body.invite,
      })
      .then(({ options, ceremonyId }) => {
        setCeremonyCookie(res, ceremonyId);
        res.json(options);
      })
      .catch(next);
  });

  app.post("/auth/register/verify", function (req, res, next) {
    const ceremonyId = parseCookies(req)[cookies().ceremony] || "";
    auth
      .registerNewAccountVerify({ ceremonyId, response: req.body })
      .then(({ account, session, uiECI }) => {
        clearCeremonyCookie(res);
        setSessionCookie(res, session.token, session.expiry);
        res.json({
          verified: true,
          accountId: account.accountId,
          rootPicoId: account.rootPicoId,
          uiECI,
        });
      })
      .catch(next);
  });

  app.post("/auth/claim/options", function (req, res, next) {
    auth
      .claimPrimaryRootOptions({ displayName: req.body && req.body.displayName })
      .then(({ options, ceremonyId }) => {
        setCeremonyCookie(res, ceremonyId);
        res.json(options);
      })
      .catch(next);
  });

  app.post("/auth/claim/verify", function (req, res, next) {
    const ceremonyId = parseCookies(req)[cookies().ceremony] || "";
    auth
      .claimPrimaryRootVerify({ ceremonyId, response: req.body })
      .then(({ account, session, uiECI }) => {
        clearCeremonyCookie(res);
        setSessionCookie(res, session.token, session.expiry);
        res.json({
          verified: true,
          accountId: account.accountId,
          rootPicoId: account.rootPicoId,
          uiECI,
        });
      })
      .catch(next);
  });

  app.post("/auth/login/options", function (req, res, next) {
    auth
      .loginOptions()
      .then(({ options, ceremonyId }) => {
        setCeremonyCookie(res, ceremonyId);
        res.json(options);
      })
      .catch(next);
  });

  app.post("/auth/login/verify", function (req, res, next) {
    const ceremonyId = parseCookies(req)[cookies().ceremony] || "";
    auth
      .loginVerify({ ceremonyId, response: req.body })
      .then(({ account, session }) => {
        clearCeremonyCookie(res);
        setSessionCookie(res, session.token, session.expiry);
        res.json({
          verified: true,
          accountId: account.accountId,
          rootPicoId: account.rootPicoId,
        });
      })
      .catch(next);
  });

  app.post("/auth/logout", function (req, res, next) {
    const token = parseCookies(req)[cookies().session] || "";
    auth
      .deleteSession(token)
      .then(() => {
        res.clearCookie(cookies().session, { path: "/" });
        res.json({ ok: true });
      })
      .catch(next);
  });

  app.get("/auth/session", function (req, res, next) {
    const token = parseCookies(req)[cookies().session] || "";
    auth
      .whoami(token)
      .then((who) => res.json(who))
      .catch(next);
  });

  app.post("/auth/credentials/options", requireSession, function (req, res, next) {
    const session = (req as any).picoSession;
    auth
      .addCredentialOptions({ accountId: session.accountId })
      .then(({ options, ceremonyId }) => {
        setCeremonyCookie(res, ceremonyId);
        res.json(options);
      })
      .catch(next);
  });

  app.post("/auth/credentials/verify", requireSession, function (req, res, next) {
    const session = (req as any).picoSession;
    const ceremonyId = parseCookies(req)[cookies().ceremony] || "";
    auth
      .addCredentialVerify({
        ceremonyId,
        accountId: session.accountId,
        response: req.body,
        label: req.body && req.body.label,
      })
      .then(({ credential }) => {
        clearCeremonyCookie(res);
        res.json({ verified: true, credential });
      })
      .catch(next);
  });

  app.delete("/auth/credentials/:id", requireSession, function (req, res, next) {
    const session = (req as any).picoSession;
    auth
      .deleteCredential(session.accountId, req.params.id)
      .then(() => res.json({ ok: true }))
      .catch(next);
  });

  app.get("/auth/invites/:token", function (req, res, next) {
    auth
      .peekInvite(req.params.token)
      .then((peek) => res.json(peek))
      .catch(next);
  });

  app.post("/auth/invites", requireSession, function (req, res, next) {
    const session = (req as any).picoSession;
    auth
      .createInvite({
        createdByAccountId: session.accountId,
        label: req.body && req.body.label,
        bootstrapUrl: req.body && req.body.bootstrapUrl,
      })
      .then((invite) => res.json(invite))
      .catch(next);
  });
}

function registerOAuthRoutes(
  app: Express,
  oauth: OAuthService,
  auth: AuthService | undefined,
  requireAuthSession: (
    req: Request,
    res: Response,
    next: express.NextFunction
  ) => void,
  parseCookiesFn: (req: Request) => { [name: string]: string },
  cookies: () => AuthCookieNames
) {
  function requireOAuthSession(
    req: Request,
    res: Response,
    next: express.NextFunction
  ) {
    if (!auth) {
      res.status(503).json({ error: "Authentication is not configured" });
      return;
    }
    const token = parseCookiesFn(req)[cookies().session] || "";
    auth
      .getSession(token)
      .then((session) => {
        if (!session) {
          res.status(401).json({ error: "Not authenticated" });
          return;
        }
        (req as any).picoSession = session;
        next();
      })
      .catch(next);
  }

  app.post("/oauth/token", function (req, res, next) {
    // Prefer body, but accept query params too (manual/browser testing).
    const body = _.assign({}, req.query, req.body);
    oauth
      .tokenGrant(body)
      .then((token) => res.json(token))
      .catch(next);
  });

  // Browser-friendly alias for manual token exchange during development.
  app.get("/oauth/token", function (req, res, next) {
    oauth
      .tokenGrant(req.query as Record<string, unknown>)
      .then((token) => res.json(token))
      .catch(next);
  });

  app.get("/oauth/authorize", function (req, res, next) {
    let params;
    try {
      params = parseAuthorizeQuery(req.query as Record<string, unknown>);
    } catch (err) {
      next(err);
      return;
    }
    const showConsent = () =>
      oauth
      .getAppForAuthorize(params)
      .then(async (resolved) => {
        if (!auth) {
          res.status(503).send("Authentication is not configured");
          return;
        }
        const token = parseCookiesFn(req)[cookies().session] || "";
        const session = await auth.getSession(token);
        if (!session) {
          const returnPath = req.originalUrl || "/oauth/authorize";
          res.redirect(
            "/?oauth_return=" + encodeURIComponent(returnPath)
          );
          return;
        }
        if (resolved.cimd) {
          if (!oauth.meshOAuthEnabled(session.rootPicoId)) {
            res.status(400).send("Install io.picolabs.oauth on the root pico first");
            return;
          }
          if (params.resource !== undefined) {
            params.resource = oauth.bindAuthorizeResource(
              params.resource,
              session.rootPicoId
            );
          }
        } else if (session.rootPicoId !== resolved.app.rootPicoId) {
          res.status(403).send("Signed in to a different mesh");
          return;
        }
        const account = await auth.getAccount(session.accountId);
        const meshName = (account?.displayName || "").trim() || "this mesh";
        res.type("html").send(
          renderConsentHtml(resolved.app, params, {
            ...resolved.consent,
            meshName,
          })
        );
      })
      .catch(next);

    // A metadata URL is fetched from here. Require a session first so an
    // anonymous request cannot make the engine request an arbitrary URL.
    if (isClientMetadataUrl(params.client_id)) {
      if (!auth) {
        res.status(503).send("Authentication is not configured");
        return;
      }
      const token = parseCookiesFn(req)[cookies().session] || "";
      auth
        .getSession(token)
        .then((session) => {
          if (!session) {
            const returnPath = req.originalUrl || "/oauth/authorize";
            res.redirect("/?oauth_return=" + encodeURIComponent(returnPath));
            return;
          }
          showConsent();
        })
        .catch(next);
      return;
    }
    showConsent();
  });

  app.post("/oauth/approve", function (req, res, next) {
    if (!auth) {
      res.status(503).send("Authentication is not configured");
      return;
    }
    const token = parseCookiesFn(req)[cookies().session] || "";
    auth
      .getSession(token)
      .then((session) => {
        if (!session) {
          res.status(401).send("Not authenticated");
          return;
        }
        const params = parseApproveBody(req.body || {});
        return oauth
          .approveAuthorization(session, params)
          .then((redirectUrl) => {
            // 303 See Other: browser must follow with GET (OAuth code in query string).
            res.redirect(303, redirectUrl);
          });
      })
      .catch((err) => {
        if (err instanceof OAuthError) {
          const redirect_uri = String(req.body?.redirect_uri || "").trim();
          if (redirect_uri) {
            try {
              const url = new URL(redirect_uri);
              url.searchParams.set("error", err.oauthError);
              url.searchParams.set("error_description", err.message);
              const state = req.body?.state;
              if (state !== undefined && state !== "") {
                url.searchParams.set("state", String(state));
              }
              res.redirect(303, url.toString());
              return;
            } catch (_e) {
              // fall through to default error handler
            }
          }
        }
        next(err);
      });
  });

  app.get("/oauth/apps", requireOAuthSession, function (req, res, next) {
    const session = (req as any).picoSession;
    oauth
      .listApps(session.rootPicoId)
      .then((apps) => res.json({ apps }))
      .catch(next);
  });

  app.post("/oauth/apps", requireOAuthSession, function (req, res, next) {
    const session = (req as any).picoSession;
    const body = req.body || {};
    oauth
      .registerApp(session.rootPicoId, {
        name: body.name,
        redirect_uris: body.redirect_uris,
        public_client: body.public_client,
      })
      .then((app) => res.json(app))
      .catch(next);
  });

  app.delete("/oauth/apps/:clientId", requireOAuthSession, function (req, res, next) {
    const session = (req as any).picoSession;
    oauth
      .revokeApp(session.rootPicoId, req.params.clientId)
      .then(() => res.json({ ok: true }))
      .catch(next);
  });

  app.get("/oauth/channels/:eci/status", requireAuthSession, function (req, res, next) {
    oauth
      .channelStatusAsync(req.params.eci)
      .then((status) => res.json(status))
      .catch(next);
  });

  app.post("/oauth/channels/:eci/credentials", requireAuthSession, function (req, res, next) {
    oauth
      .createChannelSecret(req.params.eci)
      .then((creds) => res.json(creds))
      .catch(next);
  });

  app.delete("/oauth/channels/:eci/credentials", requireAuthSession, function (req, res, next) {
    oauth
      .revokeChannelSecret(req.params.eci)
      .then(() => res.json({ ok: true }))
      .catch(next);
  });

  app.delete("/oauth/channels/:eci/tokens", requireAuthSession, function (req, res, next) {
    oauth
      .revokeTokens(req.params.eci)
      .then(() => res.json({ ok: true }))
      .catch(next);
  });
}
