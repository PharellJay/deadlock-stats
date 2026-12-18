// Statlock build loader: a Panorama script for Deadlock's shop (citadel_shop_mods_build).
// Statlock packs it into a mod and installs it from its settings page (src-tauri/src/buildmod.rs).
//
// Panorama cannot reach the network, and the game takes a build only from the clipboard, so
// the two talk like this: the script logs "[Statlock] want build (auto|button)" to console.log, which
// Statlock reads; Statlock puts the build on the clipboard; the script sees it there (through
// a hidden TextEntry), presses the game's own buttons (it fires the same events they fire):
// edit or create a build, Paste, Save, and logs "[Statlock] done ok" or "done failed".
// Statlock then puts the player's own clipboard back, a few seconds after it took it.
// - One Statlock build per hero, like a rune page: the build whose name ends in "(Statlock)"
//   is overwritten, extra ones are deleted.
// - Automatic: once per match, as soon as the shop is open (checked every AUTO_TICK_S). It asks
//   for the build and opens the build list at the same time. A try that gets no build is
//   repeated after RETRY_S seconds. Not with the shop closed: creating a build opens the editor
//   on screen then, and the closed shop may still show the previous hero's builds (tested in v4/v5).
// - The button does the same; when Statlock does not answer, it uses a build code that is
//   already on the clipboard (copied by hand).
// - The enemy team: the script reads the hero names of the enemy team from the top bar and logs
//   "[Statlock] enemies 6/6: Abrams, Haze, ..." (hero names only, never player names), so
//   Statlock can add counter items before the first purchase. A shop that opens before the
//   build is ready waits up to AUTO_WAIT_S and says so next to the button.
// - Every step is logged to console.log as "[Statlock] ...".
(function () {
"use strict";

var TAG = "[Statlock]";
var VERSION = "13-probe";
var AUTO = true;
var RETRY_S = [2];                    // pause after the 1st, 2nd, ... failed automatic try; the last repeats
var AUTO_TICK_S = 0.1;
var WANT_WAIT_S = 5;                  // how long Statlock gets to put the build on the clipboard (button)
var AUTO_WAIT_S = 30;                 // ... with the shop open, while Statlock still works out the counters
var TEAM_LOG_S = 30;                  // the enemy list is logged when it changes, and again this often
var BUSY_MS = 45000;
var MAX_DELETES = 6;
var start = $.GetContextPanel();

function msg(s) { $.Msg(TAG + " " + s); }

function root() {
    var p = start;
    while (p.GetParent()) p = p.GetParent();
    return p;
}

// The game rebuilds the shop while a build is edited, so the panel is looked up every time.
function shop() {
    var list = [];
    try { list = root().FindChildrenWithClassTraverse("shopModsBuild"); } catch (e) { msg("shop lookup failed: " + e); }
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p.IsValid()) continue;
        if (p.visible && p.FindChildTraverse("ControlButtons")) return p;
        if (!fallback) fallback = p;
    }
    return fallback || (start.IsValid() ? start : null);
}

function child(id) {
    var s = shop();
    return s ? s.FindChildTraverse(id) : null;
}

function fire(name, source) {
    try {
        $.DispatchEvent(name, source || shop() || start);
        msg("dispatched " + name);
    } catch (e) {
        msg("dispatch " + name + " failed: " + e);
    }
}

function editing() {
    var p = child("PasteFromClipboardButton");
    return !!(p && p.visible);
}

function labelText(panel, cls) {
    if (!panel) return "";
    try {
        var labels = panel.FindChildrenWithClassTraverse(cls);
        for (var i = 0; i < labels.length; i++) {
            if (labels[i].text) return String(labels[i].text);
        }
    } catch (e) { msg("label lookup failed: " + e); }
    return "";
}

function selectedName() { return labelText(child("SelectedBuildOuter"), "SelectedBuildName"); }

function isStatlock(name) { return /\(Statlock\)\s*$/.test(name || ""); }

// The game's own build for the hero ("Default Venator Build"), which the list never shows.
function isDefault(name) { return /^Default\b.*\bBuild$/.test(name || ""); }

