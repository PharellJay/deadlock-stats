# Match recording: findings

Research from 2026-12-22. **Nothing here is built.** It answers whether Deadlock Stats could record matches, mark the important moments and cut clips, without Overwolf and without hurting performance.

## Summary

- It works without Overwolf, OBS or ffmpeg, using what Windows already ships.
- With desktop duplication and the graphics card's encoder it cost about 3 % of the frame rate in a synthetic test, and nothing measurable under a 120 FPS cap. Deadlock itself is not measured yet.
- The value is in the markers and the review view, mostly for going over your own matches. Recording alone is something OBS, ShadowPlay and Medal already do.
- So the review page for existing videos comes first, and recording of our own only if that page gets used.

## Fixed conditions

- **Local only.** Recordings, clips and markers are saved on the user's computer and nowhere else. The app never uploads them.
- **Off by default.** The user turns it on in the setup or in Settings.
- **Only Deadlock.** It records only while Deadlock is in the foreground.
- **The game process stays untouched.** No memory reading, injection or hooking, also not for detecting events.

## Performance

Test PC: RX 6600 XT, i5-11400F, 32 GB RAM, Windows 10 (19045), 1920 × 1080 at 144 Hz. The load was a program of our own that keeps the graphics card at about 95 %, not Deadlock. No audio was recorded. Runs lasted 5 seconds, each compared with the load alone right before and after.

| Capture and encoder | Average FPS | 1 % low | CPU | Memory |
| --- | --- | --- | --- | --- |
| Desktop duplication, hardware H.264, 1080p60 | −3.0 to −3.7 % (143 → 138) | −5 to −7 % | 0.5 % | 71 MB |
| Same, 1080p30 | −2.9 to −3.4 % | −4 to −5 % | 0.3 % | 71 MB |
| Same, 720p60 | −3.4 to −3.7 % | −5 to −6 % | 0.5 % | 71 MB |
| Same, 1080p60, load at about 60 FPS | −1.7 % | −1.8 % | 0.3 % | 72 MB |
| Same, 1080p60, load capped at 120 FPS | 0 % | 0 % | 0.5 % | 71 MB |
| Desktop duplication, software H.264, 1080p60 | −4.7 to −4.9 % | −8 to −9 % | 6 % | 395 MB |
| Windows.Graphics.Capture, hardware H.264, 1080p60 | −24 to −53 % | 4 to 8 FPS | 1 % | 115 MB |

- Lower resolution or 30 FPS saves disk space, not frame rate.
- The graphics card's video encoder was at 36 % at 1080p60.
- One uncapped run dropped to a 1 % low of 76 FPS. Five repeats did not show it again: none of 9,097 frames took longer than 16 ms.
- Windows.Graphics.Capture stuttered heavily for the monitor and for a single window. It also draws a yellow border that Windows 10 cannot turn off.

## Recommended way to record

| Part | Choice | Notes |
| --- | --- | --- |
| Picture | DXGI desktop duplication | Reads the monitor's image from Windows, not from the game. |
| Video | Media Foundation, hardware H.264 | HEVC failed in the prototype (`0xC00D36B4`) and was dropped. |
| File | Fragmented MP4 while recording, remuxed afterwards | A crash should then cost only the last seconds. Not tried yet. |
| Game sound | WASAPI process loopback | Officially from Windows build 20348. An OBS plugin reports that it works on updated Windows 10. It takes the game's process ID, so check that it opens no handle to the game before using it. |
| Overlay | `WDA_EXCLUDEFROMCAPTURE` | Keeps our overlay out of the video, from Windows 10 2004. Could be a setting. |
| Clips | Cut at keyframes, no re-encoding | Almost instant, accurate to 1 or 2 seconds. Any number per recording. |

A match of 35 minutes takes about 3 GB at 12 Mbit/s and 5 GB at 20 Mbit/s. Automatic deletion keeps the folder from growing, see below.

Known prototype bug: at 60 FPS it wrote twice the bitrate that was set (40 instead of 20 Mbit/s). At 30 FPS it was right.

Recording needs the `windows` crate, Microsoft's official Rust package, which is not approved yet. Playing videos in the app needs a CSP change in `tauri.conf.json`. Windows only at first.

## Markers

