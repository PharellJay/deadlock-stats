import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { AutoLoadBuild } from "./components/AutoLoadBuild";
import { ProjectLinks } from "./components/ProjectLinks";
import { TitleBar } from "./components/TitleBar";
import { Icon, LogoMark, type IconName } from "./components/ui";
import { type GamePhase } from "./lib/api";
import { useCurrentHero } from "./lib/assets";
import { useRecorderState } from "./lib/recordingData";
import { useGameState, useLastHero, useSettingsQuery } from "./lib/live";
import { defaultFilters, type Filters } from "./lib/filters";
import { LivePage, type BuildPreset } from "./pages/Live";
import type { ProfileSection } from "./pages/Profile";
import type { SettingsSection } from "./pages/Settings";
import { OverlayPage } from "./pages/Overlay";
import { installUpdate, useUpdateChecks, useUpdateState } from "./lib/updater";

/**
 * Pages other than Live load on first use: the overlay window and a start on Live don't parse
 * code for pages they never show. The chunks come from disk, so the wait is a few milliseconds.
 */
function lazyPage<P>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => ({ default: await load() }));
}
const loadProfile = () => import("./pages/Profile");
const loadBuilds = () => import("./pages/Builds");
const loadCommunityBuilds = () => import("./pages/CommunityBuilds");
const loadMeta = () => import("./pages/Meta");
const loadItems = () => import("./pages/Items");
const loadMatchups = () => import("./pages/Matchups");
const loadRecordings = () => import("./pages/Recordings");
const loadSettings = () => import("./pages/Settings");
const ProfilePage = lazyPage(() => loadProfile().then((m) => m.ProfilePage));
const BuildsPage = lazyPage(() => loadBuilds().then((m) => m.BuildsPage));
const CommunityBuildsPage = lazyPage(() => loadCommunityBuilds().then((m) => m.CommunityBuildsPage));
const MetaPage = lazyPage(() => loadMeta().then((m) => m.MetaPage));
const ItemsPage = lazyPage(() => loadItems().then((m) => m.ItemsPage));
const MatchupsPage = lazyPage(() => loadMatchups().then((m) => m.MatchupsPage));
const RecordingsPage = lazyPage(() => loadRecordings().then((m) => m.RecordingsPage));
const SettingsPage = lazyPage(() => loadSettings().then((m) => m.SettingsPage));

/** Chunks behind each sidebar entry. Pointing at an entry starts loading it, so the click finds it parsed. */
const pageChunks: Partial<Record<string, () => Promise<unknown>>> = {
  profile: loadProfile,
  builds: loadBuilds,
  "builds-best": loadCommunityBuilds,
  "builds-high-elo": loadCommunityBuilds,
  meta: loadMeta,
  "meta-items": loadItems,
  "meta-matchups": loadMatchups,
  "profile-strengths": loadProfile,
  "profile-heroes": loadProfile,
  "profile-deaths": loadProfile,
  "profile-next": loadProfile,
  recordings: loadRecordings,
  settings: loadSettings,
  "settings-game": loadSettings,
  "settings-recording": loadSettings,
};
function preloadPage(target: EventTarget) {
  const id = target instanceof Element ? target.closest<HTMLElement>("[data-page]")?.dataset.page : undefined;
  if (id) void pageChunks[id]?.();
}
const SetupPage = lazyPage(() => import("./pages/Setup").then((m) => m.SetupPage));
const TeamDialog = lazyPage(() => import("./components/TeamDialog").then((m) => m.TeamDialog));

type PageId =
  | "live"
  | "profile"
  | "profile-strengths"
  | "profile-heroes"
  | "profile-deaths"
  | "profile-next"
  | "builds"
  | "builds-best"
  | "builds-high-elo"
  | "meta"
  | "meta-items"
  | "meta-matchups"
  | "recordings"
  | "settings"
  | "settings-game"
  | "settings-recording";

type NavPage = { id: PageId; label: string; icon: IconName; children?: { id: PageId; label: string }[] };

