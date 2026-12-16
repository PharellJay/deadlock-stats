import { getCurrentWindow } from "@tauri-apps/api/window";
import { useState } from "react";
import { useGameState } from "./lib/live";
import { BuildsPage } from "./pages/Builds";
import { LivePage, type BuildPreset } from "./pages/Live";
import { MetaPage } from "./pages/Meta";
import { OverlayPage } from "./pages/Overlay";
import { ProfilePage } from "./pages/Profile";
import { SettingsPage } from "./pages/Settings";

type PageId = "live" | "profile" | "builds" | "meta" | "settings";

const pages: { id: PageId; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "profile", label: "Profile" },
  { id: "builds", label: "Builds" },
  { id: "meta", label: "Meta" },
  { id: "settings", label: "Settings" },
];

const isOverlay = getCurrentWindow().label === "overlay";

export function App() {
  if (isOverlay) return <OverlayPage />;
  return <MainWindow />;
}

function MainWindow() {
  const game = useGameState();
  const inMatch = game?.phase === "InMatch" || game?.phase === "MatchIntro";
  const [page, setPage] = useState<PageId>("live");
  const [profileAccount, setProfileAccount] = useState<number | null>(null);
  const [buildPreset, setBuildPreset] = useState<BuildPreset | null>(null);

  const openProfile = (accountId: number) => {
    setProfileAccount(accountId);
    setPage("profile");
  };
  const openBuilds = (preset: BuildPreset) => {
    setBuildPreset(preset);
    setPage("builds");
  };

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main navigation">
        <div className="brand">
          Deadlock Companion
          <small>Stats without Overwolf</small>
        </div>
        {pages.map((p) => (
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
            {p.label}
            {p.id === "live" && inMatch && <span className="pill live">Match</span>}
          </button>
        ))}
        <div className="sidebar-footer">Data: deadlock-api.com (not affiliated with Valve)</div>
      </nav>
      <main>
        {page === "live" && <LivePage game={game} onOpenProfile={openProfile} onOpenBuilds={openBuilds} />}
        {page === "profile" && (
          <ProfilePage accountId={profileAccount} onSelect={setProfileAccount} ownAccountId={game?.localAccountId ?? null} />
        )}
        {page === "builds" && <BuildsPage preset={buildPreset} />}
        {page === "meta" && <MetaPage onOpenBuilds={openBuilds} />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
