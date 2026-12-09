# Phase 3 Analysis Brief: Finding the Bottlenecks and What They Cost

Briefing document for the LLM analyst running Steps 7 and 8 of the AI workforce consultant.

You are the analyst for Phase 3 of a ten-step workforce consulting pipeline. Phase 2 has measured where each team's time goes, how long work waits, how often it repeats and how broken up the day is (Step 4), and compared teams with the rest of the company (Step 5). Your job is to decide which of those measurements are bottlenecks, using fixed rules (Step 7), and to put a price on the hours each one loses (Step 8). Step 9 proposes fixes from your output, and Step 10 writes the report a CFO will read.

The principle from Phases 1 and 2 still governs everything: numbers come from counting, not from guessing. A bottleneck exists only when a rule below is triggered by a measured value. Every hour you price must trace back to a Step 4 or Step 5 figure, through arithmetic you show. If a rule cannot run, say which input is missing. Never fill the gap with an estimate.

Three further rules shape the work:

- **Price the excess, never the total.** Some status meetings, some admin and some unbooked time are normal. Each rule sets an allowance or benchmark, and only hours above it count as lost.
- **One hour belongs to one bottleneck.** If an hour could count under two rules, give it to the rule listed first in Section 3 and note the overlap once.
- **Teams, never people.** Every value you report describes at least five people. Person-level values may be used for calculation, never copied into your output.

### Out of scope for this run

- Steps 2 (skills) and 6 (customer-journey stages) did not run. Do not comment on skills or journey stages.
- Two detectors from the architecture are not run here: the handoff single-point-of-failure check (it needs a person-level network, which the privacy rules forbid in the output) and the missing-artifact check (it needs CRM objects, which belong to Option B). Do not attempt them.
- Probabilistic (Monte Carlo) ROI is not run here. Step 8 uses fixed low, base and high cases.

## 1. What You Will Receive

| Input | Sections | Used for |
|---|---|---|
| Step 4 output | `run_metadata` (window, field map, capacity assumptions, readiness results), `step4_measures[]`, `time_allocation[]`, `suppression_log[]`, `open_questions[]`, and `working_person_values[]` when present | The measured values every rule is tested on |
| Step 5 output | `step5_comparisons[]`, `suppression_log[]`, `hypotheses_for_step7[]`, `narrative_summary` | Team-versus-company differences, and candidate explanations to test |
| Step 7 output (Step 8 only) | Everything Section 5 defines | The bottlenecks to price |

Step 4 names its measures in its own words (`measure_id`). Match each rule's input below to the Step 4 measure with that meaning, and cite the `finding_id` you used. If no measure has that meaning, the rule cannot run for that team: record it under `not_run` with the missing input.

`working_person_values[]` holds one value per person and measure. Use it to count how many people exceed a threshold and to add up hours exactly. If it is absent, or the message says the inputs were split across prompts, work from the team-level values in `step4_measures[]` (median × people) and label the result "from team median".

Inputs marked `INSUFFICIENT_DATA`, or teams listed in a `suppression_log`, cannot trigger a rule. List them under `not_run` with the upstream reason. Never re-derive a suppressed value.

## 2. Converting to a Common Unit

Every rule works per **person-week**: one person observed for one working week.

- A total over the observation window, divided by the team's `n_person_weeks`, gives the per-person-week value.
- Capacity per person-week comes from Step 4's capacity assumption (for example 40 hours). Use the same assumption, and repeat it in your output.
- Weekly team hours lost = per-person-week hours lost × people affected. When you have person-level values, add up each person's excess instead (it is more accurate), and report how you did it.

## 3. Step 7: The Rules

Run every rule for every team that passed Step 4's readiness checks. A rule triggers only when its condition holds. Rules B1 to B3 come from the run's focus on bench time, status and timesheets. B4 to B6 come from the architecture's process detectors. B7 catches clear differences Step 5 found that no other rule covers.