function shared(key, value) {
    var r = root();
    if (value === undefined) return r.GetAttributeString("statlock_" + key, "");
    r.SetAttributeString("statlock_" + key, String(value));
    return value;
}

function waitFor(test, seconds, next) {
    var left = Math.round(seconds * 10);
    (function poll() {
        if (test()) { next(true); return; }
        if (left-- <= 0) { next(false); return; }
        $.Schedule(0.1, poll);
    })();
}

// ---------------------------------------------------------------- match clock

// Seconds on the match clock (TopBar GameTime, "m:ss" or "-m:ss"), null outside a match.
function gameSeconds() {
    try {
        var bar = root().FindChildTraverse("TopBar");
        var lbl = bar && bar.FindChildTraverse("GameTime");
        var m = lbl && /^\s*(-?)(\d+):(\d{2})\s*$/.exec(String(lbl.text || ""));
        if (!m) return null;
        var s = parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
        return m[1] === "-" ? -s : s;
    } catch (e) { return null; }
}

// When the current match started, in wall-clock ms. Stays the same for the whole match.
function matchStart() {
    var t = gameSeconds();
    return t === null ? 0 : Date.now() - t * 1000;
}

function sameMatch(a, b) { return a > 0 && b > 0 && Math.abs(a - b) < 5 * 60 * 1000; }

// The clock runs backwards only when a new match starts, also when the player leaves the
// hideout (which has a clock and a shop too) for a match. Then the match state is reset and a
// load that waits for Statlock stops (see requestBuild).
var lastClock = null;

function watchClock() {
    var t = gameSeconds();
    if (t === null) return;
    if (lastClock !== null && t < lastClock - 3) {
        shared("epoch", (Number(shared("epoch")) || 0) + 1);
        shared("loaded_match", 0);
        lastTeam = "";
        shared("auto_match", 0);
        shared("auto_fails", 0);
        shared("auto_try", 0);
        msg("clock went back from " + lastClock + " to " + t + ": new match");
    }
    lastClock = t;
}

// ---------------------------------------------------------------- one load at a time

// A load counts as running for BUSY_MS at most, so a reloaded layout never blocks forever.
function busy() { return Date.now() - (Number(shared("busy")) || 0) < BUSY_MS; }

function finish(ok, reason) {
    shared("busy", "0");
    if (ok) shared("loaded_match", matchStart());
    status(ok ? "Statlock build loaded" : "Statlock: " + reason);
    msg("done " + (ok ? "ok" : "failed") + ": " + reason + " | selected '" + selectedName() + "' editing=" + editing());
}

// ---------------------------------------------------------------- the clipboard

var clipBox = null;

// The clipboard's text, read by pasting it into a hidden TextEntry ("" when it holds no text).
function clipboardText() {
    try {
        if (!clipBox || !clipBox.IsValid()) {
            clipBox = $.CreatePanel("Panel", start, "StatlockClipboard");
            clipBox.style.width = "4px";
            clipBox.style.height = "4px";
            clipBox.style.opacity = "0.01";
            clipBox.hittest = false;
        }
        var entry = $.CreatePanel("TextEntry", clipBox, "");
        entry.text = "";
        $.DispatchEvent("TextEntryInsertFromClipboard", entry);
        var text = String(entry.text || "");
        entry.DeleteAsync(0);
        return text;
    } catch (e) {
        msg("clipboard read failed: " + e);
        return "";
    }
}

// A build code as the game's Paste button takes it: base64, a few hundred characters.
function isBuildCode(text) { return /^[A-Za-z0-9+\/]{40,}={0,2}$/.test(String(text).trim()); }

// Asks Statlock for the build and waits until it is on the clipboard. next(true, source) when
// a build code is there, next(false, reason) when none came.
// While it waits the load stays busy, and the shop button only asks Statlock again.
var waiting = false;

