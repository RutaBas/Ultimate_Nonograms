# Nonograms — design brief

Round 1 of the design gate. This game already ships a look (dark slate shell, warm paper
grid, blue accent, system font), so this brief is not starting from nothing. It is doing two
jobs at once:

1. Giving the game a **concept anchor** it never had — which is why it currently reads as
   competent but generic, and why it defaults to `-apple-system`.
2. Designing the **new meta-layer screens** the framework needs: home / level map, daily
   calendar, records panel, and a win screen that now has to carry stars, a personal-best
   delta, and a rank badge.

Three directions are visualised in `design-moodboard.html`. Stages 1–6 below are filled in
per direction there; this file records the shared decisions and will be completed with the
picked direction, the confirmed screens, and the chosen sound set after round 2.

---

## 1. Concept anchor

The question: what does *solving a nonogram* actually feel like? Not "logic puzzle" — the
specific sensation is **a picture surfacing out of noise**. You are not building the image,
you are uncovering one that was already there. Every direction below is a different answer
to where that uncovering happens.

| | Anchor | One sentence |
| --- | --- | --- |
| **A** | **Darkroom** | Nonograms feels like watching a photograph come up in the developing tray under a safelight. |
| **B** | **Drafting table** | Nonograms feels like pencilling in a technical drawing until the object resolves. |
| **C** | **Woodblock** | Nonograms feels like cutting and pulling a print, one block at a time. |

Direction A is the biggest departure from what is on screen now; B is the closest evolution
of it; C is the warmest.

## 2. Color

Muted throughout — no saturated blue-purple. Each direction carries a dominant, a dark
neutral background (never pure black), a paper tone for the grid, and exactly one accent
reserved for tappable things. Full swatches with hex + role are in the moodboard.

Constraint applied to all three: body text ≥ 4.5:1 on its background, and the grid's
filled/empty states must stay distinguishable in direct sun — which is why the "empty"
mark stays a drawn glyph rather than a pale tint.

## 3. Typography

One heading face + one body face from Google Fonts, self-hosted or preloaded. The current
`-apple-system` default goes. Numerals matter more than usual here: clue numbers, timers,
level numbers, and par times are all read at a glance, so every direction pairs a display
face with a **tabular-figure** face for numerals.

## 4. Spacing & depth

Shared across directions: a 4 / 8 / 16 / 24 / 32 scale, ≥44px tap targets (the existing
`--cell: 24px` is a *drawing surface*, not a button, and stays as is), and ONE material per
direction applied consistently, with a real pressed state.

## 5. Motion language

Shared touchpoints: cell fill, screen transition, level-tile unlock, star award, streak
increment. The star award is the new one that matters — it is the moment the meta-layer
either feels earned or feels like a popup. Each direction proposes one personality.

## 6. Feedback & juice

Proportionality is the rule: a filled cell gets a tick, a completed line gets a whisper, and
only the win gets the full treatment. The new elements have to be ranked into that scale —
a third star is a bigger moment than a first, and a broken streak needs to be *felt* without
being punishing.

Sound sets are chosen interactively in round 2 (`design-sound.html`), synthesized with Web
Audio so nothing ships as an asset.

## 7. Screens & layout

New or changed screens, all at ~390px portrait:

- **Home** — title, streak indicator, one primary action ("Continue"), tier row. On an
  anchor-derived background, not a flat fill. *(New — the game currently opens straight
  into a board.)*
- **Level map** — 50 numbered tiles per tier with star pips and a lock state; the tier gate
  ("clear 60 to open 20×20") shown as progress, not a wall.
- **Daily** — today's puzzle plus a month calendar of past days, solved ones marked, future
  ones dimmed.
- **Win** — the payoff, and now the busiest screen: stars, time, personal-best delta,
  rank badge, streak, next level. Needs a hierarchy so it doesn't read as a dashboard.