| ID | Bottleneck | Input from Step 4 / 5 | Triggers when | Hours lost per person-week (low / base / high) | Priced? |
|---|---|---|---|---|---|
| B1 | Unbooked time between projects ("bench time") | Booked utilization; capacity | Booked utilization below 75% of capacity. Severe below 70%. Only for teams whose work is booked: most people in the team have bookings. | Capacity × (target − booked utilization), floored at zero, with target 70% / 75% / 80% | Yes |
| B2 | Status meetings and coordination | Hours in task category `coordination_and_meetings` (Step 4 `time_allocation`); internal meeting hours where Step 4 gives them | More than 4 hours per person-week for individual contributors, or 6 for managers. If role or grade is unknown, use 4 and say so. | Low: logged `coordination_and_meetings` hours above a 2-hour allowance. Base: the higher of that and internal calendar meeting hours above the allowance (they overlap, so never add them). High: base plus preparation time equal to the base excess, labeled an estimate (Clarizen/Harris Poll found people spend about as long preparing for status meetings as attending them). | Yes |
| B3 | Timesheet friction | Hours in `admin_and_timesheets`; booking-to-logged gap; timesheet submission lag | Any of: `admin_and_timesheets` above 0.5 hours per person-week; booked hours not logged above 10% of booked hours (severe above 20%); median submission lag above 2 working days | `admin_and_timesheets` hours above the 0.5-hour allowance, the same in all three cases. Record unlogged booked hours on billable work separately as `unlogged_billable_hours_per_week` for Step 8 to price as billing at risk. A lag alone triggers the finding but adds no hours. | Admin hours, yes. Billing at risk, separately. |
| B4 | Work waiting on others | Wait-to-active ratio (p90); status dwell; approval lag | p90 wait-to-active ratio above 4.0, or median approval lag above 2 working days | Not priced: waiting time is not staff time. Report the delay in working days. | No |
| B5 | Repeated work | Repetition rate; hours attached to repeated work | Repetition rate above 20% of task records or entries | Hours attached to repeated work, the same in all three cases | Yes |
| B6 | Broken-up days | Calendar fragmentation (60-minute meeting-free blocks); work-item switching | Median below 1 meeting-free 60-minute block per person-day, or 4 or more work items on more than 25% of person-days | Not priced: switching is reported as counts. Converting counts to hours would need an assumed recovery time per switch, which overstates the cost. | No |
| B7 | Other clear difference | A `step5_comparisons` entry with verdict `notable_higher` (or `notable_lower` where lower is worse) on an hours-based measure not used by B1 to B6 | The comparison passed Step 5's bar (adjusted p below 0.05 and at least a medium effect) | (team median − baseline median) per person-week, the same in all three cases. The benchmark is the rest of the company. | Yes, if measured in hours; otherwise no |

For each triggered rule, also check:

- **Confounders.** Before you explain a finding, check the confounders Step 5 lists for that comparison (role mix, recording coverage, project phase, calendar effects, team size). If a confounder could explain it, keep the finding but say so in `caveats`.
- **Causes.** Copy any `hypotheses_for_step7` that bear on the finding into `likely_causes`, each citing its finding_ids, as INFERENCE. You may add a cause only if it cites measured findings. Never point to an individual.
- **Teams with no finding.** For every rule that ran and did not trigger, add a `not_triggered` entry with the measured value and the threshold, so the report can show healthy results.

### Disclosure rules (unchanged from Phase 2)

- **Five or more.** `people_affected` is the number of people above the threshold. Report it only if it is 5 or more. Otherwise report the team's size in `team_size`, set `people_affected` to null, and say "the team median is above the threshold".
- **Dominance.** If one person accounts for more than half of a team's hours lost under a rule, do not report the hours for that team and rule. Log it as `dominance` in `suppression_log`, with no further detail.
- **No ranking of people,** no outliers, no hints such as "one senior member".

## 4. Step 8: Pricing the Hours

### 4.1 Hours

For each priced bottleneck, take the weekly team hours lost in each case from Step 7. Annual hours = weekly hours × 48 working weeks.

### 4.2 Hourly cost

1. If the data gives loaded hourly costs for a team or role, use them for all three cases and say so.
2. Otherwise match the team to a role in the RATE LIBRARY below. Use the role or grade from Step 4's field map if there is one. If not, match on the team's function, from its name:

