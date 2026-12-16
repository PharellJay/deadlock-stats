import { useEffect, useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { ErrorNote, PageHeader, Panel } from "../components/ui";
import { errorText } from "../lib/format";

const modTag: Record<SettingsView["buildMod"]["state"], { text: string; cls: string }> = {
  noGame: { text: "game not found", cls: "missing" },
  notInstalled: { text: "not installed", cls: "" },
  installed: { text: "installed", cls: "ok" },
  outdated: { text: "update available", cls: "missing" },
};

export type PanelProps = {
  view: SettingsView | null;
  onView: (v: SettingsView) => void;
  onError: (e: string | null) => void;
};

/** Runs a settings command and hands the new view on; errors go to onError. */
function useRun({ onView, onError }: PanelProps) {
  const [busy, setBusy] = useState(false);
  const run = async (command: string, args?: Record<string, unknown>) => {
    setBusy(true);
    onError(null);
    try {
      onView(await call<SettingsView>(command, args));
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function BuildLoaderPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  const mod = view?.buildMod;
  const installed = mod?.state === "installed" || mod?.state === "outdated";
  const tag = mod ? modTag[mod.state] : null;
  return (
    <Panel title="Load builds in game" aside={tag && <span className={`tag ${tag.cls}`}>{tag.text}</span>}>
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          A small mod that adds a <strong>Load Statlock build</strong> button to the shop in Deadlock. It loads the build Statlock picked
          for your match into your Statlock build for that hero. Older Statlock builds of the hero are deleted, so each hero keeps one.
        </p>
        <div className="row">
          {mod?.state !== "installed" && (
            <button className="btn primary" type="button" disabled={busy || !mod || mod.state === "noGame"} onClick={() => run("install_build_mod")}>
              {mod?.state === "outdated" ? "Update mod" : "Install mod"}
            </button>
          )}
          {installed && (
            <button className="btn" type="button" disabled={busy} onClick={() => run("remove_build_mod")}>
              Remove mod
            </button>
          )}
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Writes one file{mod?.file ? <>, <code>{mod.file}</code>,</> : ""} to <code>game/citadel/addons</code>. Deadlock picks it up the
          next time it starts. To update or remove it, close Deadlock first.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={view?.autoLoad ?? true}
            disabled={!view || !installed || busy}
            onChange={(e) => run("set_auto_load", { enabled: e.target.checked })}
          />
          <span>
            Load the build automatically in every match
            <span className="muted small" style={{ display: "block" }}>
              When you open the shop, the mod loads the build against the enemy team. It reads the enemy heroes from the game's
              top bar at match start, so the counters are in before your first purchase; if the shop opens before the build is
              ready, it waits a few seconds and says so next to its button. The game only takes builds from the clipboard, so
              Statlock borrows it for about a second and then puts back what you had copied.
            </span>
          </span>
        </label>
      </div>
    </Panel>
  );
}

export function GameFolderPanel(props: PanelProps) {
  const { view } = props;
  const { run } = useRun(props);
  const [path, setPath] = useState(view?.gamePath ?? "");
  useEffect(() => setPath(view?.gamePath ?? ""), [view?.gamePath]);

  return (
    <Panel
      title="Game folder"
      aside={view && <span className={`tag ${view.effectiveGamePath ? "ok" : "missing"}`}>{view.effectiveGamePath ? "found" : "not found"}</span>}
    >
      <div className="stack">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            run("set_game_path", { path });
          }}
        >
          <input
            className="input wide"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder={view?.detectedGamePath ?? "…\\steamapps\\common\\Deadlock"}
            aria-label="Game folder"
          />
          <button className="btn primary" type="submit" disabled={!path.trim()}>
            Save
          </button>
          <button className="btn" type="button" onClick={() => run("set_game_path", { path: null })}>
            Detect automatically
          </button>
        </form>
        {view && (
          <dl className="kv">
            <dt>Detected</dt>
            <dd>{view.detectedGamePath ?? "not found"}</dd>
            <dt>In use</dt>
            <dd>{view.effectiveGamePath ?? "–"}</dd>
            <dt>console.log</dt>
            <dd>
              {view.consoleLogPath ?? "–"}{" "}
              {view.consoleLogPath && (
                <span className={`tag ${view.consoleLogExists ? "ok" : "missing"}`}>{view.consoleLogExists ? "found" : "missing"}</span>
              )}
            </dd>
          </dl>
        )}
      </div>
    </Panel>
  );
}

export function CondebugPanel({ view }: { view: SettingsView | null }) {
  return (
    <Panel
      title="Launch option -condebug"
      aside={view?.consoleLogExists && <span className="tag ok">console.log found</span>}
    >
      <p className="card-intro">Without this option Deadlock writes no console.log and the Live page stays empty.</p>
      <ol className="steps">
        <li>Steam › Library › right-click Deadlock › Properties</li>
        <li>
          Enter <code>-condebug</code> under Launch Options (separate further options with spaces)
        </li>
        <li>Restart Deadlock</li>
      </ol>
    </Panel>
  );
}

export function StartupPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  return (
    <Panel title="Start with your computer">
      <label className="check">
        <input
          type="checkbox"
          checked={view?.autostart ?? false}
          disabled={!view || busy}
          onChange={(e) => run("set_autostart", { enabled: e.target.checked })}
        />
        <span>
          Start Statlock minimized when you sign in
          <span className="muted small" style={{ display: "block" }}>
            So it is already watching when you start Deadlock, and the build loader always gets its build.
          </span>
        </span>
      </label>
    </Panel>
  );
}

export function ReportPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  return (
    <Panel title="Show your own matches sooner">
      <label className="check">
        <input
          type="checkbox"
          checked={view?.reportMatches ?? true}
          disabled={!view || busy}
          onChange={(e) => run("set_report_matches", { enabled: e.target.checked })}
        />
        <span>
          Report the match ID to deadlock-api.com after each match
          <span className="muted small" style={{ display: "block" }}>
            Otherwise deadlock-api.com picks up matches with a delay of up to a day. Asking for an unknown match queues it there.
            Only the match ID from console.log is sent.
          </span>
        </span>
      </label>
    </Panel>
  );
}

/** The settings as the Rust side reports them, loaded once. */
export function useSettingsView() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<SettingsView>("get_settings").then(setView, (e) => setError(errorText(e)));
  }, []);
  return { view, setView, error, setError };
}

export function SettingsPage() {
  const { view, setView, error, setError } = useSettingsView();
  const props = { view, onView: setView, onError: setError };

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Statlock reads Deadlock's log and calls the Deadlock API. The optional build loader is the only file it puts in the game folder."
      />

      <div className="stack settings">
        {error && <ErrorNote error={error} />}
        <GameFolderPanel {...props} />
        <CondebugPanel view={view} />
        <BuildLoaderPanel {...props} />
        <StartupPanel {...props} />
        <ReportPanel {...props} />

        <Panel title="API key" aside={view?.apiKeySet ? <span className="tag ok">set</span> : <span className="tag">not set</span>}>
          <p className="card-intro" style={{ margin: 0 }}>
            Optional. Without a key the Deadlock API allows 6 live lookups per hour and IP. A key is only read from the environment
            variable <code>DEADLOCK_API_KEY</code> and never stored. Restart Statlock afterwards.
          </p>
        </Panel>

        <div className="row">
          <button className="btn ghost" type="button" onClick={() => window.dispatchEvent(new Event("statlock:setup"))}>
            Run the setup again
          </button>
        </div>
      </div>
    </>
  );
}
