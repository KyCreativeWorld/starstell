# Starstell System Design

Starstell is an AI workforce consultant. A company uploads workplace data (calendars, chat, timesheets, CRM and warehouse exports) or an existing consulting report. Starstell finds the bottlenecks that cost the company time and money and shows what each one costs. It then recommends fixes: process changes, AI copilots or automation.

This document describes how the system is built and how its parts connect: the frontend, the backend, the external APIs, hosting, and where data is stored.

## Contents

1. [Architecture at a glance](#1-architecture-at-a-glance)
2. [Build and hosting](#2-build-and-hosting)
3. [Frontend](#3-frontend)
4. [Backend: on-device services](#4-backend-on-device-services)
5. [The Report: the shared data contract](#5-the-report-the-shared-data-contract)
6. [Data flows](#6-data-flows)
7. [External APIs](#7-external-apis)
8. [Storage](#8-storage)
9. [Platform-specific connections](#9-platform-specific-connections)
10. [Trust boundaries](#10-trust-boundaries)

---

## 1. Architecture at a glance

Starstell has **no server of its own**. The whole application, including what would usually be the backend (file parsing, the audit pipeline, the analytics engine, PDF reading and writing), runs inside the user's browser or mobile app. The hosting service only delivers one static HTML file.

Data leaves the device in only two directions, and only when the user acts:

- **AI providers.** Prompts go to whichever provider matches the API key the user saved in Settings.
- **Google.** Sign-in, the folder picker, and uploads of audit results to the user's own Google Drive.

```mermaid
flowchart LR
    subgraph Hosting["Static hosting"]
        GHP["GitHub Pages<br/>(or Vercel)<br/>serves docs/index.html"]
    end

    subgraph Device["User's device: browser, or iOS/Android app"]
        UI["Frontend<br/>React Native + react-native-web<br/>screens, dashboard, charts"]
        State["App state<br/>React context providers"]
        Svc["On-device backend<br/>report import · AI audit pipeline<br/>demo audit · Starstell engine<br/>PDF reader/writer · evidence"]
        Store[("Device storage<br/>localStorage · IndexedDB<br/>secure store · app files")]
        Files[/"User's files<br/>folder or report PDF/Markdown"/]
    end

    subgraph AI["AI providers (one, chosen by the API key)"]
        ANT["Anthropic<br/>Messages API"]
        OAI["OpenAI · Gemini · xAI<br/>Groq · OpenRouter<br/>Chat Completions APIs"]
    end

    subgraph Google["Google (web only)"]
        GIS["Google Identity Services<br/>OAuth sign-in"]
        PICK["Google Picker API"]
        DRIVE["Google Drive API v3"]
    end

    GHP -- "one HTML file<br/>(all JS inlined)" --> UI
    UI <--> State
    State <--> Svc
    Svc <--> Store
    Files -- "read on device" --> Svc
    Svc -- "prompts (HTTPS)" --> ANT
    Svc -- "prompts (HTTPS)" --> OAI
    UI -- "sign-in popup" --> GIS
    UI -- "choose folder" --> PICK
    Svc -- "upload results" --> DRIVE
```

| Layer | Technology | Where it runs |
|---|---|---|
| Frontend | Expo SDK 58, React 19, React Native 0.88, react-native-web, react-native-svg | Browser; iOS/Android through Expo |
| Backend (business logic) | TypeScript modules in `src/` | Same process as the frontend, on the device |
| AI | User's own API key; Anthropic SDK or OpenAI-style HTTPS endpoints | Provider's cloud |
| File storage for results | Google Drive (`drive.file` scope) or browser downloads | User's Google account / computer |
| Local persistence | localStorage, IndexedDB, expo-secure-store, expo-file-system | Device |
| Hosting | GitHub Pages (via GitHub Actions) or Vercel | Static CDN |

---

## 2. Build and hosting

The web app ships as **one self-contained `docs/index.html`**. All JavaScript and the favicon are inlined in it, so it can be hosted anywhere static, or opened straight from disk.

```mermaid
flowchart TD
    subgraph Repo["Repository"]
        AP["audit_process/<br/>phase_N/pN_prompt.txt<br/>phase_N/step_M_prompt.txt<br/>briefs (.md / .pdf)<br/>demo_audit.md"]
        SRC["App.tsx + src/**"]
        PATCH["patches/<br/>@anthropic-ai/sdk patch"]
    end

    GEN["scripts/gen-audit-materials.mjs"]
    MAT["src/audit/generated/auditMaterials.ts<br/>(prompts and briefs as code)"]
    EXP["expo export --platform web<br/>(Metro bundler)"]
    DIST["dist/<br/>index.html + JS bundles"]
    HTML["scripts/build-html.mjs<br/>inlines scripts, checks for<br/>syntax old Safari can't parse"]
    OUT["docs/index.html"]

    AP --> GEN --> MAT --> EXP
    SRC --> EXP
    PATCH -- "applied on npm install<br/>(patch-package)" --> EXP
    EXP --> DIST --> HTML --> OUT

    OUT --> GHA["GitHub Actions<br/>.github/workflows: on push to main"]
    GHA --> PAGES["GitHub Pages"]
    OUT --> VER["Vercel (alternative)<br/>vercel.json: build:html → docs/"]
```

| Step | What happens |
|---|---|
| `npm run build:html` | Runs `gen-audit-materials.mjs`, then `build-html.mjs`. |
| `gen-audit-materials.mjs` | Bundles the audit prompts, briefs and the demo prompt from `audit_process/` into `auditMaterials.ts`, because a static web page can't read local folders. A pipeline step runs only if its prompt file exists. |
| `expo export` | Metro bundles the app for the web. `metro.config.js` resolves the Anthropic SDK to its CommonJS build to avoid a circular-import crash. |
| `build-html.mjs` | Inlines every bundle into one HTML file and refuses to ship code that older Safari/iOS can't parse. |
| `patches/` | A patch to the Anthropic SDK removes a regular expression older Safari can't parse, which would otherwise blank the whole page. |
| GitHub Actions | On every push to `main`: `npm ci`, `npm run build:html`, then deploys `docs/` to GitHub Pages. |
| Vercel | Optional. Same build command; every route rewrites to the single page. |
| iOS / Android | Built from the same code with Expo (`app.json`); EAS can build and submit them. |

---

## 3. Frontend

### 3.1 Application shell

`index.ts` registers `App.tsx`. The app wraps the screens in context providers, which hold the app-wide state; screens read them through hooks.

```mermaid
flowchart TD
    EB["ErrorBoundary"] --> SA["SafeAreaProvider"] --> TH["ThemeProvider<br/>Deep Teal (default), Calm Teal or Light Calm"]
    TH --> TO["ToastProvider<br/>confirmations"]
    TO --> AI["AiConfigProvider<br/>saved API key + model"]
    AI --> DF["DataFolderProvider<br/>Google Drive results folder link"]
    DF --> PR["ProfileProvider<br/>user's name and role"]
    PR --> RP["ReportProvider<br/>current report + history of 8"]
    RP --> EV["EvidenceProvider<br/>evidence lookup + pop-up"]
    EV --> ROOT["Root<br/>Sidebar · AppHeader · screens"]
```

Navigation is in-app tab state in `App.tsx`, not URL routing. The Dashboard, Report and Audit screens stay mounted when you switch tabs, so scroll positions and running audits survive.

### 3.2 Screens and their data sources

| Sidebar tab | Screen | Reads from | Talks to |
|---|---|---|---|
| Dashboard | `DashboardScreen` + `src/dashboard/*` (incl. the per-team `TeamCard`) | Current Report (`useReport`); saved layout and per-card settings | — |
| Report | `ReportScreen` | Current Report, report history, saved original PDF | Report import (upload), export |
| Bottlenecks | `BottlenecksScreen` | Current Report (+ engine results when present) | — |
| Skills | `SkillsScreen` | Current Report | — |
| Timelines | `TimelinesScreen` | Current Report's `timelines` (from a full audit) and team hours lost; licenses from the engine result | — |
| Solutions | `SolutionsScreen` | Current Report; Approve/Defer decisions | Device storage |
| Audit → New audit | `NewAuditScreen` / `DemoAuditScreen` | User's folder or files | AI pipeline, engine, Google Drive, report import |
| Audit → History / Evidence / Evaluation | `src/audit/pages/*` | Report history (History can load or remove an audit); run info saved with the report; built-in self-checks | — |
| Settings | `SettingsScreen` | Saved settings | Device storage |

The **header** (`AppHeader`) provides:

- **Search** (`searchIndex.ts`): searches the current report's headline numbers, teams, bottlenecks and solutions, plus every page and the main settings, and navigates to the match.
- **Report switcher:** switches among recently loaded reports.
- **Model badge:** shows the AI provider and model in use.
- **New audit** button.
- **Settings** and **profile**.

**Stella**, the chat assistant (`StellaChat`), is on every page: a button at the bottom right opens a side panel over the page (full screen below 700 px). `App.tsx` mounts it once, outside the screens, so the conversation survives closing the panel and switching tabs; it is also saved for the next visit. It opens with a fixed welcome bubble and suggested questions; the welcome is not part of the conversation sent to the AI. Without an API key, the suggested questions have pre-written answers (`chat/stellaGuide.ts`) and anything else points to Settings. Keep those answers in step with the app's pages, buttons and audit steps.

The **dashboard** starts with the simple numbers (annual cost, hours lost per week, employees affected, upfront investment, annual savings, payback), then the top bottleneck, the most held-back teams and cost by bottleneck (`DEFAULT_LAYOUT` in `dashboard/cards.ts`). In edit mode, cards can be added, moved, resized and removed, and **Return to default** restores that layout after a confirming second tap.

### 3.3 How screens connect to the rest of the system

```mermaid
flowchart LR
    subgraph Screens
        D[Dashboard]
        R[Report]
        B[Bottlenecks]
        S[Skills]
        T[Timelines]
        SO[Solutions]
        A[Audit]
        ST[Settings]
        H[Header search /<br/>report switcher]
    end

    RC(("ReportContext<br/>current Report"))
    AC(("AiConfigContext"))
    DFC(("DataFolderContext"))
    EVC(("EvidenceContext"))

    D & R & B & S & T & SO & H --> RC
    A -- "setReport()" --> RC
    R -- "upload → setReport()" --> RC
    H -- "switchReport()" --> RC
    ST -- "save key/model" --> AC
    ST -- "save Drive folder" --> DFC
    A --> AC
    A --> DFC
    D --> AC
    D & R & B & SO --> EVC
    A -- "registerFiles()" --> EVC
```

---

## 4. Backend: on-device services

These modules act as the backend. They have no UI of their own; screens call them as ordinary functions.

| Service | Main modules | Input → output | Uses AI? |
|---|---|---|---|
| **Report import** | `report/importReport.ts`, `report/parseReport.ts`, `report/pdf/pdfDocument.ts`, `pdfLayout.ts`, `pdfStructure.ts`, `report/markdown/markdown.ts`, `report/mapReportJson.ts` | Report PDF or Markdown → `Report` | Only for reports not in the Starstell layout |
| **Full AI audit** | `audit/readAuditFiles.ts`, `audit/pipeline/runPipeline.ts`, `steps.ts`, `modelClient.ts`, `checkpoint.ts`, `audit/resultsReport.ts` | Folder of workplace data → step outputs (JSON) → Step 10's report → `Report` (the AI maps the results report instead only when Step 10 didn't produce one) | Yes, many prompts (plus a readability check per step with Simplified report) |
| **Demo audit** | `audit/demo/runDemo.ts`, `trimToBudget.ts`, `dates.ts` | Small data sample → Markdown report with company-wide estimates → `Report` | Yes, one main prompt (plus a readability check with Simplified report) |
| **Starstell engine** | `engine/detect.ts`, `ingest.ts`, `process.ts`, `solutions.ts`, `licenses.ts`, `stats.ts`, `runEngine.ts`, `toReport.ts` | Normalized company export → computed metrics, ROI, decisions → `Report` | No |
| **Report export** | `report/reportMarkdown.ts`, `report/pdf/writePdf.ts`, `report/exportReport.ts`, `audit/download.ts` | `Report` → PDF or Markdown: a one-page CFO brief, the issues in plain language, then an appendix of full tables that lets the file be re-imported | No |
| **Readability check** (Simplified report) | `audit/simplify.ts`, `settings/simplifiedReport.ts`, `audit/ui/SimplifiedToggle.tsx` | A step's output, a Markdown report or a `Report` → the same, with hard-to-read prose rewritten for a non-expert | Yes |
| **Evidence** | `evidence/EvidenceContext.tsx`, `audit/runInfo.ts`, `audit/reportCitations.ts` | Evidence IDs (`E-…`, `F3:R12`) → source records | No |
| **Chat** (Stella) | `chatClient.ts`, `chat/stellaPrompt.ts`, `chat/stellaGuide.ts`, `components/StellaChat.tsx` | User messages + the loaded `Report` → assistant replies | Yes, except the pre-written answers |
| **Self-checks** | `audit/selfChecks.ts` | Fixed sample inputs → pass/fail for readers, writers and the readability rewrite guard | No |
| **AI provider detection** | `aiProvider.ts` | API key prefix → provider and endpoint | — |

### 4.1 Full AI audit pipeline

The pipeline defines ten consulting steps in five phases (`steps.ts`) and runs them **one prompt at a time**. Every prompt is a fresh request; no conversation carries over between them.

A step runs only if its prompt file exists in `audit_process/`. **Today Steps 1, 3, 4, 5, 7, 8, 9 and 10 have prompts**, so a full audit skips only Step 2 (skills) and Step 6 (customer-journey stages), shown dashed below. Adding a step's prompt file turns it on with no code change. Each phase folder holds a phase prompt (`pN_prompt.txt`), one prompt per step, and an Analysis Brief with the rules; the pay-rate, fix-cost and scorecard tables in the Phase 3–5 briefs are copied from `demo_audit.md`, so a change to one should be made in both.

```mermaid
flowchart LR
    subgraph P1["Phase 1"]
        S1["Step 1<br/>Timelines of each<br/>person's work"] --> S3["Step 3<br/>Task records"] --> S2["Step 2<br/>Work and<br/>skill signals"]
    end
    subgraph P2["Phase 2"]
        S4["Step 4<br/>Time allocation<br/>and wait time"] --> S5["Step 5<br/>Aggregate and<br/>compare teams"] --> S6["Step 6<br/>Reach, Acquire,<br/>Convert, Expand"]
    end
    subgraph P3["Phase 3"]
        S7["Step 7<br/>Find the<br/>bottlenecks"] --> S8["Step 8<br/>ROI per<br/>bottleneck"]
    end
    subgraph P4["Phase 4"]
        S9["Step 9<br/>Fixes"]
    end
    subgraph P5["Phase 5"]
        S10["Step 10<br/>Report and<br/>scorecard"]
    end
    P1 --> P2 --> P3 --> P4 --> P5
    classDef skipped stroke-dasharray: 5 5,color:#888
    class S2,S6 skipped
```

- **Batching.** Data is split into batches of about 60,000 tokens. Each batch goes in its own prompt, and the code merges the replies. A reply cut off at the length limit is retried as two smaller batches. A step's batches are sent 6 at a time (`PARALLEL_PROMPTS`). Their results are merged in batch order, so the output and each prompt's text (which resume matches on) don't depend on which reply arrives first. If one prompt fails for good, the others finish the prompt they're on and start no more. The progress line then shows "N of M prompts done, K running".
- **Unreadable replies.** Every prompt gets one retry, with a note that depends on what went wrong. An invalid reply is asked for the JSON again, and an empty reply is asked for an answer. A cut-off reply that can't be split, such as the single prompt of Steps 5–10, is asked for a shorter reply. `parseJson` repairs common slips first: trailing commas, NaN or Infinity, comments, and raw line breaks inside strings. A lone object wrapped in an array is accepted. If the retry also fails, the error names the cause: cut off, empty, or not JSON, with the reply's first characters. The reply text is also written to the browser console, except from Step 1's prompts that see names, because it isn't saved anywhere else until the phase finishes.
- **Step strategies:**
  - *Timelines* (Step 1): two AI prompts: a field map, then identity resolution. The field map also names each file's ledger (scheduled, reported, planned, events or other) and its time columns. Columns it leaves out are guessed by name. Code then builds the timelines from every record (`timelines.ts`, following Section 4.3 of the Phase 1 brief):
    - layers per ledger, with declined and cancelled events excluded and counted;
    - overlaps, and coverage gaps (working days with no record);
    - activity frames for event streams (dwell cap, session gap, interruption merge);
    - cleaning: duplicates, negative hours, person-days over 16 hours, future dates.
    It also computes per-person totals: hours per ISO week and per work item for each ledger (overlapping meetings counted once), the booking-to-logged gap in both directions, timesheet and booking delays in working days, work-item switching and calendar fragmentation. The saved output holds the full timelines. Later AI steps read only the totals (`ctx.forLater`). The AI used to rewrite every record as a timeline entry, which took most of an audit's time and got sums wrong.
  - *Tasks* (Step 3): records grouped by work item. Each group is shown with its full counts (records per file, people). Big groups show example records only (first, last and evenly spread: 40, then 20, 10 or 5 per group) until the step fits in about 12 prompts (`TASK_PROMPT_TARGET`). The metadata records how many were shown. Hours never come from this step.
  - *By team* (Step 4): one prompt per batch of teams, holding each person's code-computed totals, their logged hours by task category and the team's task records (without evidence quotes), not the raw records. Hours by category are computed in code. An entry cited by a task record takes that task's category, or Unclassified when its evidence is insufficient. Otherwise it takes the category most of its work item's cited entries have, or Unclassified.
  - *Compare* (Step 5): code runs the comparisons in Sections 5.1–5.3 of the Phase 2 brief (`compareTeams.ts`) from Step 4's person-level values (`working_person_values`), with one value per person:
    - each team against all other teams, leaving out teams under 70% time-entry coverage (from the Step 1 totals);
    - a two-sided Mann–Whitney U test, Cliff's delta and a Benjamini–Hochberg adjustment;
    - a verdict of notable at adjusted p < 0.05 and |δ| ≥ 0.33;
    - suppression of cells under 5 people (min_group) and cells where one person holds over half the team total (dominance).

    One small prompt then checks confounders for the notable results, names complementary suppressions (which code applies) and writes the hypotheses and summary. If that prompt fails, the comparisons are still saved, with a warning. Person-level values reach only this step's code, never a later prompt. Gemini used to do this arithmetic in its head over every person's values, and its reply could run past the length limit.
  - *Outputs* (the remaining steps): each reads the earlier steps' saved outputs.
- **Time budget.** These choices aim for an audit of 30 to 60 minutes. Step 1 makes 2 AI calls, Step 3 makes about 12 (6 at a time), and Steps 4 to 10 usually make one each. Simplified readability checks run alongside the next step, and phases are saved in the background. Later steps read the unchecked output, so their prompts don't depend on when a check finishes. The checked output is what gets saved.
- **Identity scrubbing.** Step 1 resolves who is who. From then on, names and emails are replaced with person IDs (`P001`) before data goes into any later prompt. The mapping is never saved with the results, and nothing Step 1 saves holds real names:
  - The model's notes from the field map and its identity-review reasons get the same replacement. The reasons also have any single word of a name replaced with `[name]`.
  - File names in the outputs and logs have name words replaced with `[name]`. If Step 1 stops before identities are known, files are listed by ID and type only.
  - An unreadable reply to the field-map or identity prompt is replaced by a note; its text is never saved.
- **Phases 3–5.**
  - *Step 7* applies fixed rules to the Phase 2 measures: unbooked time, status meetings, timesheet friction, waiting, repeated work, broken-up days, and clear differences from the rest of the company. Each rule has a threshold, and only hours above an allowance count. Each bottleneck's ID is its rule and team (`B2:T3`), so entries repeated by split prompts can be recognized.
  - *Step 8* prices those hours with the BLS rate library, in low, base and high cases. Billing at risk is kept apart from the costs, and waiting time and switching counts are reported but not priced.
  - *Step 9* offers process, AI and training fixes. AI options are gated on data quality and on judgment-heavy work. It uses conservative savings shares, the fix-cost library, payback, and a three-year value with a 45/85/100% adoption ramp.
  - *Step 10* writes the finished report in the app's own JSON layout (`reportFromJson`), using only figures from Steps 5–9, plus a team scorecard.
- **Team timelines.** After the results report is mapped, `buildTeamTimelines.ts` reads Step 1's saved output (calendar events with start and end) and Step 4's `time_allocation` (hours by task type, including Unclassified and unbooked). It computes per-team calendar load by half hour and allocation shares, and attaches them to the Report as `timelines`. Code does this, not the AI. Only team totals are kept, and teams under 5 people are left out.
- **Simplified report** (an on/off setting on the full and demo audit forms, `simplify.ts`). After each step, a second prompt asks the AI to check the step's own writing and rewrite anything a college student without a business background couldn't follow on first read. Then the mapped `Report`'s text gets the same check.
  - Steps 1 and 3 aren't checked (`RECORD_LEVEL_STEPS`). Their output is record-by-record data (timelines, task records) that later steps summarize, and checking every entry took more prompts than the step itself. Check prompts run 4 at a time, and each step's check runs alongside the next step.
  - Only prose is sent: strings of 6 or more words. IDs, names, categories, dates, numbers and `working_*` sections are never sent or changed, so later steps read the same structure.
  - Code, not the AI, decides whether a rewrite is used (`keepsFacts`). It must keep every number, evidence handle, `[name]` placeholder, option letter and phrase the app reads back (such as "Estimate basis:"), and add none. Otherwise the original text stays. If a check fails, the step keeps its output as written.
  - What changed is counted per step in the phase log (`readability_checks`) and summed on the results screen. The report's `AuditRunInfo.simplified` marks it, and History shows a "Simplified" badge.
  - The checkpoint records the setting, so a resumed audit keeps it. Engine audits use no AI, so the setting doesn't apply.
- **Saving.** After each phase, its outputs and log are passed to `onPhaseComplete`. The screen uploads them to Google Drive or keeps them to download.
- **Resume.** `checkpoint.ts` saves every AI reply on the device, keyed by a hash of the exact prompt. If the run stops (the app closes, the computer shuts down, or an error occurs), resuming replays the pipeline. Prompts already answered are served from the checkpoint, and only the remaining ones go to the AI. The checkpoint is deleted when the audit finishes or is discarded.
- **Temporary failures.** A dropped connection or a busy provider pauses the run (`TemporaryError`) and retries. While the device is offline, it waits for the connection to come back. A request that goes silent is given up and counted as a temporary failure: no bytes for 3 minutes from Anthropic (which pings while thinking), or 8 minutes from the other providers (which send nothing while a reasoning model thinks). The progress line shows the elapsed time while the model thinks. Every IndexedDB operation has a 10-second limit (`src/idbFiles.ts`), so a save that never finishes can't freeze the run. The computer is kept awake during a run (`useRunGuard.ts`, using `expo-keep-awake`).

### 4.2 Starstell engine (no AI)

The full audit form has a **Run with** toggle: *AI audit* (the default) or *Starstell engine*. The engine runs on the device with no AI, and needs a normalized company export in the chosen folder: `policy.json`, `employees.csv`, `events.jsonl` or `events.csv`, and optionally `identities.csv`, `licenses.csv` and `catalog.json`. It reads only those files. When the engine is chosen, a card (`EngineLimitsCard`) lists what it can't do, and says whether the folder has engine data and how many other files it will ignore. Start is disabled if the folder has no engine data. When the AI audit is chosen and the folder also has engine data, a note says the engine is available.

```mermaid
flowchart LR
    F["Normalized export<br/>policy · employees · events<br/>licenses · catalog"] --> ING["ingest.ts<br/>strict validation,<br/>hashed evidence IDs"]
    ING --> PROC["process.ts<br/>process mining:<br/>queue/wait, rework,<br/>missing artifacts,<br/>handoff concentration"]
    ING --> LIC["licenses.ts<br/>30-day unused-seat audit"]
    PROC --> SOL["solutions.ts<br/>six-dimension scoring + veto gates<br/>catalog matching<br/>Monte Carlo 3-year NPV (seeded)"]
    SOL --> RES["EngineResult"]
    LIC --> RES
    RES --> REP["toReport.ts<br/>→ Report (team totals only)"]
```

---

## 5. The Report: the shared data contract

Every source of results produces the same `Report` object (`src/report/types.ts`): an imported PDF, an AI-mapped report, a full audit, a demo audit, or the engine. Every screen reads that same object. It is the single contract between the backend services and the frontend.

```mermaid
classDiagram
    class Report {
        version: 1
        fileName
        importedAt
        client, title, reportDate
        executiveSummary
        decisionRequested
        estimateBasis?
        assumptions: LabeledValue[]
        totals: hoursPerWeek, annualCost, employees
        notes: string[]
    }
    class TeamTimelines {
        workdays, window
        minTeamSize, hiddenTeams
        company calendarLoad[]
        teams: name, people,
        calendarLoad[], allocation[]
    }
    class Team {
        id, name
        headcount
        employeesAffected
        hoursLost
        bottleneckIds[]
    }
    class Bottleneck {
        id, rank, name
        teamIds[]
        hoursPerEmployee
        employees
        totalHours
        annualCost
        impact, rootCauses
        recommendation
    }
    class SolutionOption {
        letter, name, type
        vendors
        upfront and ongoing cost
        hoursSaved, annualSavings
        payback, risks
        recommended
    }
    class EngineResult {
        workflows and metrics
        decisions and ROI
        licenses
        evidence map
    }
    class AuditRunInfo {
        kind: full, demo or engine
        simplified?
        steps and status
        files read
        cited records
    }
    Report "1" --> "*" Team
    Report "1" --> "*" Bottleneck
    Bottleneck "1" --> "*" SolutionOption
    Team "*" --> "*" Bottleneck : bottleneckIds / teamIds
    Report --> "0..1" EngineResult : engine
    Report --> "0..1" AuditRunInfo : audit
    Report --> "0..1" TeamTimelines : timelines (full audit)
```

The `ReportProvider`:

- keeps the current report;
- saves it on the device;
- keeps a history of the last 8 reports for the report switcher, and removes one on request (`removeReport`; removing the loaded report clears it). `removals` counts removals, so Stella's conversation is erased with the report;
- keeps a copy of the original or generated PDF for the Report tab's PDF view.

---

## 6. Data flows

### 6.1 Importing a report file

```mermaid
sequenceDiagram
    actor U as User
    participant RS as Report screen
    participant IR as importReport
    participant PDF as PDF reader / Markdown reader
    participant PR as parseReport
    participant AI as AI provider
    participant RC as ReportContext
    participant ST as Device storage

    U->>RS: Upload report (PDF or .md)
    RS->>IR: file bytes or text
    IR->>PDF: extract text, positions, table lines
    PDF-->>IR: blocks (headings, paragraphs, tables)
    IR->>PR: parse Starstell report layout
    alt In the Starstell layout
        PR-->>IR: Report
    else Other layout and an API key is saved
        IR->>AI: report text + JSON schema (one prompt, one retry)
        AI-->>IR: JSON
        IR->>IR: reportFromJson → Report
    end
    IR->>ST: save original PDF (or one made from the Markdown)
    IR-->>RS: Report
    RS->>RC: setReport
    RC->>ST: save report + history
```

### 6.2 Full AI audit

```mermaid
sequenceDiagram
    actor U as User
    participant NA as New audit screen
    participant G as Google sign-in
    participant RF as readAuditFiles
    participant CP as Checkpoint (device)
    participant PL as runAuditPipeline
    participant AI as AI provider
    participant DR as Google Drive
    participant IR as importReport
    participant RC as ReportContext

    U->>NA: Choose folder, Start audit
    NA->>G: request token (only if a Drive folder is set)
    NA->>RF: read files on device
    RF-->>NA: records with handles (F3:R12)
    NA->>CP: create or load checkpoint
    NA->>PL: run (with a resumable model client)
    loop Each step, each batch
        PL->>CP: already answered?
        alt Saved
            CP-->>PL: saved reply
        else New
            PL->>AI: prompt (phase brief + step instructions + data)
            AI-->>PL: JSON reply
            PL->>CP: save reply
        end
    end
    opt Simplified report
        PL->>AI: after each step, its prose (readability check)
        AI-->>PL: rewrites, kept only if keepsFacts passes
    end
    loop After each phase
        PL->>NA: phase outputs + log
        NA->>DR: upload to run folder
    end
    NA->>NA: write results report (Markdown + PDF)
    NA->>DR: upload report
    alt Step 10 produced a report
        NA->>NA: reportFromJson(Step 10 report), PDF made from it
    else No usable Step 10 report
        NA->>IR: map results report
        IR->>AI: map to Report JSON
        IR-->>NA: Report
    end
    NA->>NA: add run info (cited records)
    opt Simplified report
        NA->>AI: the Report's text fields (readability check)
    end
    NA->>NA: buildTeamTimelines(Step 1, Step 4 outputs)
    NA->>RC: setReport
    NA->>CP: delete checkpoint
```

### 6.3 Demo audit

```mermaid
sequenceDiagram
    actor U as User
    participant DA as Demo screen
    participant TB as trimToBudget
    participant AI as AI provider
    participant IR as importReport
    participant RC as ReportContext

    U->>DA: Upload sample, optional headcount and team sizes
    DA->>TB: fit to 120K-token budget (keep most recent data)
    opt A large file has no recognizable date column
        TB->>AI: which field is the date? (header + a few rows)
    end
    DA->>AI: one prompt (demo_audit.md + data + headcount)
    AI-->>DA: Markdown report with company-wide estimates
    opt Simplified report (the prompt also asks for plain language)
        DA->>AI: the report's paragraphs and list items (readability check)
    end
    DA->>IR: import Markdown
    IR->>AI: map to Report JSON
    IR-->>DA: Report (estimateBasis set)
    opt Simplified report
        DA->>AI: the Report's text fields (readability check)
    end
    DA->>RC: setReport
    Note over RC: Data pages show the "Estimated" banner
```

### 6.4 Engine audit (no AI)

```mermaid
sequenceDiagram
    actor U as User
    participant NA as New audit screen
    participant EN as Starstell engine
    participant DR as Google Drive
    participant RC as ReportContext

    U->>NA: Run with: Starstell engine; choose folder with policy.json and the other export files
    NA->>EN: findEngineFiles, readEngineFiles, runEngine
    EN-->>NA: EngineResult
    NA->>NA: engineResultToReport, write PDF + Markdown
    NA->>RC: setReport
    opt Drive folder set
        NA->>DR: upload report + engine_result.json
    end
```

### 6.5 Chat

```mermaid
sequenceDiagram
    actor U as User
    participant CW as Stella panel
    participant CC as ChatClient
    participant AI as AI provider

    U->>CW: message
    CW->>CC: send(text, system prompt)
    CC->>AI: instructions + loaded report + whole conversation so far
    AI-->>CC: reply
    CC-->>CW: reply text (evidence IDs become chips)
```

The conversation is saved on the device (`chat/chatStore.ts`, the latest 100 messages) and picked up after a reload: the messages are shown again, and the answered ones are sent to the AI as the earlier conversation. Changing the key or model, pressing Clear, or removing any report (on the Report page or in Audit history) starts a new one and deletes the saved copy. Switching or replacing the report does not. `stellaPrompt.ts` builds the system prompt: fixed instructions, the guide answers, and the whole loaded report as JSON, **including any names in it**. The panel says so under the message box. A report over 200,000 characters drops its bulkiest supporting records first (source event lists, then evidence text, then audit and engine details), and the prompt says what was left out. Stella can end a reply with a marker such as `[[open:solutions]]`; `readReply` (`stellaGuide.ts`) removes it from the text and shows a button that opens the page (two at most, only pages in `PAGE_BUTTONS`). With Anthropic, the system prompt is cached, so follow-up questions cost less.

---

## 7. External APIs

### 7.1 AI providers

The provider is detected from the API key's prefix (`aiProvider.ts`). Calls go **directly from the device** to the provider, using the user's own key.

| Provider | Key prefix | Endpoint | Client |
|---|---|---|---|
| Anthropic | `sk-ant-` | Messages API (`@anthropic-ai/sdk`, `dangerouslyAllowBrowser`) | Audits: streamed, adaptive thinking, up to 128K output tokens. Chat: one request per message. |
| OpenRouter | `sk-or-` | `https://openrouter.ai/api/v1/chat/completions` | `fetch`, streamed (SSE) |
| OpenAI | `sk-` | `https://api.openai.com/v1/chat/completions` | `fetch`, streamed |
| Google Gemini | `AIza`, `AQ.` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | `fetch`, streamed |
| xAI | `xai-` | `https://api.x.ai/v1/chat/completions` | `fetch`, streamed |
| Groq | `gsk_` | `https://api.groq.com/openai/v1/chat/completions` | `fetch`, streamed |

Common behavior (`modelClient.ts`):

- **JSON mode** where supported. If a provider rejects it, the client retries once without it.
- **Backoff** on 408, 409, 429, 5xx and 529 responses.
- **Errors in one vocabulary:** stop reasons and errors are normalized to Anthropic's terms, so logs read the same for every provider.

| What is sent | When |
|---|---|
| Audit step prompts: phase brief, step instructions, data batch (names replaced by person IDs after Step 1) | Full audit |
| Demo prompt and sample data; date-column question | Demo audit |
| Report text plus the JSON schema | Importing a report in another layout; after a full audit only if Step 10 produced no report; after a demo audit |
| Prose from step outputs (name words replaced by `[name]`) or from the report, for a plain-language check | Full or demo audit with Simplified report |
| Chat messages and the full loaded report, including any names in it | Chat with Stella |

### 7.2 Google (web only)

| Service | Endpoint | Purpose |
|---|---|---|
| Google Identity Services | `https://accounts.google.com/gsi/client` | OAuth token for scope `https://www.googleapis.com/auth/drive.file` (only files the app creates, and folders the user picks) |
| Google Picker | `https://apis.google.com/js/api.js` | User picks the Drive folder that results go into |
| Drive API v3 | `POST https://www.googleapis.com/drive/v3/files` | Create a run folder |
| Drive API v3 upload | `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart` | Upload phase outputs, logs, reports |

The OAuth client ID, API key and project number are set per deployment in `src/audit/googleConfig.ts` (see `GOOGLE_DRIVE_SETUP.md`). They identify the app and are not secrets.

---

## 8. Storage

Nothing is stored on a Starstell server. Everything below lives on the user's device, apart from the results the user chooses to save to Google Drive.

| Data | Web | iOS / Android | Module |
|---|---|---|---|
| AI key and model | localStorage `starstell.aiConfig` | Keychain/Keystore (expo-secure-store) | `storage.ts`, `AiConfigContext` |
| Salesforce connection settings (stored only; no Salesforce calls are made) | localStorage `starstell.salesforceConfig` | Secure store | `SettingsScreen` |
| Drive results folder link | localStorage `starstell.dataFolder` | Secure store | `DataFolderContext` |
| Profile (name, role) | localStorage `starstell.profile` | Secure store | `ProfileContext` |
| Current report | localStorage `starstell.report` | `starstell-report.json` | `reportStore.ts` |
| Report history (8) | localStorage `starstell.reportHistory` | `starstell-report-history.json` | `reportStore.ts` |
| Original / generated report PDF | IndexedDB `starstell` → `files` → `report.pdf` | `starstell-report.pdf` | `pdfStore` |
| Paused-audit checkpoint (AI replies) | IndexedDB `starstell` → `files` → `audit.checkpoint` | `starstell-audit-checkpoint.json` | `checkpointStore` |
| Dashboard layout | localStorage `starstell.dashboard.v2` | Secure store | `dashboard/cards.ts` |
| Conversation with Stella | localStorage `starstell.chat` | `starstell-chat.json` | `chat/chatStore.ts` |
| Dashboard card settings | localStorage `starstell.cardSettings` | `starstell-card-settings.json` | `dashboard/cardSettings.ts` |
| Simplified report setting | localStorage `starstell.simplifiedReport` | Secure store | `settings/simplifiedReport.ts` |
| Solution decisions (Approve/Defer) | localStorage `starstell.solutionDecisions.v1` | Secure store | `solutions/useDecisions.ts` |
| Audit results | Google Drive run folder, or browser downloads | — | `googleDrive.web.ts`, `download.ts` |

Raw uploaded data is **not** kept after a session. A report keeps only the specific records it cites (at most 400, in `AuditRunInfo`), so its evidence links still open after a reload.

---

## 9. Platform-specific connections

Modules with a `.web.ts` / `.web.tsx` twin are swapped in by the bundler for the web build.

| Concern | Web | iOS / Android |
|---|---|---|
| Choosing an audit folder | Hidden `<input webkitdirectory>`; drag and drop (`dropFiles.web.ts`) | `Directory.pickDirectoryAsync` (expo-file-system) |
| Reading files | `fetch(blob:)` | `File.bytes()` |
| Picking a report file | expo-document-picker | expo-document-picker |
| Settings storage | localStorage | expo-secure-store |
| PDF and checkpoint storage | IndexedDB | App documents folder |
| Showing the original PDF | Browser PDF viewer (`PdfView.web.tsx`) | `PdfView.tsx` |
| Google Drive | Full support | Not available (calls report that it works on the web) |
| Downloads | Browser downloads | — |
| Keep awake during an audit | Screen Wake Lock API (expo-keep-awake) | expo-keep-awake |

---

## 10. Trust boundaries

```mermaid
flowchart LR
    subgraph Trusted["User's device (trusted)"]
        RAW["Raw workplace files<br/>real names, emails"]
        APP["Starstell app"]
        KEY["API key"]
    end
    subgraph AIP["AI provider (user's own account)"]
        LLM["Model"]
    end
    subgraph GD["User's Google Drive"]
        RES["Audit results"]
    end

    RAW --> APP
    APP -- "Step 1 prompts:<br/>first records of each file,<br/>distinct identifier values" --> LLM
    APP -- "later prompts:<br/>names replaced by person IDs" --> LLM
    KEY -- "Authorization header" --> LLM
    APP -- "outputs (no identity mapping)" --> RES
```

- **No Starstell backend.** There is no server that receives company data, keys or results.
- **AI calls.** They go straight from the device to the provider tied to the user's key. The key is stored on the device and sent only in that provider's authorization header.
- **Identity handling.**
  - Only Step 1 of the full audit sees real identifiers. Its field-map prompt sees the first 15 records of each file; its identity prompt sees only the distinct identifier values.
  - Every later prompt uses person IDs. The Simplified report's readability check in the full audit sends only text that is saved with the results, with any word of a known name replaced by `[name]`. In the demo it sends the demo's own report, which the demo prompt tells the AI to write without names.
  - The engine reports only team-level totals.
  - **Exception, chat:** Stella sends the whole loaded report to the AI provider with each message, unscrubbed. That includes names in an imported report, the records an audit cites, and the engine's identity reviews (below). This also applies to a report from the engine, which itself uses no AI.
  - Team timelines keep only team totals, and leave out teams under 5 people.
  - Audit results saved to Drive use person IDs and team names. Step 1's model-written notes, file names and unreadable replies are scrubbed or withheld (see 4.1).
  - **Exception, engine:** the engine's `borderline_identity_reviews` keep the raw actor value (for example an email), so an admin can confirm uncertain matches. It is in the engine result saved with the report and uploaded as `engine_result.json`.
- **Drive scope.** `drive.file`: the app can see only files it created and folders the user picked.
- **Checkpoint.** The resume checkpoint contains AI replies, including Step 1's identity replies. It stays on the device and is deleted when the audit finishes or is discarded.