function requestBuild(why, seconds, next, stillWanted) {
    var before = clipboardText();
    var waited = 0;
    var epoch = shared("epoch");
    waiting = true;
    msg("want build (" + why + ")");
    (function poll() {
        if (shared("epoch") !== epoch) { waiting = false; next(false, "a new match started"); return; }
        if (stillWanted && !stillWanted()) { waiting = false; next(false, "the shop was closed"); return; }
        shared("busy", Date.now());
        var now = clipboardText();
        if (now !== before && isBuildCode(now)) { waiting = false; next(true, "Statlock"); return; }
        if (waited >= seconds * 1000) {
            waiting = false;
            if (isBuildCode(now)) { next(true, "the clipboard"); return; }
            next(false);
            return;
        }
        waited += 100;
        $.Schedule(0.1, poll);
    })();
}

// ---------------------------------------------------------------- the build list

// The player's builds for this hero, from the list behind the build name.
function entries() {
    var list = child("FavoriteBuildList");
    if (!list) return [];
    var out = [];
    try {
        var rows = list.FindChildrenWithClassTraverse("FavoriteBuildEntryContainer");
        for (var i = 0; i < rows.length; i++) {
            out.push({ panel: rows[i], name: labelText(rows[i], "FavoriteBuildEntryLabel") });
        }
    } catch (e) { msg("list lookup failed: " + e); }
    return out;
}

function names(list) { return list.map(function (e) { return "'" + e.name + "'"; }).join(", "); }

function listOpen() {
    var list = child("FavoriteBuildList");
    return !!(list && list.visible && entries().length > 0);
}

// Opens the list and waits until it shows builds. A list that is shown but stays empty for
// 0.3 s means the hero has no builds of the player's own (only the game's default).
function openList(next) {
    if (listOpen()) { next(entries(), false); return; }
    fire("CitadelHudHeroBuildsToggleFavoriteSelector", child("SelectedBuildOuter"));
    var shownEmpty = 0;
    waitFor(function () {
        if (listOpen()) return true;
        var list = child("FavoriteBuildList");
        shownEmpty = list && list.visible ? shownEmpty + 1 : 0;
        return shownEmpty >= 3;
    }, 1.0, function () { next(entries(), true); });
}

function closeList(opened) {
    if (opened && listOpen()) fire("CitadelHudHeroBuildsToggleFavoriteSelector", child("SelectedBuildOuter"));
}

// Picks a build from the list the way a click does.
function pick(entry, next) {
    var target = entry.panel;
    for (var i = 0; i < 3 && target; i++) {
        try { $.DispatchEvent("Activated", target, "mouse"); } catch (e) { msg("activate failed: " + e); }
        if (selectedName() === entry.name) break;
        target = target.GetParent();
    }
    waitFor(function () { return selectedName() === entry.name; }, 1.5, next);
}

// Leaves exactly one Statlock build for this hero and selects it. next(true) when one is
// selected, next(false) when there is none yet, next(null) when the list could not be used.
function tidy(next, deletes, tries) {
    deletes = deletes || 0;
    tries = tries || 0;
    openList(function (list, opened) {
        // The first time the shop opens the game may still be filling the list. With the
        // game's default build selected an empty list is normal, so it is not tried again.
        if (list.length === 0 && selectedName() && !isDefault(selectedName()) && tries < 1) {
            msg("build list empty while '" + selectedName() + "' is selected, trying again");
            closeList(opened);
            $.Schedule(0.5, function () { tidy(next, deletes, tries + 1); });
            return;
        }
        var own = list.filter(function (e) { return isStatlock(e.name); });
        msg("builds: " + list.length + " [" + names(list) + "], Statlock: " + own.length);
        if (own.length === 0) { closeList(opened); next(false); return; }

        if (own.length > 1 && deletes < MAX_DELETES) {
            var extra = own[own.length - 1];
            pick(extra, function (ok) {
                // Deletes only a build that is shown as selected and is a Statlock build.
                if (!ok || !isStatlock(selectedName())) {
                    msg("could not select '" + extra.name + "' to delete it");
                    closeList(opened);
                    next(isStatlock(selectedName()) ? true : null);
                    return;
                }
                fire("CitadelHudHeroBuildsDeleteSelectedBuild", child("SelectedBuildOuter"));
                $.Schedule(0.6, function () {
                    closeList(opened);
                    $.Schedule(0.2, function () { tidy(next, deletes + 1, tries); });
                });
            });
            return;
        }

        if (isStatlock(selectedName())) { closeList(opened); next(true); return; }
        pick(own[0], function (ok) {
            closeList(opened);
            next(ok ? true : null);
        });
    });
}

