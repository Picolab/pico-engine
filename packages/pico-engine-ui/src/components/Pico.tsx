import * as React from "react";
import { Link, NavLink } from "react-router-dom";
import picoPageStore from "../stores/picoPageStore";
import { titleColor } from "../themes";
import { PicoBox } from "../types/PicoBox";
import About from "./PicoTabs/About";
import Channels from "./PicoTabs/Channels";
import Logging from "./PicoTabs/Logging";
import Rulesets from "./PicoTabs/Rulesets";
import Relationships from "./PicoTabs/Relationships";
import Testing from "./PicoTabs/Testing";
import TryIt from "./PicoTabs/TryIt";

function returnTabLink(pico: PicoBox, label: string, tab?: string) {
  let url = `/pico/${pico.eci}`;
  if (tab) {
    url += "/" + tab;
  }
  // Inactive tabs sit on the pico's backgroundColor, so pick black/white the
  // same way the name does (#668). The active tab sits on white; keep default.
  const inactiveColor = titleColor(pico.backgroundColor);
  return (
    <li className="nav-item">
      <NavLink
        className="nav-link"
        to={url}
        end
        style={({ isActive }) =>
          isActive ? undefined : { color: inactiveColor }
        }
      >
        {label}
      </NavLink>
    </li>
  );
}

/** Whether this pico gets the Try It! tab under the engine's show_tryit_menu setting. */
function showsTryIt(pico: PicoBox, setting?: "off" | "root_only" | "all"): boolean {
  const show = setting || "root_only";
  if (show === "all") return true;
  if (show === "root_only") return !pico.parent;
  return false;
}

/** Keep tab panels mounted so local state survives Rulesets ↔ Testing switches. */
function PicoTabPanels({
  pico,
  openTab,
  tryIt,
}: {
  pico: PicoBox;
  openTab?: string;
  tryIt: boolean;
}) {
  const tab = typeof openTab === "string" ? openTab.toLowerCase().trim() : "";
  const active =
    tab === "rulesets" ||
    tab === "channels" ||
    tab === "logging" ||
    tab === "testing" ||
    tab === "subscriptions" ||
    tab === "relationships" ||
    (tab === "try-it" && tryIt)
      ? tab
      : "about";

  return (
    <>
      <div hidden={active !== "about"}>
        <About pico={pico} isTabActive={active === "about"} />
      </div>
      <div hidden={active !== "rulesets"}>
        <Rulesets pico={pico} isTabActive={active === "rulesets"} />
      </div>
      <div hidden={active !== "channels"}>
        <Channels pico={pico} isTabActive={active === "channels"} />
      </div>
      <div hidden={active !== "logging"}>
        <Logging pico={pico} isTabActive={active === "logging"} />
      </div>
      <div hidden={active !== "testing"}>
        <Testing pico={pico} isTabActive={active === "testing"} />
      </div>
      <div
        hidden={active !== "relationships" && active !== "subscriptions"}
      >
        <Relationships
          pico={pico}
          isTabActive={
            active === "relationships" || active === "subscriptions"
          }
        />
      </div>
      {tryIt ? (
        <div hidden={active !== "try-it"}>
          <TryIt pico={pico} isTabActive={active === "try-it"} />
        </div>
      ) : null}
    </>
  );
}