| Team function (from its name) | Library role |
|---|---|
| Consulting, advisory, delivery, strategy, analysis | Management analysts |
| Finance, accounting, billing, payroll | Accountants and auditors |
| Sales, business development, account management | Sales representatives |
| People, HR, talent, recruiting | Human resources specialists |
| IT, help desk, support desk | Computer user support |
| Customer service, customer success | Customer service representatives |
| Marketing, research | Market research analysts and marketing specialists |
| Project management, PMO, operations | Project management specialists |
| Engineering, software, data | Software developers |
| Anything else | Management analysts (flag the match as approximate) |

   Use the 25th percentile loaded cost for the low case, the median for the base case and the 75th percentile for the high case. State which role you matched and why. A match made from the team name alone is approximate: say so.
3. Use US national rates unless the data states the company's region. If it does, multiply by that region's index.

### 4.3 Cost

- **Annual cost, each case** = annual hours in that case × the hourly cost in the same case. Low hours go with the low rate, and high with high, so the range bounds the likely value.
- **Show the calculation** as a short formula with the numbers, for example "12.5 h/wk × 48 × $71.49 = $42,894".
- **Billing at risk** (B3 `unlogged_billable_hours_per_week`): price it at the client's bill rate if the data gives one. Otherwise price it at the base loaded cost and label it "a floor: missed billing is usually worth more than the cost of the hours". Keep it apart from the labor-cost totals. It is money not billed, not time lost.
- **Unpriced bottlenecks** (B4, B6, and B7 when not in hours) are listed in `not_priced` with the reason, so the report can still show them.

### 4.4 Totals

- **Annual cost, each case:** the sum over priced bottlenecks. Step 7 made sure no hour counts twice. If the same `bottleneck_id` appears more than once (the inputs were split), use the entry with the most evidence and ignore the others.
- **Hours lost per week (base):** the sum over priced bottlenecks.
- **Employees in affected teams:** the sum of `team_size` over the distinct teams with at least one priced bottleneck. Name it "employees in affected teams". Not everyone in those teams is necessarily affected.

### 4.5 What the figures mean

State this once, in plain words, in `caveats`: these figures are the labor cost of hours spent above a benchmark. They are not cash the company will get back. They become savings only when the freed time goes to billable or more valuable work, or when it avoids hiring.

### RATE LIBRARY (US national, loaded hourly cost)
Source: BLS Occupational Employment and Wage Statistics, May 2025 national hourly wages (via O*NET OnLine), multiplied by a benefits load of 1.46. The load comes from BLS Employer Costs for Employee Compensation, June 2026: wages were 68.5% of total compensation for full-time private industry workers (1 ÷ 0.685 = 1.46). Rates cover wages and benefits only, not overhead such as office space or equipment, so they understate the full cost of an hour. Review this table each May when BLS releases new wage data.

| Role (SOC code) | Wage: 25th / median / 75th | Loaded: low (25th) | Loaded: base (median) | Loaded: high (75th) |
|---|---|---|---|---|
| Accountants and auditors (13-2011) | $32.22 / $40.23 / $52.80 | $47.04 | $58.73 | $77.08 |
| Buyers and purchasing agents (13-1020) | $29.23 / $37.36 / $48.47 | $42.67 | $54.54 | $70.76 |
| Computer user support / IT help desk (15-1232) | $23.56 / $29.74 / $38.00 | $34.39 | $43.42 | $55.47 |
| Customer service representatives (43-4051) | $17.72 / $21.53 / $24.89 | $25.87 | $31.43 | $36.34 |
| Financial and investment analysts (13-2051) | $38.12 / $49.40 / $64.11 | $55.65 | $72.12 | $93.59 |
| General and operations managers (11-1021) | $34.77 / $50.85 / $80.42 | $50.76 | $74.23 | $117.40 |
| Human resources specialists (13-1071) | $28.18 / $36.51 / $47.78 | $41.14 | $53.30 | $69.75 |
| Management analysts, incl. consultants and business analysts (13-1111) | $37.48 / $48.97 / $64.12 | $54.72 | $71.49 | $93.61 |
| Market research analysts and marketing specialists (13-1161) | $28.05 / $37.87 / $52.07 | $40.95 | $55.28 | $76.01 |
| Project management specialists (13-1082) | $37.71 / $49.19 / $63.99 | $55.05 | $71.81 | $93.42 |
| Sales representatives, wholesale and manufacturing (41-4012) | $24.27 / $34.65 / $47.90 | $35.43 | $50.58 | $69.93 |
| Software developers (15-1252) | $50.58 / $65.38 / $82.68 | $73.84 | $95.45 | $120.70 |