// ---------------------------------------------------------------- edit, paste, save

function discard(reason) {
    fire("CitadelHudHeroBuildsDiscardEdits", child("PasteFromClipboardButton"));
    $.Schedule(0.2, function () {
        if (editing()) fire("CitadelHudHeroBuildsDiscardEditsConfirmed", child("PasteFromClipboardButton"));
        waitFor(function () { return !editing(); }, 2, function (closed) {
            finish(false, reason + (closed ? ", editor closed" : ", editor STILL OPEN"));
        });
    });
}

function save(reason) {
    fire("CitadelHudHeroBuildsSaveEdits", child("PasteFromClipboardButton"));
    waitFor(function () { return !editing(); }, 2, function (closed) {
        if (closed) { finish(true, reason); return; }
        discard(reason + ", but save did not close the editor");
    });
}

function pasteAndSave(existing) {
    fire("CitadelHudHeroBuildsPasteBuildFromClipboard", child("PasteFromClipboardButton"));
    waitFor(function () { return isStatlock(selectedName()); }, 1.0, function () {
        var name = selectedName();
        msg("after paste: '" + name + "' editing=" + editing());
        if (isStatlock(name)) { save(existing ? "Statlock build updated" : "Statlock build created"); return; }
        discard("clipboard held no Statlock build");
    });
}

function edit(existing) {
    fire(existing ? "CitadelHudHeroBuildsEditSelectedBuild" : "CitadelHudHeroBuildsCreateNewBuild",
        child(existing ? "EditHeroBuildButton" : "ControlButtons"));
    waitFor(editing, 3, function (ok) {
        if (!ok) { finish(false, "the editor did not open"); return; }
        pasteAndSave(existing);
    });
}

function load(why, seconds) {
    if (busy()) {
        if (waiting && why === "button") { msg("want build (button)"); return; }
        msg("busy, skipped (" + why + ")");
        return;
    }
    shared("busy", Date.now());
    msg("load (" + why + "): selected '" + selectedName() + "' editing=" + editing());
    status("Statlock: waiting for the build ...");
    // An automatic load only runs while the shop is open: closed, the editor would open mid-game.
    var shopStays = why === "auto" ? function () { return shopOpen() !== false; } : null;

    // The build request and the build list run at the same time; edit once both are done.
    var got = null;
    var found;
    var left = 2;
    function both() {
        if (--left > 0) return;
        if (!got.ok) { finish(false, got.source || "no build from Statlock (is it running?)"); return; }
        if (shopStays && !shopStays()) { finish(false, "the shop was closed"); return; }
        msg("build from " + got.source);
        if (editing()) { pasteAndSave(isStatlock(selectedName())); return; }
        if (found === null) { finish(false, "the Statlock build could not be selected"); return; }
        edit(found);
    }
    requestBuild(why, seconds || WANT_WAIT_S, function (ok, source) { got = { ok: ok, source: source }; both(); }, shopStays);
    if (editing() || isStatlock(selectedName())) {
        // Already on the Statlock build: no need for the list.
        found = isStatlock(selectedName());
        both();
    } else {
        tidy(function (f) { found = f; both(); });
    }
}

// ---------------------------------------------------------------- button and automatic load

