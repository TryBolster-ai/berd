# Bolster Design System (Release 1010)

Ported from `costcertified-js/docs/design-system/` and updated with the **Release 1010** list/table format and Bolster HQ React UI kit (`@/features/bolster-hq/ui`).

---

## Brand in one line

Pitch Black (`#1C1A1B`) + a single Level Yellow (`#FBFF00`) jolt on warm cement neutrals; Blue Print (`#084BFF`) for interaction. Space Grotesk headers over Cera Pro body; body text is never bold — emphasis is `font-medium` (500). Crisp small radii, soft low shadows, sentence-case verb copy, no emoji. Font Awesome **light** icons only, never solid.

---

## Content & voice

- **Voice:** direct, practical, encouraging. Plain feature nouns, no jargon.
- **Casing:** **Sentence case** everywhere — headings, buttons, menu items, section labels (`"Create quote"`, `"Deploy to next"`, `"Product settings"`). Never style section labels or titles in all caps.
- **Buttons = verbs:** short imperative verb phrases (`"Save"`, `"Deploy"`, `"Add a Mod"`).
- **Numbers & currency:** right-aligned with `tabular-nums`.
- **No emoji in product UI.** Use Font Awesome light icons (`FaIcon`) and middot `·` for inline separators.

---

## Visual foundations

- **Color tokens:** use HQ semantic tokens (`--b-white`, `--b-page`, `--b-cement-100`, `--b-cement-200`, `--b-pitch`, `--b-pitch-500`, `--b-pitch-600`, `--b-line-card`, `--b-line-input`, `--b-yellow`, `--b-bolster`, `--b-focus`, `--b-selected-bg`, `--b-danger-ink`, `--b-orange-900`, `--b-green-900`) so light and dark modes work automatically.
- **Neutrals are warm:** page sits on warm off-white (`#f7f6f3` light / `#141213` dark) with elevated cards (`--b-white`).
- **Typography:** Space Grotesk for headings (`b-h`), Cera Pro for body/UI. Never use `font-bold` / `font-black` in body UI; use `font-medium` (500) for emphasis.
- **Corner radii:** crisp and small (`--b-radius-control` / `rounded-md` for buttons & inputs, `--b-radius-card` for cards). Pills/avatars are `rounded-full`.
- **Cards & separation:** prefer subtle surface contrast and soft low shadows (`--b-shadow-sm`) over heavy borders.
- **Collapse/expand chevrons:** always use a single `chevronRight` inside a fixed-size box (`inline-flex h-4 w-4 items-center justify-center`) that rotates `rotate-90` when open (`transition-transform duration-200 motion-reduce:transition-none`). Never swap chevron glyphs.
- **Icons:** Font Awesome **light** (`FaIcon`) everywhere, never solid.

---

## Core UI kit (`@/features/bolster-hq/ui`)

Use these shared components for all new Bolster HQ UI (and replace native `<select>` / ad-hoc buttons incrementally):

- **`Btn`** — shared button with `severity` (`primary`, `bolster`, `primary-yellow`, `info`, `secondary`, `tertiary`, `tertiary-borderless`, `danger`), `size` (`xs`, `sm`, `md`, `lg`), optional `icon` / `iconRight`, and **`action?: () => Promise<unknown>`** which automatically shows a loading spinner and disables the button until the Promise settles. In modal footers, use `severity="info"` or `severity="bolster"` for the primary action and `severity="tertiary-borderless"` for Cancel.
- **`Choose`** — searchable dropdown/combobox replacing native `<select>`. Supports single & multi-select, keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), clearable selection, option descriptions/icons, and empty states.
- **`Input` & `Textarea`** — labeled text/number inputs with optional `hint`, `error`, leading/trailing icon, and `align="right"` (`tabular-nums`) for numeric/currency values.
- **`Checkbox`** — square `18px` `rounded-[5px]` checkbox supporting `checked`, `indeterminate`, and label.
- **`Switch`** — accessible toggle switch with optional label and description.
- **`Badge`** — tinted semantic pill (`plain`, `info`, `warn`, `danger`, `success`, `brand`) with optional leading icon.

---

## Release 1010 table & list format

Every shared table/list in Bolster (Files/Drive, Jobs, Products, Estimates) follows the **Release 1010** list format:

1. **Card container:** the list sits inside an elevated `.b-card` (`overflow-hidden`) with its toolbar on top instead of floating directly on the page background.
2. **Top toolbar (`h-12`, `px-3`, bottom divider):**
   - Left: segmented **kind/filter pills** inside a sunken track (`--b-cement-200`, active pill `--b-white` with `--b-shadow-xs`), plus compact filter dropdowns (`Person`, `Changed`, etc.).
   - Right: **density toggle** (Comfortable `56px` vs Compact `44px` rows) and **view switch** (List / Grid).
3. **Sticky sunken column header (`h-9`, `--b-cement-100`):**
   - Leading `18px` square **select-all checkbox** (`off` / `some` / `on`).
   - Sortable column headers with a subtle `chevronDown` indicator that rotates on ascending sort.
   - Numeric/date/size columns use `tabular-nums`.
4. **Row anatomy (`56px` comfortable / `44px` compact):**
   - Leading `18px` square row checkbox (visible on hover, focus, or when selected).
   - `36px` (`28px` compact) **tinted icon tile** (`rounded-lg`, faint mix of the item's semantic color).
   - Primary title (`font-medium`, truncated cleanly).
   - **Type/status pill** (tinted `rounded-full` `text-[11px] font-medium`).
   - Metadata columns (`Changed`, `Owner`, `Size`) in muted `--b-pitch-600` with `tabular-nums`.
   - Trailing hover-revealed quick actions (Quick look eye icon, Star, `⋯` menu).
5. **Floating selection / bulk bar:**
   - When 1+ rows are selected, a high-contrast **capsule toolbar** (`rounded-full`, elevated shadow) floats centered at the bottom of the list (`bottom-4 left-1/2 -translate-x-1/2`), never shifting the filter bar or list height.
6. **Non-file items in folders:**
   - Folders in Stuff show non-file items (products, channels, pages, websites) directly as rows/tiles in the same list format rather than as separate chips above an empty state.

---

## Release 1010 floating master-detail split

Used for item-queue and browse-and-act surfaces (**Messages**, **Files**, **Socials**, **Apps**) instead of full-bleed edge-to-edge split dividers:

1. **Page gutter (`--b-page`):** both panes float as distinct elevated `.b-card` containers (`rounded-(--b-radius-card)`, `overflow-hidden`) separated by `gap-3.5` inside `p-3 sm:p-4` over `--b-page`.
2. **Floating left list rail (`w-72` to `w-80`, `shrink-0`):**
   - Compact top segmented filter pills (`To post` / `Posted`) or search input inside a sunken header.
   - Scrollable selectable rows (`px-3 py-2.5`) with leading tinted icon/platform badge, primary time or title (`Today at 9:00 AM`), 1–2 line clamped snippet, and active selection highlight (`--b-nav-active-bg` / `--b-selected-bg`).
   - Optional compact pinned footer inside the rail for private account/connection status (never stacked as a wall of cards above the list).
3. **Floating right preview & action stage (`flex-1 min-w-0`):**
   - Top bar with selected item metadata and the single primary action button (e.g., `Post with Bolton`) plus compact secondary actions (`Tweak`, `Skip`).
   - Main body renders the native live preview (or inline co-browse / editor view) of the selected item so the user can verify and act in one click.
4. **Responsive narrow (`< md` / `390px`):** stacks cleanly as master → detail (tap a row to open the preview card with a `← Back` control).
