import { useEffect, useRef } from "react";
import { call } from "../lib/api";
import { CONTRIBUTORS, CORE_TEAM, ROLE_LABEL } from "../lib/team";
import { Icon, LogoMark } from "./ui";

const openGithub = (login: string) => {
  call("open_github", { login }).catch(() => {});
};

/** Version, the team and everyone with accepted commits. */
export function TeamDialog({ open, version, onClose }: { open: boolean; version: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="team-title"
      onClose={onClose}
      // A click on the backdrop lands on the dialog element itself.
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-head">
        <LogoMark size={40} />
        <div className="stack tight" style={{ gap: 2, flex: 1 }}>
          <h2 id="team-title">Statlock</h2>
          {version && <span className="small muted num">Version {version}</span>}
        </div>
        <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="dialog-body">
        <p className="muted" style={{ margin: 0 }}>
          Stats, builds and a calm live overlay for Deadlock, made by the Statlock team and contributors.
        </p>

        <span className="label">Team</span>
        <div className="team-grid">
          {CORE_TEAM.map((m) => (
            <button key={m.login} type="button" className="member" onClick={() => openGithub(m.login)} title={`Open @${m.login} on GitHub`}>
              <span className="monogram" aria-hidden="true">
                {m.name.charAt(0).toUpperCase()}
              </span>
              <span className="member-text">
                <strong className="ellipsis">{m.name}</strong>
                <span className="small muted ellipsis">@{m.login}</span>
              </span>
              <span className="tag accent">{ROLE_LABEL[m.role]}</span>
            </button>
          ))}
        </div>

        <span className="label">Contributors</span>
        {CONTRIBUTORS.length === 0 ? (
          <p className="empty" style={{ padding: 0 }}>
            No outside contributions yet. Pull requests are welcome.
          </p>
        ) : (
          <ul className="contributors">
            {CONTRIBUTORS.map((c) => (
              <li key={c.login}>
                <button type="button" className="contributor" onClick={() => openGithub(c.login)} title={`Open @${c.login} on GitHub`}>
                  <span className="monogram small" aria-hidden="true">
                    {c.login.charAt(0).toUpperCase()}
                  </span>
                  <span className="ellipsis">{c.login}</span>
                  <span className="small muted num">
                    {c.commits} {c.commits === 1 ? "commit" : "commits"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="dialog-foot small muted">Data from deadlock-api.com. Not affiliated with Valve.</div>
    </dialog>
  );
}
