# App Style

## Button and Window Style

Windows (cards) should have a glassy, slightly transparent look to make it feel more modern and space-esque.

Buttons are flat in every theme, with no glossy reflection, and rounded slightly (10px corners) to give the app a soft and approachable feel:

- **Solid (primary):** filled with the theme's button color and its button text color. Use one per area for the main action.
- **Outlined (ghost):** transparent with a thin border and text in the primary color; fills lightly on hover. Use for secondary actions.
- **Small:** a compact size (8px corners, 12.5px text) for actions in a page's title row and the top bar.
- Disabled buttons fade to 45% opacity.

## Page Layout

- Each page starts with a title row: the title (display font) and a one-line subtitle on the left, action buttons on the right. On narrow screens the actions wrap underneath.
- Data pages are wide (up to 1220px) and centered; form pages (New audit, Settings) are up to 820px so fields stay readable.
- When no report is loaded, data pages show a welcome panel that says what the page will show, with "Upload a report" and "Start an audit" buttons, instead of empty cards.
- Missing values read "Not available".
- Confirmations ("Settings saved", "Report exported") appear as a short toast at the bottom of the screen. Errors stay inline, next to what caused them.

## Shared Pieces

Found in `src/components/ui/` and `src/evidence/`.

- **Number tiles (KpiTile):** small UPPERCASE label, big display-font number, colored one-line hint (primary, green for good news, red for bad).
- **Status badges (Badge):** colored pills. Green = recommended or healthy, red = vetoed or overloaded, amber = deferred or partial, teal = information, grey outline = neutral. `toneFor(text)` picks a color from a status word.
- **Progress bars (ProgressBar):** thin, rounded, filled in the primary color.
- **Range bars (RangeBar):** a translucent low–high span, a dot at the base case and a thin line at zero. Bars that share `min`/`max` line up for comparison.
- **Evidence chips (EvidenceChip, EvidenceText):** evidence IDs (engine `E-…` records and AI-audit handles like `F3:R12`) show as small monospace chips. Tapping one opens a centered pop-up with the record's source, file and content.

## Background Style

The background and main page, for the lavender_space theme, should be primarily black with tiny white dots (stars) spread across the background. These dots should blink slightly (fade from bright white to a fainter white and back).

## Deep Teal Theme (default)

Taken from the slide deck: a dark teal page with slightly lighter teal panels, and light-blue and sage highlights. Chosen in Settings → Appearance; Light Calm is the other choice.

| Role | Color | Use it for |
| --- | --- | --- |
| Background | `#173c40` deep teal | Page background |
| Surface | `#21494d` teal | Cards, panels and menus |
| Sidebar | `#11302f` darkest teal | Left navigation |
| Text | `#f4f8f7` near white | All body text |
| Muted text | `#b4c9c8` grey teal | Secondary labels and hints |
| Primary | `#a6daea` light blue | Filled buttons (dark text), charts, links, selected states |
| Accent | `#b0d5cd` sage | The italic word in titles, list dividers, second chart series |

- **Fonts:** Newsreader (serif) for titles and big numbers, DM Sans for everything else, loaded from Google Fonts on the web. Georgia and the system sans are the fallbacks.
- **Corners:** square. Cards, buttons, inputs and header controls have no rounding, like the deck's panels.
- **Page titles:** a small UPPERCASE label above a large serif title; in a title of two or more words, the last word is italic and sage ("New *audit*").
- **Lists:** → arrows with a thin sage divider between items, like the deck's KPI lists.
- **Charts:** light blue, sage, sand, steel blue, pale mint and clay.

## Calm Teal Theme

Light Calm with the slide deck's colors in place of its cyan. Everything else (light page, white rounded cards, Trebuchet and Didot, no slide touches) is the same as Light Calm.

| Role | Color | Use it for |
| --- | --- | --- |
| Sidebar | `#173c40` deep teal | Left navigation |
| Primary | `#21494d` teal | Filled buttons (white text), icons, links, selected states, chart bars |
| Accent | `#173c40` deep teal | Emphasis |
| Highlights | `#a6daea` light blue, `#b0d5cd` sage | Further chart series; sage tints the selected sidebar item |

## Light Calm Theme

A clean, flat take on Cyan: quiet porcelain background, solid white surfaces and a refined cyan. No glass.

| Role | Color | Use it for |
| --- | --- | --- |
| Background | `#f6f8f9` cool porcelain | Page background and input fills |
| Surface | `#ffffff` white | Cards, panels and popup menus |
| Border | `#e1e8ea` hairline grey | 1px outlines on cards, panels and menus |
| Text | `#1d2a2f` deep slate | All body text and the STARSTELL wordmark |
| Muted text | `#5f6f75` slate grey | Secondary labels and hints |
| Primary | `#1f97ad` cyan | Icons, links and selected states |
| Accent | `#0f6b7c` deep cyan | Filled buttons (with white text) and emphasis |

- **Background:** no stars and no glows; a plain, even color.
- **Buttons and windows:** solid and flat, with no frosted blur, sheen or glossy reflection. Windows are white with a hairline border and a very soft shadow. Filled buttons use the deep cyan so their labels stay crisp.
- **Font:** Trebuchet, with the Didot wordmark, the same as the other themes.
## Cyan Space Theme

Identical to Light Calm (same colors, flat surfaces and cyan sidebar), with one difference: chart graphics look like pieces of the night sky.

- **Charts:** bars, pie slices and the area under line graphs are filled near-black (`#0b111e`, with slightly lighter navy shades to tell pie slices apart). Very small white stars (about 1px) are scattered inside each mark and twinkle in staggered waves. Lines themselves are black. Secondary series (e.g. upfront cost next to savings) use slate grey `#7d8796`.
- **Everything else:** no star field in the page background and no glass; the page stays clean and corporate.
