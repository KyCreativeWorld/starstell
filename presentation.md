# Starstell: 15-minute presentation outline

> ⚠ = fill in from a real run before presenting. Every figure on stage should come from an audit we actually ran (the Veloran sample data), so we can open the evidence behind it if asked.

## 0:00–1:30 · The problem (hook) (Abiei)
Raise your hand if you've ever finished a group project and wondered where all the time went. How many hours do you think you've spent on these projects? How much of that was actually productive? Now imagine a company with 1,000 employees. It has the same problem at a much larger scale.

	Today there are three ways to find out where the time goes, and each costs time or trust. Consultants need weeks of interviews. Cloud tools want the company's data on their servers. Chatbots guess the numbers.

THE DATA EXISTS: every company already has the evidence. Calendars, timesheets, bookings, chat and the CRM each hold one piece, exported as CSV, calendar (ICS), JSON, PDF or Markdown files. Nobody joins them up, so nobody sees the whole workflow. The hours leak into status updates, time between bookings and timesheets filled in from memory.

	IN OUR TEST FIRM (Veloran sample data): ⚠ [hours a week lost] to [N] bottlenecks across [N] teams, about ⚠ [$ a year].
THE NEED: a measured answer (where the hours go, what they cost, which fix pays back) from data that stays in the company's hands. That is what Starstell is built for.

## 1:30–3:30 · Phase 1: "We can see the work" (Louis)
One workflow spans several tools.
- Reveal: choose a folder of exports (or a Google Drive folder). Starstell reads every file on the device: CSV, calendars, JSON, PDF and Markdown.
- The tease: "Every record of how this firm works, in one place."
- **The turn:** a pile of logs isn't an answer. Show the mess:
  - the same hour on the calendar, in a booking and on a timesheet;
  - declined and cancelled meetings;
  - duplicate entries, days with over 16 logged hours, dates in the future;
  - the same person as an email in one file and a name in another.
- "Raw data lies by double-counting."
- How Phase 1 fixes it:
  - The AI makes 2 calls. One works out which column holds what in each file. The other works out who is who across files.
  - It sees only the first rows of each file and the list of names and emails. From then on, every name is replaced by a person ID (P001).
  - Code then builds each person's timeline from every record. The AI doesn't copy records; it can't add up thousands of rows reliably, and code can.
  - A second step groups the records by project or work item into task records. Each one cites the exact rows it came from (e.g. `F3:R12`).

## 3:30–5:30 · Phase 2: "We can measure it" (Louis)
- Reveal: a timeline for every person, with overlapping time counted once, and three ledgers side by side:
  - **booked** (what was planned);
  - **scheduled** (what was on the calendar);
  - **logged** (what people reported).
- The gaps between them are the story: booked but never logged, logged but never booked.
- Also measured, in working days, as medians and 90th percentiles:
  - timesheet submission and approval delays;
  - how far ahead work is booked;
  - how many projects a person switches between in a day;
  - how many free hour-long blocks the calendar leaves.
- Demo beat: the Timelines tab, a typical week for one team. ⚠ [focused work / meetings / admin / unbooked hours from the run]
- Privacy: results are reported by team only, and any group under 5 people is hidden. If one person accounts for most of a team's number, that number is hidden too.
- **The turn:** a measurement isn't a diagnosis. "Is this team's meeting load a problem, or just noise?"

