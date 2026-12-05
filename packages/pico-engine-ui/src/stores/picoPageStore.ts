import * as React from "react";
import { apiGet, getPicoBox } from "../api";
import { authLogout, UiContext } from "../authApi";
import { PicoBox } from "../types/PicoBox";
import {
  loadOffEnginePosition,
  saveOffEnginePosition,
} from "./offEnginePosition";
import {
  loadMeshChildVisibility,
  saveMeshChildVisibility,
} from "./meshChildVisibility";
import { fetchRelationships, computeRelationshipLines } from "./relationships";

type XY = { x: number; y: number };
type LineXYs = { from: XY; to: XY };
export type NodeDisplayMode = "all" | "some" | "none";
export const DEFAULT_VISIBLE_CHILDREN_LIMIT = 10;
const CHILD_OFFSET_X = 48;
const CHILD_OFFSET_Y = 48;
const CHILD_SPACING_X = 143;
const CHILD_SPACING_Y = 108;
const CHILD_GRID_COLUMNS = 4;

export interface OffEngineNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  hosts?: string[];
}

interface State {
  loading: boolean;
  error: string | null;

  uiContext: UiContext | null;
  picoMoving: PicoMoving | null;
  picoBoxes: { [eci: string]: PicoBox };
  channelLines: LineXYs[];
  relationshipLines: LineXYs[];
  offEngineNode: OffEngineNode | null;
  relationships: Record<string, { ecis: string[]; sub: Record<string, unknown> }>;
  nodeDisplayModes: Record<string, NodeDisplayMode>;
  nodeVisibleChildren: Record<string, string[]>;
}

export interface PicoMoving {
  eci?: string;
  offEngine?: boolean;
  action: "moving" | "resizing";
  relX: number;
  relY: number;
}

function defaultVisibleChildren(children: string[]): string[] {
  if (children.length <= DEFAULT_VISIBLE_CHILDREN_LIMIT) {
    return [...children];
  }
  return children.slice(0, DEFAULT_VISIBLE_CHILDREN_LIMIT);
}

function modeForSelection(total: number, selected: string[]): NodeDisplayMode {
  if (total === 0 || selected.length === total) {
    return "all";
  }
  if (selected.length === 0) {
    return "none";
  }
  return "some";
}

