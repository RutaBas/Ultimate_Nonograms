"use strict";

/* Game state: current puzzle, player board, undo/redo, timer, persistence.
   No DOM here — ui.js renders this state and calls into it. */

var SAVE_KEY = "nonograms.save.v1";        // legacy — migrated, see migrateLegacy()
var SETTINGS_KEY = "nonograms.settings.v1";
var UNDO_CAP = 300;

/* Persistence now goes through the shared store so save, settings and the whole
   meta-layer share one namespace and one migration path. */
var Store = Meta.store;

/* One-shot: fold the pre-framework keys into the namespaced store so an
   in-progress puzzle and existing settings survive the upgrade. */
(function migrateLegacy() {
  Store.migrate("save", 1, function () {
    var old = Store.getRaw(SAVE_KEY, null);
    if (!old) return undefined;
    Store.delRaw(SAVE_KEY);
    old.mode = "free";          // pre-framework games had no level context
    return old;
  });
  Store.migrate("settings", 1, function () {
    var old = Store.getRaw(SETTINGS_KEY, null);
    if (!old) return undefined;
    Store.delRaw(SETTINGS_KEY);
    return old;
  });
})();

var Game = {
  size: 10,
  seed: 0,
  solution: null, // Uint8Array, 0/1
  rowClues: null,
  colClues: null,
  board: null, // Uint8Array, 0 unknown / 1 filled / 2 X
  undoStack: [],
  redoStack: [],
  elapsedMs: 0,
  runningSince: null, // timestamp while timer runs
  won: false,

  /* Where this puzzle sits in the meta-layer.
     mode: "level" (campaign) | "daily" | "free" (a code or a random puzzle). */
  mode: "free",
  tier: null,
  level: 0,
  dateKey: null,
  par: 0,

  /* Penalty counters feeding the star rule. A mistake is counted the moment a
     wrong cell is FILLED — measured from the board itself rather than from
     whether the player happened to press Check, so the third star means the
     same thing for everyone. Undoing a mistake does not erase it; it happened. */
  hints: 0,
  mistakes: 0,

  settings: {
    size: 10,
    flagMistakes: false,
    sound: true,
    haptics: true,
  },

  onChange: null, // ui hook: (changedIndices|null) => void, null = full redraw
  onWin: null,

  code() {
    return encodePuzzleCode(this.size, this.seed);
  },

  /* ctx (optional): {mode, tier, level, dateKey, par}. Absent = free play. */
  newGame(size, seed, ctx) {
    const puzzle = generate(size, seed);
    this.size = size;
    this.seed = seed;
    this.solution = puzzle.solution;
    this.rowClues = puzzle.rowClues;
    this.colClues = puzzle.colClues;
    this.board = new Uint8Array(size * size);
    this.undoStack = [];
    this.redoStack = [];
    this.elapsedMs = 0;
    this.runningSince = Date.now();
    this.won = false;
    this.hints = 0;
    this.mistakes = 0;

    ctx = ctx || {};
    this.mode = ctx.mode || "free";
    this.tier = ctx.tier || null;
    this.level = ctx.level || 0;
    this.dateKey = ctx.dateKey || null;
    /* The daily's board isn't in the baked table, so grade it now. */
    this.par = ctx.par || (this.mode === "daily"
      ? Meta.parForBoard(size, puzzle.rowClues, puzzle.colClues)
      : 0);

    this.settings.size = size;
    this.saveSettings();
    this.save();
    if (this.onChange) this.onChange(null);
  },

  /* Start campaign level n of a tier. */
  startLevel(tierKey, n) {
    const row = Meta.levelRow(tierKey, n);
    if (!row) return false;
    this.newGame(Meta.sizeOf(tierKey), row.seed, {
      mode: "level", tier: tierKey, level: n, par: row.par
    });
    return true;
  },

  /* Start (or resume) the daily for a given date key; defaults to today. */
  startDaily(dateKey) {
    const d = Meta.dailyPuzzle(dateKey || Meta.daily.plan().dateKey);
    this.newGame(d.size, d.seed, { mode: "daily", tier: d.tier, dateKey: d.dateKey });
    return d;
  },

  /* changes: [{i, from, to}] — one user gesture = one undo entry */
  commit(changes) {
    if (!changes.length || this.won) return;
    this.undoStack.push(changes);
    if (this.undoStack.length > UNDO_CAP) this.undoStack.shift();
    this.redoStack = [];
    for (const ch of changes) {
      // A cell filled where the solution is empty is a mistake, counted once
      // as it happens. Undo restores the board, not the record.
      if (ch.to === 1 && ch.from !== 1 && this.solution[ch.i] === 0) this.mistakes++;
      this.board[ch.i] = ch.to;
    }
    this.afterBoardChange(changes.map((c) => c.i));
  },

  undo() {
    const changes = this.undoStack.pop();
    if (!changes) return;
    for (const ch of changes) this.board[ch.i] = ch.from;
    this.redoStack.push(changes);
    if (this.won) {
      this.won = false;
      this.resumeTimer();
    }
    this.afterBoardChange(changes.map((c) => c.i));
  },

  redo() {
    const changes = this.redoStack.pop();
    if (!changes) return;
    for (const ch of changes) this.board[ch.i] = ch.to;
    this.undoStack.push(changes);
    this.afterBoardChange(changes.map((c) => c.i));
  },

  resetBoard() {
    const changes = [];
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] !== 0) changes.push({ i, from: this.board[i], to: 0 });
    }
    this.commit(changes);
  },

  afterBoardChange(indices) {
    if (this.checkWin()) {
      this.won = true;
      this.stopTimer();
      Store.del("save");
      if (this.onChange) this.onChange(indices);
      if (this.onWin) this.onWin();
      return;
    }
    this.save();
    if (this.onChange) this.onChange(indices);
  },

  checkWin() {
    for (let i = 0; i < this.board.length; i++) {
      if ((this.board[i] === 1) !== (this.solution[i] === 1)) return false;
    }
    return true;
  },

  /* {wrongFills, wrongXs} — for the Check button */
  checkProgress() {
    let wrongFills = 0;
    let wrongXs = 0;
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] === 1 && this.solution[i] === 0) wrongFills++;
      if (this.board[i] === 2 && this.solution[i] === 1) wrongXs++;
    }
    return { wrongFills, wrongXs };
  },

  /* Hint: first point out (and remove) a wrong fill; otherwise run the line
     solver from the player's correct fills and reveal one deduced cell. */
  computeHint() {
    const n = this.size;
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] === 1 && this.solution[i] === 0) {
        return { type: "wrong", i };
      }
    }
    const input = new Uint8Array(n * n);
    for (let i = 0; i < input.length; i++) {
      if (this.board[i] === 1) input[i] = FILLED;
    }
    const res = propagate(n, this.rowClues, this.colClues, input);
    const candidates = [];
    for (let i = 0; i < input.length; i++) {
      if (res.board[i] === FILLED && this.board[i] !== 1) candidates.push(i);
      else if (res.board[i] === EMPTY && this.board[i] === 0) candidates.push(i);
    }
    if (!candidates.length) return null; // board already complete
    // prefer a cell touching existing player marks — feels less random
    let pick = -1;
    for (const i of candidates) {
      const r = (i / n) | 0;
      const c = i % n;
      const near =
        (c > 0 && this.board[i - 1] !== 0) ||
        (c < n - 1 && this.board[i + 1] !== 0) ||
        (r > 0 && this.board[i - n] !== 0) ||
        (r < n - 1 && this.board[i + n] !== 0);
      if (near) {
        pick = i;
        break;
      }
    }
    if (pick < 0) pick = candidates[(Math.random() * candidates.length) | 0];
    return { type: "deduce", i: pick, value: res.board[pick] === FILLED ? 1 : 2 };
  },

  applyHint(hint) {
    this.hints++;
    if (hint.type === "wrong") {
      this.commit([{ i: hint.i, from: this.board[hint.i], to: 0 }]);
    } else {
      this.commit([{ i: hint.i, from: this.board[hint.i], to: hint.value }]);
    }
  },

  // ---- timer ----

  getElapsedMs() {
    return this.elapsedMs + (this.runningSince ? Date.now() - this.runningSince : 0);
  },

  stopTimer() {
    this.elapsedMs = this.getElapsedMs();
    this.runningSince = null;
  },

  resumeTimer() {
    if (!this.runningSince && !this.won) this.runningSince = Date.now();
  },

  // ---- persistence ----

  save() {
    Store.set("save", {
      size: this.size,
      seed: this.seed,
      board: Array.from(this.board).join(""),
      elapsedMs: this.getElapsedMs(),
      undoStack: this.undoStack,
      redoStack: this.redoStack,
      mode: this.mode,
      tier: this.tier,
      level: this.level,
      dateKey: this.dateKey,
      par: this.par,
      hints: this.hints,
      mistakes: this.mistakes,
    });
  },

  hasSave() {
    const d = Store.get("save", null);
    return !!(d && d.board && typeof d.seed === "number");
  },

  savedRaw() {
    return Store.get("save", null);
  },

  savedContext() {
    const d = Store.get("save", null);
    if (!d) return null;
    return {
      mode: d.mode || "free", tier: d.tier || null, level: d.level || 0,
      dateKey: d.dateKey || null, size: d.size || 0,
    };
  },

  /* Returns true if a valid in-progress game was restored. */
  load() {
    const data = Store.get("save", null);
    if (!data || !data.board || typeof data.seed !== "number") return false;
    if (![5, 10, 15, 20].includes(data.size)) return false;
    if (data.board.length !== data.size * data.size) return false;
    const puzzle = generate(data.size, data.seed >>> 0);
    this.size = data.size;
    this.seed = data.seed >>> 0;
    this.solution = puzzle.solution;
    this.rowClues = puzzle.rowClues;
    this.colClues = puzzle.colClues;
    this.board = Uint8Array.from(data.board, (ch) => {
      const v = ch.charCodeAt(0) - 48;
      return v >= 0 && v <= 2 ? v : 0;
    });
    this.undoStack = Array.isArray(data.undoStack) ? data.undoStack : [];
    this.redoStack = Array.isArray(data.redoStack) ? data.redoStack : [];
    this.elapsedMs = typeof data.elapsedMs === "number" ? data.elapsedMs : 0;
    this.runningSince = Date.now();
    this.won = false;

    this.mode = data.mode || "free";
    this.tier = data.tier || null;
    this.level = data.level || 0;
    this.dateKey = data.dateKey || null;
    this.par = data.par || 0;
    // Penalties are part of the save: reloading mid-puzzle must not launder a
    // mistake into a clean solve.
    this.hints = data.hints || 0;
    this.mistakes = data.mistakes || 0;
    return true;
  },

  saveSettings() {
    Store.set("settings", this.settings);
  },

  loadSettings() {
    const s = Store.get("settings", null);
    if (s && typeof s === "object") {
      if ([5, 10, 15, 20].includes(s.size)) this.settings.size = s.size;
      this.settings.flagMistakes = !!s.flagMistakes;
      if (s.sound !== undefined) this.settings.sound = !!s.sound;
      if (s.haptics !== undefined) this.settings.haptics = !!s.haptics;
    }
  },

  /* Hand the win to the meta-layer and get back everything the win screen
     needs. One call, one place — this is the whole integration surface. */
  recordWin() {
    return Meta.recordWin({
      mode: this.mode,
      tier: this.tier,
      level: this.level,
      dateKey: this.dateKey,
      ms: this.getElapsedMs(),
      hints: this.hints,
      mistakes: this.mistakes,
      par: this.par,
    });
  },
};
