import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { call, openDiscord } from "../lib/api";
import { CONTRIBUTORS, CORE_TEAM, ROLE_LABEL, type CoreMember } from "../lib/team";
import { Icon, LogoMark } from "./ui";

const openGithub = (login: string) => {
  call("open_github", { login }).catch(() => {});
};

type GithubUser = { login: string; name: string | null; bio: string | null; avatarUrl: string; publicRepos: number; followers: number };

/** The public GitHub profile, fetched by the Rust side once per session. */
function useGithubUser(login: string, enabled: boolean) {
  return useQuery({
    queryKey: ["github-user", login],
    queryFn: () => call<GithubUser>("github_user", { login }),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** The GitHub profile picture; the first letter while it loads or when it fails. */
function Avatar({ login, size }: { login: string; size: number }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  return (
    <span className="avatar" style={{ width: size, height: size }} aria-hidden="true">
      {state !== "ok" && <span className="avatar-letter">{login.charAt(0).toUpperCase()}</span>}
      {state !== "failed" && (
        <img
          src={`https://avatars.githubusercontent.com/${login}?s=${size * 2}`}
          alt=""
          width={size}
          height={size}
          className={state === "ok" ? "loaded" : ""}
          onLoad={() => setState("ok")}
          onError={() => setState("failed")}
        />
      )}
    </span>
  );
}

function MemberCard({ member, open }: { member: CoreMember; open: boolean }) {
  const user = useGithubUser(member.login, open).data;
  return (
    <button type="button" className="member" onClick={() => openGithub(member.login)} title={`Open @${member.login} on GitHub`}>
      <Avatar login={member.login} size={40} />
      <span className="member-text">
        <strong className="ellipsis">{user?.name ?? member.name}</strong>
        <span className="small muted ellipsis">@{member.login}</span>
        {user?.bio && <span className="small faint member-bio">{user.bio}</span>}
      </span>
      <span className="tag accent">{ROLE_LABEL[member.role]}</span>
    </button>
  );
}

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
          <h2 id="team-title">Deadlock Stats</h2>
          {version && <span className="small muted num">Version {version}</span>}
        </div>
        <button className="btn" type="button" onClick={openDiscord}>
          <Icon name="external" /> Discord
        </button>
        <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="dialog-body">
        <p className="muted" style={{ margin: 0 }}>
          Stats, builds and a calm live overlay for Deadlock, made by the Deadlock Stats team and contributors.
        </p>

        <span className="label">Team</span>
        <div className="team-grid">
          {CORE_TEAM.map((m) => (
            <MemberCard key={m.login} member={m} open={open} />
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
                  <Avatar login={c.login} size={26} />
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
