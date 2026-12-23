import { useState } from "react";
import { RecordingSwitchPanel } from "../components/RecordingSettings";
import { ErrorNote, LogoMark } from "../components/ui";
import { call, type SettingsView } from "../lib/api";
import { errorText } from "../lib/format";
import { BuildLoaderPanel, CondebugPanel, GameFolderPanel, ReportPanel, StartupPanel, useSettingsPanel } from "./Settings";

type Step = { title: string; intro: string; done: (v: SettingsView) => boolean };

const steps: Step[] = [
  {
    title: "Find Deadlock",
    intro: "So Deadlock Stats can read the game's log.",
    done: (v) => v.effectiveGamePath != null,
  },
  {
    title: "Turn on the game log",
    intro: "One launch option in Steam.",
    done: (v) => v.consoleLogExists,
  },
  {
    title: "Load builds in game",
    intro: "Optional. Your build is in the shop before your first purchase.",
    done: (v) => v.buildMod.state === "installed",
  },
  {
    title: "Record matches",
    intro: "Optional. Watch a match again and cut clips.",
    done: (v) => v.recording.enabled,
  },
  {
    title: "Start and data",
    intro: "You can change both in Settings.",
    done: () => false,
  },
];

/** Shown on the first start: the settings that matter, one at a time. */
export function SetupPage({ onDone }: { onDone: () => void }) {
  const { view, setView, error, setError } = useSettingsPanel();
  const [index, setIndex] = useState(0);
  const step = steps[index] as Step;
  const last = index === steps.length - 1;
  const props = { view, onView: setView, onError: setError };

  const finish = async () => {
    try {
      await call<SettingsView>("finish_setup");
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="setup">
      <div className="setup-col">
        <header className="setup-head">
          <LogoMark size={34} />
          <div>
            <h1>Set up Deadlock Stats</h1>
            <p>
              Step {index + 1} of {steps.length}
            </p>
          </div>
          <button className="btn ghost setup-skip" type="button" onClick={finish}>
            Skip setup
          </button>
        </header>

        <ol className="setup-progress" aria-label="Setup steps">
          {steps.map((s, i) => (
            <li
              key={s.title}
              className={i === index ? "current" : view && (i < index || s.done(view)) ? "done" : ""}
              aria-current={i === index ? "step" : undefined}
            >
              <button type="button" onClick={() => setIndex(i)}>
                <span className="setup-num num">{i + 1}</span>
                <span>{s.title}</span>
              </button>
            </li>
          ))}
        </ol>

        <section className="setup-step" aria-labelledby="setup-step-title">
          <h2 id="setup-step-title">{step.title}</h2>
          <p className="setup-intro">{step.intro}</p>
          {error && <ErrorNote error={error} />}
          {index === 0 && <GameFolderPanel {...props} />}
          {index === 1 && <CondebugPanel view={view} />}
          {index === 2 && <BuildLoaderPanel {...props} />}
          {index === 3 && <RecordingSwitchPanel {...props} />}
          {index === 4 && (
            <div className="stack">
              <StartupPanel {...props} />
              <ReportPanel {...props} />
            </div>
          )}
        </section>

        <footer className="setup-foot">
          <button className="btn" type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>
            Back
          </button>
          <button className="btn primary lg" type="button" onClick={last ? finish : () => setIndex(index + 1)}>
            {last ? "Start using Deadlock Stats" : "Next"}
          </button>
        </footer>
      </div>
    </div>
  );
}