function ChildVisibilityModal({
  pico,
  onClose,
}: {
  pico: PicoBox;
  onClose: () => void;
}) {
  const picoPage = picoPageStore.use();
  const [loadingNames, setLoadingNames] = React.useState(false);
  const selectedChildren = new Set(picoPageStore.getVisibleChildrenForNode(pico.eci));
  const children = pico.children.map((eci) => ({
    eci,
    name: picoPage.picoBoxes[eci]?.name || eci,
    checked: selectedChildren.has(eci),
  }));

  React.useEffect(() => {
    let cancelled = false;
    setLoadingNames(true);
    picoPageStore
      .ensureDirectChildrenLoaded(pico.eci)
      .finally(() => {
        if (!cancelled) {
          setLoadingNames(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pico.eci]);

  function setChecked(eci: string, checked: boolean) {
    const next = new Set(selectedChildren);
    if (checked) {
      next.add(eci);
    } else {
      next.delete(eci);
    }
    void picoPageStore.setVisibleChildrenForNode(pico.eci, Array.from(next));
  }

  function setAll(checked: boolean) {
    void picoPageStore.setVisibleChildrenForNode(
      pico.eci,
      checked ? children.map((child) => child.eci) : []
    );
  }

  return (
    <div className="settings-modal-backdrop" onClick={onClose}>
      <div
        className="card settings-modal child-visibility-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-header d-flex justify-content-between align-items-center">
          <div>
            <strong>Visible children</strong>
            <div className="text-muted small">
              Choose which children of {pico.name} appear in the mesh.
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-light" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="card-body">
          <div className="mb-3 d-flex gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary mr-2"
              onClick={() => setAll(true)}
            >
              Show all
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setAll(false)}
            >
              Hide all
            </button>
          </div>
          {loadingNames ? (
            <div className="text-muted small mb-2">Loading child names…</div>
          ) : null}
          <div className="child-visibility-list">
            {children.map((child) => (
              <label key={child.eci} className="child-visibility-row">
                <input
                  type="checkbox"
                  checked={child.checked}
                  onChange={(e) => setChecked(child.eci, e.target.checked)}
                />
                <span className="child-visibility-name">{child.name}</span>
                <code className="child-visibility-eci">{child.eci}</code>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface Props {
  pico: PicoBox;
  openEci?: string;
  openTab?: string;
  visible: boolean;
}

const Pico: React.FC<Props> = (props) => {
  const { pico, openEci, openTab, visible } = props;
  const isOpen = pico.eci === openEci;

  const picoPage = picoPageStore.use();
  const [childrenModalOpen, setChildrenModalOpen] = React.useState(false);
  const tryIt = showsTryIt(pico, picoPage.uiContext?.showTryItMenu);
  const childVisibility = picoPageStore.getChildVisibility(pico.eci);

  const isMovingOrResizing =
    picoPage.picoMoving && picoPage.picoMoving.eci === pico.eci;

  const rootElm = React.useRef<HTMLDivElement | null>(null);

  function mouseDownMove(e: React.MouseEvent) {
    const elm = rootElm.current;
    picoPageStore.setPicoMoving({
      eci: pico.eci,
      action: "moving",
      relX: elm ? e.clientX - elm.offsetLeft : 0,
      relY: elm ? e.clientY - elm.offsetTop : 0,
    });
  }

  function mouseDownResize(e: React.MouseEvent) {
    e.stopPropagation();
    const elm = rootElm.current;
    picoPageStore.setPicoMoving({
      eci: pico.eci,
      action: "resizing",
      relX: elm ? e.clientX - elm.offsetLeft : 0,
      relY: elm ? e.clientY - elm.offsetTop : 0,
    });
  }

  return (
    <div
      ref={rootElm}
      className={
        "card pico" +
        (isOpen ? " open" : "") +
        (visible ? "" : " pico-hidden-from-mesh") +
        (isMovingOrResizing ? "" : " pico-not-moving-or-resizing")
      }
      style={{
        left: pico.x,
        top: pico.y,
        maxWidth: pico.width,
        maxHeight: pico.height,
        backgroundColor: isOpen ? "#ffffff" : pico.backgroundColor,
      }}
      onMouseDown={isOpen ? undefined : mouseDownMove}
    >
      {isOpen ? (
        <React.Fragment>
          <Link
            to={`/`}
            className={"btn btn-light position-absolute"}
            style={{ right: 5, top: 5 }}
          >
            Close
          </Link>
          <div
            className="card-header"
            style={{ backgroundColor: pico.backgroundColor }}
          >
            <div
              className="card-header-pico-name"
              style={{ color: titleColor(pico.backgroundColor) }}
            >
              {pico.name}
            </div>
            {childVisibility.total > 0 ? (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary pico-child-toggle"
                onClick={() => setChildrenModalOpen(true)}
                title={`Choose which children of ${pico.name} appear in the mesh`}
              >
                {`Children ${childVisibility.shown}/${childVisibility.total}`}
              </button>
            ) : null}
            <ul className="nav nav-tabs card-header-tabs">
              {returnTabLink(pico, "About")}
              {returnTabLink(pico, "Rulesets", "rulesets")}
              {returnTabLink(pico, "Channels", "channels")}

              {returnTabLink(pico, "Logging", "logging")}
              {returnTabLink(pico, "Testing", "testing")}
              {returnTabLink(pico, "Relationships", "relationships")}
              {tryIt ? returnTabLink(pico, "Try It!", "try-it") : null}
            </ul>
          </div>
          <div className="card-body bg-white overflow-auto">
            <PicoTabPanels pico={pico} openTab={openTab} tryIt={tryIt} />
          </div>
        </React.Fragment>
      ) : (
        <React.Fragment>
          <div className="card-body">
            {childVisibility.total > 0 ? (
              <button
                type="button"
                className="btn btn-sm btn-light pico-child-toggle pico-child-toggle-closed"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setChildrenModalOpen(true);
                }}
                title={`Choose which children of ${pico.name} appear in the mesh`}
              >
                {`${childVisibility.shown}/${childVisibility.total}`}
              </button>
            ) : null}
            <Link
              to={"/pico/" + pico.eci}
              className="pico-name-open-btn"
              onMouseDown={(e: any) => e.stopPropagation()}
              style={{ color: titleColor(pico.backgroundColor) }}
            >
              {pico.name}
            </Link>
          </div>
          <div className="pico-resize-handle" onMouseDown={mouseDownResize} />
        </React.Fragment>
      )}
      {childrenModalOpen ? (
        <ChildVisibilityModal
          pico={pico}
          onClose={() => setChildrenModalOpen(false)}
        />
      ) : null}
    </div>
  );
};

export default Pico;
