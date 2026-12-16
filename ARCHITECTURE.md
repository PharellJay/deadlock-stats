# Architektur

Statlock ist eine Tauri-2-App (Rust + React/TypeScript). Kein Overwolf und kein Eingriff ins Spiel: Die App liest nur die `console.log` des Spiels und ruft die Community-API [deadlock-api.com](https://deadlock-api.com) auf (nicht von Valve).

## Datenfluss

```
Deadlock (-condebug)
   │ schreibt
   ▼
<Spiel>/game/citadel/console.log ──► log::watcher (Rust, pollt jede Sekunde)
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

Alle HTTP-Anfragen laufen über Rust (`api.rs`). Das Frontend hat per CSP keinen Netzwerkzugriff außer IPC und lädt nur Bilder von den Asset-Hosts.

## Module

| Datei | Aufgabe |
|---|---|
| `src-tauri/src/log/patterns.rs`, `parser.rs`, `state.rs` | Aus dem Fork portiert (`deadlock-mod-manager/packages/deadlock-discord-presence/src-rs`, GPL-3.0). Erkennt Spielphase, Modus, Held, Party, eigene Account-ID und **neu** die Match-ID aus `Lobby … for Match … created`. |
| `src-tauri/src/log/watcher.rs` | Liest angehängte Bytes, puffert halbe Zeilen und erkennt einen neu geschriebenen Log (Spielstart) daran, dass die Datei kleiner wird. |
| `src-tauri/src/api.rs` | GET nur auf `/v1/…`, Cache im Speicher je Pfad, höchstens 4 ungecachte Anfragen gleichzeitig, bei 429/503/504 Sperre bis `Retry-After`. Optionaler Key aus `DEADLOCK_API_KEY` als Header `X-API-KEY`. |
| `src-tauri/src/roster.rs` | Mitspielerliste eines Matches (siehe unten). Ein Hintergrund-Task folgt dem Spielstatus, versucht es bei unvollständiger Liste bis zu 15-mal (15–60 s Abstand) und schickt das Ergebnis an alle Fenster. |
| `src-tauri/src/matches.rs` | Eigene, beendete Matches aus dem Log (Held, Modus, Zeit aus den Zeilenstempeln). Meldet sie an deadlock-api.com, bis die API sie kennt. Idee aus `deadlock-mod-manager` (`ingest_tool::utils::report_ended_match`). |
| `src-tauri/src/steam.rs` | Findet Deadlock über `steamapps/libraryfolders.vdf`. |
| `src-tauri/src/settings.rs` | `settings.json` im App-Konfigordner (nur der Spielpfad). |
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
   - **Test im Spiel am 16.12.2026: funktioniert nicht.** Ein zusätzlicher Build in `Unpublished` (lokale ID 3) bei geschlossenem Spiel. Deadlock las die Datei ohne Fehler, schrieb sie 10 s nach dem Start neu und behielt den Eintrag, zeigte ihn aber nicht unter den eigenen Builds. Die Liste kommt also vom Game Coordinator; die Datei ist nur ein Zwischenspeicher. Zur Laufzeit hilft sie damit erst recht nicht, ein Laufzeit-Test entfiel. Der Testeintrag wurde nach dem Beenden wieder entfernt.
   - Damit bleibt als direkter Weg nur das Speichern beim Game Coordinator mit Steam-Login, und das ist ausgeschlossen. Weg 1 (Paste) ist der einzige Import ohne Login.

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