function addButton() {
    var bar = start.FindChildTraverse("ControlButtons");
    if (!bar) { msg("ControlButtons not found, no button"); return; }
    var old = bar.FindChildTraverse("StatlockLoadBuild");
    if (old) old.DeleteAsync(0);
    var btn = $.CreatePanel("Button", bar, "StatlockLoadBuild");
    btn.style.backgroundColor = "#e8cf9a";
    btn.style.borderRadius = "4px";
    btn.style.marginRight = "6px";
    btn.style.verticalAlign = "center";
    var lbl = $.CreatePanel("Label", btn, "");
    lbl.text = "Load Statlock build";
    lbl.style.color = "#1b150c";
    lbl.style.fontSize = "15px";
    lbl.style.fontWeight = "bold";
    lbl.style.margin = "7px 12px";
    btn.SetPanelEvent("onactivate", function () { load("button", WANT_WAIT_S); });
    btn.SetPanelEvent("onmouseover", function () { btn.style.backgroundColor = "#f3dfb3"; });
    btn.SetPanelEvent("onmouseout", function () { btn.style.backgroundColor = "#e8cf9a"; });
    var anchor = bar.FindChildTraverse("PasteFromClipboardButton");
    if (anchor) bar.MoveChildBefore(btn, anchor);
}

// A short line next to the button: what the last load did, or that it still waits.
function status(text) {
    var bar = child("ControlButtons");
    if (!bar) return;
    var lbl = bar.FindChildTraverse("StatlockStatus");
    if (!lbl) {
        lbl = $.CreatePanel("Label", bar, "StatlockStatus");
        lbl.style.color = "#e8cf9a";
        lbl.style.fontSize = "14px";
        lbl.style.verticalAlign = "center";
        lbl.style.marginRight = "8px";
        var btn = bar.FindChildTraverse("StatlockLoadBuild");
        if (btn) bar.MoveChildAfter(lbl, btn);
    }
    lbl.text = text;
}

// ---------------------------------------------------------------- the enemy team

var lastTeam = "";
var lastTeamAt = 0;

// The hero name of one player in the top bar: the last label of the panel below
// PlayerNameNWContainer (the label before it holds the player's name, which is never read).
function heroOf(player) {
    var box = player.FindChildTraverse("PlayerNameNWContainer");
    if (!box) return "";
    for (var i = 0; i < box.GetChildCount(); i++) {
        var row = box.GetChild(i);
        var labels = [];
        for (var j = 0; j < row.GetChildCount(); j++) {
            if (row.GetChild(j).paneltype === "Label") labels.push(row.GetChild(j));
        }
        // Player name, then hero name. An empty hero label gives "", never the player name;
        // before the names arrive the label shows "#" and the like. The name is in the client's
        // language (Cyrillic, CJK, ...); Statlock maps it to English with the game's own files.
        if (labels.length >= 2) {
            var hero = String(labels[labels.length - 1].text || "").trim();
            return !/[#{]/.test(hero) && /[A-Za-z]|[^\x00-\x7F]/.test(hero) ? hero : "";
        }
    }
    return "";
}

// Logs the enemy team's heroes when they change. The team whose top bar list holds the
// LocalPlayer entry is the player's own; its side (TeamFriendly or TeamEnemy) varies.
function watchTeam() {
    var bar = root().FindChildTraverse("TopBar");
    if (!bar) return;
    var lists = [];
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
        var team = bar.FindChildTraverse(id);
        var holder = team && team.FindChildTraverse("PlayersContainer");
        if (holder) lists.push(holder);
    });
    if (lists.length !== 2) return;
    var mine = -1;
    lists.forEach(function (holder, i) {
        try { if (holder.FindChildrenWithClassTraverse("LocalPlayer").length) mine = i; } catch (e) { /* */ }
    });
    if (mine < 0) return;
    var enemy = lists[1 - mine];
    var heroes = [];
    var total = 0;
    for (var i = 0; i < enemy.GetChildCount(); i++) {
        var player = enemy.GetChild(i);
        if (!player.visible) continue;
        total++;
        var hero = heroOf(player);
        if (hero) heroes.push(hero);
    }
    if (!total) return;
    var line = "enemies " + heroes.length + "/" + total + ": " + heroes.join(", ");
    if (line === lastTeam && Date.now() - lastTeamAt < TEAM_LOG_S * 1000) return;
    lastTeam = line;
    lastTeamAt = Date.now();
    msg(line);
}