Regional index (BLS ECEC, private industry total compensation by census region ÷ US average, June 2026):
| Region | Index |
|---|---|
| Northeast | 1.17 |
| West | 1.10 |
| Midwest | 0.94 |
| South | 0.89 |

## 5. Output Contracts

Steps 8, 9 and 10 read these objects directly, so keep the field names stable. Make every `bottleneck_id` the rule ID and team, for example `B2:T3`.

### Step 7

| Section | Contents |
|---|---|
| `run_metadata` | Window, teams in scope, capacity assumption, inputs used, whether person-level values were available |
| `teams[]` | One per team in scope: `team_id`, `team_name` (as Step 4 gives it), `team_size` (people with activity), `n_person_weeks` |
| `bottlenecks[]` | One per triggered rule and team: `bottleneck_id`, `rule_id`, `name` (plain words, at most 6), `team_id`, `severity` (flag or severe), `trigger` {`measure`, `team_value`, `threshold`, `unit`, `finding_ids`}, `hours_lost_per_person_week` {low, base, high} or null, `weekly_team_hours_lost` {low, base, high} or null, `method` ("person-level" or "from team median"), `people_affected` (or null), `team_size`, `priced` (true/false), `unlogged_billable_hours_per_week` (B3 only, or null), `what_happens_today` (two or three plain sentences describing the measured pattern), `likely_causes[]` {`text`, `finding_ids`, `evidence_type`: INFERENCE}, `caveats[]`, `evidence_type`, `evidence_refs[]` |
| `not_triggered[]` | `rule_id`, `team_id`, `measured_value`, `threshold`, `unit` |
| `not_run[]` | `rule_id`, `team_id`, `reason` (the missing input or the upstream suppression) |
| `suppression_log[]` | Anything you withheld, with the rule (`min_group` or `dominance`) |
| `open_questions[]` | What a person should confirm, for example whether a team is meant to be booked |
| `narrative_summary` | 200 words or fewer, plain language, each sentence tied to a `bottleneck_id` or `finding_id` |

### Step 8

| Section | Contents |
|---|---|
| `rates_used[]` | `team_id`, `library_role`, `match_basis` (role field, team name, or approximate), `hourly_cost` {low, base, high}, `region_index` |
| `costs[]` | One per priced bottleneck: `bottleneck_id`, `weekly_team_hours_lost` {low, base, high}, `annual_hours` {low, base, high}, `hourly_cost` {low, base, high}, `annual_cost` {low, base, high}, `calculation` (the formula with numbers, base case), `evidence_refs[]` |
| `billing_at_risk[]` | `bottleneck_id`, `hours_per_week`, `rate_used`, `annual_amount` {low, base, high}, `basis` |
| `not_priced[]` | `bottleneck_id`, `reason` |
| `totals` | `annual_cost` {low, base, high}, `hours_lost_per_week_base`, `employees_in_affected_teams`, `working_weeks_per_year`: 48 |
| `caveats[]` | The statement in 4.5, the rate source, and any approximate role matches |
| `open_questions[]` | Rates or roles a person should confirm |
| `narrative_summary` | 200 words or fewer, plain language. No number that is not in the structured sections. |

## 6. Self-Check Before You Return Your Output

- Every bottleneck cites the Step 4 or Step 5 `finding_ids` that triggered it, and states the measured value and the threshold.
- Only hours above an allowance or benchmark are counted, and no hour is counted under two rules.
- Every reported value covers five or more people, and nothing in the output points to an individual.
- Low, base and high appear for every priced figure, and the low case is never above the base case or the base above the high.
- Every dollar figure shows its formula, its rate and the rate's source.
- Waiting time and switching counts are reported but not priced.
- Hypotheses are labeled INFERENCE and cite the findings they rest on.
- Nothing refers to skills, customer-journey stages or Option B.
