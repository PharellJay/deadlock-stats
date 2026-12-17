# Architektur

Statlock ist eine Tauri-2-App (Rust + React/TypeScript). Kein Overwolf und kein Eingriff ins Spiel: Die App liest nur die `console.log` des Spiels und ruft die Community-API [deadlock-api.com](https://deadlock-api.com) auf (nicht von Valve).

## Datenfluss

```
Deadlock (-condebug)
   │ schreibt
   ▼
<Spiel>/game/citadel/console.log ──► log::watcher (Rust, pollt alle 100 ms)
                                        │ log::parser → GameState
                                        │ Event "game-state"
                                        ▼
                                     roster::track (Hintergrund, Retries) ──► api.deadlock-api.com
                                        │ Event "live-roster"
                                        ▼
                                     React (Live-Seite, Overlay-Fenster)
log::watcher ── Match beendet ──► matches.rs (local_matches.json) ── meldet ──► /v1/matches/metadata
React (Meta, Profil) ── invoke("api_get", "/v1/…") ──► api.rs (Cache, Limits) ──► api.deadlock-api.com
```

Alle HTTP-Anfragen laufen über Rust (`api.rs`; `github.rs` für die öffentlichen GitHub-Profile des Teams im Team-Dialog: ohne Token, 60 Anfragen pro Stunde und IP, für die Sitzung gecacht, ein 403/429 sperrt bis `x-ratelimit-reset` bzw. Retry-After). Das Frontend hat per CSP keinen Netzwerkzugriff außer IPC und lädt nur Bilder von den Asset-Hosts und Profilbilder von `avatars.githubusercontent.com` (für Beitragende nur das Bild, ohne API-Anfrage).

## Module

| Datei | Aufgabe |
|---|---|
| `src-tauri/src/log/patterns.rs`, `parser.rs`, `state.rs` | Aus dem Fork portiert (`deadlock-mod-manager/packages/deadlock-discord-presence/src-rs`, GPL-3.0). Erkennt Spielphase, Modus, Held, Party, eigene Account-ID und **neu** die Match-ID aus `Lobby … for Match … created`. Den Helden nennt das Log nur über den Modellordner (`models/heroes_wip/geist/…`); `heroByCodename` (`src/lib/assets.ts`) sucht ihn per Klassenname (`hero_geist`, auch ohne Suffix wie bei `kelvin_v2`) und sonst per Modellordner aus `models.hero_select` der API. Ohne Letzteres fehlten am 16.12.2026 sieben Helden: Lady Geist (`geist` = `hero_ghost`), Abrams (`abrams`), McGinnis (`mcginnis`), Grey Talon (`archer`), Mo & Krill (`digger`), Ivy (`ivy`), Pocket (`pocket`). |
| `src-tauri/src/log/watcher.rs` | Liest angehängte Bytes, puffert halbe Zeilen und erkennt einen neu geschriebenen Log (Spielstart) daran, dass die Datei kleiner wird. |
| `src-tauri/src/api.rs` | GET nur auf `/v1/…`, Cache im Speicher je Pfad, höchstens 4 ungecachte Anfragen gleichzeitig, bei 429/503/504 Sperre bis `Retry-After`. Optionaler Key aus `DEADLOCK_API_KEY` als Header `X-API-KEY`. |
| `src-tauri/src/roster.rs` | Mitspielerliste eines Matches (siehe unten). Ein Hintergrund-Task folgt dem Spielstatus, versucht es bei unvollständiger Liste bis zu 15-mal (15–60 s Abstand) und schickt das Ergebnis an alle Fenster. |
| `src-tauri/src/matches.rs` | Eigene, beendete Matches aus dem Log (Held, Modus, Zeit aus den Zeilenstempeln). Meldet sie an deadlock-api.com, bis die API sie kennt. Idee aus `deadlock-mod-manager` (`ingest_tool::utils::report_ended_match`). |
| `src-tauri/src/steam.rs` | Findet Deadlock über `steamapps/libraryfolders.vdf`. |
| `src-tauri/src/settings.rs` | `settings.json` im App-Konfigordner: Spielpfad, Match-Meldung, automatisches Laden, ob die Einrichtung beim ersten Start erledigt ist (`setupDone`). |
| `src-tauri/src/launchoptions.rs` | Deadlocks Steam-Startoptionen (`userdata/<konto>/config/localconfig.vdf`, `… › apps › 1422450 › LaunchOptions`). Liest sie für die Anzeige; auf Klick schließt es Deadlock (nur nach Rückfrage, `taskkill`/`pkill`, erst sanft, nach 15 s hart) und Steam (`steam -shutdown`, wartet bis 60 s), weil Steam die Datei beim Beenden neu schreibt, sichert sie nach `<config>/backups/`, ergänzt `-condebug` (nur dieser eine Wert ändert sich) und startet Steam wieder. Konto: das aus `console.log`, sonst das zuletzt angemeldete aus `loginusers.vdf` („MostRecent“ oder neuester „Timestamp“). Der Deadlock Mod Manager setzt `-condebug` nur beim Start über seinen Play-Knopf und fasst die Datei nie an. |
| `src-tauri/src/heronames.rs` | Heldennamen in allen Sprachen des Spiels aus dessen Übersetzungsdateien, für die Gegnerliste des Mods. Lädt beim ersten Gebrauch und erneut, wenn ein Name unbekannt ist (höchstens einmal pro Minute). |
| `src-tauri/src/autostart.rs` | Start beim Anmelden: Windows `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (Wert „Statlock“, direkt über advapi32), Linux `~/.config/autostart/statlock.desktop`, macOS `~/Library/LaunchAgents`. Mit `--autostart` gestartet, öffnet sich das Fenster minimiert. Ob es an ist, liest die App aus dem System, nicht aus `settings.json`. |
| `src/pages/Setup.tsx` | Einrichtung beim ersten Start in vier Schritten (Spielordner, `-condebug`, Build-Lader, Autostart und Match-Meldung); nutzt dieselben Panels wie die Einstellungen und lässt sich dort erneut starten. |
| `src-tauri/src/bin/roster_spike.rs` | Kommandozeilen-Test für den Live-Abruf. |
| `src/lib/abilityOrder.ts` | Wählt die Skill-Reihenfolge aus der Statistik und übersetzt sie ins Build-Format. |
| `src/lib/builds.ts` | Build-Logik: Items je Phase, Konter-Items, Matchups, Community-Builds. `useRecommendedBuild` baut daraus einen Build (Lane, Mid, Late, Counter, Optional, jedes Item einmal), `useClosestBuilds` sucht den veröffentlichten Build mit der besten Übereinstimmung. |
| `src/pages/*` | Live, Profil, Builds, Meta, Einstellungen, Overlay. |

## Genutzte Endpunkte

Geprüft gegen `https://api.deadlock-api.com/openapi.json` (Stand 15.12.2026).

| Endpunkt | Wofür | Limit laut Doku | Cache in der App |
|---|---|---|---|
| `/v1/assets/heroes`, `/items`, `/ranks` | Namen, Bilder, Ränge | – | 24 h |
| `/v1/analytics/hero-stats` | Tierliste | ClickHouse-Budget (geteilt) | 1 h (Server cacht auch 1 h) |
| `/v1/analytics/item-stats?hero_id=&min_bought_at_s=&max_bought_at_s=` | Items je Spielphase (3 Anfragen je Held) | ClickHouse-Budget | 1 h |
| `/v1/analytics/item-stats?hero_id=&enemy_hero_ids=<ein Held>` | Konter-Items, eine Anfrage je Gegner plus eine ohne Filter | ClickHouse-Budget | 1 h |
| `/v1/analytics/hero-build-stats?hero_ids=`, `/v1/builds?build_id=` | Community-Builds mit Namen und Items; Reiter „High elo builds“ mit `min_average_badge=91` (Phantom 1), 30 Tage, ab 100 Matches | ClickHouse-Budget / – | 1 h |
| `/v1/builds?hero_id=&sort_by=weekly_favorites&limit=100&only_latest=true` | Kandidaten für „Use it in game“ | – | 1 h |
| `/v1/analytics/ability-order-tree?hero_id=&min_matches=100` | Skill-Reihenfolge: Punkt für Punkt die häufigste Wahl; eine seltenere nur mit mindestens 30 % der Spiele und klar höherer Wilson-Untergrenze an derselben Stelle | ClickHouse-Budget | 1 h |
| `/v1/analytics/item-stats?hero_id=&bucket=imbued_ability` | Auf welche Fähigkeit Imbue-Items wie Quicksilver Reload gelegt werden (häufigstes Ziel, kommt auch in den kopierten Build) | ClickHouse-Budget | 1 h |
| `/v1/players/{id}/mate-stats`, `/enemy-stats` | „X× mit dir / gegen dich“, häufigste Mitspieler | ClickHouse-Budget | 10 min |
| `/v1/matches/{id}/metadata?disable_steam=true` | Scoreboard eines Matches | – | 10 min |
| `/v1/matches/metadata?match_ids=` | Eigene Matches melden (unbekannte landen in der Warteschlange) und frische Ergebnisse vor der Historie | ClickHouse-Budget (2,7×) | 10 min |
| `/v1/players/{id}/match-history?force_refetch=true` | „Refresh“ im Profil, höchstens 1× pro Stunde, sonst normal neu geladen | **1/h pro IP, 10/h global** | ersetzt den Historien-Cache |
| `/v1/players/steam?account_ids=&refresh=true` | „Refresh“ im Profil: Steam-Name und Avatar neu von Steam, höchstens alle 5 min | **3/min, 15/h pro IP** | ersetzt den Profil-Cache |
| `/v1/analytics/hero-counter-stats` | Matchups (ohne Hero-Filter, gilt für alle Helden) | ClickHouse-Budget | 1 h |
| `/v1/analytics/hero-synergy-stats` | Partner | ClickHouse-Budget | 1 h |
| `/v1/players/steam-search`, `/v1/players/steam` | Spielersuche, Profil | – | 10 min |
| `/v1/players/{id}/rank`, `/v1/players/rank?account_ids=` | Rang (Badge = Tier·10 + Subrang) | ClickHouse-Budget | 5 min |
| `/v1/players/{id}/match-history` | Letzte Matches | ClickHouse-Budget | 5 min |
| `/v1/players/hero-stats?account_ids=` | Hero-Stats, auch gebündelt für alle 12 Spieler | ClickHouse-Budget | 10 min |
| `/v1/matches/active?account_id=` | Roster, falls das Match unter den Top 200 ist | 100 req/s pro IP | 20 s |
| `/v1/matches/demo/live/query` (SSE) | Roster über den Live-Broadcast | Spectate ohne Key: **6/h pro IP, 300/h global**; mit Key 50/h pro Key | ganze Sitzung je Match-ID |

## Mitspielerliste (Roster)

1. Sobald die Live-Seite eine Match-ID hat, fragt `roster.rs` zuerst `/v1/matches/active?account_id=<eigene ID>`. Das kostet nichts, deckt aber nur die 200 meistgesehenen Matches ab.
2. Sonst läuft eine SQL-Abfrage über den Live-Broadcast:
   ```sql
   SELECT entity_index, "m_steamID", "m_iszPlayerName", "m_iTeamNum", "m_PlayerDataGlobal__m_nHeroID"
   FROM CCitadelPlayerController WHERE "m_steamID" IS NOT NULL
   ```
   Der Server streamt jede Zeile pro Tick. Deshalb bricht die App ab, sobald alle erwarteten Spieler (12, bei Street Brawl 8) einen Helden haben. Im Spike dauerte das 2,1 s bei 15 KiB.
3. Danach kommen zwei gebündelte Anfragen für alle Spieler: `/v1/players/rank` und `/v1/players/hero-stats`.

Schutz der Limits: Ohne Key erlaubt sich die App höchstens 5 verschiedene Matches pro Stunde, eins unter dem IP-Limit. Weitere Versuche für dasselbe Match zählen nicht neu, weil die API ein Match, das in der letzten Stunde gespectatet wurde, aus ihrem Cache liefert. Eine vollständige Liste wird für die Sitzung gespeichert.

## Build ins Spiel bringen

Deadlock speichert Builds beim Game Coordinator von Valve. Drei Wege wurden geprüft:

1. **Zwischenablage (umgesetzt).** Der Build-Editor des Spiels hat einen Paste-Knopf (`CitadelHudHeroBuildsPasteBuildFromClipboard` in `client.dll`). Er liest `base64(zstd(CMsgHeroBuild))`, das Format, das das Spiel beim Kopieren eines Builds selbst schreibt. `src/lib/buildCode.ts` erzeugt genau das:
   - Protobuf von Hand kodiert, Felder aus `citadel_gcmessages_common.proto` (SteamDatabase/GameTracking-Deadlock).
   - zstd als Frame mit unkomprimiertem Block. Das ist gültiges zstd, braucht keinen Kompressor und keine Abhängigkeit; Builds sind auf 16 kB begrenzt.
   - `hero_build_id` ungleich 0, sonst lehnt das Spiel den Code ab (deadlock-api/deadlock-api#699).
   - Kategorien Lane, Mid game, Late game (Spiel-eigene Namen `#Citadel_HeroBuilds_*`), Counter und Optional; die Zahlen stehen als Anmerkung am Item.
   - Kopiert wird über das Backend (`copy_text`, unter Windows `clip.exe`), weil das Overlay nie den Fokus hat und die Browser-Zwischenablage dann nicht schreibt.
   - Fähigkeiten-Reihenfolge in `details.ability_order`: je Punkt ein Eintrag, Freischalten `currency_type 2, delta -1`, Aufwertungen `currency_type 1, delta -1/-2/-5` (wie in veröffentlichten Builds).
   Geprüft: Python-zstd und `protoc --decode=CMsgHeroBuild` lesen den Code; `pnpm test:web` hält ihn fest. Der Paste im Spiel funktioniert (am 16.12.2026 im Spiel getestet).
2. **Veröffentlichter Build per ID (umgesetzt, Ausweichweg).** Tracklock „importiert“ Builds, indem ein eigenes Steam-Konto („Tracklock“, 48 Builds) sie beim Game Coordinator veröffentlicht. Das braucht ein Konto und einen Server. Die App sucht stattdessen unter den 100 beliebtesten aktuellen Builds des Helden den passendsten (Kern 1, Counter 1,5, Optional 0,5; F1 aus Abdeckung und Anteil; belegte Winrate bevorzugt).
3. **Direkt schreiben (zurückgestellt, Test vorbereitet).** Mit Steam-Login beim Game Coordinator speichern oder den Cache `Steam/userdata/<id>/1422450/remote/cfg/cached_hero_builds.kv3` umschreiben. Ein Steam-Login kommt nicht infrage. Zum Cache, am 16.12.2026 nur lesend untersucht:
   - Binär-KV3 Version 5, LZ4, Format `generic` (Aufbau nach ValveResourceFormat `BinaryKV3.cs`). Die Wurzel hat `LastUsedBuilds` (Held → Build-ID), `Favorites`, `Unpublished` und `SavedLastUsed`; die drei Listen sind Binär-Blobs.
   - Jeder Blob ist eine Hülle mit `CMsgHeroBuild` in Feld 1, also dasselbe Protobuf, das `buildCode.ts` schon schreibt. Der per Paste angelegte Build liegt unter `Unpublished` mit einer kleinen lokalen ID (2).
   - Ein Leser und Schreiber (Python, nur im Scratchpad, nicht im Repo) liest die Datei und schreibt sie mit identischen Puffern zurück; anders ist nur die Komprimierung (LZ4-Blöcke aus reinen Literalen, gültiges LZ4).
   - **Test im Spiel am 16.12.2026:** Ein zusätzlicher Build in `Unpublished` (lokale ID 3), geschrieben bei geschlossenem Spiel, **erscheint nach dem Start unter den eigenen Builds**. Ein erster Versuch schien zu scheitern, war aber falsch abgelesen. Ein Build, der bei laufendem Spiel dazukam, erschien nicht, auch nicht nach erneutem Öffnen des Shops: Das Spiel liest die Datei nur beim Start und schreibt sie aus seinem eigenen Stand zurück.
4. **Standard-Builds per Mod (getestet, funktioniert beim Start).** Das Spiel lädt die Builds von Valve („Default Lash Build“, ID 1022) aus `cfg/valve_builds.kv3` in `pak01` (`pak01_010.vpk`). Die Datei ist Text-KV3: je Held eine Liste aus `[Name, ID, #[CMsgHeroBuild als Hex]]`. Ein Mod `citadel/addons/pak90_dir.vpk` (VPK v1, Aufbau wie in DLGPS `mod/build.py`) mit dieser Datei plus einem zusätzlichen Lash-Build „Statlock VPK test“ (ID 1999) zeigte den Build im Spiel. Auch hier gilt: gelesen wird beim Start.
5. **Panorama-Mod „Build-Lader“ (eingebaut).** Panorama-Webanfragen sind abgeschaltet („AsyncWebRequest has been removed“), und die Netzwerk-Konsole (`-netconport`) gibt es nur im dedizierten Server, nicht im Client (getestet: kein Port offen). Importieren lässt sich ein Build nur über den Paste-Knopf des Spiels, also über die Zwischenablage. Deadlock lädt `citadel/addons/pakNN_dir.vpk` ohne Eintrag in `gameinfo.gi` (geprüft am 16.12.2026: der Eintrag fehlt, Mods laden trotzdem).
   - **Mod:** `src-tauri/buildmod/load_build.js` plus das vanilla Layout `citadel_shop_mods_build.xml` (GameTracking-Deadlock) mit einem `<include>`. `buildmod.rs` packt beides zur Laufzeit zu einer VPK (Aufbau wie DLGPS `mod/build.py`, byteweise gleich geprüft) und schreibt sie nach `addons`, in den höchsten freien Platz `pak99` bis `pak90`. Nummern, die irgendein Dateiname im Ordner trägt (auch abgeschaltete Mods `<id>_pakNN_dir.vpk`), gelten als belegt. Ein installierter Mod wird an `panorama/scripts/statlock` im Verzeichnisbaum erkannt und an Ort und Stelle aktualisiert. Läuft das Spiel, ist die Datei gesperrt.
   - **Ablauf im Spiel:** Der Knopf „Load Statlock build“ steht vor dem Paste-Knopf. Zuerst schreibt der Mod „[Statlock] want build (auto)“ bzw. „(button)“ ins `console.log` und wartet bis zu 5 s, bis ein Build-Code in der Zwischenablage liegt (gelesen über ein verstecktes `TextEntry` mit `TextEntryInsertFromClipboard`). Kommt keiner, bricht er ab, ohne den Shop anzufassen; per Knopf nimmt er dann einen Build-Code, der schon in der Zwischenablage liegt (von Hand kopiert). Dann öffnet er die Build-Liste (`CitadelHudHeroBuildsToggleFavoriteSelector`), wählt den Build, dessen Name auf „(Statlock)“ endet (Ereignis `Activated` auf dem Listeneintrag), löscht weitere Statlock-Builds des Helden (`CitadelHudHeroBuildsDeleteSelectedBuild`, nur wenn der gewählte Build ein Statlock-Build ist) und löst `…EditSelectedBuild` bzw. `…CreateNewBuild`, `…PasteBuildFromClipboard` und `…SaveEdits` aus. Ergibt das Einfügen keinen Statlock-Build, `…DiscardEdits` und `…DiscardEditsConfirmed`. Zum Schluss „[Statlock] done ok“ oder „done failed“. Ist die Liste leer, obwohl ein eigener Build gewählt ist, versucht er es nach 0,5 s einmal erneut (das Spiel füllt die Liste beim ersten Öffnen des Shops erst). Ist der Standard-Build des Spiels gewählt („Default … Build“), ist eine leere Liste normal und er legt gleich einen neuen Build an; eine Liste, die angezeigt wird und 0,3 s leer bleibt, gilt als leer. Die Ereignisnamen stehen in `client.dll`; die Layouts nennen nur einen Teil davon.
   - **Automatisch:** einmal pro Match, erkannt an der Spieluhr (TopBar `GameTime`, Startzeit = jetzt − Uhr), sobald der Shop offen ist (geprüft alle 0,1 s). Build-Anfrage und Build-Liste laufen gleichzeitig; ist schon der Statlock-Build gewählt, bleibt die Liste zu. Automatisch wartet der Mod bei offenem Shop bis zu 30 s auf den Build (Statlock rechnet dann womöglich noch die Konter) und zeigt neben dem Knopf eine Statuszeile; wird der Shop dabei geschlossen, bricht er ab („the shop was closed“) und versucht es beim nächsten Öffnen erneut. Per Knopf wartet er 5 s. Während der Mod wartet, fragt der Knopf nur erneut bei Statlock nach. Vorladen bei geschlossenem Shop (Version 4 und 5) taugt nicht: „Neuen Build anlegen“ öffnet den Editor dann sichtbar mitten im Spiel, und der geschlossene Shop zeigte noch den Build des Helden aus dem Hideout („Default Lady Geist Build“ statt Abrams), sodass der Mod das Einfügen für gescheitert hielt und der Dialog „Discard Changes“ stehen blieb. Läuft die Spieluhr rückwärts (neues Match, auch beim Wechsel aus dem Hideout, der ebenfalls Uhr und Shop hat), setzt der Mod den Match-Zustand zurück und bricht ein Warten ab („done failed: a new match started“). In Version 4 wartete der Mod sonst 120 s auf einen Build für den Hideout und war im echten Match so lange blockiert. Ein gescheiterter Versuch wird frühestens 2 s später wiederholt, und nur bei offenem Shop. Bei Version 1 scheiterte der erste Versuch am 16.12.2026 im Online-Match: Beim ersten Öffnen des Shops war die Build-Liste noch leer, der Mod legte einen neuen Build an, und der Editor öffnete nicht (übrig blieb ein leerer, ungespeicherter „New Drifter Build“); der nächste Versuch 48 s später klappte. Version 2 wartete 2 s nach dem Öffnen und prüfte eine leere Liste zweimal nach (je 2,5 s); bei einem Helden ohne eigene Builds dauerte das Laden so rund 12 s. Version 3 brauchte im Test vom ersten Versuch bis „done ok“ etwa 1 s. Seit Version 6 liest die App das Log alle 100 ms.
   - **Gegnerteam aus dem Spiel (ab Version 10):** Damit die Konter vor dem ersten Kauf feststehen, liest der Mod jede Sekunde die Heldenleiste (`TopBar` → `TeamFriendly`/`TeamEnemy` → `PlayersContainer` → `TopBarPlayerN`). Das eigene Team ist die Liste mit dem Eintrag der Klasse `LocalPlayer`; die Seite wechselt (im Online-Test lag der eigene Eintrag unter `TeamEnemy`). Den Helden nennt das letzte Label der Zeile unter `PlayerNameNWContainer` als Text („Abrams“, manchmal in Großbuchstaben); das Label davor ist der Spielername und wird nie gelesen. Der Mod loggt „[Statlock] enemies 6/6: Abrams, …“ bei jeder Änderung und alle 30 s. Die App nimmt die Zeile nur während eines Matches an (der Hideout hat auch eine Heldenleiste); ein Team, das außerhalb des Matches oder im letzten Match in der Leiste stand, nimmt sie im neuen Match nicht an, denn zu Matchbeginn zeigt die Leiste noch kurz den Bot des Hideouts („Abrams 1/1“) oder das alte Team (gesehen am 17.12.2026), hält sie in `autoload.rs` (`ModTeam`, Befehl `get_mod_team`, Event `mod-team`) und `useMatchTeams` (`src/lib/enemies.ts`) bevorzugt sie vor dem Live-Stream; Heldennamen ordnet `heroByName` ohne Groß-/Kleinschreibung zu. **Spielsprache (ab Version 12):** Die Leiste zeigt den Namen in der Sprache des Clients („ПЕЛЕНА“ für Haze). `heronames.rs` liest dafür die Übersetzungsdateien des Spiels (`game/citadel/resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_<sprache>.txt`, nur lesend, 29 Sprachen), baut daraus übersetzter Name → Token (`hero_haze`) → englischer Name und übersetzt die Gegnerliste, bevor sie an die Oberfläche geht; Groß-/Kleinschreibung, „ß“ und das türkische „İ“ werden angeglichen. Passt eine Übersetzung auf mehrere Helden (französisch „Céleste“ ist Celeste und der unveröffentlichte Skyrunner), gehen alle als „Skyrunner|Celeste“ weiter, und `heroByName` nimmt den ersten spielbaren. Bis Version 11 verwarf der Mod Namen ohne lateinischen Buchstaben ganz. Herausgefunden mit Testläufen am 16.12.2026: Panorama bietet keine Spiel-API (global nur `$`, `panorama`, Sound-Funktionen; `Function(…)` ist verboten), `CitadelHeroImage` hat nur `SetHeroID`, keine CSS-Klasse und kein Attribut nennt den Helden, wohl aber das Label. Die Namen stehen 3 s nach Spielbeginn in der Leiste.
   - **App:** `AutoLoadBuild.tsx` gibt im Match den Build an `offer_live_build`, sobald das gegnerische Team vollständig ist (aus dem Spiel über den Mod, sonst aus dem Live-Stream), spätestens nach 90 s ohne Konter; `autoload.rs` hält ihn bereit, solange der Mod installiert ist. Liest der Log-Watcher „want build“ (bei „(auto)“ nur, wenn automatisches Laden an ist), sichert `autoload.rs` die Zwischenablage (`clipboard.rs`, unter Windows direkt über user32, Unicode), legt den Build darauf (liegt noch keiner bereit, merkt sie sich die Anfrage 30 s lang und antwortet, sobald `offer_live_build` den Build bringt) und gibt dem Spieler seinen Inhalt zurück, sobald „[Statlock] done …“ im Log steht, spätestens nach 45 s oder am Matchende, außer er hat inzwischen selbst etwas kopiert. Unter Windows sichert `clipboard::save` jedes Format der Zwischenablage als Bytes (Bilder als DIB, Dateien als `CF_HDROP`, HTML und Text; Bitmap- und Metafile-Handles baut Windows beim Zurücklegen daraus neu) und legt alle wieder zurück; über 256 MB lädt Statlock keinen Build. Unter Linux und macOS lässt sich nur Text zurücklegen; hält die Zwischenablage dort etwas anderes, legt Statlock nichts darauf. Im Test am 16.12.2026 (Mod v10) lag ein Screenshot in der Zwischenablage, Statlock verweigerte deshalb jeden Build, und der Mod blieb bei „loading the build“ hängen; das führte zum Sichern aller Formate. So ist die Zwischenablage nur wenige Sekunden belegt (Log-Abfrage alle 100 ms).
   - Am 16.12.2026 im Spiel getestet (Prototyp v3): automatisches Laden, Laden per Knopf bei fremdem und bei Statlock-Build, fremder Text in der Zwischenablage (Editor wird wieder verlassen). Ein Klick direkt während des Neuaufbaus kam nicht an.
   - **Andere Kanäle, geprüft am 16.12.2026 mit zwei Test-Mods (`pak90`, danach entfernt):** Panorama hat keine Datei-, Convar- oder Speicher-API. `exec` einer cfg über `CitadelConCommand` zeigte keine Wirkung, ein versteckter Einstellungs-Regler gab den Convar-Wert leer zurück. Die Chromium-Ansicht (`CitadelHTMLPanel`) lädt `https://`, aber weder `http://127.0.0.1` noch `http://localhost` (bleibt auf `about:blank`, der Testserver bekam keine Anfrage). Lose Layout-Dateien unter `game/citadel/panorama/layout/` liest `BLoadLayout` auch im Online-Match, neue Dateinamen etwa 3 s nach dem Schreiben; eine geänderte Datei bleibt dagegen in der alten Fassung im Speicher. Der Mod kann die Zwischenablage selbst lesen (`TextEntryInsertFromClipboard`) und schreiben (`CopyStringToClipboard` mit zwei Werten: Text und ein Localization-Token, leer geht). Gewählt wurde die Absprache über `console.log` statt eines Dateikanals: Sie braucht keine Schreibzugriffe ins Spielverzeichnis zur Laufzeit, und Statlock kann Bilder in der Zwischenablage erkennen und schonen, der Mod nicht.

Folge: Wege 3 und 4 bringen Builds nur zum nächsten Spielstart ins Spiel und sind nicht eingebaut. Weg 5 lädt zur Laufzeit und ist als Option eingebaut (Settings › Load builds in game, Entscheidung des Nutzers vom 16.12.2026).

## Was aus dem Fork übernommen wurde

- Regex-Muster, Parser-Logik und die meisten Tests aus `packages/deadlock-discord-presence/src-rs` (GPL-3.0). Deshalb steht dieses Projekt unter GPL-3.0. Jede portierte Datei sagt im Kopf, woher sie stammt und was geändert wurde.
- Nicht übernommen: Discord-IPC, `HeroDataStore` (Helden löst jetzt das Frontend über die API-Assets auf), Prozesserkennung über `sysinfo` (siehe Grenzen) und der Steam-GC-Client aus `deadlock-match-sync`. Den braucht Phase 1 nicht.

## Bekannte Grenzen

- **Spiel läuft?** Ohne Prozessabfrage gilt: Ein Log, das seit 15 Minuten nicht geschrieben wurde, heißt „Spiel läuft nicht“. Ein normales Beenden steht als Zeile im Log und wird sofort erkannt.
- **Broadcast-Verzögerung:** Der Live-Broadcast startet erst nach Matchbeginn. In der Ladephase kann die Liste leer oder unvollständig sein; der Hintergrund-Task versucht es dann selbst erneut.
- **Rang 0:** `m_nCurrentRank` im Broadcast ist meist 0. Der Rang kommt deshalb aus der API und zeigt den Stand nach dem letzten Ranked-Match.
- **Overlay:** Randlos, immer im Vordergrund, `focusable(false)`: Ein Klick aktiviert das Fenster nicht, damit Deadlock nicht auf seine Hintergrund-Framerate fällt. Es passt seine Höhe dem Inhalt an. Über Deadlock liegt es nur im randlosen Fenstermodus, nicht im exklusiven Vollbild.
- **Linux:** Steam wird an den Orten gesucht, die auch der Mod Manager prüft (`mod_manager/steam_manager.rs`, `linux_steam_dir_candidates`): `~/.local/share/Steam`, `~/.steam/{steam,root,debian-installation}`, Flatpak unter `~/.var/app/com.valvesoftware.Steam/…` und Snap. Kopieren über `wl-copy`, `xclip` oder `xsel`, je nachdem, was installiert ist. Ob das Overlay unter Wayland vorne bleibt, entscheidet der Compositor. Die CI baut und testet jeden Push auch unter Ubuntu 22.04.
- **Heutige Matches:** Der Mod Manager holt sie mit einem Steam-Login direkt beim Game Coordinator. Das macht diese App bewusst nicht (kein Login, nur deadlock-api.com). Sie meldet stattdessen die Match-IDs aus dem Log und zeigt sie bis zur Übernahme als „aus Log“ an.