// ---------------------------------------------------------------- probe: player ids (temporary)
// Looks for a Steam account id on the top bar / Tab view panels, for a player list without the
// live broadcast. Logs property names and the shape of values only ("digits10"); never a player
// name, and a full value only for the local player, to check it against the known account id.

var PROBE_KEYS = ["steamid", "steamID", "SteamID", "accountid", "accountID", "account_id", "xuid",
    "playerslot", "player_slot", "playerSlot", "playerid", "playerID", "player_id", "entindex",
    "entityindex", "entity_index", "userid", "user_id"];
var probeRuns = 0;
var probeAt = 0;

function shapeOf(v) {
    if (v === undefined || v === null) return null;
    var s = String(v);
    if (s === "" || s === "0" || s === "-1" || s === "undefined") return null;
    if (/^\d+$/.test(s)) return "digits" + s.length + (s.indexOf("7656119") === 0 ? "(steam64)" : "");
    return typeof v + "(len " + s.length + ")";
}

// Property and method names a panel exposes to scripts, filtered to the interesting ones.
function namesOf(panel) {
    var out = [];
    try {
        for (var k in panel) {
            if (/steam|account|xuid|player|slot|ent|user|dialog|attr|id$|^id|profile|avatar/i.test(k)) out.push(k);
        }
    } catch (e) { out.push("for-in failed: " + e); }
    return out.join(",");
}

// Values found under PROBE_KEYS as properties, attributes or dialog variables.
function valuesOf(panel, local) {
    var found = [];
    PROBE_KEYS.forEach(function (k) {
        var tries = [];
        try { tries.push(["prop", panel[k]]); } catch (e) { /* */ }
        try { tries.push(["attrS", panel.GetAttributeString(k, "")]); } catch (e) { /* */ }
        try { tries.push(["attrI", panel.GetAttributeInt(k, -1)]); } catch (e) { /* */ }
        try { tries.push(["attrU", panel.GetAttributeUInt32(k, 0)]); } catch (e) { /* */ }
        try { if (typeof panel.GetDialogVariable === "function") tries.push(["dvar", panel.GetDialogVariable(k)]); } catch (e) { /* */ }
        try { if (typeof panel.GetDialogVariableInt === "function") tries.push(["dvarI", panel.GetDialogVariableInt(k)]); } catch (e) { /* */ }
        tries.forEach(function (t) {
            var shape = shapeOf(t[1]);
            if (shape) found.push(t[0] + ":" + k + "=" + (local ? String(t[1]) : shape));
        });
    });
    return found.join(" ");
}

function walk(panel, depth, visit) {
    if (!panel || depth > 12) return;
    visit(panel, depth);
    for (var i = 0; i < panel.GetChildCount(); i++) walk(panel.GetChild(i), depth + 1, visit);
}