const pages: NavPage[] = [
  { id: "live", label: "Live", icon: "live" },
  {
    id: "profile",
    label: "Profile",
    icon: "profile",
    children: [
      { id: "profile", label: "Overview" },
      { id: "profile-strengths", label: "Strengths" },
      { id: "profile-heroes", label: "Heroes" },
      { id: "profile-deaths", label: "Deaths" },
      { id: "profile-next", label: "Next rank" },
    ],
  },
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
  { id: "recordings", label: "Recordings", icon: "recordings" },
  {
    id: "settings",
    label: "Settings",
    icon: "settings",
    children: [
      { id: "settings", label: "General" },
      { id: "settings-game", label: "Game" },
      { id: "settings-recording", label: "Recording" },
    ],
  },
];

/** Pages of one component: it stays mounted between them and keeps what is picked and loaded. */
const profileSections: Partial<Record<PageId, ProfileSection>> = { profile: "overview", "profile-strengths": "strengths", "profile-heroes": "heroes", "profile-deaths": "deaths", "profile-next": "next" };
const settingsSections: Partial<Record<PageId, SettingsSection>> = { settings: "general", "settings-game": "game", "settings-recording": "recording" };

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
  const settings = useSettingsQuery();
  // Set once the setup is asked for again or finished; until then the stored flag decides.
  const [forced, setForced] = useState<boolean | null>(null);
  useEffect(() => {
    const again = () => setForced(true);
    window.addEventListener("statlock:setup", again);
    return () => window.removeEventListener("statlock:setup", again);
  }, []);
  if (forced == null && settings.isPending) return null;
  const setup = forced ?? (settings.data ? !settings.data.setupDone : false);
  if (setup) {
    return (
      <div className="setup-shell">
        <TitleBar />
        <Suspense fallback={null}>
          <SetupPage onDone={() => setForced(false)} />
        </Suspense>
      </div>
    );
  }
  return <MainWindow />;
}

