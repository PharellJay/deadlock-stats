import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { AutoLoadBuild } from "./components/AutoLoadBuild";
import { TeamDialog } from "./components/TeamDialog";
import { TitleBar } from "./components/TitleBar";
import { Icon, LogoMark, type IconName } from "./components/ui";
import { call, type GamePhase, type SettingsView } from "./lib/api";
import { useGameState } from "./lib/live";
import { BuildsPage } from "./pages/Builds";
import { CommunityBuildsPage } from "./pages/CommunityBuilds";
import { ItemsPage } from "./pages/Items";
import { defaultFilters, type Filters } from "./lib/filters";
import { LivePage, type BuildPreset } from "./pages/Live";
import { MetaPage } from "./pages/Meta";
import { OverlayPage } from "./pages/Overlay";
import { ProfilePage } from "./pages/Profile";
import { MatchupsPage } from "./pages/Matchups";
import { SettingsPage } from "./pages/Settings";
import { installUpdate, useUpdateChecks, useUpdateState } from "./lib/updater";
import { SetupPage } from "./pages/Setup";

type PageId = "live" | "profile" | "builds" | "builds-best" | "builds-high-elo" | "meta" | "meta-items" | "meta-matchups" | "settings";

type NavPage = { id: PageId; label: string; icon: IconName; children?: { id: PageId; label: string }[] };

const pages: NavPage[] = [
  { id: "live", label: "Live", icon: "live" },
  { id: "profile", label: "Profile", icon: "profile" },
  {
    id: "builds",
    label: "Builds",
    icon: "builds",
    children: [
      { id: "builds", label: "Build explorer" },
      { id: "builds-best", label: "Best builds" },
      { id: "builds-high-elo", label: "High elo builds" },
    ],
  },
  {
    id: "meta",
    label: "Meta",
    icon: "meta",
    children: [
      { id: "meta", label: "Heroes" },
      { id: "meta-items", label: "Items" },
      { id: "meta-matchups", label: "Matchups" },
    ],
  },
  { id: "settings", label: "Settings", icon: "settings" },
];

/** The group a page belongs to: a page with sub-pages, or the page itself. */
const groupOf = (id: PageId): PageId => pages.find((p) => p.id === id || p.children?.some((c) => c.id === id))?.id ?? id;

const statusText: Record<GamePhase, string> = {
  NotRunning: "Deadlock not running",
  MainMenu: "In the main menu",
  Hideout: "In the hideout",
  PartyHideout: "In the hideout with a party",
  InQueue: "In queue",
  MatchIntro: "Match loading",
  InMatch: "In match",
  PostMatch: "Match over",
  Spectating: "Spectating",
};

const isOverlay = getCurrentWindow().label === "overlay";

export function App() {
  if (isOverlay) return <OverlayPage />;
  return <FirstStart />;
}

/** The setup on the first start (and when Settings asks for it), the app after that. */
function FirstStart() {
  const [setup, setSetup] = useState<boolean | null>(null);
  useEffect(() => {
    call<SettingsView>("get_settings").then((v) => setSetup(!v.setupDone), () => setSetup(false));
    const again = () => setSetup(true);
    window.addEventListener("statlock:setup", again);
    return () => window.removeEventListener("statlock:setup", again);
  }, []);
  if (setup == null) return null;
  if (setup) {
    return (
      <div className="setup-shell">
        <TitleBar />
        <SetupPage onDone={() => setSetup(false)} />
      </div>
    );
  }
  return <MainWindow />;
}

