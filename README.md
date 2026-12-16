# Deadlock Companion

Eine Desktop-App für Deadlock in der Art von Blitz.gg, Porofessor oder MetaTFT, **ohne Overwolf**. Sie zeigt die Meta, Spielerprofile und während eines Matches die Spieler beider Teams mit Rang und Winrate.

- **Live:** erkennt Hauptmenü, Queue, Match und Post-Match aus der `console.log` des Spiels. Oben steht der Build für deinen Helden gegen das gegnerische Team, aufgeteilt in Lane, Mid Game, Late Game, Counter und Optional, dazu die Skill-Reihenfolge, mit „Copy build for Deadlock“: Der Build landet in der Zwischenablage und wird im Build-Editor des Spiels über dessen Paste-Knopf eingefügt. Zusätzlich schlägt die App den veröffentlichten Build vor, der am nächsten kommt (ID zum Kopieren). Darunter die 12 Spieler: Porträt, Rang, Winrate und KDA auf dem Helden, Main-Held, gemeinsame Spiele mit dir, Links zum Profil in der App und zu Steam.
- **Overlay:** randloses Fenster über dem Spiel, ohne Scrollen, nimmt dem Spiel nie den Fokus. Zeigt beide Teams und den Build (Lane, Mid, Late, Counter), mit Knopf zum Kopieren.
- **Profil:** öffnet automatisch das eigene Profil. Kacheln (Winrate, KDA, Souls pro Minute, Serie), Formkurve, letzte Matches inklusive der heutigen aus der `console.log`, Scoreboard je Match, meistgespielte Helden, häufigste Mitspieler, Steam-Link.
- **Builds:** Held, Gegner und Verbündete wählen, dann Skill-Reihenfolge, Kern- und situative Items je Spielphase, Items gegen das ganze Team und gegen einzelne Gegner, Matchup-Winrates und die erfolgreichsten Community-Builds.
- **Meta:** Tierliste aller Helden (Winrate, Pickrate, Filter nach Rang und Zeitraum), dazu je Held Kern-Items, Matchups und Partner.

Die Daten kommen von der Community-API [deadlock-api.com](https://deadlock-api.com). Sie ist **nicht von Valve**.

## Fair Play

Die App liest nur Dateien (`console.log`, Steams `libraryfolders.vdf`) und ruft nur `api.deadlock-api.com` auf. Sie liest keinen Spielspeicher, schleust nichts ins Spiel ein und verändert keine Spieldateien. Alles, was sie zeigt, ist öffentlich über die API abrufbar.

## Einrichtung

Voraussetzungen: Node.js 20 oder neuer, pnpm, Rust (stable) und WebView2 (bei Windows 10/11 dabei).

```powershell
pnpm install
pnpm app:dev      # App im Entwicklungsmodus
pnpm app:build    # Installer unter src-tauri/target/release/bundle
```

### Startoption `-condebug`

Ohne diese Option schreibt Deadlock keine `console.log` und die Live-Seite bleibt leer:

1. Steam → Bibliothek → Rechtsklick auf Deadlock → Eigenschaften
2. Unter „Startoptionen“ `-condebug` eintragen
3. Deadlock neu starten

Den Spielordner findet die App über Steam. Liegt Deadlock woanders, lässt er sich in den Einstellungen setzen.

### Optional: API-Key

Ohne Key erlaubt die API 6 Live-Abfragen pro Stunde und IP. Das reicht für eine pro Match. Einen Key liest die App nur aus der Umgebungsvariable und speichert ihn nicht:

```powershell
$env:DEADLOCK_API_KEY = "<dein key>"; pnpm app:dev
```

## Tests

```powershell
pnpm test:rust     # Parser-, Roster-, API- und Fixture-Tests
pnpm typecheck
pnpm test:web
```

Mitspielerliste gegen ein echtes, gerade laufendes Match testen (kostet einen der 6 Abrufe pro Stunde):

```powershell
cargo run --manifest-path src-tauri/Cargo.toml --bin roster_spike -- auto
```

## Grenzen

- Die Mitspielerliste kommt erst, wenn der Live-Broadcast läuft, also nach Matchbeginn mit kurzer Verzögerung. Eine Anzeige schon im Ladebildschirm wie bei Porofessor gibt es nicht.
- Der Rang ist der Stand nach dem letzten Ranked-Match eines Spielers.
- Das Overlay liegt nur im randlosen Fenstermodus über dem Spiel.
- deadlock-api.com übernimmt Matches mit bis zu einem Tag Verzögerung. Die App meldet eigene Matches nach Spielende an (abschaltbar in den Einstellungen) und zeigt sie bis dahin aus der `console.log` an. „Mit Steam abgleichen“ im Profil geht einmal pro Stunde.
- Den Build fügst du selbst im Spiel ein (Shop → Browse builds → Create new build → Paste → Save). Die App schreibt nichts ins Spiel; ändert Valve das Format, funktioniert der Knopf nicht mehr.
- Build-Empfehlungen sind Statistik, kein Rat eines Coaches: Items werden mit Käufen derselben Spielphase verglichen, was die Verzerrung zu teuren Late-Items mildert, aber nicht ganz beseitigt.
- Die App hängt komplett an deadlock-api.com. Fällt die API aus oder ändert sie sich, fehlen die Daten.

Details zu Aufbau, Endpunkten und Limits: [ARCHITECTURE.md](ARCHITECTURE.md).

## Lizenz

GPL-3.0. Teile des Log-Parsers stammen aus dem [Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager) (GPL-3.0). Die portierten Dateien nennen ihre Herkunft im Kopf.
