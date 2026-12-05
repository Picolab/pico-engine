import { PicoBox } from "./types/PicoBox";

function apiResponse(resp: Promise<Response>, checkErrors: boolean = true) {
  return resp
    .then(async (resp) => {
      const text = await resp.text();
      if (text === "") {
        return null;
      }
      const json = JSON.parse(text);
      if (json === void 0) {
        return null;
      }
      return json;
    })
    .then((data) => {
      if (checkErrors && data?.error) {
        return Promise.reject(data.error);
      }
      return data;
    });
}

export function apiGet(path: string) {
  return apiResponse(fetch(path, { credentials: "include" }));
}

export function apiPost(path: string, body: any, checkErrors: boolean = true) {
  return apiResponse(
    fetch(path, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
    }),
    checkErrors
  );
}

export function apiSavePicoBox(
  eci: string,
  toUpdate: {
    name?: string;
    backgroundColor?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }
): Promise<PicoBox> {
  return apiPost(
    `/c/${eci}/event/engine_ui/box/query/io.picolabs.pico-engine-ui/box`,
    toUpdate
  );
}

export function getPicoBox(eci: string): Promise<PicoBox> {
  return apiGet(`/c/${eci}/query/io.picolabs.pico-engine-ui/box`);
}

/** @deprecated Prefer bounded getVisibleMeshBoxes / getPicoBox. Full walks paint slowly. */
export async function getAllPicoBoxes(eci: string): Promise<PicoBox[]> {
  let results: PicoBox[] = [];

  const pico = await getPicoBox(eci);
  results.push(pico);

  for (const childEci of pico.children) {
    results = results.concat(await getAllPicoBoxes(childEci));
  }

  return results;
}