export default (function picoPageStore() {
  let state: State = {
    loading: false,
    error: null,
    uiContext: null,
    picoMoving: null,
    picoBoxes: {},
    relationshipLines: [],
    offEngineNode: null,
    channelLines: [],
    relationships: {},
    nodeDisplayModes: {},
    nodeVisibleChildren: {},
  };

  let offEnginePosition: XY | null = null;
  let rootEciForLayout: string | null = null;

  // way to subscribe and notify react components of state change
  let setters: React.Dispatch<React.SetStateAction<number>>[] = [];
  let clock = 0;
  function notify() {
    clock++;
    setters.forEach((setter) => setter(clock));
  }

  function use(): State {
    const [, setter] = React.useState(clock);

    React.useEffect(() => {
      if (!setters.includes(setter)) {
        setters.push(setter);
      }

      return () => {
        setters = setters.filter((s) => s !== setter);
      };
    }, []);

    return state;
  }

  function ensureDefaultSelection(box: PicoBox) {
    if (state.nodeVisibleChildren[box.eci]) {
      // Keep selection in sync with live children list.
      const allowed = new Set(box.children);
      state.nodeVisibleChildren[box.eci] = state.nodeVisibleChildren[box.eci].filter(
        (childEci) => allowed.has(childEci)
      );
      state.nodeDisplayModes[box.eci] = modeForSelection(
        box.children.length,
        state.nodeVisibleChildren[box.eci]
      );
      return;
    }
    const selected = defaultVisibleChildren(box.children);
    state.nodeVisibleChildren[box.eci] = selected;
    state.nodeDisplayModes[box.eci] = modeForSelection(box.children.length, selected);
  }

  function getNodeDisplayMode(eci: string): NodeDisplayMode {
    const box = state.picoBoxes[eci];
    if (!box || box.children.length === 0) {
      return "all";
    }
    if (state.nodeDisplayModes[eci]) {
      return state.nodeDisplayModes[eci];
    }
    return box.children.length > DEFAULT_VISIBLE_CHILDREN_LIMIT ? "some" : "all";
  }

  function getVisibleChildrenForNode(eci: string): string[] {
    const box = state.picoBoxes[eci];
    if (!box || box.children.length === 0) {
      return [];
    }
    if (state.nodeVisibleChildren[eci]) {
      const selected = new Set(state.nodeVisibleChildren[eci]);
      return box.children.filter((childEci) => selected.has(childEci));
    }
    return defaultVisibleChildren(box.children);
  }

  function getChildVisibility(eci: string): {
    mode: NodeDisplayMode;
    total: number;
    shown: number;
    hidden: number;
  } {
    const box = state.picoBoxes[eci];
    const total = box?.children.length || 0;
    const mode = getNodeDisplayMode(eci);
    const shown = getVisibleChildrenForNode(eci).length;
    return {
      mode,
      total,
      shown,
      hidden: Math.max(0, total - shown),
    };
  }

  async function fetchVisibleSubtree(
    eci: string,
    visited: Set<string> = new Set()
  ): Promise<PicoBox[]> {
    if (visited.has(eci)) {
      return [];
    }
    visited.add(eci);

    const box = await getPicoBox(eci);
    // Selection helpers read state.picoBoxes; stash before choosing children.
    state.picoBoxes[box.eci] = box;
    ensureDefaultSelection(box);

    const selected = getVisibleChildrenForNode(eci);
    const childTrees = await Promise.all(
      selected.map((childEci) => fetchVisibleSubtree(childEci, visited))
    );

    return [box, ...childTrees.flat()];
  }

  async function ensureBoxesLoaded(ecis: string[]): Promise<void> {
    const missing = ecis.filter((eci) => !state.picoBoxes[eci]);
    if (missing.length === 0) {
      return;
    }
    const trees = await Promise.all(
      missing.map((eci) => fetchVisibleSubtree(eci))
    );
    for (const box of trees.flat()) {
      state.picoBoxes[box.eci] = box;
    }
  }

  async function ensureDirectChildrenLoaded(parentEci: string): Promise<void> {
    const parent = state.picoBoxes[parentEci];
    if (!parent) {
      return;
    }
    const missing = parent.children.filter((eci) => !state.picoBoxes[eci]);
    if (missing.length === 0) {
      return;
    }
    const boxes = await Promise.all(missing.map((eci) => getPicoBox(eci)));
    for (const box of boxes) {
      state.picoBoxes[box.eci] = box;
      ensureDefaultSelection(box);
    }
    notify();
  }

  function childGridPosition(parent: PicoBox, index: number): XY {
    const gridCol = index % CHILD_GRID_COLUMNS;
    const gridRow = (index - gridCol) / CHILD_GRID_COLUMNS;
    return {
      x: parent.x + CHILD_OFFSET_X + gridCol * CHILD_SPACING_X,
      y: parent.y + CHILD_OFFSET_Y + gridRow * CHILD_SPACING_Y,
    };
  }

  function reflowChildrenUnderParent(parentEci: string) {
    const parent = state.picoBoxes[parentEci];
    if (!parent) {
      return;
    }
    getVisibleChildrenForNode(parentEci).forEach((childEci, index) => {
      const child = state.picoBoxes[childEci];
      if (!child) {
        return;
      }
      const pos = childGridPosition(parent, index);
      state.picoBoxes = {
        ...state.picoBoxes,
        [childEci]: {
          ...child,
          x: pos.x,
          y: pos.y,
        },
      };
      reflowChildrenUnderParent(childEci);
    });
  }

  function layoutNewChildrenUnderParent(
    parentEci: string,
    newlyAdded: string[],
    alreadyShownCount: number
  ) {
    const parent = state.picoBoxes[parentEci];
    if (!parent || newlyAdded.length === 0) {
      return;
    }
    newlyAdded.forEach((childEci, offset) => {
      const child = state.picoBoxes[childEci];
      if (!child) {
        return;
      }
      const pos = childGridPosition(parent, alreadyShownCount + offset);
      state.picoBoxes = {
        ...state.picoBoxes,
        [childEci]: {
          ...child,
          x: pos.x,
          y: pos.y,
        },
      };
      // First paint for a newly shown child: pack its own default-visible kids.
      reflowChildrenUnderParent(childEci);
    });
  }

  async function setVisibleChildrenForNode(eci: string, children: string[]) {
    const box = state.picoBoxes[eci];
    if (!box) {
      return;
    }
    const allowed = new Set(box.children);
    const previous = new Set(getVisibleChildrenForNode(eci));
    const next = children.filter((childEci) => allowed.has(childEci));
    const newlyAdded = next.filter((childEci) => !previous.has(childEci));
    // Boxes already in memory (e.g. hidden then shown again) keep their
    // arranged positions. Only never-loaded children get a first default slot.
    const alreadyCached = newlyAdded.filter(
      (childEci) => !!state.picoBoxes[childEci]
    );
    const needsFirstLayout = newlyAdded.filter(
      (childEci) => !state.picoBoxes[childEci]
    );
    state.nodeVisibleChildren = {
      ...state.nodeVisibleChildren,
      [eci]: next,
    };
    state.nodeDisplayModes = {
      ...state.nodeDisplayModes,
      [eci]: modeForSelection(box.children.length, next),
    };
    if (rootEciForLayout) {
      saveMeshChildVisibility(rootEciForLayout, state.nodeVisibleChildren);
    }
    // Paint immediately with whatever is already cached, then fetch the rest.
    notify();
    await ensureBoxesLoaded(next);
    layoutNewChildrenUnderParent(
      eci,
      needsFirstLayout,
      previous.size + alreadyCached.length
    );
    computeChannelLines();
    computeRelationshipLinesFromState();
    notify();
  }

  function getVisibleEcis(): Set<string> {
    const visible = new Set<string>();
    const boxes = state.picoBoxes;

    function visit(eci: string) {
      if (visible.has(eci)) {
        return;
      }
      const box = boxes[eci];
      if (!box) {
        return;
      }
      visible.add(eci);
      for (const childEci of getVisibleChildrenForNode(eci)) {
        visit(childEci);
      }
    }

    const roots = Object.values(boxes)
      .filter((box) => !box.parent || !boxes[box.parent])
      .map((box) => box.eci);

    for (const eci of roots) {
      visit(eci);
    }
    if (roots.length === 0) {
      for (const eci of Object.keys(boxes)) {
        visit(eci);
      }
    }
    return visible;
  }

  function getVisiblePicoBoxes(): { [eci: string]: PicoBox } {
    const visible = getVisibleEcis();
    const boxes: { [eci: string]: PicoBox } = {};
    for (const eci of visible) {
      if (state.picoBoxes[eci]) {
        boxes[eci] = state.picoBoxes[eci];
      }
    }
    return boxes;
  }

  function getVisibleChannelLines(): LineXYs[] {
    const boxes = getVisiblePicoBoxes();
    const picoXYs: { [eci: string]: XY } = {};
    for (const box of Object.values(boxes)) {
      picoXYs[box.eci] = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
    }
    const lines: LineXYs[] = [];
    for (const box of Object.values(boxes)) {
      for (const childEci of getVisibleChildrenForNode(box.eci)) {
        const from = picoXYs[box.eci];
        const to = picoXYs[childEci];
        if (from && to) {
          lines.push({ from, to });
        }
      }
    }
    return lines;
  }

  function getVisibleRelationshipView(): {
    lines: LineXYs[];
    offEngineNode: OffEngineNode | null;
  } {
    const result = computeRelationshipLines(
      state.relationships,
      getVisiblePicoBoxes(),
      offEnginePosition
    );
    return {
      lines: result.lines,
      offEngineNode: result.offEngineNode,
    };
  }

  async function fetchAll(opts: { retryLateChildren?: boolean } = {}) {
    const quiet = opts.retryLateChildren === true;
    if (!quiet) {
      state.loading = true;
      state.error = null;
      notify();
    }
    try {
      const context: UiContext = await apiGet("/api/ui-context");
      const rootEci = context.eci || context.session?.uiECI;
      if (!rootEci) {
        throw new Error("Not signed in");
      }
      if (rootEciForLayout !== rootEci) {
        rootEciForLayout = rootEci;
        offEnginePosition = loadOffEnginePosition(rootEci);
        state.nodeVisibleChildren = loadMeshChildVisibility(rootEci);
        state.nodeDisplayModes = {};
        for (const [eci, selected] of Object.entries(state.nodeVisibleChildren)) {
          const total = state.picoBoxes[eci]?.children.length;
          // total unknown until boxes load; mode filled in ensureDefaultSelection
          if (typeof total === "number") {
            state.nodeDisplayModes[eci] = modeForSelection(total, selected);
          }
        }
      }

      const boxes = await fetchVisibleSubtree(rootEci);
      const priorBoxes = state.picoBoxes;
      const nextBoxes: { [eci: string]: PicoBox } = quiet ? { ...priorBoxes } : {};
      const newlyAppeared: string[] = [];
      for (const box of boxes) {
        const prior = priorBoxes[box.eci];
        // Keep current layout on refresh/retry. Only brand-new boxes take
        // server coordinates (and may get a first-time parent-relative slot).
        if (prior) {
          nextBoxes[box.eci] = {
            ...box,
            x: prior.x,
            y: prior.y,
            width: prior.width,
            height: prior.height,
          };
        } else {
          nextBoxes[box.eci] = box;
          newlyAppeared.push(box.eci);
        }
      }
      state.picoBoxes = nextBoxes;

      // Drop stale selection entries for picos that no longer exist in this fetch.
      // Keep expanded selections for quiet retries so we don't collapse the mesh.
      if (!quiet) {
        const keep = new Set(Object.keys(state.picoBoxes));
        state.nodeDisplayModes = Object.fromEntries(
          Object.entries(state.nodeDisplayModes).filter(([eci]) => keep.has(eci))
        );
        state.nodeVisibleChildren = Object.fromEntries(
          Object.entries(state.nodeVisibleChildren).filter(([eci]) => keep.has(eci))
        );
      }

      // Place only boxes that just appeared under an already-known parent.
      const newcomersByParent: Record<string, string[]> = {};
      for (const eci of newlyAppeared) {
        const box = state.picoBoxes[eci];
        const parentEci = box?.parent;
        if (!parentEci || !priorBoxes[parentEci]) {
          continue;
        }
        if (!getVisibleChildrenForNode(parentEci).includes(eci)) {
          continue;
        }
        (newcomersByParent[parentEci] ||= []).push(eci);
      }
      for (const [parentEci, childEcis] of Object.entries(newcomersByParent)) {
        const alreadyShown = getVisibleChildrenForNode(parentEci).filter(
          (childEci) => !!priorBoxes[childEci]
        ).length;
        layoutNewChildrenUnderParent(parentEci, childEcis, alreadyShown);
      }

      if (rootEciForLayout) {
        saveMeshChildVisibility(rootEciForLayout, state.nodeVisibleChildren);
      }

      state.uiContext = context;
      computeChannelLines();
      state.relationships = {
        ...(await fetchRelationships(Object.values(state.picoBoxes))),
      };
      computeRelationshipLinesFromState();
    } catch (err) {
      if (!quiet) {
        state.error = err + "";
      }
    } finally {
      if (!quiet) {
        state.loading = false;
      }
    }
    notify();
  }

  let bootstrapScheduled = false;

  function fetchAllWithBootstrapRetry() {
    // Module-level store survives route changes; only bootstrap once per page
    // load. Re-entry used to re-walk the whole mesh (see App route remount fix).
    if (bootstrapScheduled) {
      return;
    }
    bootstrapScheduled = true;
    fetchAll();
    for (const ms of [500, 1500, 3000]) {
      window.setTimeout(() => {
        fetchAll({ retryLateChildren: true });
      }, ms);
    }
  }

  function computeRelationshipLinesFromState() {
    const result = computeRelationshipLines(
      state.relationships,
      getVisiblePicoBoxes(),
      offEnginePosition
    );
    state.relationshipLines = result.lines;
    state.offEngineNode = result.offEngineNode;
    if (!offEnginePosition && result.defaultOffEnginePosition) {
      offEnginePosition = result.defaultOffEnginePosition;
    }
  }

  async function refreshRelationships() {
    const boxes = Object.values(state.picoBoxes);
    if (boxes.length === 0) {
      return;
    }
    state.relationships = { ...(await fetchRelationships(boxes)) };
    computeRelationshipLinesFromState();
    notify();
  }

  function computeChannelLines() {
    // Keep full-graph channel lines for compatibility, but the page draws the
    // visibility-filtered set from getVisibleChannelLines().
    const boxes = Object.values(state.picoBoxes);
    const picoXYs: { [eci: string]: XY } = {};
    for (const box of boxes) {
      picoXYs[box.eci] = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
    }
    state.channelLines = [];
    for (const box of boxes) {
      const from = picoXYs[box.eci];
      for (const eci of getVisibleChildrenForNode(box.eci)) {
        const to = picoXYs[eci];
        if (from && to) {
          state.channelLines.push({ from, to });
        }
      }
    }
  }

  function updateBox(eci: string, updates: Partial<PicoBox>) {
    if (state.picoBoxes.hasOwnProperty(eci)) {
      state.picoBoxes = {
        ...state.picoBoxes,
        [eci]: {
          ...state.picoBoxes[eci],
          ...updates,
        },
      };
      computeChannelLines();
      computeRelationshipLinesFromState();
      notify();
    }
  }

  function updateOffEnginePosition(x: number, y: number) {
    offEnginePosition = { x, y };
    computeRelationshipLinesFromState();
    notify();
  }

  function persistOffEnginePosition() {
    if (rootEciForLayout && offEnginePosition) {
      saveOffEnginePosition(rootEciForLayout, offEnginePosition);
    }
  }

  function setPicoMoving(p: PicoMoving | null) {
    state.picoMoving = p;
    notify();
  }

  async function logout() {
    await authLogout();
    window.location.reload();
  }

  return {
    use,
    fetchAll,
    fetchAllWithBootstrapRetry,
    refreshRelationships,
    getChildVisibility,
    getVisibleChildrenForNode,
    getVisiblePicoBoxes,
    getVisibleChannelLines,
    getVisibleRelationshipView,
    ensureDirectChildrenLoaded,
    setVisibleChildrenForNode,
    updateBox,
    updateOffEnginePosition,
    persistOffEnginePosition,
    setPicoMoving,
    logout,
  };
})();
