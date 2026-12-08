import * as path from "path";
import { PicoEngineCore } from "pico-engine-core";
import { ChannelConfig, Pico, PicoFramework } from "pico-framework";
import {
  UI_CHANNEL_EVENT_POLICY,
  UI_CHANNEL_QUERY_POLICY,
  UI_CHANNEL_TAGS,
} from "./uiChannelPolicies";
import { toFileUrl } from "./utils/toFileUrl";
import { BUNDLED_KRL_FILES } from "./bundledKrl";

const UI_RID = "io.picolabs.pico-engine-ui";
const UI_KRL_FILE = `${UI_RID}.krl`;

/**
 * The pico OS (wrangler + friends), installed on every root pico before the
 * developer UI, which is the UI's own step (#575, docs/design/wrangler-primary.md §3).
 */
const OS_KRL_FILES = BUNDLED_KRL_FILES.filter((f) => f !== UI_KRL_FILE);

function uiChannelKey(tags: string[]): string {
  return tags.slice(0).sort().join(",");
}

const UI_CHANNEL_CONFIG: ChannelConfig = {
  tags: [...UI_CHANNEL_TAGS],
  eventPolicy: UI_CHANNEL_EVENT_POLICY,
  queryPolicy: UI_CHANNEL_QUERY_POLICY,
};

/**
 * Find the ["engine","ui"] channel on a pico, if it exists.
 */
export function uiECIForRoot(
  pf: PicoFramework,
  rootPicoId: string
): string | null {
  const pico = pf.rootPicos().find((p) => p.id === rootPicoId);
  if (!pico) {
    return null;
  }
  return uiECIForPico(pico);
}

export function uiECIForPico(pico: Pico): string | null {
  const chann = pico
    .toReadOnly()
    .channels.find((c) => uiChannelKey([...UI_CHANNEL_TAGS]) === uiChannelKey(c.tags));
  return chann ? chann.id : null;
}

/** The pico's system,self family channel (its id is the pico's id). */
export function selfECIForPico(pico: Pico): string {
  const self = pico
    .toReadOnly()
    .channels.find((c) => uiChannelKey(c.tags) === "self,system");
  return self ? self.id : pico.id;
}

async function forEachLoadedPico(
  pf: PicoFramework,
  fn: (pico: Pico) => Promise<void>
): Promise<void> {
  for (const pico of pf.loadedPicos()) {
    await fn(pico);
  }
}

/**
 * Reinstall the current io.picolabs.pico-engine-ui ruleset, and refresh the
 * ["engine","ui"] channel policy directly (no event policy gate), on every pico
 * that already has the developer UI. A pico without it stays without it: the UI
 * is optional (#575). (Was refreshAllUiChannelPolicies, which installed it on
 * every pico.)
 */
export async function refreshInstalledUi(
  pf: PicoFramework,
  core: PicoEngineCore
): Promise<void> {
  const uiUrl = toFileUrl(path.resolve(__dirname, "..", "krl", UI_KRL_FILE));
  const { ruleset: uiRuleset } = await core.rsRegistry.flush(uiUrl);

  await forEachLoadedPico(pf, async (pico) => {
    if (!(UI_RID in pico.rulesets)) {
      return;
    }
    await pico.install(uiRuleset, { url: uiUrl, config: {} });
    const uiEci = uiECIForPico(pico);
    if (uiEci) {
      await pico.putChannel(uiEci, UI_CHANNEL_CONFIG);
    }
  });
}

/**
 * Provision a root pico: install the pico OS (wrangler, subscription, PDS) and
 * raise `wrangler pico_setup`; then the developer UI's own step (install the UI,
 * ensure the ["engine","ui"] channel, fire `engine_ui setup`). Returns the root
 * and its UI ECI. The root always gets the UI: the engine serves the developer
 * UI from it (docs/design/wrangler-primary.md §3).
 *
 * Pass an existing `root` to (re)provision it — this is how the engine migrates
 * a pre-existing single-root install. Omit it to mint a brand new root, which is
 * what the passkey new-account registration flow does.
 */
export async function provisionRoot(
  pf: PicoFramework,
  core: PicoEngineCore,
  opts: { root?: Pico; name?: string; bootstrapUrl?: string } = {}
): Promise<{ root: Pico; uiECI: string }> {
  const root = opts.root || (await pf.createRootPico());

  for (const file of OS_KRL_FILES) {
    const url = toFileUrl(path.resolve(__dirname, "..", "krl", file));
    const { ruleset } = await core.rsRegistry.flush(url);
    await root.install(ruleset, { url, config: {} });
  }

  // Wrangler's own setup (root identity, discovery channel, DIDComm routes).
  // Children get it from wrangler itself (pico_created); the root gets it here,
  // on its system,self family channel, which only the root itself may use.
  // See docs/design/wrangler-primary.md.
  await pf.eventWait(
    {
      eci: selfECIForPico(root),
      domain: "wrangler",
      name: "pico_setup",
      data: { attrs: {} },
      time: 0,
    },
    root.id
  );

  // The developer UI's own step.
  const uiUrl = toFileUrl(path.resolve(__dirname, "..", "krl", UI_KRL_FILE));
  const { ruleset: uiRuleset } = await core.rsRegistry.flush(uiUrl);
  await root.install(uiRuleset, { url: uiUrl, config: {} });

  let uiChannel = root
    .toReadOnly()
    .channels.find((c) => uiChannelKey([...UI_CHANNEL_TAGS]) === uiChannelKey(c.tags));
  if (!uiChannel) {
    uiChannel = (
      await root.newChannel({
        tags: [...UI_CHANNEL_TAGS],
        eventPolicy: {
          allow: [{ domain: "engine_ui", name: "setup" }],
          deny: [],
        },
      })
    ).toReadOnly();
  }

  await refreshInstalledUi(pf, core);

  const bootstrapUrl = (opts.bootstrapUrl || "").trim();
  if (bootstrapUrl) {
    // Through wrangler, not the UI: install_ruleset_request → ruleset_installed
    // (bootstrap rulesets depend on this), sent as the root on its family channel.
    await pf.eventWait(
      {
        eci: selfECIForPico(root),
        domain: "wrangler",
        name: "install_ruleset_request",
        data: { attrs: { url: bootstrapUrl, config: {} } },
        time: 0,
      },
      root.id
    );
  }

  const name = (opts.name || "").trim();
  if (name) {
    await pf.eventWait({
      eci: uiChannel.id,
      domain: "engine_ui",
      name: "box",
      data: { attrs: { name } },
      time: 0,
    });
  }

  await pf.eventWait({
    eci: uiChannel.id,
    domain: "engine_ui",
    name: "setup",
    data: { attrs: {} },
    time: 0,
  });

  return { root, uiECI: uiChannel.id };
}