function MainWindow() {
  const game = useGameState();
  const inMatch = game?.phase === "InMatch" || game?.phase === "MatchIntro";
  const [page, setPage] = useState<PageId>("live");
  const [profileAccount, setProfileAccount] = useState<number | null>(null);
  const [buildPreset, setBuildPreset] = useState<BuildPreset | null>(null);
  const [buildHero, setBuildHero] = useState<number | null>(null);
  const [openGroups, setOpenGroups] = useState<PageId[]>([]);
  const [metaFilters, setMetaFilters] = useState<Filters>(defaultFilters);
  const toggleGroup = (id: PageId, open: boolean) =>
    setOpenGroups((groups) => (open ? [...new Set([...groups, id])] : groups.filter((g) => g !== id)));
  const mainRef = useRef<HTMLElement>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  useUpdateChecks();
  const update = useUpdateState();

  const openProfile = (accountId: number) => {
    setProfileAccount(accountId);
    setPage("profile");
  };
  const openBuilds = (preset: BuildPreset) => {
    setBuildPreset(preset);
    setBuildHero(preset.heroId);
    setPage("builds");
  };
  // Each page starts at the top, not where the last one was scrolled to.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [page, profileAccount]);
  useEffect(() => {
    if (pages.some((p) => p.id === groupOf(page) && p.children)) toggleGroup(groupOf(page), true);
  }, [page]);

  const status = game == null ? "Waiting for the game log" : statusText[game.phase];
  const running = game != null && game.phase !== "NotRunning";

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main navigation">
        <div className="brand" data-tauri-drag-region>
          <LogoMark />
          <span>Statlock</span>
        </div>
        <div className="nav-list">
          {pages.map((p) =>
            p.children ? (
              <div key={p.id} className="nav-group">
                <button
                  type="button"
                  className="nav"
                  aria-expanded={openGroups.includes(p.id)}
                  aria-current={!openGroups.includes(p.id) && groupOf(page) === p.id ? "page" : undefined}
                  onClick={() => {
                    // Opens the list on the explorer; a second click folds it away again.
                    const open = openGroups.includes(p.id);
                    if (open && groupOf(page) === p.id) {
                      toggleGroup(p.id, false);
                    } else {
                      toggleGroup(p.id, true);
                      if (groupOf(page) !== p.id) setPage(p.id);
                    }
                  }}
                >
                  <Icon name={p.icon} size={18} />
                  <span>{p.label}</span>
                  <span className={`nav-chevron${openGroups.includes(p.id) ? " open" : ""}`} aria-hidden="true">
                    <Icon name="chevron" size={14} />
                  </span>
                </button>
                {openGroups.includes(p.id) && (
                  <div className="nav-sub">
                    {p.children.map((c) => (
                      <button key={c.id} type="button" className="nav sub" aria-current={page === c.id ? "page" : undefined} onClick={() => setPage(c.id)}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                key={p.id}
                type="button"
                className="nav"
                aria-current={page === p.id ? "page" : undefined}
                onClick={() => {
                  // "Profile" in the sidebar always leads back to the own profile.
                  if (p.id === "profile") setProfileAccount(null);
                  setPage(p.id);
                }}
              >
                <Icon name={p.icon} size={18} />
                <span>{p.label}</span>
                {p.id === "live" && inMatch && <span className="badge live">Live</span>}
              </button>
            ),
          )}
        </div>
        <div className="sidebar-foot">
          <div className={`status${inMatch ? " live" : running ? " on" : ""}`}>
            <span className="status-dot" aria-hidden="true" />
            {status}
          </div>
          {(update.phase === "available" || update.phase === "downloading") && (
            <button
              type="button"
              className="btn primary tiny update-btn"
              disabled={update.phase === "downloading"}
              onClick={() => void installUpdate()}
              title="Downloads the new version, installs it and restarts Statlock"
            >
              {update.phase === "downloading"
                ? `Updating${update.progress != null ? ` ${Math.round(update.progress * 100)}%` : ""} …`
                : `Update to v${update.version}`}
            </button>
          )}
          <div className="credit">
            {version && <span className="num">Statlock v{version}</span>}
            <button type="button" className="credit-link" onClick={() => setTeamOpen(true)}>
              by the Statlock team and contributors
            </button>
          </div>
          <p>Data from deadlock-api.com. Not affiliated with Valve.</p>
        </div>
      </nav>
      <div className="main-col">
      <TitleBar />
      <main ref={mainRef}>
        {page === "live" && <LivePage game={game} onOpenProfile={openProfile} onOpenBuilds={openBuilds} />}
        {page === "profile" && (
          <ProfilePage accountId={profileAccount} onSelect={setProfileAccount} ownAccountId={game?.localAccountId ?? null} />
        )}
        {page === "builds" && <BuildsPage preset={buildPreset} heroId={buildHero} onHero={setBuildHero} />}
        {page === "builds-best" && <CommunityBuildsPage key="best" highElo={false} heroId={buildHero} onHero={setBuildHero} />}
        {page === "builds-high-elo" && <CommunityBuildsPage key="high-elo" highElo heroId={buildHero} onHero={setBuildHero} />}
        {page === "meta" && <MetaPage onOpenBuilds={openBuilds} filters={metaFilters} onFilters={setMetaFilters} />}
        {page === "meta-items" && <ItemsPage filters={metaFilters} onFilters={setMetaFilters} />}
        {page === "meta-matchups" && <MatchupsPage filters={metaFilters} onFilters={setMetaFilters} onOpenBuilds={openBuilds} />}
        {page === "settings" && <SettingsPage />}
      </main>
      </div>
      <TeamDialog open={teamOpen} version={version} onClose={() => setTeamOpen(false)} />
      <AutoLoadBuild game={game} />
    </div>
  );
}
