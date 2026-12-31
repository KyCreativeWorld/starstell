# Frontend decisions: what to take from "example frontend"

Decided 2026-12-03, comparing the current Expo app with `example frontend/` (a plain HTML/CSS/JS version of the same app). That folder was removed on 2026-12-08 once these pieces were rebuilt; it remains in git history.

The Expo app stays the only frontend: these pieces are rebuilt in it, not copied.

When a chosen card needs data the app doesn't produce yet, the card still shows. It says "Not available" and names the data that would fill it. Nothing is faked.

## App shell
| Part | Decision |
|---|---|
| Sidebar home button | The logo: two white stars on a dark teal rounded tile (it replaced the star with an "S"; old files are in `assets/archive`) |
| Tabs | Use the example's tabs: **Skills** replaces Employees. Audit sub-pages are **New audit / History / Evidence / Evaluation** |
| Demo audit | Becomes a **Demo mode toggle on New audit** (no longer its own page) |
| Employees content | **Replaced** by the Skills page: team-level only, no per-person pages |
| Top bar | Add an **audit switcher dropdown**, a **model status badge** (dot + model name) and a **"+ New audit" button**. Keep search, settings and the avatar |
| Page headers | Title and subtitle on the left, **action buttons on the right** of the same row |
| Page width | **Wide pages (about 1220px)** everywhere, with 2–3 column card grids that stack on small screens |
| Buttons | **The example's flat buttons**: solid, outlined ("ghost") and a small size, in every theme |
| Empty state | **Welcome panel** on data pages before any audit is loaded, with New audit / Demo buttons |
| Messages | **Toasts** (brief bottom pop-ups) for confirmations; errors stay inline |

## Shared pieces
| Part | Decision |
|---|---|
| Number tiles | **Example style**: small UPPERCASE label, big Didot number, colored one-line hint |
| Status badges | **Colored pill badges**: green = recommended or healthy, red = vetoed or overloaded, amber = deferred, teal = info |
| Charts | Add **range bars** (low–high span, dot at the base case, zero line) and **thin rounded progress bars** |
| Evidence | Evidence IDs and record handles become **clickable chips**. They open a **centered pop-up** with the record's source, file and content |

## Pages
| Page | Decision |
|---|---|
| Dashboard | **Keep the editable card grid**, but start new users with the **example's arrangement**: KPI row, executive summary, lifecycle map, ROI ranges, cost bars. Its pieces become new card types |
| Chat (Stella) | A **button at the bottom right** of every page opens a **side panel over the page**; it replaced the dashboard's Ask Starstell card. Starts with a **welcome bubble** and **suggested questions**, keeps **clickable evidence IDs**, reads the **full loaded report** (names included), and gives **built-in answers** when there is no API key |
| Report | **Keep the current page**, and add the download buttons to the title row |
| Bottlenecks | **Table instead of the list** (hover rows), **alert cards on top**, and a **score heat-map grid** with red outlines on vetoed cells |
| Solutions | **Filter pills** (All / AI pilots / Process / Deferred), **Approve / Defer** on each solution, and a **90-day roadmap** card |
| Timelines | A **fixed activity color legend** (blue focus, orange meetings, green admin, yellow bottleneck), a **switching metrics** card with Healthy / Overloaded badges, and a **license shelfware** card |
| New audit | **Numbered step cards**, a **drag-and-drop zone**, **step progress rows** (phase tag, status badge), and the **sub-page pills** at the top |
| Audit › Evidence | **Registry table and excerpts**: every evidence record of the loaded audit (engine IDs and AI handles), each opening the evidence pop-up, plus the excerpts cited in the report |
| Audit › Evaluation | **Run quality tiles** (run time, steps done/failed, share of claims with a valid citation) and **built-in test checks** on sample data. No hash-chained log |
| Audit › History | Past audits, with Load buttons (as in the example) |
