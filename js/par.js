"use strict";

/* Par time — one formula, two consumers.

   scripts/build-levels.js bakes par into the campaign table; the daily puzzle
   computes it at runtime because its board isn't known until the day arrives.
   If those two disagreed, a daily and a campaign level of identical difficulty
   would demand different times for the same third star. So the formula lives
   here and both sides require it.

   Deliberately FORGIVING. Par derived from how fast a puzzle can theoretically
   be solved turns 3 stars into a speedrun and the campaign stops being a puzzle
   game. This is calibrated so an unhurried but focused solve lands under par —
   the star you lose should come from a hint or a mistake, not from thinking. */

(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NonoPar = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {

  /* size: grid edge. score: 0..1 from solver.difficultyOf(). */
  function parMsFor(size, score) {
    var cells = size * size;
    var secPerCell = 1.15 + 2.6 * score;
    var raw = cells * secPerCell * 1.15;
    return Math.round(Math.max(30, raw)) * 1000;
  }

  return { parMsFor: parMsFor };
});
