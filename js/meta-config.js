"use strict";

/* Mounts the shared meta-layer for Nonograms.
   Everything game-specific about progression lives here; nothing else in the
   game knows how stars, streaks or ranks are computed. */

var Meta = (function () {

  var LADDER = {
    /* Themed name AND the size — characterful without ever being ambiguous
       about what you're picking. */
    s5:  "Sketch",
    s10: "Draft",
    s15: "Detail",
    s20: "Blueprint"
  };

  var LEVELS = window.NONO_LEVELS;
  var SIZES = {};
  var tiers = window.NONO_TIERS.map(function (t) {
    SIZES[t.key] = t.size;
    return {
      key: t.key,
      name: LADDER[t.key],
      size: t.size,
      label: LADDER[t.key] + " · " + t.size + "×" + t.size,
      levels: t.levels,
      /* Par is baked per level, so the tier-level par function just reads it. */
      par: function (n) {
        var row = LEVELS[t.key][n - 1];
        return row ? row[2] : 0;
      },
      /* Blueprint is the gated tier — Bullpen's "Extreme unlocks later" idea,
         scaled to a game with 200 levels rather than 5,000. */
      requires: t.key === "s20" ? { cleared: 60 } : null
    };
  });

  /* Percentile curves.

     No backend yet, so these are a modelled distribution rather than measured
     data: the breakpoints are par-relative, which makes them honest about what
     they are — "fast for this puzzle" — instead of pretending to be a real
     population. When a leaderboard exists, rank.js swaps the source and nothing
     here changes. Keyed by tier, in ms, as [time, cumulative percent].

     Built from par so a player at exactly par sits mid-pack. */
  function curveFor(tierKey) {
    var mid = 0;
    var rows = LEVELS[tierKey];
    for (var i = 0; i < rows.length; i++) mid += rows[i][2];
    mid = mid / rows.length;
    return [
      [Math.round(mid * 0.35), 3],
      [Math.round(mid * 0.55), 12],
      [Math.round(mid * 0.80), 30],
      [Math.round(mid * 1.00), 50],
      [Math.round(mid * 1.45), 75],
      [Math.round(mid * 2.30), 94]
    ];
  }

  var curves = {};
  tiers.forEach(function (t) { curves[t.key] = curveFor(t.key); });

  /* The daily rotates size by weekday — a short one on Monday, the big one at
     the weekend. UTC weekday, matching daily.js's day boundary. */
  var DAILY_BY_DOW = ["s15", "s5", "s10", "s10", "s15", "s15", "s20"];

  var meta = GameMeta.create({
    id: "nonograms",
    prefix: "nono",
    tiers: tiers,
    curves: curves,
    daily: {
      freezes: { max: 3, earnEvery: 7 },
      firstDay: "2026-07-01",
      plan: function (day, dateKey) {
        var d = new Date(day * 86400000);
        var tier = DAILY_BY_DOW[d.getUTCDay()];
        return { day: day, dateKey: dateKey, tier: tier, index: day };
      }
    }
  });

  /* --- game-specific helpers layered on top ------------------------------ */

  meta.ladder = LADDER;
  meta.sizeOf = function (tierKey) { return SIZES[tierKey]; };
  meta.labelOf = function (tierKey) {
    return LADDER[tierKey] + " · " + SIZES[tierKey] + "×" + SIZES[tierKey];
  };

  /* A campaign level is three baked numbers: seed, grade, par. */
  meta.levelRow = function (tierKey, n) {
    var rows = LEVELS[tierKey];
    return rows && rows[n - 1] ? { seed: rows[n - 1][0], grade: rows[n - 1][1], par: rows[n - 1][2] } : null;
  };

  /* The daily is NOT a campaign level — reusing one would spoil it for whoever
     hasn't reached it yet. It gets its own seed from the date. */
  meta.dailyPuzzle = function (dateKey) {
    var plan = meta.daily.plan(dateKey);
    return {
      dateKey: plan.dateKey,
      day: plan.day,
      tier: plan.tier,
      size: SIZES[plan.tier],
      seed: meta.rng.hashSeed("nonograms-daily-" + plan.dateKey)
    };
  };

  /* Par for a puzzle whose board isn't in the baked table (the daily, and any
     shared code). Grades it with the same solver instrumentation the build
     script uses, then the same shared formula. */
  meta.parForBoard = function (size, rowClues, colClues) {
    var d = difficultyOf(size, rowClues, colClues);
    return d ? NonoPar.parMsFor(size, d.score) : 0;
  };

  return meta;
})();
