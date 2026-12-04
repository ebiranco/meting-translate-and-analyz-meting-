---
name: sprezzature
description: VoxLink's curated visual language ("sprezzatura" = studied nonchalance) — tokens, glass layers, type scale, motion curve and dos/don'ts. Use when adding a component, choosing a colour, spacing or shadow, or judging whether a screen matches the app's look.
---

# Sprezzature — the VoxLink visual language

The design should look effortless: layered, calm, and precise underneath. Nothing
shouts; every edge is deliberate. This skill is the local source of truth because
the published `sprezzature` package does not exist on npm.

## Tokens (defined once in `apps/web/src/index.css`)

Never hard-code these values in components.

| Token | Role |
|---|---|
| `--background` / `--foreground` | page canvas and body text |
| `--card` / `--popover` | raised surfaces |
| `--primary` / `--primary-foreground` | action, focus, active section |
| `--secondary`, `--muted`, `--accent` | quiet fills and hover states |
| `--border`, `--input`, `--ring` | hairlines and focus ring |
| `--success`, `--warning`, `--destructive` | status only, never decoration |
| `--glass-tint`, `--glass-blur`, `--sheen`, `--depth-color` | glass material |
| `--ambient-a/b/c` | the three aurora light sources |

Dark mode is deep indigo/violet with cyan and magenta refraction. Light mode is
porcelain pastel with the same geometry. Both must pass 4.5:1 for body text and
3:1 for large text and UI boundaries.

## Surfaces — pick one level, do not invent another

- `glass-panel` — recessed chrome: nav rails, inline toolbars.
- `glass` — default card inside a pane.
- `glass-strong` — header, settings rail, modal, teleprompter shell.
- `sheen-top` — adds the single specular hairline on a raised top edge.
- `depth-1` / `depth-2` — shadow-only elevation when a blur would be excessive.
- `lift`, `tilt-hover`, `press` — micro-interaction utilities; at most one per element.

Rules: maximum three blurred layers visible at once; a glass element must still
read on a flat background; never place text directly on `app-glow` without a
surface.

## Type

- Inter Variable for Latin, Vazirmatn Variable for Persian; both load from
  `@fontsource-variable`. `html[lang="fa"]` switches the stack automatically.
- Sizes in use: 10px labels (uppercase, tracking 0.12em), 11px meta, 12–13px body,
  15px section titles, 18px page titles. Do not introduce new sizes casually.
- Numerals in timers use `font-mono tabular-nums` so the width never jumps.
- RTL: use logical properties; verify the layout mirrored, not just text-aligned.

## Motion

- One curve: `cubic-bezier(0.22, 1, 0.36, 1)`.
- Enter 360–480ms, hover 120–220ms, layout/panel 300ms.
- Animate `transform` and `opacity` only. Never animate `backdrop-filter`.
- `prefers-reduced-motion` already collapses everything; do not add motion that
  bypasses the media query.

## Colour discipline

- Violet/indigo is the primary action colour; cyan is the secondary accent;
  magenta is the third refraction, used sparingly in gradients.
- Status colours are semantic: green = live/covered, amber = warning/behind,
  rose = destructive/connection error.
- Gradients go on thin accents (progress bar, icon tile, aurora text) — not on
  large fills behind body copy.

## Copy

- Short, concrete, sentence case. No "seamlessly", "revolutionary", "unleash".
- Persian copy is written, not machine-translated: keep the same register as the
  English and use Persian numerals where it reads naturally.
- Every empty state says what to do next; every error says what failed and how to
  recover in one line.

## Checklist before calling a screen done

1. Only token colours; no arbitrary hex except translucent widget chrome.
2. One elevation level per surface; sheen on the topmost raised element only.
3. Focus ring visible on every interactive element, in both directions.
4. Persian pass: flip direction, check truncation and icon order.
5. No layout shift when a timer, badge or translation arrives.
6. Reduced motion honoured; no animation that hides content permanently.