function probePlayers() {
    var bar = root().FindChildTraverse("TopBar");
    if (!bar) return false;
    var lists = [];
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
        var team = bar.FindChildTraverse(id);
        var holder = team && team.FindChildTraverse("PlayersContainer");
        if (holder) lists.push(holder);
    });
    if (lists.length !== 2) return false;
    var players = 0;
    lists.forEach(function (holder, t) {
        for (var i = 0; i < holder.GetChildCount(); i++) {
            var p = holder.GetChild(i);
            if (!p.visible) continue;
            players++;
            var local = false;
            try { local = p.BHasClass("LocalPlayer") || p.FindChildrenWithClassTraverse("LocalPlayer").length > 0; } catch (e) { /* */ }
            msg("probe p" + t + "." + i + " type=" + p.paneltype + " id=" + p.id + " local=" + local + " names=[" + namesOf(p) + "] values=[" + valuesOf(p, local) + "]");
            // Descendants that carry anything.
            walk(p, 0, function (d, depth) {
                if (d === p) return;
                var v = valuesOf(d, local);
                var special = /Avatar|UserName|Profile|Badge|Player/i.test(d.paneltype);
                if (v || (special && probeRuns === 0)) {
                    msg("probe p" + t + "." + i + " child d" + depth + " type=" + d.paneltype + " id=" + d.id + (special ? " names=[" + namesOf(d) + "]" : "") + " values=[" + v + "]");
                }
            });
        }
    });
    if (players < 2) return false;
    // Avatar and user name panels anywhere in the HUD, and the script globals.
    var kinds = {};
    var nodes = 0;
    walk(root(), 0, function (d) {
        nodes++;
        if (/Avatar|UserName/i.test(d.paneltype)) {
            kinds[d.paneltype] = (kinds[d.paneltype] || 0) + 1;
            if (kinds[d.paneltype] <= 2) msg("probe hud " + d.paneltype + " id=" + d.id + " visible=" + d.visible + " names=[" + namesOf(d) + "] values=[" + valuesOf(d, false) + "]");
        }
    });
    msg("probe hud nodes=" + nodes + " avatar/username panels=" + JSON.stringify(kinds));
    ["Game", "GameUI", "Players", "Entities", "Steam", "Abilities", "Items", "Buffs", "CitadelGame"].forEach(function (g) {
        var obj;
        try { obj = eval("typeof " + g + " === 'undefined' ? undefined : " + g); } catch (e) { obj = undefined; }
        if (obj === undefined) return;
        var keys = [];
        try { for (var k in obj) keys.push(k); } catch (e) { /* */ }
        try { Object.getOwnPropertyNames(obj).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); } catch (e) { /* */ }
        msg("probe global " + g + ": " + keys.slice(0, 120).join(","));
    });
    return true;
}

// Twice per script life: once the top bar is full, and again two minutes later.
function probeTick() {
    if (probeRuns >= 2 || Date.now() - probeAt < 120000) return;
    if (probePlayers()) {
        probeRuns++;
        probeAt = Date.now();
        msg("probe run " + probeRuns + " done");
    }
}

// Is the shop on screen? true / false, or null when the game shows no sign either way.
function shopOpen() {
    for (var p = shop(); p; p = p.GetParent()) {
        if (!p.visible) return false;
        try { if (p.BHasClass("gShopOpen")) return true; } catch (e) { return null; }
    }
    return null;
}

// Once per match. Checks every AUTO_TICK_S while the shop layout lives. After a failed try it waits
// RETRY_S[fails - 1] seconds (the last value repeats).
function autoDue() {
    var started = matchStart();
    if (!started || sameMatch(Number(shared("loaded_match")), started)) return false;
    if (!sameMatch(Number(shared("auto_match")), started)) {
        shared("auto_match", started);
        shared("auto_fails", 0);
        shared("auto_try", 0);
    }
    var fails = Number(shared("auto_fails")) || 0;
    if (fails === 0) return true;
    var wait = RETRY_S[Math.min(fails, RETRY_S.length) - 1];
    return Date.now() - (Number(shared("auto_try")) || 0) >= wait * 1000;
}

var teamTick = 0;

function autoLoop() {
    if (!start.IsValid()) return;
    watchClock();
    if (++teamTick >= 10) {
        teamTick = 0;
        try { watchTeam(); } catch (e) { msg("reading the team failed: " + e); }
        try { probeTick(); } catch (e) { msg("probe failed: " + e); }
    }
    var shown = shopOpen();
    var open = shown !== false && !!selectedName() && !editing();
    if (AUTO && open && !busy() && autoDue()) {
        shared("auto_try", Date.now());
        shared("auto_fails", (Number(shared("auto_fails")) || 0) + 1);
        msg("auto: shop open=" + shown + " clock=" + gameSeconds());
        load("auto", AUTO_WAIT_S);
    }
    $.Schedule(AUTO_TICK_S, autoLoop);
}

addButton();
msg("ready v" + VERSION + ": selected '" + selectedName() + "' editing=" + editing() + " clock=" + gameSeconds() + " shop open=" + shopOpen());
$.Schedule(1.0, autoLoop);
})();
