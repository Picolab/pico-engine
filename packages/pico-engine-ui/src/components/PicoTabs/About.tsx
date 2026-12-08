import * as React from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost, apiSavePicoBox } from "../../api";
import picoPageStore from "../../stores/picoPageStore";
import { PicoBox } from "../../types/PicoBox";
import { PicoSchema } from "../../types/PicoSchema";
import useAsyncAction from "../../useAsyncAction";
import TabPageHeader from "../widgets/TabPageHeader";
import PdsSettings from "./PdsSettings";
import PicoSurfacePanel from "./PicoSurfacePanel";

function getRefVal(ref: React.MutableRefObject<HTMLInputElement | null>) {
  return ref.current && ref.current.value;
}

interface Props {
  pico: PicoBox;
  isTabActive?: boolean;
}

const About: React.FC<Props> = ({ pico, isTabActive = true }) => {
  const input_name = React.useRef<HTMLInputElement | null>(null);
  const input_backgroundColor = React.useRef<HTMLInputElement | null>(null);

  const input_add_name = React.useRef<HTMLInputElement | null>(null);
  const input_add_backgroundColor = React.useRef<HTMLInputElement | null>(null);

  var [association, setAssociation] = React.useState(new Map<string, string>());
  /** Child ECI -> whether it has children, for children not in the mesh store. */
  const [fetchedHasChildren, setFetchedHasChildren] = React.useState(
    new Map<string, boolean>()
  );
  const [picoSchema, setPicoSchema] = React.useState<PicoSchema | null>(null);
  const [picoSchemaLoad, setPicoSchemaLoad] = React.useState<{
    waiting?: boolean;
    error?: string | null;
  }>({});

  const picoPage = picoPageStore.use();

  function loadPicoSchema() {
    setPicoSchemaLoad({ waiting: true, error: null });
    apiPost(`/c/${pico.eci}/query/io.picolabs.wrangler/picoSchema`, {}, false)
      .then((data) => {
        setPicoSchema(data as PicoSchema);
        setPicoSchemaLoad({});
      })
      .catch((err) => {
        setPicoSchemaLoad({ error: String(err) });
      });
  }

  /**
   * Resolve parent/child display names from the mesh store (already loaded).
   * Only query a missing ECI once via `box` — never recursively walk subtrees.
   */
  function refreshAssociation() {
    const arr = [...pico.children];
    if (pico.parent) {
      arr.push(pico.parent);
    }
    const next = new Map<string, string>();
    const missing: string[] = [];
    for (const eci of arr) {
      const cachedBox = picoPage.picoBoxes[eci];
      if (cachedBox?.name) {
        next.set(eci, cachedBox.name);
      }
      // a child's box also says whether it has children (#495)
      if (!cachedBox?.name || (!cachedBox.children && eci !== pico.parent)) {
        missing.push(eci);
      }
    }
    setAssociation(next);
    for (const eci of missing) {
      apiGet(`/c/${eci}/query/io.picolabs.pico-engine-ui/box`)
        .then((box: PicoBox | null) => {
          if (box && Array.isArray(box.children)) {
            const hasChildren = box.children.length > 0;
            setFetchedHasChildren((prev) => new Map(prev).set(eci, hasChildren));
          }
          if (!box?.name) {
            return;
          }
          setAssociation((prev) => new Map(prev).set(eci, box.name));
        })
        .catch(() => {
          /* name optional; link still works via ECI */
        });
    }
  }

  function refreshAbout() {
    void picoPageStore.fetchAll();
    loadPicoSchema();
    refreshAssociation();
  }

  React.useEffect(() => {
    if (!isTabActive) {
      return;
    }
    loadPicoSchema();
  }, [pico.eci, isTabActive]);

  React.useEffect(() => {
    if (!isTabActive) {
      return;
    }
    refreshAssociation();
    // Names come from the mesh store; only re-resolve when the family links change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- picoPage.picoBoxes read inside refreshAssociation
  }, [pico.children, pico.parent, isTabActive]);

  function associationName(eci: string): string | undefined {
    return picoPage.picoBoxes[eci]?.name || association.get(eci);
  }

  /** true / false once known; undefined while the child's box is loading. */
  function childHasChildren(eci: string): boolean | undefined {
    const box = picoPage.picoBoxes[eci];
    if (box && Array.isArray(box.children)) {
      return box.children.length > 0;
    }
    return fetchedHasChildren.get(eci);
  }

  const savePico = useAsyncAction<{
    eci: string;
    name: string;
    backgroundColor: string;
  }>(({ eci, name, backgroundColor }) =>
    apiSavePicoBox(eci, { name, backgroundColor }).then((d) => {
      picoPageStore.fetchAll();
    })
  );

  const addPico = useAsyncAction<{
    eci: string;
    name: string;
    backgroundColor: string;
  }>(({ eci, name, backgroundColor }) =>
    apiPost(
      `/c/${eci}/event/engine_ui/new/query/io.picolabs.pico-engine-ui/box`,
      {
        name,
        backgroundColor,
      }
    ).then((d) => {
      // Clear the name after a successful add; keep the color (#496).
      if (input_add_name.current) {
        input_add_name.current.value = "";
      }
      picoPageStore.fetchAll();
    })
  );

  const delPico = useAsyncAction<string>((eci) =>
    apiGet(`/c/${pico.eci}/event-wait/engine_ui/del?eci=${eci}`).then((d) => {
      picoPageStore.fetchAll();
      return null;
    })
  );

  return (
    <div>
      <TabPageHeader
        title="About"
        waiting={picoPage.loading || !!picoSchemaLoad.waiting}
        onRefresh={refreshAbout}
      />
      {pico.parent ? (
        <div>
          <b className="text-muted">Parent:</b>{" "}
          <Link to={"/pico/" + pico.parent} className="text-mono mr-2">
            {pico.parent}
          </Link>
          {associationName(pico.parent)}
        </div>
      ) : (
        ""
      )}
      <div>
        <b className="text-muted" title="This is the channel used by the UI">
          UI ECI:
        </b>{" "}
        <span className="text-mono">{pico.eci}</span>
      </div>

      <form
        className="form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          const name = getRefVal(input_name) || "";
          const backgroundColor = getRefVal(input_backgroundColor) || "";

          savePico.act({
            eci: pico.eci,
            name,
            backgroundColor,
          });
        }}
      >
        <div className="form-group">
          <label className="sr-only">Name</label>
          <input
            type="text"
            className="form-control"
            defaultValue={pico.name}
            ref={input_name}
          />
        </div>
        <div className="form-group ml-1 mr-1">
          <label className="sr-only">Color</label>
          <input
            type="color"
            className="form-control p-0"
            style={{ width: 38 }}
            defaultValue={pico.backgroundColor}
            ref={input_backgroundColor}
          />
        </div>
        <button type="submit" className="btn btn-outline-primary">
          Save
        </button>
      </form>

      <h3 className="mt-3">Children</h3>

      {pico.children.length === 0 ? (
        <span className="text-muted">- no children -</span>
      ) : (
        <ul>
          {pico.children.map((eci) => {
            return (
              <li key={eci}>
                <Link to={"/pico/" + eci} className="text-mono mr-2">
                  {eci}
                </Link>
                {associationName(eci)}{' '}
                |{' '}
                {/* Only a pico with no children can be deleted here (#495). */}
                {childHasChildren(eci) === false ? (
                  <button
                    className="btn btn-link btn-sm"
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      delPico.act(eci);
                    }}
                  >
                    delete
                  </button>
                ) : childHasChildren(eci) === true ? (
                  <small
                    className="text-muted"
                    title="Delete its children first"
                  >
                    has children
                  </small>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="form-inline mt-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = getRefVal(input_add_name) || "";
          const backgroundColor = getRefVal(input_add_backgroundColor) || "";

          addPico.act({
            eci: pico.eci,
            name,
            backgroundColor,
          });
        }}
      >
        <div className="form-group">
          <label className="sr-only">Name</label>
          <input type="text" className="form-control" ref={input_add_name} />
        </div>
        <div className="form-group ml-1 mr-1">
          <label className="sr-only">Color</label>
          <input
            type="color"
            className="form-control p-0"
            style={{ width: 38 }}
            defaultValue={pico.backgroundColor}
            ref={input_add_backgroundColor}
          />
        </div>
        <button type="submit" className="btn btn-outline-primary">
          Add
        </button>
      </form>

      <hr className="mt-4" />
      <h3 className="mt-3">Ruleset settings</h3>
      <p className="text-muted small">
        Secret values are shown as set or not set. Replacing one writes a new value
        and does not reveal the current one.
      </p>
      <PdsSettings eci={pico.eci} />
      <hr className="mt-4" />
      <h3 className="mt-3">Discovery surface</h3>
      <p className="text-muted small">
        Annotated events and queries merged across installed rulesets (
        <code>picoSchema()</code>).
      </p>
      <PicoSurfacePanel
        schema={picoSchema}
        loading={!!picoSchemaLoad.waiting}
        error={picoSchemaLoad.error || null}
      />
    </div>
  );
};

export default About;
