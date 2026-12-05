import * as React from "react";
import { matchPath, useLocation } from "react-router-dom";
import { apiSavePicoBox } from "../api";
import OffEngineNode from "./OffEngineNode";
import picoPageStore from "../stores/picoPageStore";
import Pico from "./Pico";
import SettingsModal from "./SettingsModal";

interface Props {}

function picoRouteParams(pathname: string): {
  eci?: string;
  tab?: string;
} {
  const matched =
    matchPath("/pico/:eci/:tab", pathname) ||
    matchPath("/pico/:eci", pathname);
  return matched?.params ?? {};
}

const PicosPage: React.FC<Props> = () => {
  const { pathname } = useLocation();
  const params = picoRouteParams(pathname);

  const openEci = params.eci;
  const openTab = params.tab;

  const picoPage = picoPageStore.use();
  const [settingsOpen, setSettingsOpen] = React.useState(false);

  // Browser tab shows the root pico's name, so tabs on different meshes differ.
  const rootEci =
    picoPage.uiContext?.eci || picoPage.uiContext?.session?.uiECI;
  const rootName = rootEci ? picoPage.picoBoxes[rootEci]?.name : undefined;
  React.useEffect(() => {
    document.title = rootName || "Picos";
  }, [rootName]);
  // Recompute every render: the store notifies via a clock, but picoBoxes is
  // often updated by replacing nested entries; memoizing on object identity
  // previously froze drag positions.
  const visibleBoxes = picoPageStore.getVisiblePicoBoxes();
  const visibleChannelLines = picoPageStore.getVisibleChannelLines();
  const relationshipView = picoPageStore.getVisibleRelationshipView();
  const renderedBoxes = (() => {
    const boxes = { ...visibleBoxes };
    if (openEci && picoPage.picoBoxes[openEci] && !boxes[openEci]) {
      boxes[openEci] = picoPage.picoBoxes[openEci];
    }
    return Object.values(boxes);
  })();

  // SVGs are position:absolute with %-sizing against the viewport-tall page, so
  // lines were clipped below the fold while pico cards (also absolute) still
  // scrolled. Size the overlays to the pico bounding box instead.
  const canvasSize = React.useMemo(() => {
    let width = typeof window !== "undefined" ? window.innerWidth : 0;
    let height = typeof window !== "undefined" ? window.innerHeight : 0;
    const pad = 40;
    for (const box of Object.values(visibleBoxes)) {
      width = Math.max(width, box.x + box.width + pad);
      height = Math.max(height, box.y + box.height + pad);
    }
    const off = relationshipView.offEngineNode;
    if (off) {
      width = Math.max(width, off.x + off.width + pad);
      height = Math.max(height, off.y + off.height + pad);
    }
    return { width, height };
  }, [visibleBoxes, relationshipView.offEngineNode]);

  React.useEffect(() => {
    picoPageStore.fetchAllWithBootstrapRetry();
  }, []);

  function onMouseMove(e: React.MouseEvent) {
    if (!picoPage.picoMoving) return;

    switch (picoPage.picoMoving.action) {
      case "moving": {
        if (picoPage.picoMoving.offEngine) {
          picoPageStore.updateOffEnginePosition(
            e.clientX - (picoPage.picoMoving.relX || 0),
            e.clientY - (picoPage.picoMoving.relY || 0)
          );
        } else if (picoPage.picoMoving.eci) {
          picoPageStore.updateBox(picoPage.picoMoving.eci, {
            x: e.clientX - (picoPage.picoMoving.relX || 0),
            y: e.clientY - (picoPage.picoMoving.relY || 0),
          });
        }
        break;
      }
      case "resizing": {
        const eci = picoPage.picoMoving.eci;
        if (!eci) {
          break;
        }
        const box = picoPage.picoBoxes[eci];
        if (box) {
          picoPageStore.updateBox(eci, {
            width: Math.max(0, e.clientX - box.x),
            height: Math.max(0, e.clientY - box.y),
          });
        }
        break;
      }
    }
  }

  function onMouseUp(e: React.MouseEvent) {
    if (!picoPage.picoMoving) return;

    if (picoPage.picoMoving.offEngine) {
      picoPageStore.persistOffEnginePosition();
    } else if (picoPage.picoMoving.eci) {
      const box = picoPage.picoBoxes[picoPage.picoMoving.eci];
      if (box) {
        apiSavePicoBox(box.eci, {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        });
      }
    }

    picoPageStore.setPicoMoving(null);
  }

  return (
    <div id="picos-page" onMouseMove={onMouseMove} onMouseUp={onMouseUp}>
      <footer className="fixed-bottom-right p-5">
        <div>
          Powered by{" "}
          <a href="https://github.com/Picolab/pico-engine">pico-engine</a>
        </div>
        <div>
          {picoPage.uiContext ? `version: ${picoPage.uiContext.version}` : ""}
        </div>
        {picoPage.uiContext?.session?.displayName ? (
          <div>Signed into {picoPage.uiContext.session.displayName}</div>
        ) : (
          ""
        )}
        <div className="mt-2">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary mr-2"
            disabled={picoPage.loading}
            onClick={() => picoPageStore.fetchAll()}
          >
            {picoPage.loading ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => setSettingsOpen(true)}
          >
            Settings
          </button>
        </div>
        {process.env.NODE_ENV === "development" && <div>Development Mode</div>}
      </footer>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onLogout={() => picoPageStore.logout()}
        allowSelfSignup={picoPage.uiContext?.allowSelfSignup === true}
      />

      <div className="container-fluid">
        {picoPage.loading ? "Loading..." : ""}
        {picoPage.error ? (
          <div className="alert alert-danger">{picoPage.error}</div>
        ) : (
          ""
        )}
      </div>

      {renderedBoxes.map((pico) => {
        return (
          <Pico
            key={pico.eci}
            pico={pico}
            openEci={openEci}
            openTab={openTab}
            visible={!!visibleBoxes[pico.eci] || pico.eci === openEci}
          />
        );
      })}

      {relationshipView.offEngineNode ? (
        <OffEngineNode node={relationshipView.offEngineNode} />
      ) : null}

      <svg
        id="picos-svg"
        width={canvasSize.width}
        height={canvasSize.height}
      >
        {visibleChannelLines.map((line, i) => {
          return (
            <line
              key={i}
              x1={line.from.x}
              y1={line.from.y}
              x2={line.to.x}
              y2={line.to.y}
            />
          );
        })}
      </svg>
      <svg
        id="relationships-svg"
        width={canvasSize.width}
        height={canvasSize.height}
      >
        {relationshipView.lines.map((line, i) => {
          return (
            <line
              strokeDasharray="4"
              key={i}
              x1={line.from.x}
              y1={line.from.y}
              x2={line.to.x}
              y2={line.to.y}
            />
          );
        })}
      </svg>
    </div>
  );
};

export default PicosPage;