- **Records** — per-tier bests and the improvement trend.
- **In-game HUD** — unchanged in structure; gains a level label and a par indicator.

There is no lose state — a nonogram is never unwinnable, and mistakes cost stars rather
than ending the run. So no lose screen.

## 8. App-store-level extras

Already in place: manifest, icons, service worker, safe-area insets. To confirm in round 2:
theme/splash color per the chosen direction, the first-launch how-to (must not block
returning players), and that the new scrolling screens keep pull-to-refresh disabled.

---

## Difficulty ladders

The tiers are the four grid sizes. Names derive from the anchor:

| | 5×5 | 10×10 | 15×15 | 20×20 |
| --- | --- | --- | --- | --- |
| **A — Darkroom** | Test Strip | Contact Sheet | Enlargement | Master Print |
| **B — Drafting table** | Sketch | Draft | Detail | Blueprint |
| **C — Woodblock** | Trace | Cut | Proof | Impression |

The 20×20 tier is the gated one — Bullpen's "Extreme unlocks after 1,000 puzzles" idea,
scaled to this game: it opens after 60 levels are cleared across the other three tiers.

---

## Decisions — SIGNED OFF

- [x] **Direction B — Drafting table.** "Nonograms feels like pencilling in a technical
      drawing until the object resolves." An evolution of the existing slate-and-paper look
      rather than a replacement.
- [x] **Ladder: themed names *plus* the size.** Rendered as `Sketch · 5×5`, `Draft · 10×10`,
      `Detail · 15×15`, `Blueprint · 20×20` — characterful but never ambiguous about what
      you're picking. Blueprint is the gated tier (60 levels cleared).
- [x] **Screens approved as previewed** in `design-screens.html` — home, level map, daily
      calendar, win. No lose screen.
- [x] **Sound set: Studio.** Warm, wooden, soft marimba-ish sine tones. Synthesized with Web
      Audio; no asset files.

### Locked values

| | |
| --- | --- |
| bg / panel / edge | `#1b212b` / `#232b37` / `#333e4d` |
| paper / clue paper | `#e9e5db` / `#d9d4c7` |
| graphite (ink) / grid line / x-mark | `#2f343c` / `#767f8d` / `#8d8577` |
| accent (tappable only) | `#7fa8b0` on `#141a20` |
| text / muted | `#e6ebf2` / `#8b98aa` |
| display / numerals | Space Grotesk 600–700 / Space Mono 400–700 |
| motion | 90ms, `cubic-bezier(.3,.9,.4,1)`, linear, no bounce |
| material | flat panels, 1px edge, no shadow; pressed = `scale(.985–.95)` |
| spacing | 4 / 8 / 16 / 24 / 32; tap targets ≥44px (`--cell: 24px` is a drawing surface, not a button) |

### Home background (confirmed)

Not a flat fill. Layered: a 13px graph grid at 5.5% accent, a 65px module grid at 10%, two
large faint construction arcs, corner crop marks, and a vignette. The sheet reads as
drafting paper without competing with the tier rows on top of it.

### Stars

Three filled cells, not ★★★ — the game's own vocabulary, reading as a one-row nonogram.
`3` = clean and under par, `2` = clean, `1` = solved with a hint or a mistake. Par is
deliberately forgiving (see `scripts/build-levels.js`): thinking should never cost a star,
only hints and errors.

### Sound map (Studio)

| Moment | Sound |
| --- | --- |
| Fill a cell | 587Hz sine 100ms + octave at 4% — the quietest thing in the game |
| Mark empty | 392Hz sine 90ms |
| Line complete | 784Hz → 1046Hz, a whisper |
| Mistake found | 294Hz gliding down to 196Hz, 200ms |
| Solved | Rising 523/587/659/784/880 with octaves, then a held 1046 |

Haptics ride alongside; both sit behind a settings toggle defaulting to on. The audio context
is created lazily on first gesture (iOS refuses otherwise).