## 5:30–8:00 · Phase 3: "We can diagnose it" (Denys)
- First, a fair comparison, run in code, not by the AI:
  - each team is compared with the rest of the company, one value per person;
  - the test is a rank test (Mann–Whitney) with an effect size (Cliff's delta);
  - the results are corrected for running many tests at once (Benjamini–Hochberg).
- A difference counts as notable only if it's both statistically clear and at least medium-sized. "No clear difference" is a valid answer.
- Teams with patchy timesheet records (under 70% of workdays covered) are left out of comparisons. They look underused only because they record less.
- Then the bottlenecks. On the Veloran data that's time between bookings, status meetings and updates, and timesheets. Each is priced in hours and dollars as low, base and high cases.
- The money shot: ⚠ [top bottleneck: hours a week, range, $ a year, from the run]
- Credibility beat: tap any number to see the records behind it (evidence chips open the exact rows).
- **The turn:** "Knowing a problem costs ⚠ [$] doesn't tell you what to do, or whether the fix pays back *here*."

## 8:00–10:30 · Phase 4: "We can prescribe it" (Abiei, Denys)
- Reveal: each bottleneck gets fixes, marked as AI pilots or process changes, each with:
  - upfront and yearly cost, savings, payback and time to implement;
  - risks.
- Top fix: ⚠ [the recommended fix from the run, with savings and payback]
- The Solutions tab turns approved fixes into a 90-day plan.
- With the company's own data in our standard format, the **Starstell engine** goes further, with no AI:
  - It scores every workflow on six dimensions. Three hard vetoes decide whether AI may be considered at all.
  - It matches options from the company's own vendor catalog.
  - It simulates each option's 3-year return 10,000 times.
  - It never recommends an option that loses money.
  - The same data always gives the same answer.
- Honesty beat (it builds trust): ranges are shown on purpose. Where the data doesn't support a measure, the report says "not enough data" and names the rule. It never fills the gap with a guess.

## 10:30–11:15 · The iPhone moment (Ky)
- "An aggregator. A time auditor. A diagnostician. An AI-readiness consultant."
- Repeat it, then: "These are not four tools. This is one. **Starstell.**"

## Phase 5 / Demo (Ky)
- There's no Starstell server. The whole audit runs on the user's device. Data leaves only for the user's own AI account (any of Anthropic, OpenAI, Gemini, xAI, Groq or OpenRouter) and, if they choose, their own Google Drive. The Starstell engine sends nothing anywhere.
- The arithmetic is done in code: timelines, totals, delays and the team comparisons. The AI reads messy files, groups work and writes the findings.
- Three ways to run it:
  - **AI audit:** the full 10-step consulting process. It aims to finish in 30–60 minutes ⚠ [actual time from our run]. It can be paused and resumed, and its progress is saved on the device.
  - **Starstell engine:** no AI. It runs on a standard export and gives the same answer every time.
  - **Demo:** one quick pass for live demos, in a few minutes. It scales what it finds in a small sample up to the whole company.
- Walkthrough: Dashboard → Report (teams as a constellation) → Bottlenecks → Solutions → download the PDF.
- "Simplified report": the AI rewrites anything a non-expert couldn't follow. Numbers and evidence never change.

## 11:15–12:45 · Business model, and why this market (Denys)
- **Model:**
  - a capped free pilot on one workflow;
  - then a paid diagnostic;
  - then an optional re-check after fixes ship, which is the recurring revenue.
- **Why it sells:**
  - there's no Starstell server, so the company's files never reach us (an easier security review);
  - the AI runs on the client's own account, and after the first step it sees person IDs, not names;
  - no servers means low running costs and high margins;
  - every claim points to its source records, which lets a buyer defend the spend.
- **Why this market:** professional services firms, where time *is* the product.
  - Lost hours are lost billings.
  - Ops and HR leaders are under pressure to "do AI" without a map.
  - ⚠ Add one sourced market-size figure. Don't use a number you can't cite.

## 12:45–14:15 · System design (one diagram) (Louis)
- Left to right: **client exports (a folder, or Google Drive) → read on the device → AI audit or Starstell engine → one shared report format → Starstell app (dashboard, report, PDF) → optional save to the client's Google Drive.**
- The AI audit's five phases:
  1. timelines and task records;
  2. time allocation and team comparison;
  3. bottlenecks and their cost;
  4. fixes;
  5. report and scorecard.
- Hosting: the whole app is one HTML file on GitHub Pages, with web and iOS/Android from one codebase (Expo / React Native).
- Design principles, one line each:
  - code does the arithmetic; the AI reads, groups and writes;
  - every number shows its source;
  - teams of at least five only;
  - "not enough data" beats a guess;
  - the AI may reword text, never numbers.
- Trust signals:
  - built-in self-checks anyone can run on the Evaluation page;
  - an Evidence page listing every record the report cites;
  - a log saved with each phase: every AI call, its model and token counts;
  - the engine's simulations are seeded, so they repeat exactly.

## 14:15–15:00 · Close and ask
- Callback to the opening: "To find the work worth fixing, use Starstell."
- The ask: "Which workflow would you trust us to audit first?" (pilot one workflow and compare it with a manual review).
