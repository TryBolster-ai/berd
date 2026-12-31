---
name: bolster-design
description: Bolster Release 1010 design system, UI kit (`Btn`, `Choose`, `Input`, `Checkbox`, `Switch`, `Badge`), and table/list format for Bolster HQ. Read before building or redesigning any Bolster HQ UI.
---

# Bolster Design System (HQ)

Read [docs/bolster-design-system.md](../../../docs/bolster-design-system.md) for the full visual foundations, Release 1010 table/list format, and content rules.

## Quick rules

- **Use `@/features/bolster-hq/ui`:** import `Btn`, `Choose`, `Input`, `Textarea`, `Checkbox`, `Switch`, and `Badge` instead of raw `<select>`, `<input>`, or custom button classes.
- **`Btn` async actions:** pass `action={async () => ...}` on `Btn` for async work so loading state and disabling are handled automatically.
- **No native `<select>`:** use `Choose` for searchable, keyboard-accessible single/multi selection.
- **Typography & casing:** sentence case everywhere (never ALL CAPS section headings); use `font-medium` for emphasis, never `font-bold` in body UI; right-align numbers/currency with `tabular-nums`.
- **Icons:** Font Awesome light via `FaIcon` only — never solid, never emoji. Use a single rotating `chevronRight` (`rotate-90`) for expand/collapse.
- **Tables & lists:** follow the Release 1010 list format (card container, `h-12` toolbar with segmented pills + density/view toggles, sticky sunken column header, `18px` checkboxes, tinted icon tiles, coloured kind pills, floating bottom capsule selection bar).
- **Floating master-detail split:** for Messages, Files, Socials, and item queues, float a left `.b-card` list rail (`w-72`–`w-80`) beside a right `.b-card` live preview & primary action stage over `--b-page` (`p-3 sm:p-4 gap-3.5`). Never use walls of explanatory prose.
