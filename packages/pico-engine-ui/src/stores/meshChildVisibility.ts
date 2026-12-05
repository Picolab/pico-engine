const STORAGE_PREFIX = "pico-engine-ui:mesh-child-visibility:";

export type MeshChildVisibility = Record<string, string[]>;

export function loadMeshChildVisibility(rootEci: string): MeshChildVisibility {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + rootEci);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: MeshChildVisibility = {};
    for (const [eci, children] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (
        Array.isArray(children) &&
        children.every((child) => typeof child === "string")
      ) {
        out[eci] = children as string[];
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveMeshChildVisibility(
  rootEci: string,
  visibleChildren: MeshChildVisibility
): void {
  try {
    localStorage.setItem(
      STORAGE_PREFIX + rootEci,
      JSON.stringify(visibleChildren)
    );
  } catch {
    // ignore quota / private mode
  }
}
