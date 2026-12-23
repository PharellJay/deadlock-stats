import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { errorText } from "../lib/format";
import { settingsViewKey, useSettingsView } from "../lib/live";
import { Note } from "./ui";

/**
 * Shown when a game update took the addons line out of gameinfo.gi: Deadlock then ignores every
 * mod, the build loader included, without any error. One click puts the line back.
 */
export function AddonsWarning() {
  const view = useSettingsView();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (view?.buildMod.addons !== "missing") return null;
  const fix = async () => {
    setBusy(true);
    setError(null);
    try {
      client.setQueryData(settingsViewKey, await call<SettingsView>("enable_addons"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Note tone="warn">
      <div className="stack tight">
        <span>
          <strong>Deadlock ignores mods right now.</strong> A game update switched them off.
        </span>
        <div className="row">
          <button className="btn primary" type="button" disabled={busy} onClick={fix}>
            Turn mods back on
          </button>
          <span className="small muted">From the next game start.</span>
        </div>
        {error && <span className="small bad">{error}</span>}
        <details className="why">
          <summary>What it changes</summary>
          <p>
            One line in <code>game/citadel/gameinfo.gi</code>, <code>Game citadel/addons</code>, the same one mod managers add. A copy of the
            old file is kept.
          </p>
        </details>
      </div>
    </Note>
  );
}
