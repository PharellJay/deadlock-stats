import { useEffect, useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { ErrorNote, PageHeader, Panel } from "../components/ui";
import { errorText } from "../lib/format";

export function SettingsPage() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [path, setPath] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call<SettingsView>("get_settings").then((v) => {
      setView(v);
      setPath(v.gamePath ?? "");
    }, (e) => setError(errorText(e)));
  }, []);

  const save = async (value: string | null) => {
    setError(null);
    try {
      const v = await call<SettingsView>("set_game_path", { path: value });
      setView(v);
      setPath(v.gamePath ?? "");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Statlock only reads files and calls the Deadlock API. It never touches the game." />

      <div className="stack settings">
        <Panel title="Game folder">
          <div className="stack">
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                save(path);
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
              <button className="btn" type="button" onClick={() => save(null)}>
                Detect automatically
              </button>
            </form>
            {error && <ErrorNote error={error} />}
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

        <Panel title="Launch option -condebug">
          <p className="card-intro">Without this option Deadlock writes no console.log and the Live page stays empty.</p>
          <ol className="steps">
            <li>Steam › Library › right-click Deadlock › Properties</li>
            <li>
              Enter <code>-condebug</code> under Launch Options (separate further options with spaces)
            </li>
            <li>Restart Deadlock</li>
          </ol>
        </Panel>

        <Panel title="Show your own matches sooner">
          <label className="check">
            <input
              type="checkbox"
              checked={view?.reportMatches ?? true}
              disabled={!view}
              onChange={async (e) => {
                try {
                  setView(await call<SettingsView>("set_report_matches", { enabled: e.target.checked }));
                } catch (err) {
                  setError(errorText(err));
                }
              }}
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

        <Panel title="API key" aside={view?.apiKeySet ? <span className="tag ok">set</span> : <span className="tag">not set</span>}>
          <p className="card-intro" style={{ margin: 0 }}>
            Optional. Without a key the Deadlock API allows 6 live lookups per hour and IP. A key is only read from the environment
            variable <code>DEADLOCK_API_KEY</code> and never stored. Restart Statlock afterwards.
          </p>
        </Panel>
      </div>
    </>
  );
}
