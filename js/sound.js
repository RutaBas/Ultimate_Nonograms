"use strict";

/* Sound — the "Studio" set, picked at the design gate.
   Warm, wooden, soft sine tones. Synthesized with Web Audio; nothing ships as
   an asset file.

   Proportionality is the whole design: filling a cell is the sound you hear a
   thousand times, so it is the quietest thing here. Completing a line is a
   whisper. Only the win is allowed to be a moment.

   The context is created lazily on the first gesture — iOS refuses to start one
   before a user interaction, so constructing it at load would leave the game
   permanently silent. */

var Sound = (function () {

  var actx = null;

  function ac() {
    if (!Game.settings.sound) return null;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      return actx;
    } catch (e) {
      return null;
    }
  }

  function tone(a, t0, f, dur, gain, glideTo) {
    var o = a.createOscillator(), g = a.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(f, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function buzz(pattern) {
    if (!Game.settings.haptics) return;
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) {} }
  }

  return {
    fill: function () {
      var a = ac(); if (!a) return;
      var t = a.currentTime;
      tone(a, t, 587, 0.10, 0.17);
      tone(a, t, 1174, 0.06, 0.04);
    },
    mark: function () {
      var a = ac(); if (!a) return;
      tone(a, a.currentTime, 392, 0.09, 0.11);
    },
    line: function () {
      var a = ac(); if (!a) return;
      var t = a.currentTime;
      tone(a, t, 784, 0.20, 0.13);
      tone(a, t + 0.08, 1046, 0.22, 0.09);
    },
    wrong: function () {
      var a = ac(); if (!a) return;
      tone(a, a.currentTime, 294, 0.20, 0.16, 196);
      buzz(30);
    },
    win: function () {
      var a = ac();
      buzz([14, 50, 14, 50, 26]);
      if (!a) return;
      var t = a.currentTime;
      [523, 587, 659, 784, 880].forEach(function (f, i) {
        tone(a, t + i * 0.11, f, 0.65, 0.16);
        tone(a, t + i * 0.11, f * 2, 0.45, 0.045);
      });
      tone(a, t + 0.60, 1046, 1.0, 0.13);
    },
    /* A star landing on the win screen — one per star, pitched up in turn. */
    star: function (index) {
      var a = ac(); if (!a) return;
      tone(a, a.currentTime, [659, 784, 1046][index] || 1046, 0.30, 0.13);
      buzz(12);
    },
    tap: function () { buzz(8); },
    buzz: buzz
  };
})();
