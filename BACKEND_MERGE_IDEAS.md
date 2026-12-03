# Backend merge: ideas saved for later

Source: Louis's handoff (`Starstell_Backend_And_Forge_Handoff/`, the `Starstell_AI_Consultant` app).
Decided 2026-12-02:
- The Expo site stays the only frontend, and processing stays on-device (static GitHub Pages build).
- Data Forge is discarded.
- The Consultant engine's math is being ported to TypeScript first.
- Everything below is deferred.

## 1. Fix PDF import gaps (their `starstell_compatible_report.pdf`)
Tested `sample_artifacts/starstell_compatible_report.pdf` against `src/report/parseReport.ts`:
- **Imports:** client name, all 5 bottleneck names and annual costs, Options A/B/C and root causes for the top 3 bottlenecks.
- **Missing:**
  - every bottleneck lands in team `unassigned`
  - hours per bottleneck are missing
  - the title is blank
  - bottlenecks 4–5 have no options (only 1–3 get detail sections)

Fix on either side: our parser, or the PDF layout if we regenerate it from the TS engine.

## 2. Audit → History, Checklists, Findings (currently "Coming soon")
Ideas from their GUI and API:
- **History:** list past audit runs (name, date, status, step-by-step progress), like their `GET /api/audits` list rebuilt from saved runs. For us: read the `phase_*_log.json` files saved in the audit folder.
- **Checklists / Evaluation:**
  - their "Four-Pillar Evaluation Scorecard": trap checks, citation accuracy, abstentions, runtime
  - a SHA-256 hash-chained audit log (EU AI Act Art. 12)
- **Findings / Evidence:**
  - verified quotes per theme, each with an `E-xxxxxxxxxxxx` evidence ID that links back to its source record
  - Approve / Defer / Modify buttons per recommendation (human-in-the-loop, EU AI Act Art. 14), saved locally

## 3. Cohort Employees view (decided: cohort view only when engine data is loaded)
The backend enforces k-anonymity (k ≥ 5): there are no individual leaderboards.
- Show team- or cohort-level Bayesian skill estimates. The prior is Beta(1,1). Evidence weights: artifact 1.0, telemetry 0.5, chat capped at 0.6. Abstain below an effective sample size of 1.5 (`INSUFFICIENT_DATA`).
- Show anonymized "skill archetypes".
- Show team timelines from `timelines.hourly_profile` (08:00–16:00, stacked focused / meetings / admin / bottleneck minutes).
- Replace `src/employees/sampleData.ts` when real data exists.

## 4. Other ideas from their engine
- **Ask Starstell grounded Q&A:** answer only from the audit's evidence, cite `[E-xxxx]` IDs, and check every cited ID really exists. This could go through our existing `chatClient.ts` provider rather than Gemini only.
- **Two-stage citation check (their "LitRAG"):**
  - Stage 1: the LLM extracts a quote, then code locates it exactly or fuzzily in the source text.
  - Stage 2: an LLM judges whether the passage supports the claim (supports / partial / contradicts / not_found).
  - Result: no hallucinated quotes.
- **PII scrubbing:** a regex pass (URLs, emails, SSNs, cards, IPs, phones, Slack mentions) before anything is sent to a model.
- **Charts to recreate natively:** MCDA heatmap with red veto borders, Monte Carlo NPV distribution, Bayesian skills, collaboration.
- **Dashboard extras:** Scenario A/B/C portfolio NPV (P10/P50/P90), executive headline and synthesis with clickable evidence IDs.
- **Bottlenecks extras:** single-point-of-failure alerts from handover betweenness centrality, "dropped email" leak alerts, Mann-Whitney U cohort comparisons.
- **Timelines extras:** Gloria Mark context-switching tax, focus blocks (≥ 60 min), meeting multitasking, after-hours share, 30-day SaaS shelfware.
- **Optional hosted backend:** if we ever host one, their FastAPI design (CORS, polling `steps[]`) is a reference.

## 5. Engine pieces deferred from the first TypeScript port
- **Scenarios A/B/C (portfolio NPV):** their Python hardcodes dollar amounts and workflow names for the NorthStarAnalytics demo. Generalize them from the company's own workflows and catalog before porting.
- **Collaboration & skills math (`collaboration_analysis`, `skills_analysis`):** port these together with the cohort Employees view (section 3).
- **SHA-256 hash-chained audit log, OCEL 2.0 export, HippoRAG PageRank, evaluation scorecard:** groundwork for the Findings and Checklists pages (section 2).
- **Bridge from our LLM pipeline:** turn Phase 1–2 outputs into the engine's labeled `events.jsonl` + `policy.json`. The engine only runs on folders already in that format for now. The per-workflow policy scores (cases/yr, wage, MCDA 0–10 scores, stakeholder desire, budgets) could come from an in-app form.
