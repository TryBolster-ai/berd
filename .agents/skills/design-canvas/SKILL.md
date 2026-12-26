---
name: design-canvas
description: Use when designing, redesigning, mocking up, or iterating on UI screens in Bolster HQ's sidebar Design Canvas (Claude Design-style side-by-side visual canvas), or implementing an approved Design Canvas mock-up into code.
---

# Design Canvas (Sidebar Design Mode)

Bolster HQ includes a live side-by-side **Design Canvas** in the coding session sidebar (**Sidebar -> Design**), working like Claude's sidebar Design mode:

1. **Inspect** the product's Design System tokens, screens, and existing mock-ups with `design_canvas_get`.
2. **Draw fast, one screen at a time**: call `design_canvas_draw` for the first screen within your first 2 tool calls so the person sees designs appear live on the infinite canvas within seconds. Never read dozens of files or write long prose essays before drawing; keep chat updates to 1–2 short lines.
3. **Iterate** new versions in-place by passing `seriesId` to `design_canvas_draw` (`Version 2`, `Version 3`, ...).
4. **Build in code** once the person asks to implement a mock-up from the canvas.

## MCP Tools (`bolster-hq` MCP server)

- `design_canvas_get({ productId?, seriesId?, includeHtml? })` — Reads active Design System CSS variables (`--colour-*`, `--type-*`, `--shape-*`), rules, screens, and mock-ups. Omit `productId` if unknown to list all products.
- `design_canvas_screen({ productId, name, screenId? })` — Creates or renames a screen row on the canvas.
- `design_canvas_draw({ productId, screenName, seriesId?, changeId?, title, note, desktopHtml, phoneHtml })` — Publishes a live responsive mock-up (or next version when `seriesId` is passed). Always pass the active `changeId` from your brief when available so the sidebar **Design** tab automatically opens and pans to your mock-up.
- `design_canvas_system({ productId, systemId?, own?, rules? })` — Updates tokens or rules on the product's Design System when evolving the system alongside the codebase.

## Building an Approved Design into Code (Implementing the Design System)

When asked to build or implement a mock-up from the Design Canvas (for example via **Build in code**):

1. **Read the mock-up and Design System first**: Call `design_canvas_get({ productId, seriesId, includeHtml: true })` to inspect both `desktopHtml` + `phoneHtml` and the exact `designSystem` tokens and rules.
2. **Implement using the codebase's Design System — never copy raw mock-up HTML or hardcode hex values**:
   - In **Bolster HQ (`src/features/bolster-hq/`)**, map every canvas token to HQ's CSS variables and classes in `src/features/bolster-hq/bolster-hq.css`:
     - `--colour-page` -> `var(--b-page)` | `--colour-card` -> `var(--b-white)` | `--colour-fill` -> `var(--b-cement-200)`
     - `--colour-text` -> `var(--b-pitch)` / `var(--b-body)` | `--colour-muted-text` -> `var(--b-pitch-600)`
     - `--colour-line` -> `var(--b-line-card)` | `--colour-input-line` -> `var(--b-line-input)`
     - `--colour-accent` -> `var(--b-blueprint)` | `--colour-accent-fill` -> `var(--b-blueprint-50)` | `--colour-yellow` -> `var(--b-yellow)`
     - Primary button (`--colour-button` / `--colour-button-text`) -> `.b-btn.b-btn-bolster` (one primary CTA per screen); secondary -> `.b-btn.b-btn-secondary` or `.b-btn.b-btn-ghost`
     - Danger / Warning -> `var(--b-red)` / `var(--b-red-100)` / warning tokens; corners -> `rounded-(--b-radius)`
     - Reuse existing HQ primitives (`Button`, `Muted`, `Empty`, `FaIcon`, `Pill`, `HqDialog`) instead of duplicating markup.
   - In **other product repositories**, locate the repo's design-system CSS variables / Tailwind theme tokens / shared UI components first, wire every Design System token to them (adding missing tokens to the repo's token sheet if needed), and update `design_canvas_system` if the person asked to evolve the system itself.
3. **Preserve all Design System rules in code**: light + dark mode parity, responsive `390px` mobile + `1280px` desktop layouts, font weights `<= 500`, thin `1px` borders with no drop shadows, sentence case, and zero exclamation marks.
4. **Verify**: run the repository's lint, typecheck, design-system checks, and tests before reporting done.

## Mock-up HTML & Design System Rules

Each mock-up renders inside a strict zero-script sandbox (`default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:`):

- **Self-contained HTML only**: Put one `<style>` tag + semantic HTML + inline `<svg>` icons/charts. Never include `<!doctype>`, `<html>`, `<head>`, `<body>`, `<script>`, `<link>`, `<iframe>`, `<form>`, `on*` event handlers, or external image/font URLs.
- **Always use Design System CSS variables** (injected automatically on `:root` in both light and dark modes):
  - Surfaces & borders: `var(--colour-page)`, `var(--colour-card)`, `var(--colour-fill)`, `var(--colour-line)`, `var(--colour-input-line)`
  - Typography & ink: `var(--colour-text)`, `var(--colour-muted-text)`, `var(--type-font)`, `var(--type-heading-font)`, `var(--type-page-title)`, `var(--type-card-title)`, `var(--type-body)`, `var(--type-small)`
  - Primary CTA & accents: `var(--colour-button)` background with `var(--colour-button-text)` ink (one primary CTA per screen), `var(--colour-accent)`, `var(--colour-accent-fill)`, `var(--colour-yellow)`, `var(--colour-danger)`, `var(--colour-danger-fill)`, `var(--colour-warning)`, `var(--colour-warning-fill)`
  - Geometry: `var(--shape-card-corner)`, `var(--shape-button-corner)`, `var(--shape-input-corner)`, `var(--shape-card-padding)`, `var(--shape-gap)`, `var(--shape-button-height)`
- **Craft standards**:
  - Font weights stop at `500` (medium); body copy is `400` (never bold).
  - Thin `1px solid var(--colour-line)` borders on cards; no drop shadows.
  - Sentence case everywhere; no exclamation marks.
  - True responsive layouts: `desktopHtml` designed for `1280px` width, `phoneHtml` purposefully adapted for `390px` width (stacked cards/lists, touch-friendly controls — never a horizontally crushed desktop table).
  - Believable domain content, with zero real customer or employee names.
