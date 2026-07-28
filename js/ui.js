"use strict";

/* Rendering + input. One Pointer Events code path for mouse and touch. */

(function () {
  const $ = (id) => document.getElementById(id);

  let els = {};
  let cellEls = [];
  let rowClueEls = [];
  let colClueEls = [];
  let cellPx = 24;
  let mode = "fill"; // "fill" | "x"
  let drag = null;
  let hovered = { r: -1, c: -1 };
  let built = false;
  let toastTimer = null;

  // ---- clue satisfaction ----------------------------------------------

  /* Which clue numbers of a line are provably placed by the player's marks.
     A filled run counts once it is closed by X/edge on both sides and
     matches the next expected clue, scanning greedily from each end. A line
     whose filled runs equal the clue exactly dims completely. */
  function clueSatisfaction(cells, clues) {
    const norm = clues.length === 1 && clues[0] === 0 ? [] : clues;
    const sat = new Array(clues.length).fill(false);
    const runs = runsOfLine(cells);
    if (norm.length === 0) {
      sat[0] = runs.length === 0;
      return sat;
    }
    if (runs.length === norm.length && runs.every((v, i) => v === norm[i])) {
      return sat.fill(true);
    }
    const n = cells.length;
    let j = 0;
    let pos = 0;
    while (pos < n && j < norm.length) {
      if (cells[pos] === 2) {
        pos++;
        continue;
      }
      if (cells[pos] === 0) break;
      let e = pos;
      while (e < n && cells[e] === 1) e++;
      if (e < n && cells[e] === 0) break; // run still open
      if (e - pos === norm[j]) {
        sat[j] = true;
        j++;
        pos = e;
      } else break;
    }
    let jr = norm.length - 1;
    pos = n - 1;
    while (pos >= 0 && jr >= j) {
      if (cells[pos] === 2) {
        pos--;
        continue;
      }
      if (cells[pos] === 0) break;
      let s = pos;
      while (s >= 0 && cells[s] === 1) s--;
      if (s >= 0 && cells[s] === 0) break;
      if (pos - s === norm[jr]) {
        sat[jr] = true;
        jr--;
        pos = s;
      } else break;
    }
    return sat;
  }

  function rowCells(r) {
    const n = Game.size;
    const out = new Array(n);
    for (let c = 0; c < n; c++) out[c] = Game.board[r * n + c];
    return out;
  }

  function colCells(c) {
    const n = Game.size;
    const out = new Array(n);
    for (let r = 0; r < n; r++) out[r] = Game.board[r * n + c];
    return out;
  }

  // ---- build / layout ---------------------------------------------------

  function buildBoard() {
    const n = Game.size;
    const grid = els.grid;
    grid.innerHTML = "";
    els.colClues.innerHTML = "";
    els.rowClues.innerHTML = "";
    cellEls = [];
    rowClueEls = [];
    colClueEls = [];

    grid.style.gridTemplateColumns = `repeat(${n}, var(--cell))`;
    grid.style.gridTemplateRows = `repeat(${n}, var(--cell))`;
    els.colClues.style.gridTemplateColumns = `repeat(${n}, var(--cell))`;
    els.rowClues.style.gridTemplateRows = `repeat(${n}, var(--cell))`;

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const d = document.createElement("div");
        d.className = "cell";
        if ((c + 1) % 5 === 0 && c !== n - 1) d.classList.add("vr");
        if ((r + 1) % 5 === 0 && r !== n - 1) d.classList.add("hb");
        if (c === n - 1) d.classList.add("lc");
        if (r === n - 1) d.classList.add("lr");
        grid.appendChild(d);
        cellEls.push(d);
      }
    }

    for (let c = 0; c < n; c++) {
      const d = document.createElement("div");
      d.className = "col-clue";
      if ((c + 1) % 5 === 0 && c !== n - 1) d.classList.add("vr");
      for (const num of Game.colClues[c]) {
        const s = document.createElement("span");
        s.textContent = num;
        d.appendChild(s);
      }
      els.colClues.appendChild(d);
      colClueEls.push(d);
    }
    for (let r = 0; r < n; r++) {
      const d = document.createElement("div");
      d.className = "row-clue";
      if ((r + 1) % 5 === 0 && r !== n - 1) d.classList.add("hb");
      for (const num of Game.rowClues[r]) {
        const s = document.createElement("span");
        s.textContent = num;
        d.appendChild(s);
      }
      els.rowClues.appendChild(d);
      rowClueEls.push(d);
    }

    const maxRC = Math.max(...Game.rowClues.map((cl) => cl.length));
    const maxCC = Math.max(...Game.colClues.map((cl) => cl.length));
    els.board.style.setProperty("--maxrc", maxRC);
    els.board.style.setProperty("--maxcc", maxCC);

    // highlight bars live inside #grid, which was just cleared
    grid.appendChild(els.hlRow);
    grid.appendChild(els.hlCol);
    hovered = { r: -1, c: -1 };

    built = true;
    layout();
    renderAll();
  }

  function layout() {
    if (!built) return;
    const n = Game.size;
    const maxRC = Math.max(...Game.rowClues.map((cl) => cl.length));
    const maxCC = Math.max(...Game.colClues.map((cl) => cl.length));
    const rect = els.boardArea.getBoundingClientRect();
    const CLUE = 0.62;
    let cell = Math.min(
      (rect.width - 16) / (n + maxRC * CLUE),
      (rect.height - 16) / (n + maxCC * CLUE),
      46
    );
    cell = Math.max(11, Math.floor(cell));
    cellPx = cell;
    els.board.style.setProperty("--cell", cell + "px");
    els.board.style.setProperty("--clue-cell", Math.round(cell * CLUE) + "px");
    positionHighlights();
  }

  // ---- render -----------------------------------------------------------

  function renderCell(i) {
    const d = cellEls[i];
    const v = Game.board[i];
    d.classList.toggle("f", v === 1);
    d.classList.toggle("x", v === 2);
    d.classList.toggle(
      "wrong",
      Game.settings.flagMistakes && v === 1 && Game.solution[i] === 0
    );
  }

  function renderLineClues(kind, idx) {
    const clues = kind === "row" ? Game.rowClues[idx] : Game.colClues[idx];
    const cells = kind === "row" ? rowCells(idx) : colCells(idx);
    const el = kind === "row" ? rowClueEls[idx] : colClueEls[idx];
    const sat = clueSatisfaction(cells, clues);
    const spans = el.children;
    let all = true;
    for (let i = 0; i < spans.length; i++) {
      spans[i].classList.toggle("sat", !!sat[i]);
      if (!sat[i]) all = false;
    }
    el.classList.toggle("done", all);
  }

  function renderAll() {
    const n = Game.size;
    for (let i = 0; i < n * n; i++) renderCell(i);
    for (let r = 0; r < n; r++) renderLineClues("row", r);
    for (let c = 0; c < n; c++) renderLineClues("col", c);
    renderChrome();
  }

  function renderChrome() {
    els.btnUndo.disabled = Game.undoStack.length === 0;
    els.btnRedo.disabled = Game.redoStack.length === 0;
    els.codeChip.textContent = Game.code();
    els.timer.textContent = formatTime(Game.getElapsedMs());

    if (Game.mode === "level" && Game.tier) {
      els.levelLabel.textContent = Meta.ladder[Game.tier] + " " + Game.level;
    } else if (Game.mode === "daily") {
      els.levelLabel.textContent = "Daily";
    } else {
      els.levelLabel.textContent = "Free play";
    }
  }

  function onGameChange(indices) {
    if (!built) return;
    if (indices === null) {
      buildBoard();
      hideWin();
      return;
    }
    const n = Game.size;
    const rows = new Set();
    const cols = new Set();
    for (const i of indices) {
      renderCell(i);
      rows.add((i / n) | 0);
      cols.add(i % n);
    }
    for (const r of rows) renderLineClues("row", r);
    for (const c of cols) renderLineClues("col", c);
    renderChrome();
  }

  function formatTime(ms) {
    const t = Math.floor(ms / 1000);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }

  // ---- highlights -------------------------------------------------------

  function setHighlight(r, c) {
    hovered = { r, c };
    positionHighlights();
  }

  function positionHighlights() {
    const { r, c } = hovered;
    const show = r >= 0 && c >= 0 && !Game.won;
    els.hlRow.style.display = show ? "block" : "none";
    els.hlCol.style.display = show ? "block" : "none";
    for (let i = 0; i < rowClueEls.length; i++) {
      rowClueEls[i].classList.toggle("hl", show && i === r);
    }
    for (let i = 0; i < colClueEls.length; i++) {
      colClueEls[i].classList.toggle("hl", show && i === c);
    }
    if (!show) return;
    els.hlRow.style.top = r * cellPx + "px";
    els.hlCol.style.left = c * cellPx + "px";
  }

  // ---- pointer input ----------------------------------------------------

  function cellFromEvent(e, clampInside) {
    const rect = els.grid.getBoundingClientRect();
    const bw = 2; // grid border width
    let c = Math.floor((e.clientX - rect.left - bw) / cellPx);
    let r = Math.floor((e.clientY - rect.top - bw) / cellPx);
    const n = Game.size;
    if (clampInside) {
      c = Math.max(0, Math.min(n - 1, c));
      r = Math.max(0, Math.min(n - 1, r));
      return { r, c };
    }
    if (r < 0 || c < 0 || r >= n || c >= n) return null;
    return { r, c };
  }

  function actionFor(state, useMode) {
    if (useMode === "fill") {
      if (state === 0) return { from: 0, to: 1 };
      if (state === 1) return { from: 1, to: 0 };
      return { from: 2, to: 0 };
    }
    if (state === 0) return { from: 0, to: 2 };
    if (state === 2) return { from: 2, to: 0 };
    return null; // X-mode tap on a filled cell: do nothing
  }

  function dragApply(r, c) {
    const i = r * Game.size + c;
    if (drag.applied.has(i)) return;
    drag.applied.add(i);
    if (Game.board[i] !== drag.action.from) return;
    Game.board[i] = drag.action.to;
    drag.changes.push({ i, from: drag.action.from, to: drag.action.to });
    renderCell(i);
    renderLineClues("row", r);
    renderLineClues("col", c);
  }

  function dragTo(r, c) {
    // lock to the row or column of the drag
    if (drag.axis === null && (r !== drag.r0 || c !== drag.c0)) {
      drag.axis = Math.abs(c - drag.c0) >= Math.abs(r - drag.r0) ? "row" : "col";
    }
    if (drag.axis === "row") r = drag.r0;
    else if (drag.axis === "col") c = drag.c0;
    else return;
    // cover every cell between the last handled one and here
    if (drag.axis === "row") {
      const step = c >= drag.lastC ? 1 : -1;
      for (let x = drag.lastC; x !== c + step; x += step) dragApply(drag.r0, x);
      drag.lastC = c;
    } else {
      const step = r >= drag.lastR ? 1 : -1;
      for (let x = drag.lastR; x !== r + step; x += step) dragApply(x, drag.c0);
      drag.lastR = r;
    }
    setHighlight(r, c);
  }

  /* Which rows/columns currently read as fully satisfied. Compared before and
     after a gesture so completing a line can whisper — one sound per gesture,
     not one per cell, or a ten-cell drag would fire ten tones. */
  function doneLines() {
    const set = new Set();
    for (let r = 0; r < rowClueEls.length; r++) {
      if (rowClueEls[r].classList.contains("done")) set.add("r" + r);
    }
    for (let c = 0; c < colClueEls.length; c++) {
      if (colClueEls[c].classList.contains("done")) set.add("c" + c);
    }
    return set;
  }

  function endDrag(commit) {
    if (!drag) return;
    const changes = drag.changes;
    const wasFill = drag.action && drag.action.to === 1;
    const wasMark = drag.action && drag.action.to === 2;
    drag = null;
    if (!changes.length) return;
    if (commit) {
      const before = doneLines();
      // board already carries the values; commit records undo + save + win
      Game.commit(changes);
      if (Game.won) return;   // the win sound owns this moment
      let newLine = false;
      doneLines().forEach((k) => { if (!before.has(k)) newLine = true; });
      if (newLine) Sound.line();
      else if (wasFill) Sound.fill();
      else if (wasMark) Sound.mark();
      else Sound.tap();
    } else {
      for (const ch of changes) Game.board[ch.i] = ch.from;
      for (const ch of changes) renderCell(ch.i);
    }
  }

  function bindPointer() {
    const grid = els.grid;
    grid.addEventListener("contextmenu", (e) => e.preventDefault());

    grid.addEventListener("pointerdown", (e) => {
      if (Game.won || drag) return;
      e.preventDefault();
      const pos = cellFromEvent(e, false);
      if (!pos) return;
      const i = pos.r * Game.size + pos.c;
      const useMode =
        e.pointerType === "mouse" && (e.button === 2 || e.ctrlKey) ? "x" : mode;
      const action = actionFor(Game.board[i], useMode);
      if (!action) return;
      drag = {
        pointerId: e.pointerId,
        action,
        r0: pos.r,
        c0: pos.c,
        lastR: pos.r,
        lastC: pos.c,
        axis: null,
        applied: new Set(),
        changes: [],
      };
      try {
        grid.setPointerCapture(e.pointerId);
      } catch (err) {}
      dragApply(pos.r, pos.c);
      setHighlight(pos.r, pos.c);
    });

    grid.addEventListener("pointermove", (e) => {
      if (drag && e.pointerId === drag.pointerId) {
        e.preventDefault();
        const pos = cellFromEvent(e, true);
        dragTo(pos.r, pos.c);
      } else if (!drag && e.pointerType === "mouse") {
        const pos = cellFromEvent(e, false);
        if (pos) setHighlight(pos.r, pos.c);
        else setHighlight(-1, -1);
      }
    });

    grid.addEventListener("pointerup", (e) => {
      if (drag && e.pointerId === drag.pointerId) endDrag(true);
      if (e.pointerType !== "mouse") setHighlight(-1, -1);
    });
    grid.addEventListener("pointercancel", (e) => {
      if (drag && e.pointerId === drag.pointerId) endDrag(true);
      setHighlight(-1, -1);
    });
    grid.addEventListener("pointerleave", () => {
      if (!drag) setHighlight(-1, -1);
    });
  }

  // ---- toast / dialogs ---------------------------------------------------

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2400);
  }

  function openDialog(el) {
    el.classList.add("open");
  }

  function closeDialogs() {
    document.querySelectorAll(".overlay.open").forEach((d) => d.classList.remove("open"));
  }

  /* The win screen belongs to the meta-layer — it has to render stars, the
     personal-best delta and the rank badge, none of which the board knows
     about. This is the whole hand-off. */
  function showWin() {
    MetaUI.showWin();
  }

  function hideWin() {
    MetaUI.hideWin();
  }

  function copyCode() {
    const code = Game.code();
    const done = () => toast(`Code ${code} copied`);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, () => toast(code));
    } else {
      toast(code);
    }
  }

  function setMode(m) {
    mode = m;
    els.modeFill.classList.toggle("active", m === "fill");
    els.modeX.classList.toggle("active", m === "x");
    els.modeFill.setAttribute("aria-pressed", m === "fill");
    els.modeX.setAttribute("aria-pressed", m === "x");
  }

  function openMenu() {
    els.chkMistakes.checked = Game.settings.flagMistakes;
    els.chkSound.checked = Game.settings.sound;
    els.chkHaptics.checked = Game.settings.haptics;
    // The code row only means something while a board exists.
    const hasBoard = !!Game.solution;
    els.menuCode.textContent = hasBoard ? Game.code() : "—";
    $("btn-copy-code").disabled = !hasBoard;
    $("btn-reset").hidden = !hasBoard || MetaUI.current !== "game";
    openDialog(els.dlgMenu);
  }

  let dlgSize = 10;

  function openNewDialog() {
    dlgSize = Game.settings.size;
    document.querySelectorAll("#size-picker button").forEach((b) => {
      b.classList.toggle("active", parseInt(b.dataset.size, 10) === dlgSize);
    });
    els.codeInput.value = "";
    openDialog(els.dlgNew);
  }

  /* Free play: a puzzle off the campaign. mode "free" means the meta-layer
     records nothing — no stars, no personal bests, no rank submission. */
  function startFromDialog() {
    const codeText = els.codeInput.value.trim();
    if (codeText) {
      const dec = decodePuzzleCode(codeText);
      if (!dec) {
        toast("Invalid code — expected e.g. 10-a1b2c3");
        return;
      }
      closeDialogs();
      Game.newGame(dec.size, dec.seed, { mode: "free" });
      openGame(MetaUI.current === "game" ? MetaUI.backTo : MetaUI.current);
      return;
    }
    closeDialogs();
    Game.newGame(dlgSize, randomSeed(), { mode: "free" });
    openGame(MetaUI.current === "game" ? MetaUI.backTo : MetaUI.current);
  }

  // ---- init --------------------------------------------------------------

  /* Show the board and (re)measure it. layout() reads the board area's box, so
     it must run while the screen is actually visible — measuring a hidden
     element yields zero and collapses every cell to the 11px minimum. */
  function openGame(from) {
    MetaUI.backTo = from || "home";
    MetaUI.show("game");
    buildBoard();
  }

  function bindControls() {
    // ---- home
    $("btn-continue").addEventListener("click", (e) => {
      const b = e.currentTarget;
      if (b.dataset.action === "resume") {
        if (Game.load()) { openGame("home"); return; }
      }
      const tier = b.dataset.tier, level = parseInt(b.dataset.level, 10);
      if (tier && Game.startLevel(tier, level)) openGame("home");
    });
    $("btn-daily").addEventListener("click", () => MetaUI.show("daily"));
    $("home-streak").addEventListener("click", () => MetaUI.show("daily"));
    $("btn-records").addEventListener("click", () => MetaUI.show("records"));
    $("btn-freeplay").addEventListener("click", openNewDialog);
    $("btn-home-menu").addEventListener("click", openMenu);

    $("tier-list").addEventListener("click", (e) => {
      const t = e.target.closest("[data-tier]");
      if (!t) return;
      if (t.classList.contains("locked")) {
        toast("Clear 60 levels to unlock Blueprint");
        return;
      }
      MetaUI.show("map", t.dataset.tier);
    });

    // ---- level map
    $("map-grid").addEventListener("click", (e) => {
      const b = e.target.closest("[data-level]");
      if (!b || b.disabled) return;
      if (Game.startLevel(MetaUI.mapTier, parseInt(b.dataset.level, 10))) openGame("map");
    });

    // ---- daily
    $("btn-daily-play").addEventListener("click", () => {
      Game.startDaily();
      openGame("daily");
    });
    $("cal-grid").addEventListener("click", (e) => {
      const b = e.target.closest("[data-date]");
      if (!b || b.disabled) return;
      Game.startDaily(b.dataset.date);
      openGame("daily");
    });

    // ---- back buttons
    document.querySelectorAll("[data-back]").forEach((b) => {
      b.addEventListener("click", () => MetaUI.show(b.dataset.back));
    });
    $("btn-back-game").addEventListener("click", () => {
      // Leaving mid-puzzle is not a loss — the save is kept and resumable.
      if (!Game.won) { Game.stopTimer(); Game.save(); }
      MetaUI.show(MetaUI.backTo);
    });

    // ---- win screen
    $("btn-win-next").addEventListener("click", (e) => {
      hideWin();
      const b = e.currentTarget;
      if (Game.startLevel(b.dataset.tier, parseInt(b.dataset.level, 10))) openGame(MetaUI.backTo);
    });
    $("btn-win-home").addEventListener("click", () => {
      hideWin();
      MetaUI.show("home");
    });
    els.btnWinClose.addEventListener("click", hideWin);

    $("btn-start").addEventListener("click", startFromDialog);
    els.codeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") startFromDialog();
    });
    document.querySelectorAll("#size-picker button").forEach((b) => {
      b.addEventListener("click", () => {
        dlgSize = parseInt(b.dataset.size, 10);
        document
          .querySelectorAll("#size-picker button")
          .forEach((x) => x.classList.toggle("active", x === b));
      });
    });
    document.querySelectorAll("[data-close]").forEach((b) => {
      b.addEventListener("click", closeDialogs);
    });
    document.querySelectorAll(".overlay").forEach((ov) => {
      ov.addEventListener("pointerdown", (e) => {
        if (e.target === ov && ov !== els.dlgWin) closeDialogs();
      });
    });

    els.btnMenu.addEventListener("click", openMenu);
    els.chkMistakes.addEventListener("change", () => {
      Game.settings.flagMistakes = els.chkMistakes.checked;
      Game.saveSettings();
      renderAll();
    });
    els.chkSound.addEventListener("change", () => {
      Game.settings.sound = els.chkSound.checked;
      Game.saveSettings();
      if (Game.settings.sound) Sound.fill();   // confirm it audibly
    });
    els.chkHaptics.addEventListener("change", () => {
      Game.settings.haptics = els.chkHaptics.checked;
      Game.saveSettings();
      if (Game.settings.haptics) Sound.tap();
    });
    $("btn-reset").addEventListener("click", () => {
      closeDialogs();
      Game.resetBoard();
      toast("Board cleared (undo to restore)");
    });
    $("btn-copy-code").addEventListener("click", copyCode);
    els.codeChip.addEventListener("click", copyCode);

    els.modeFill.addEventListener("click", () => setMode("fill"));
    els.modeX.addEventListener("click", () => setMode("x"));
    els.btnUndo.addEventListener("click", () => Game.undo());
    els.btnRedo.addEventListener("click", () => Game.redo());

    els.btnHint.addEventListener("click", () => {
      if (Game.won) return;
      const hint = Game.computeHint();
      if (!hint) return;
      Game.applyHint(hint);
      if (!Game.won) {
        const cell = cellEls[hint.i];
        cell.classList.remove("flash");
        void cell.offsetWidth; // restart animation
        cell.classList.add("flash");
      }
      toast(
        hint.type === "wrong"
          ? "That filled cell was wrong — removed it"
          : hint.value === 1
          ? "This cell must be filled"
          : "This cell must be empty"
      );
    });

    els.btnCheck.addEventListener("click", () => {
      if (Game.won) return;
      const { wrongFills, wrongXs } = Game.checkProgress();
      if (wrongFills === 0 && wrongXs === 0) {
        toast("Looking good — no mistakes so far ✓");
      } else {
        const parts = [];
        if (wrongFills) parts.push(`${wrongFills} filled cell${wrongFills > 1 ? "s" : ""}`);
        if (wrongXs) parts.push(`${wrongXs} X mark${wrongXs > 1 ? "s" : ""}`);
        toast(parts.join(" and ") + " wrong");
      }
    });

    window.addEventListener("resize", layout);
    window.addEventListener("orientationchange", layout);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        Game.stopTimer();
        if (!Game.won) Game.save();
      } else {
        Game.resumeTimer();
      }
    });
    window.addEventListener("pagehide", () => {
      Game.stopTimer();
      if (!Game.won) Game.save();
    });

    setInterval(() => {
      els.timer.textContent = formatTime(Game.getElapsedMs());
    }, 500);
  }

  function savedCodeMatches(dec) {
    const data = Game.savedRaw();
    return !!data && data.size === dec.size && (data.seed >>> 0) === dec.seed;
  }

  function init() {
    els = {
      boardArea: $("board-area"),
      board: $("board"),
      grid: $("grid"),
      colClues: $("col-clues"),
      rowClues: $("row-clues"),
      hlRow: $("hl-row"),
      hlCol: $("hl-col"),
      timer: $("timer"),
      levelLabel: $("level-label"),
      codeChip: $("code-chip"),
      btnMenu: $("btn-menu"),
      modeFill: $("mode-fill"),
      modeX: $("mode-x"),
      btnUndo: $("btn-undo"),
      btnRedo: $("btn-redo"),
      btnHint: $("btn-hint"),
      btnCheck: $("btn-check"),
      toast: $("toast"),
      dlgNew: $("dlg-new"),
      dlgMenu: $("dlg-menu"),
      dlgWin: $("dlg-win"),
      btnWinClose: $("btn-win-close"),
      codeInput: $("code-input"),
      chkMistakes: $("chk-mistakes"),
      chkSound: $("chk-sound"),
      chkHaptics: $("chk-haptics"),
      menuCode: $("menu-code"),
    };

    Game.loadSettings();
    Game.onChange = onGameChange;
    Game.onWin = showWin;

    setMode("fill");
    bindPointer();
    bindControls();

    /* Startup routing. A shared code goes straight to its board; otherwise the
       game opens on the home screen rather than dropping straight into a
       puzzle, because there is now a campaign, a daily and a streak to see. */
    let started = false;
    const urlCode = new URLSearchParams(location.search).get("p");
    if (urlCode) {
      const dec = decodePuzzleCode(urlCode);
      if (dec) {
        if (savedCodeMatches(dec)) started = Game.load();
        if (!started) {
          Game.newGame(dec.size, dec.seed, { mode: "free" });
          started = true;
        }
      }
    }

    if (started) {
      openGame("home");
    } else {
      MetaUI.show("home");
    }

    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    window.__game = Game; // debug/test hook
  }

  document.addEventListener("DOMContentLoaded", init);
})();
