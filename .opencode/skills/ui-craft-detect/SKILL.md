---
name: ui-craft-detect
description: Run ui-craft-detect (machine-readable anti-"AI slop" lint) against VoxLink components and fix the findings it reports. Use when a screen looks generic, before shipping a visual change, or when reviewing a component for typography, spacing, colour, motion and copy quality.
---

# ui-craft-detect

`ui-craft-detect` is a CLI detector, not a prompt pack. It scans source files and
reports design smells with stable rule ids. Run it, fix the findings that matter,
re-run until clean — do not "fix" a finding by disabling the rule.

## Invocation

```powershell
# Whole web app
npx -y ui-craft-detect@0.13.0 apps/web/src

# One feature
npx -y ui-craft-detect@0.13.0 apps/web/src/features/settings

# Machine-readable
npx -y ui-craft-detect@0.13.0 apps/web/src --json
```

Do not add it to `package.json` dependencies: it is a review tool, not a runtime
dependency, and the repo must stay installable offline.

## How to triage

1. Run on the folder that changed, not the whole repo.
2. Group findings by rule id; a rule firing on 12 files is one decision, not 12.
3. Fix in this order: contrast/legibility → spacing/rhythm → typography scale →
   colour tokens → motion → copy.
4. A finding is only resolved when the visible result is better *and* the rule
   stops firing. Re-run to confirm.
5. Never add `!important`, inline magic numbers, or a newe one-off palette value
   to silence a rule.

## Heuristic domains it covers

Contrast and colour use; spacing rhythm and inconsistent gaps; type scale and
line-height; font pairing; border-radius consistency; shadow depth; icon size and
stroke weight; border treatments; gradient overuse; motion duration/easing;
hit-target size; copy tone and filler text; empty/loading/error states; layout
density; use of arbitrary values instead of tokens; placeholder lorem text;
stacking and overlap.

## VoxLink-specific rules of thumb

- Colours come from CSS variables in `apps/web/src/index.css`. An arbitrary
  `bg-[#...]` is almost always a bug unless it is the translucent widget chrome.
- Glass surfaces must keep a readable foreground: check `--glass-tint` before
  lowering opacity, and never stack three blurred layers.
- Use the logical utilities (`ms-*`, `me-*`, `start-*`, `end-*`) so Persian RTL
  mirrors without overrides.
- Every icon-only control needs an `aria-label`; every toggle needs a label and
  `aria-pressed`/`aria-checked`.
- Minimum hit target 32×32 px inside dense panels, 40×40 px in the main shell.

## Reporting findings

When this skill is used in a task, list: rule id, file, one-line fix, and whether
it was fixed or consciously deferred. If a rule is wrong for this project, say so
explicitly rather than muting it silently.
