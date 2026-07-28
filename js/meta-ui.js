"use strict";

/* The meta-layer screens: home, level map, daily calendar, records, and the
   win screen.

   Kept separate from ui.js, which owns the board — rendering cells and handling
   pointer drags is a different job from rendering progression, and mixing them
   is how a 600-line UI file becomes a 1,600-line one. ui.js calls exactly two
   things here: MetaUI.show() to route, and MetaUI.showWin() on a solve. */

var MetaUI = (function () {

  function $(id) { return document.getElementById(id); }

  var current = "home";
  var backTo = "home";     // where the board's back button returns to

  /* --- formatting -------------------------------------------------------- */

  function fmt(ms) {
    var t = Math.floor(ms / 1000);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return h > 0 ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  }

  function fmtDelta(ms) {
    return "−" + fmt(ms);       // minus sign, not a hyphen
  }

  function pips(n, cls) {
    var out = "";
    for (var i = 0; i < 3; i++) out += '<i class="' + (i < n ? "on" : "") + '"></i>';
    return '<span class="pips ' + (cls || "") + '">' + out + "</span>";
  }

  /* --- routing ----------------------------------------------------------- */

  var SCREENS = ["home", "map", "daily", "records", "game"];

  function show(name, arg) {
    SCREENS.forEach(function (s) {
      var el = $("screen-" + s);
      if (el) el.classList.toggle("on", s === name);
    });
    current = name;
    // The board screen is dense; the drafting sheet's arcs and crop marks would
    // fight it, so they're dropped there.
    document.body.classList.toggle("in-game", name === "game");
    if (name === "home") renderHome();
    if (name === "map") renderMap(arg);
    if (name === "daily") renderDaily();
    if (name === "records") renderRecords();
    // Screens scroll independently; always start at the top.
    var el = $("screen-" + name);
    if (el && el.scrollTo) el.scrollTo(0, 0);
  }

  /* --- home -------------------------------------------------------------- */

  var mapTier = "s5";

  function renderFreezes(host, count) {
    var out = "";
    for (var i = 0; i < 3; i++) out += '<i class="' + (i < count ? "on" : "") + '"></i>';
    host.innerHTML = out;
  }

  function renderHome() {
    var h = Meta.home();

    $("home-eyebrow").textContent =
      "Sheet " + String(h.solvedCount).padStart(3, "0");

    // Streak
    $("streak-n").textContent = h.daily.streak;
    $("streak-lab").textContent = h.daily.dead
      ? "streak lost — start again"
      : h.daily.atRisk
        ? "day streak · at risk today"
        : "day streak";
    $("home-streak").classList.toggle("risk", h.daily.atRisk && !h.daily.dead);
    renderFreezes($("streak-freezes"), h.daily.freezes);

    // Primary action: resume a save if there is one, else the next level.
    var saved = Game.hasSave() ? Game.savedContext() : null;
    var btn = $("btn-continue");
    if (saved && saved.mode === "level" && saved.tier) {
      btn.firstChild.nodeValue = "Continue";
      $("continue-sub").textContent = Meta.labelOf(saved.tier) + " · level " + saved.level;
      btn.dataset.action = "resume";
    } else if (saved && saved.mode === "daily") {
      btn.firstChild.nodeValue = "Continue";
      $("continue-sub").textContent = "Daily · " + saved.dateKey;
      btn.dataset.action = "resume";
    } else if (saved && saved.mode === "free") {
      // Free play has no tier — a migrated pre-framework save has only its size.
      btn.firstChild.nodeValue = "Continue";
      $("continue-sub").textContent = "Free play · " + saved.size + "×" + saved.size;
      btn.dataset.action = "resume";
    } else {
      var t = firstUnfinishedTier(h);
      btn.firstChild.nodeValue = "Play";
      $("continue-sub").textContent = Meta.labelOf(t.key) + " · level " + t.next;
      btn.dataset.action = "next";
      btn.dataset.tier = t.key;
      btn.dataset.level = t.next;
    }

    // Daily
    var plan = h.daily.plan;
    $("daily-sub").textContent = h.daily.solvedToday
      ? Meta.labelOf(plan.tier) + " · solved today"
      : Meta.labelOf(plan.tier) + " · not yet solved";
    $("btn-daily").classList.toggle("done", h.daily.solvedToday);

    // Tiers
    var host = $("tier-list");
    host.innerHTML = "";
    h.tiers.forEach(function (t) {
      var st = Meta.progress.tierState(t.key);
      var cleared = 0, stars = 0;
      Object.keys(st.levels).forEach(function (k) {
        if (st.levels[k].plays) cleared++;
        stars += st.levels[k].stars || 0;
      });

      var el = document.createElement("button");
      el.type = "button";
      el.className = "tier" + (t.unlocked ? "" : " locked");
      el.dataset.tier = t.key;

      var right, pct;
      if (t.unlocked) {
        right = cleared + "/" + t.levels + "<br>" + stars + "&#9733;";
        pct = Math.round((cleared / t.levels) * 100);
      } else {
        var gate = t.gate && t.gate[0];
        right = "locked<br>" + (gate ? gate.have + "/" + gate.need : "");
        pct = gate ? Math.round((gate.have / gate.need) * 100) : 0;
      }

      el.innerHTML =
        '<span class="tiermain"><span class="nm">' + Meta.ladder[t.key] + "</span>" +
        '<span class="sz">' + Meta.sizeOf(t.key) + "×" + Meta.sizeOf(t.key) + "</span>" +
        '<span class="bar"><i style="width:' + Math.min(100, pct) + '%"></i></span></span>' +
        '<span class="right">' + right + "</span>";
      host.appendChild(el);
    });
  }

  /* The tier the "Play" button should point at: the first that isn't finished. */
  function firstUnfinishedTier(h) {
    for (var i = 0; i < h.tiers.length; i++) {
      var t = h.tiers[i];
      if (!t.unlocked) continue;
      var next = Meta.progress.nextLevel(t.key);
      var lv = Meta.progress.level(t.key, next);
      if (!lv.plays || next < t.levels) return { key: t.key, next: next };
    }
    return { key: h.tiers[0].key, next: Meta.progress.nextLevel(h.tiers[0].key) };
  }

  /* --- level map --------------------------------------------------------- */

  function renderMap(tierKey) {
    if (tierKey) mapTier = tierKey;
    var key = mapTier;
    var def = Meta.tierDef(key);

    $("map-name").textContent = Meta.ladder[key];
    $("map-size").textContent = Meta.sizeOf(key) + "×" + Meta.sizeOf(key);

    var rows = Meta.progress.mapFor(key);
    var cleared = 0, stars = 0;
    rows.forEach(function (r) { if (r.played) cleared++; stars += r.stars; });
    $("map-sub").textContent =
      cleared + " of " + def.levels + " cleared · " + stars + " of " + (def.levels * 3) + " stars";

    var host = $("map-grid");
    host.innerHTML = "";
    rows.forEach(function (r) {
      var el = document.createElement("button");
      el.type = "button";
      var cur = r.unlocked && !r.played;
      el.className = "lvl" + (r.played ? " done" : "") + (cur ? " cur" : "") + (r.unlocked ? "" : " locked");
      el.disabled = !r.unlocked;
      el.dataset.level = r.level;
      el.innerHTML = '<span class="n">' + r.level + "</span>" + pips(r.stars);
      host.appendChild(el);
    });

    // The gate reads as progress, not a wall.
    var gate = Meta.progress.tierGate(key);
    var gEl = $("map-gate");
    if (gate && gate.length) {
      var g = gate[0];
      gEl.innerHTML = "<b>" + Meta.ladder[key] + "</b> · " + Meta.sizeOf(key) + "×" +
        Meta.sizeOf(key) + " unlocks at " + g.need + " levels cleared. You're at <b>" +
        g.have + "</b> — " + (g.need - g.have) + " to go.";
      gEl.hidden = false;
    } else {
      gEl.hidden = true;
    }
  }

  /* --- daily ------------------------------------------------------------- */

  var MONTHS = ["January", "February", "March", "April", "May", "June",
                "July", "August", "September", "October", "November", "December"];

  function renderDaily() {
    var cal = Meta.daily.calendar();
    var plan = Meta.daily.plan();
    var solvedToday = Meta.daily.isSolved(plan.dateKey);
    var streak = Meta.daily.currentStreak();
    var solvedCount = cal.days.filter(function (d) { return d.solved; }).length;

    $("daily-month").textContent =
      MONTHS[cal.month] + " " + cal.year + " · " + solvedCount + " of " + cal.days.length + " solved";

    var play = $("btn-daily-play");
    play.firstChild.nodeValue = solvedToday ? "Review today" : "Play today";
    $("daily-play-sub").textContent = Meta.labelOf(plan.tier);

    $("daily-streak-n").textContent = streak.streak;
    $("daily-streak-lab").textContent =
      "day streak · best " + Meta.daily.state.best;
    renderFreezes($("daily-freezes"), streak.freezes);

    var head = $("cal-head");
    if (!head.children.length) {
      ["S", "M", "T", "W", "T", "F", "S"].forEach(function (d) {
        var e = document.createElement("div");
        e.className = "dow"; e.textContent = d;
        head.appendChild(e);
      });
    }

    var grid = $("cal-grid");
    grid.innerHTML = "";
    // Pad so the 1st lands under its weekday.
    for (var p = 0; p < cal.days[0].dow; p++) {
      grid.appendChild(document.createElement("span"));
    }
    cal.days.forEach(function (d) {
      var el = document.createElement("button");
      el.type = "button";
      var cls = "day";
      if (d.solved) cls += " solved";
      if (d.isToday) cls += " today";
      if (!d.playable) cls += " future";
      el.className = cls;
      el.disabled = !d.playable;
      el.dataset.date = d.dateKey;
      el.textContent = d.dom;
      if (d.solved) el.title = fmt(d.ms);
      grid.appendChild(el);
    });
  }

  /* --- records ----------------------------------------------------------- */

  function renderRecords() {
    var host = $("records-list");
    host.innerHTML = "";
    Meta.tiers.forEach(function (t) {
      var r = Meta.records.get(t.key);
      var trend = Meta.records.trend(t.key);
      var el = document.createElement("div");
      el.className = "rec";
      el.innerHTML =
        '<div class="rechead"><span class="nm">' + Meta.ladder[t.key] + "</span>" +
        '<span class="sz">' + Meta.sizeOf(t.key) + "×" + Meta.sizeOf(t.key) + "</span></div>" +
        '<div class="recstats">' +
          '<span><b>' + (r.bestMs ? fmt(r.bestMs) : "—") + "</b>best</span>" +
          '<span><b>' + (r.avgMs ? fmt(r.avgMs) : "—") + "</b>average</span>" +
          '<span><b>' + r.wins + "</b>solved</span>" +
        "</div>" +
        (trend.enough
          ? '<div class="trend ' + (trend.improving ? "up" : "down") + '">' +
            (trend.improving
              ? "Lately you're " + fmt(Math.abs(trend.trendMs)) + " faster than you used to be"
              : "Lately you're " + fmt(Math.abs(trend.trendMs)) + " slower than you used to be") +
            "</div>"
          : '<div class="trend flat">Solve a few more to see a trend</div>');
      host.appendChild(el);
    });

    var d = Meta.daily.stats();
    $("records-daily").innerHTML =
      "<b>Daily</b> · " + d.solved + " solved · streak " + d.streak +
      " (best " + d.best + ") · fastest " + (d.bestMs ? fmt(d.bestMs) : "—");
  }

  /* --- win --------------------------------------------------------------- */

  var lastResult = null;

  function drawWinBoard() {
    var n = Game.size;
    var host = $("winboard");
    host.innerHTML = "";
    // Scale so any grid size fits the same box.
    var px = Math.max(4, Math.min(15, Math.floor(150 / n)));
    host.style.gridTemplateColumns = "repeat(" + n + ", " + px + "px)";
    for (var i = 0; i < n * n; i++) {
      var c = document.createElement("i");
      c.style.width = px + "px";
      c.style.height = px + "px";
      if (Game.solution[i]) c.className = "on";
      host.appendChild(c);
    }
  }

  function showWin() {
    // The single integration point: hand the solve to the meta-layer.
    var res = Game.recordWin();
    lastResult = res;

    drawWinBoard();

    var stars = res.stars || 0;
    var pipEls = $("win-pips").children;
    for (var i = 0; i < 3; i++) pipEls[i].classList.remove("on", "land");

    var isReview = !!res.alreadySolved;
    $("win-word").textContent = isReview ? "Already solved" : "Solved";

    if (Game.mode === "level") {
      $("win-sub").textContent = Meta.labelOf(Game.tier) + " · level " + Game.level;
    } else if (Game.mode === "daily") {
      $("win-sub").textContent = "Daily · " + Game.dateKey;
    } else {
      $("win-sub").textContent = "Free play · " + Game.size + "×" + Game.size;
    }

    var ms = Game.getElapsedMs();
    $("win-time").textContent = fmt(ms);

    // Middle stat: par for a graded puzzle, streak for the daily.
    if (Game.mode === "daily") {
      $("win-mid-k").textContent = "Streak";
      $("win-mid-v").textContent = (res.daily ? res.daily.streak : 0) + "d";
    } else if (Game.par) {
      $("win-mid-k").textContent = "Par";
      $("win-mid-v").textContent = fmt(Game.par);
    } else {
      $("win-mid-k").textContent = "Size";
      $("win-mid-v").textContent = Game.size + "×" + Game.size;
    }

    // Right stat: the personal-best delta — the "competing with yourself" bit.
    var bestEl = $("win-best");
    bestEl.classList.remove("good");
    if (res.records && res.records.isNewBest && res.records.deltaMs) {
      $("win-best-k").textContent = "Best";
      bestEl.textContent = fmtDelta(res.records.deltaMs);
      bestEl.classList.add("good");
    } else if (res.records && res.records.isNewBest) {
      $("win-best-k").textContent = "Best";
      bestEl.textContent = "first";
      bestEl.classList.add("good");
    } else if (res.records) {
      $("win-best-k").textContent = "Your best";
      bestEl.textContent = res.records.bestMs ? fmt(res.records.bestMs) : "—";
    } else {
      $("win-best-k").textContent = "Your best";
      bestEl.textContent = "—";
    }

    // Rank badge — the only saturated block on the screen.
    var rank = $("win-rank");
    if (res.rankPercentile) {
      rank.textContent = res.rankPercentile.label.toUpperCase() + " · " +
        Meta.ladder[Game.tier].toUpperCase() + " " + Meta.sizeOf(Game.tier) + "×" + Meta.sizeOf(Game.tier);
      rank.hidden = false;
    } else {
      rank.hidden = true;
    }

    // A note only when there is something worth saying.
    var note = $("win-note");
    var msg = "";
    if (Game.mode === "free") {
      msg = "Free play — no stars or records recorded.";
    } else if (isReview) {
      msg = "You already solved this one; nothing was recorded again.";
    } else if (res.progress && res.progress.unlockedTiers.length) {
      msg = Meta.ladder[res.progress.unlockedTiers[0]] + " unlocked.";
    } else if (Game.hints || Game.mistakes) {
      var bits = [];
      if (Game.hints) bits.push(Game.hints + " hint" + (Game.hints > 1 ? "s" : ""));
      if (Game.mistakes) bits.push(Game.mistakes + " mistake" + (Game.mistakes > 1 ? "s" : ""));
      msg = bits.join(" and ") + " — a clean solve is worth more.";
    } else if (stars === 2 && Game.par) {
      msg = "Clean solve. Under " + fmt(Game.par) + " earns the third.";
    }
    note.textContent = msg;
    note.hidden = !msg;

    // Next button
    var next = $("btn-win-next");
    if (Game.mode === "level") {
      var nextLevel = Game.level + 1;
      var def = Meta.tierDef(Game.tier);
      if (nextLevel <= def.levels) {
        next.hidden = false;
        next.dataset.tier = Game.tier;
        next.dataset.level = nextLevel;
        $("win-next-sub").textContent = Meta.labelOf(Game.tier) + " · level " + nextLevel;
      } else {
        next.hidden = true;
      }
    } else {
      next.hidden = true;
    }

    $("dlg-win").classList.add("open");

    // Stars land one at a time — the moment the meta-layer either feels earned
    // or feels like a popup.
    if (!isReview && stars) {
      var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (var s = 0; s < stars; s++) {
        (function (idx) {
          setTimeout(function () {
            pipEls[idx].classList.add("on", "land");
            Sound.star(idx);
          }, reduced ? 0 : 420 + idx * 240);
        })(s);
      }
    }
    Sound.win();
  }

  function hideWin() {
    $("dlg-win").classList.remove("open");
  }

  return {
    show: show,
    showWin: showWin,
    hideWin: hideWin,
    renderHome: renderHome,
    fmt: fmt,
    get current() { return current; },
    get mapTier() { return mapTier; },
    get backTo() { return backTo; },
    set backTo(v) { backTo = v; },
    get lastResult() { return lastResult; }
  };
})();