| Marker | Source | Available | State |
| --- | --- | --- | --- |
| Set by the player | Global hotkey, `src-tauri/src/hotkeys.rs` | At once | The hotkey code exists |
| Kills, deaths, assists | Build loader mod, from the HUD's top bar | At once | The fields exist for every player; not tested in a match |
| Deaths with the killer | Match metadata: `death_details` | After the match | Already loaded for the match details |
| Towers and other objectives | Match metadata: `objectives` | After the match | Has to be added to the schema and `matchcache.rs` |
| Mid boss | Match metadata: `mid_boss` | After the match | Same |

- In the app's own log, deadlock-api.com had recent matches only 1 to 4 hours after they ended. Markers from it have to be added later.
- `match_pauses` in the metadata is needed to turn game time into video time.
- `console.log` names no kills or objectives.

The review view shows the markers on the timeline and as a list with filters by type. A click jumps to the moment.

## Automatic deletion

Decided on 2026-12-23: old recordings can be deleted automatically, by number or by age.

| Setting | Effect | Example |
| --- | --- | --- |
| Keep the last X recordings | The oldest go once there are more than X | 20 recordings, about 60 GB at 12 Mbit/s |
| Delete after X days | A recording goes X days after its match | 14 days |

Proposed details, not decided yet:

- Each rule is turned on by itself. With both on, a recording goes as soon as one of them applies. The storage limit is a third rule of the same kind.
- Off until the user turns it on. Before a rule first applies, or a smaller X does, the app says how many recordings it would delete and how much space that frees, and asks.
- Clips are never deleted automatically, and a recording can be marked "Keep". Kept recordings do not count towards X.
- Only recordings the app made itself are deleted. Videos from OBS, ShadowPlay or others that were opened in the review page are never touched, even in the same folder.
- It runs when the app starts and after a recording is finished, never during a match, and skips a recording that is open in the review page.
- Files are deleted for good, not moved to the recycle bin, because there they would still take up the space. The settings say so.
- The list shows when a recording will be deleted. A recording's markers go with it; clips keep theirs.

## Settings

Recording on or off, resolution, FPS, bitrate, game sound, microphone, marker types, marker hotkey, folder, automatic deletion (after X recordings, after X days, storage limit), overlay in the video.

## Order of work

1. **Review page for existing videos.** The user opens an MP4 from OBS, ShadowPlay or AMD Adrenalin, and the app adds markers, list, filters and hotkey markers. No recording cost from the app. Open: matching the video to the match by the file's timestamp, with shifting the markers by hand as a fallback.
2. **Recording.** Picture, sound, settings and automatic deletion, then the measurement in Deadlock.
3. **Clips** and the setup step.

## Open questions

- The cost in Deadlock itself, with sound, and on NVIDIA, Intel and weaker graphics cards.
- Whether the mod can detect kills and deaths reliably during a match.
- Valve's position. We found no statement on screen capture. This way does not touch the game process, but that is not a guarantee.

## What already exists

- **Steam Game Recording** records Deadlock, and the game sets markers there for kills, deaths and more. It has no link to match statistics.
- **LeagueRecord** does the same idea for League of Legends with Tauri, Rust and libobs, without Overwolf. Segra and RePlays are other open source recorders.

## Sources

- [Steam Game Recording](https://help.steampowered.com/en/faqs/view/23B7-49AD-4A28-9590) and [Steam timeline API](https://partner.steamgames.com/doc/features/timeline)
- [Deadlock's markers in Steam](https://www.gamingonlinux.com/2024/11/valves-deadlock-adds-proper-steam-input-support-with-steam-deck-improvements-and-a-new-hero)
- [H.264 encoder in Media Foundation](https://learn.microsoft.com/en-us/windows/win32/medfound/h-264-video-encoder)
- [Process loopback audio](https://learn.microsoft.com/en-us/windows/win32/api/audioclientactivationparams/ns-audioclientactivationparams-audioclient_process_loopback_params) and [win-capture-audio](https://github.com/bozbez/win-capture-audio)
- [Border of Windows.Graphics.Capture](https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturesession.isborderrequired)
- [Hiding a window from capture](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity)
- [LeagueRecord](https://github.com/FFFFFFFXXXXXXX/league_record), [Segra](https://github.com/Segergren/Segra), [RePlays](https://github.com/lulzsun/RePlays)