function MainWindow() {
  const game = useGameState();
  const recorder = useRecorderState();
  const inMatch = game?.phase === "InMatch" || game?.phase === "MatchIntro";
  const [page, setPage] = useState<PageId>("live");
  const [profileAccount, setProfileAccount] = useState<number | null>(null);
  const [buildPreset, setBuildPreset] = useState<BuildPreset | null>(null);
  const [buildHero, setBuildHero] = useState<number | null>(null);
  // Until a hero is picked, Builds opens on the hero in game, else the one last played.
  const currentHero = useCurrentHero(game);
  const lastHero = useLastHero(game?.localAccountId ?? null);
  const shownBuildHero = buildHero ?? currentHero?.id ?? lastHero;
  // One group at a time is folded out, so the sidebar never needs scrolling.
  const [unfolded, setUnfolded] = useState<PageId | null>(null);
  const [metaFilters, setMetaFilters] = useState<Filters>(defaultFilters);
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
  const openGroup = (id: PageId) => {
    // "Profile" in the sidebar always leads back to the own profile.
    if (id === "profile") setProfileAccount(null);
    setPage(id);
  };
  const openSub = (id: PageId) => {
    // Another player stays on screen from page to page; a second click on the open page leads back to the own profile.
    if (id === page && profileSections[id]) setProfileAccount(null);
    setPage(id);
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
  useEffect(() => setUnfolded(groupOf(page)), [page]);

  const profileSection = profileSections[page];
  const settingsSection = settingsSections[page];
  const status = game == null ? "Waiting for the game log" : statusText[game.phase];
  const running = game != null && game.phase !== "NotRunning";

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main navigation">
        <div className="brand" data-tauri-drag-region>
          <LogoMark />
          <span>Deadlock Stats</span>
        </div>
        <div className="nav-list" onPointerOver={(e) => preloadPage(e.target)} onFocus={(e) => preloadPage(e.target)}>
          {pages.map((p) =>
            p.children ? (
              <div key={p.id} className="nav-group">
                <button
                  type="button"
                  className="nav"
                  data-page={p.id}
                  aria-expanded={unfolded === p.id}
                  aria-current={unfolded !== p.id && groupOf(page) === p.id ? "page" : undefined}
                  onClick={() => {
                    // Opens the group on its first page; a second click folds it away again.
                    if (groupOf(page) !== p.id) openGroup(p.id);
                    else setUnfolded(unfolded === p.id ? null : p.id);
                  }}
                >
                  <Icon name={p.icon} size={18} />
                  <span>{p.label}</span>
                  <span className={`nav-chevron${unfolded === p.id ? " open" : ""}`} aria-hidden="true">
                    <Icon name="chevron" size={14} />
                  </span>
                </button>
                {unfolded === p.id && (
                  <div className="nav-sub">
                    {p.children.map((c) => (
                      <button key={c.id} type="button" className="nav sub" data-page={c.id} aria-current={page === c.id ? "page" : undefined} onClick={() => openSub(c.id)}>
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
                data-page={p.id}
                aria-current={page === p.id ? "page" : undefined}
                onClick={() => setPage(p.id)}
              >
                <Icon name={p.icon} size={18} />
                <span>{p.label}</span>
                {p.id === "live" && inMatch && <span className="badge live">Live</span>}
                {p.id === "recordings" && recorder?.phase === "recording" && <span className="badge rec">Rec</span>}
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
              title="Downloads the new version, installs it and restarts Deadlock Stats"
            >
              {update.phase === "downloading"
                ? `Updating${update.progress != null ? ` ${Math.round(update.progress * 100)}%` : ""} …`
                : `Update to v${update.version}`}
            </button>
          )}
          <div className="credit">
            {version && <span className="num">Deadlock Stats v{version}</span>}
            <button type="button" className="credit-link" onClick={() => setTeamOpen(true)}>
              Team and contributors
            </button>
            <ProjectLinks />
          </div>
          <p>Data from deadlock-api.com. Not affiliated with Valve.</p>
        </div>
      </nav>
      <div className="main-col">
      <TitleBar />
      <main ref={mainRef}>
        <Suspense fallback={null}>
        {page === "live" && <LivePage game={game} onOpenProfile={openProfile} onOpenBuilds={openBuilds} onSettings={() => setPage("settings-game")} />}
        {profileSection && (
          <ProfilePage accountId={profileAccount} section={profileSection} onSection={(s) => setPage(s === "overview" ? "profile" : `profile-${s}`)} onSelect={setProfileAccount} ownAccountId={game?.localAccountId ?? null} />
        )}
        {page === "builds" && <BuildsPage preset={buildPreset} heroId={shownBuildHero} onHero={setBuildHero} />}
        {page === "builds-best" && <CommunityBuildsPage key="best" highElo={false} heroId={shownBuildHero} onHero={setBuildHero} />}
        {page === "builds-high-elo" && <CommunityBuildsPage key="high-elo" highElo heroId={shownBuildHero} onHero={setBuildHero} />}
        {page === "meta" && <MetaPage onOpenBuilds={openBuilds} filters={metaFilters} onFilters={setMetaFilters} />}
        {page === "meta-items" && <ItemsPage filters={metaFilters} onFilters={setMetaFilters} />}
        {page === "meta-matchups" && <MatchupsPage filters={metaFilters} onFilters={setMetaFilters} onOpenBuilds={openBuilds} />}
        {page === "recordings" && <RecordingsPage ownAccountId={game?.localAccountId ?? null} onSettings={() => setPage("settings-recording")} />}
        {settingsSection && <SettingsPage section={settingsSection} />}
        </Suspense>
      </main>
      </div>
      {teamOpen && (
        <Suspense fallback={null}>
          <TeamDialog open version={version} onClose={() => setTeamOpen(false)} />
        </Suspense>
      )}
      <AutoLoadBuild game={game} />
    </div>
  );
}
