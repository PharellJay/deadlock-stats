import { useEffect, useState } from "react";
import { call, type SettingsView } from "../lib/api";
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
      <h1>Settings</h1>
      <p className="subtitle">The app only reads files and only calls the Deadlock API. It never touches the game.</p>

      <div className="stack" style={{ maxWidth: 760 }}>
        <div className="card stack">
          <h2>Game folder</h2>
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
            <button className="btn primary" type="submit" disabled={!path.trim()}>Save</button>
            <button className="btn" type="button" onClick={() => save(null)}>Detect automatically</button>
          </form>
          {error && <p className="notice error">{error}</p>}
          {view && (
            <dl className="kv small">
              <dt>Detected</dt>
              <dd>{view.detectedGamePath ?? "not found"}</dd>
              <dt>In use</dt>
              <dd>{view.effectiveGamePath ?? "–"}</dd>
              <dt>console.log</dt>
              <dd className={view.consoleLogExists ? "good" : "bad"}>
                {view.consoleLogPath ?? "–"} {view.consoleLogPath && (view.consoleLogExists ? "(found)" : "(missing)")}
              </dd>
            </dl>
          )}
        </div>

        <div className="card stack">
          <h2>Launch option -condebug</h2>
          <p style={{ margin: 0 }}>
            Without this option Deadlock writes no console.log and the Live page stays empty. To set it:
          </p>
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>Steam → Library → right-click Deadlock → Properties</li>
            <li>Enter <code>-condebug</code> under “Launch Options” (separate further options with spaces)</li>
            <li>Restart Deadlock</li>
          </ol>
        </div>

        <div className="card stack">
          <h2>Show your own matches sooner</h2>
          <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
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
                Otherwise deadlock-api.com picks up matches with a delay of up to a day. Asking for an unknown match
                queues it there. Only the match ID from console.log is sent.
              </span>
            </span>
          </label>
        </div>

        <div className="card stack">
          <h2>API key (optional)</h2>
          <p style={{ margin: 0 }}>
            Status: {view?.apiKeySet ? <span className="good">set</span> : <span className="muted">not set</span>}
          </p>
          <p className="muted small" style={{ margin: 0 }}>
            Without a key the Deadlock API allows 6 live lookups per hour and IP. A key is only read from the environment variable
            DEADLOCK_API_KEY and never stored. Restart the app afterwards.
          </p>
        </div>
      </div>
    </>
  );
}
