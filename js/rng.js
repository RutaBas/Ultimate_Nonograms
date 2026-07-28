"use strict";

/* Seeded PRNG (mulberry32). Every random choice in puzzle generation flows
   through one of these streams, so a (size, seed) pair fully reproduces a
   puzzle — that is what makes share codes work. */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}

/* Share codes: "<size>-<seed in base36>", e.g. "10-1x4k9z". */

function encodePuzzleCode(size, seed) {
  return size + "-" + (seed >>> 0).toString(36);
}

function decodePuzzleCode(code) {
  const m = /^\s*(\d{1,2})\s*-\s*([0-9a-z]{1,7})\s*$/i.exec(code || "");
  if (!m) return null;
  const size = parseInt(m[1], 10);
  const seed = parseInt(m[2], 36) >>> 0;
  if (size !== 5 && size !== 10 && size !== 15 && size !== 20) return null;
  return { size, seed };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { mulberry32, randomSeed, encodePuzzleCode, decodePuzzleCode };
}
