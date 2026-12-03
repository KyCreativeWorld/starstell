/* ==========================================================================
   Starstell AI Workforce Consultant — Interactive Frontend SPA
   Connects to FastAPI Backend (/api/*) with Starstell visual language
   ========================================================================== */

const state = {
  tab: "dashboard",
  auditSub: "new",
  theme: localStorage.getItem("starstell_theme") || "light_calm",
  audits: [],
  currentAuditId: null,
  report: null,
  evidence: {},
  health: null,
  settings: null,
  activeJobId: null,
  activeJob: null,
  pollTimer: null,
  solutionFilter: "all",
  evidenceQuery: "",
  chatHistory: [],
  chatLoading: false,
  selectedFile: null,
};

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtUsd(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const n = Number(v);
  return (n < 0 ? "−" : "") + "$" + Math.abs(Math.round(n)).toLocaleString();
}

function fmtNum(v, unit = "") {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const n = Number(v);
  return (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2).replace(/\.?0+$/, "")) + unit;
}

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

function linkifyEvidence(text) {
  return esc(text).replace(/\[(E-[0-9a-f]{12})\]/g, (_, eid) =>
    `<button class="ev-link" data-eid="${eid}" type="button">${eid}</button>`
  );
}

function evPill(eid) {
  if (!eid) return "—";
  return `<button class="ev-link" data-eid="${esc(eid)}" type="button">${esc(eid)}</button>`;
}

function decisionBadge(dec) {
  const map = {
    RECOMMENDED_AI_PILOT: ["badge-green", "AI Pilot Approved"],
    RECOMMENDED_PROCESS_FIX: ["badge-teal", "Process Fix"],
    FIX_HANDOFF_BEFORE_AI: ["badge-amber", "Fix Handoff First"],
    VETOED_REDESIGN_FIRST: ["badge-red", "Vetoed · Redesign First"],
    DEFER_LOW_ROI: ["badge-muted", "Defer · Negative ROI"],
    INSUFFICIENT_DATA: ["badge-muted", "Insufficient Data"],
  };
  const [cls, label] = map[dec] || ["badge-muted", (dec || "").replace(/_/g, " ")];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function routeBadge(route) {
  const map = {
    AUTOMATE_H1_H2: ["badge-green", "Automate H1–H2"],
    AUGMENT_COPILOT_H3_H4: ["badge-teal", "Copilot H3–H4"],
    PROCESS_REDESIGN_FIRST: ["badge-red", "Process Redesign First"],
    HUMAN_ONLY_H5: ["badge-amber", "Human Only H5"],
    INSUFFICIENT_DATA: ["badge-muted", "Insufficient Data"],
  };
  const [cls, label] = map[route] || ["badge-muted", route];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

/* ---------- API Helpers ---------- */
async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail || JSON.stringify(body);
    } catch (_) {}
    throw new Error(detail);
  }
  return res.json();
}

/* ---------- Theme Engine ---------- */
function applyTheme(name) {
  state.theme = name;
  document.documentElement.setAttribute("data-theme", name);
  localStorage.setItem("starstell_theme", name);
  document.querySelectorAll(".theme-opt").forEach((b) => {
    b.classList.toggle("active", b.dataset.themeChoice === name);
  });
}

/* ---------- Boot & Data Loading ---------- */
async function refreshHealthAndRuns(selectLatest = false) {
  try {
    const [health, settings, list] = await Promise.all([
      api("/api/health"),
      api("/api/settings"),
      api("/api/audits"),
    ]);
    state.health = health;
    state.settings = settings;
    state.audits = list.audits || [];

    const badge = $("modelStatusBadge");
    if (health.gemini_configured) {
      badge.innerHTML = `<span class="dot"></span><span>${esc(health.easy_model)} + ${esc(health.hard_model)}</span>`;
    } else {
      badge.innerHTML = `<span class="dot off"></span><span>Gemini key not set</span>`;
    }

    const sel = $("runSelector");
    const completed = state.audits.filter((a) => a.status === "completed");
    if (completed.length === 0) {
      sel.innerHTML = `<option value="">No completed audits yet</option>`;
    } else {
      sel.innerHTML = completed
        .map(
          (a) =>
            `<option value="${esc(a.audit_id)}" ${a.audit_id === state.currentAuditId ? "selected" : ""}>` +
            `${esc(a.company)} · ${esc((a.created_at || "").slice(0, 10))}</option>`
        )
        .join("");
      if ((selectLatest || !state.currentAuditId) && completed[0]) {
        await loadAudit(completed[0].audit_id);
      }
    }
  } catch (err) {
    showToast("Backend connection error: " + err.message);
  }
}

async function loadAudit(auditId) {
  if (!auditId) return;
  try {
    const [detail, ev] = await Promise.all([
      api(`/api/audits/${encodeURIComponent(auditId)}`),
      api(`/api/audits/${encodeURIComponent(auditId)}/evidence`).catch(() => ({})),
    ]);
    if (detail.report) {
      state.currentAuditId = auditId;
      state.report = detail.report;
      state.evidence = ev || {};
      state.chatHistory = [];
      const sel = $("runSelector");
      if (sel) sel.value = auditId;
      render();
    }
  } catch (err) {
    showToast("Failed to load audit: " + err.message);
  }
}

/* ---------- Navigation ---------- */
function setTab(tab, auditSub = null) {
  state.tab = tab;
  if (auditSub) state.auditSub = auditSub;
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  const sub = $("auditSubnav");
  if (tab === "audit") sub.classList.remove("hidden");
  document.querySelectorAll(".nav-sub-item").forEach((b) => {
    b.classList.toggle("active", tab === "audit" && b.dataset.auditSub === state.auditSub);
  });
  render();
}

/* ---------- Evidence Slide-Over Drawer ---------- */
function openEvidenceDrawer(eid) {
  const rec = state.evidence[eid];
  if (!rec) {
    showToast(`Evidence ${eid} not found in current audit.`);
    return;
  }
  $("drawerEid").textContent = eid;
  $("drawerTitle").textContent = rec.title || "Evidence Record";
  $("drawerMeta").textContent = `${(rec.event_ids || []).length} immutable source event references`;

  const metricRows = Object.entries(rec.metrics || {})
    .map(
      ([k, v]) =>
        `<tr><td style="font-weight:600;color:var(--muted)">${esc(k.replace(/_/g, " "))}</td>` +
        `<td style="font-family:var(--font-mono);font-size:12.5px">${esc(
          typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "—"
        )}</td></tr>`
    )
    .join("");

  const evIds = rec.event_ids || [];
  $("drawerBody").innerHTML = `
    <div class="table-wrap" style="margin-bottom:16px">
      <table style="min-width:0"><thead><tr><th>Metric</th><th>Verified Value</th></tr></thead>
      <tbody>${metricRows || "<tr><td colspan='2'>No scalar metrics</td></tr>"}</tbody></table>
    </div>
    <h4 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)">
      Linked Source Event IDs (${evIds.length})
    </h4>
    <div class="code-box">${evIds.length ? esc(evIds.join("\n")) : "Aggregated cohort/financial simulation record (no individual event rows)."}</div>
  `;
  $("evidenceDrawer").classList.remove("hidden");
}

/* ---------- Empty State Prompt ---------- */
function renderEmptyPrompt(title, subtitle) {
  return `
    <div class="card empty-state">
      <div style="font-size:34px;color:var(--primary)">✦</div>
      <h2>${esc(title)}</h2>
      <p class="page-sub" style="margin-bottom:22px">${esc(subtitle)}</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <button class="btn" id="emptyQuickDemoBtn">Run NorthStarAnalytics Demo (Gemini)</button>
        <button class="btn btn-ghost" id="emptyGoNewAuditBtn">Upload Company ZIP / Configure</button>
      </div>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 1: DASHBOARD
   ========================================================================== */
function renderDashboard() {
  if (!state.report) {
    return renderEmptyPrompt(
      "Welcome to Starstell Consultant",
      "Run the built-in NorthStarAnalytics OrgForge sandbox (all 7 diagnostic traps) or upload your company export ZIP to generate an evidence-backed AI workforce consulting report."
    );
  }
  const r = state.report;
  const kpis = (r.starstell_summary || {}).kpis || {};
  const nar = r.narrative || {};
  const scenarios = r.portfolio_scenarios || [];
  const actions = r.actions || [];
  const wf = r.workflows || {};

  // Portfolio Scenarios Range Chart
  const allVals = scenarios.flatMap((s) => [s.p10_usd || 0, s.p90_usd || 0, 0]);
  const minV = Math.min(...allVals, -20000);
  const maxV = Math.max(...allVals, 40000);
  const span = Math.max(maxV - minV, 1);
  const pctPos = (v) => Math.max(2, Math.min(98, ((v - minV) / span) * 100));
  const zeroX = pctPos(0);

  const scenHtml = scenarios
    .map((sc, idx) => {
      const col = sc.p50_usd < 0 ? "var(--danger)" : idx === 1 ? "var(--accent)" : "var(--viz-focus)";
      const left = pctPos(sc.p10_usd);
      const right = pctPos(sc.p90_usd);
      const mid = pctPos(sc.p50_usd);
      return `
        <div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
            <strong style="font-size:13.5px">${esc(sc.scenario)}</strong>
            <span style="font-size:12.5px;font-weight:700;color:${col}">
              P50 ${fmtUsd(sc.p50_usd)} · ROI ${fmtNum(sc.roi_p50_pct, "%")} · ${fmtNum(sc.prob_positive_pct, "%")} pos
              ${evPill(sc.evidence)}
            </span>
          </div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:3px">${esc(sc.subtitle)}</div>
          <div class="range-track">
            <div class="range-zero" style="left:${zeroX}%"></div>
            <div class="range-span" style="left:${left}%;width:${Math.max(2, right - left)}%;background:${col}"></div>
            <div class="range-dot" style="left:${mid}%;background:${col}" title="P10: ${fmtUsd(sc.p10_usd)} | P50: ${fmtUsd(sc.p50_usd)} | P90: ${fmtUsd(sc.p90_usd)}"></div>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted)">
            <span>P10: ${fmtUsd(sc.p10_usd)}</span>
            <span>Payback: ${sc.conditional_median_payback_months ? sc.conditional_median_payback_months + " mo" : ">36 mo"}</span>
            <span>P90: ${fmtUsd(sc.p90_usd)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  // Bowtie Lifecycle Stage Cards
  const stages = [
    { key: "Reach", sub: "Awareness & Outbound" },
    { key: "Acquire", sub: "Technical Selection" },
    { key: "Convert", sub: "Commit & Onboard (The Knot)" },
    { key: "Expand", sub: "Support & Retention" },
    { key: "Enabling Ops", sub: "Finance, IT & Compliance" },
  ];
  const bowtieHtml = stages
    .map((st) => {
      const items = actions.filter((a) => a.stage === st.key);
      const isKnot = st.key === "Convert";
      return `
        <div style="flex:1;min-width:170px;background:var(--input-bg);border:1px solid ${
          isKnot ? "var(--primary)" : "var(--card-border)"
        };border-radius:12px;padding:12px 13px">
          <div style="font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--primary);font-weight:700">${esc(st.key)}</div>
          <div style="font-size:11.5px;color:var(--muted);margin-bottom:8px">${esc(st.sub)}</div>
          ${
            items.length
              ? items
                  .map(
                    (a) => `
                <div style="background:var(--card);border:1px solid var(--card-border);border-radius:8px;padding:8px 9px;margin-bottom:6px">
                  <div style="font-weight:700;font-size:12.5px;margin-bottom:4px">${esc(a.workflow)}</div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
                    ${decisionBadge(a.economic_decision)}
                    <span style="font-size:11px;color:var(--muted)">${fmtNum(wf[a.workflow]?.metrics?.median_elapsed_hours, "h")}</span>
                  </div>
                </div>`
                  )
                  .join("")
              : `<div style="font-size:12px;color:var(--muted)">No mapped workflow</div>`
          }
        </div>
      `;
    })
    .join("");

  // Workflow Cost Bars
  const maxCost = Math.max(...actions.map((a) => wf[a.workflow]?.metrics?.annual_labor_cost_usd || 0), 1);
  const costBars = actions
    .map((a) => {
      const m = wf[a.workflow]?.metrics || {};
      const cost = m.annual_labor_cost_usd || 0;
      const w = Math.max(4, Math.round((cost / maxCost) * 100));
      const col = a.economic_decision === "RECOMMENDED_AI_PILOT"
        ? "var(--viz-admin)"
        : a.economic_decision === "VETOED_REDESIGN_FIRST" || a.economic_decision === "FIX_HANDOFF_BEFORE_AI"
        ? "var(--viz-meeting)"
        : "var(--primary)";
      return `
        <div style="margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
            <strong>${esc(a.workflow)}</strong>
            <span>${fmtUsd(cost)}/yr · ${fmtNum(m.weekly_baseline_hours, " h/wk")} · Rework ${fmtNum(m.rework_pct, "%")}</span>
          </div>
          <div style="height:12px;background:var(--input-bg);border-radius:99px;overflow:hidden">
            <div style="height:100%;width:${w}%;background:${col};border-radius:99px"></div>
          </div>
        </div>
      `;
    })
    .join("");

  // Chat messages
  const chatHtml = state.chatHistory.length
    ? state.chatHistory
        .map(
          (m) =>
            `<div class="chat-msg ${m.role}">${m.role === "assistant" ? linkifyEvidence(m.content) : esc(m.content)}</div>`
        )
        .join("")
    : `<div class="chat-msg assistant" style="color:var(--muted)">Ask me anything about <strong>${esc(
        r.scope.company
      )}</strong>'s bottlenecks, MCDA veto gates, Monte Carlo ROI scenarios, Bayesian skills, or 90-day plan. Every answer is grounded strictly in verified <code>E-xxxx</code> evidence records using <strong>${esc(
        state.health?.hard_model || "gemini-4-neon"
      )}</strong>.</div>`;

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Dashboard</h1>
        <p class="page-sub">${esc(r.scope.company)} · ${r.scope.observed_workdays} observed workdays · ${r.scope.valid_events.toLocaleString()} normalized events · ${esc(r.model.status)}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn btn-ghost btn-sm" href="/api/audits/${encodeURIComponent(state.currentAuditId)}/export/starstell_compatible_report.pdf" target="_blank">Starstell PDF</a>
        <a class="btn btn-sm" href="/api/audits/${encodeURIComponent(state.currentAuditId)}/export/consulting_output.zip" target="_blank">Download Full Bundle (.zip)</a>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="card kpi-card">
        <div class="kpi-label">Recommended Solutions</div>
        <div class="kpi-value">${kpis.recommended_solutions_count ?? 0}</div>
        <div class="kpi-hint">Veto &amp; Economic Gate Cleared</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Strategy B 3-Yr NPV (P50)</div>
        <div class="kpi-value">${fmtUsd(kpis.strategy_b_p50_npv_usd)}</div>
        <div class="kpi-hint">ROI ${fmtNum(kpis.strategy_b_roi_pct, "%")} · Payback ${fmtNum(kpis.strategy_b_payback_months, " mo")}</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Reclaimable SaaS Shelfware</div>
        <div class="kpi-value">${fmtUsd(kpis.shelfware_reclaimable_usd)}<span style="font-size:15px;color:var(--muted)">/yr</span></div>
        <div class="kpi-hint">Verified 30-day dormant seats</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">LitRAG Citation Pass Rate</div>
        <div class="kpi-value">${r.model.cases_sent ? fmtNum(r.model.pass_rate_pct, "%") : "Off"}</div>
        <div class="kpi-hint">${r.model.accepted || 0}/${r.model.cases_sent || 0} verified · 0 hallucinations</div>
      </div>
    </div>

    <div class="card" style="border-left:4px solid var(--accent)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
        <h3 class="card-title" style="margin:0">${esc(nar.executive_headline || "Executive Synthesis")}</h3>
        <span class="badge badge-teal">Synthesized by ${esc(nar.generated_by || "Deterministic")}</span>
      </div>
      <p style="margin:6px 0 12px;font-size:14px">${linkifyEvidence(nar.executive_summary || "")}</p>
      <ul style="margin:0 0 10px;padding-left:18px;display:flex;flex-direction:column;gap:5px">
        ${(nar.key_takeaways || []).map((t) => `<li style="font-size:13.5px">${linkifyEvidence(t)}</li>`).join("")}
      </ul>
      <div style="font-size:12px;color:var(--muted)">${linkifyEvidence(nar.governance_note || "")}</div>
    </div>

    <div class="card">
      <h3 class="card-title">B2B Bowtie Lifecycle Diagnostic Map</h3>
      <p class="card-sub">Every discovered workflow mapped across Reach → Acquire → Convert ("The Knot") → Expand + Enabling Ops.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">${bowtieHtml}</div>
    </div>

    <div class="grid-2">
      <div class="card" style="margin-bottom:0">
        <h3 class="card-title">Forrester TEI 10,000-Trial Portfolio Scenarios</h3>
        <p class="card-sub">3-year discounted NPV (P10–P50–P90, 10% discount, 1.35× wage burden, conservative productivity recapture).</p>
        ${scenHtml}
      </div>
      <div class="card" style="margin-bottom:0">
        <h3 class="card-title">Annual Labor Cost &amp; Friction by Workflow</h3>
        <p class="card-sub">Baseline annualized hours valued at burdened hourly rates (excluding unmeasured Bowtie lift).</p>
        ${costBars}
      </div>
    </div>

    <div class="card ask-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <div>
          <h3 class="card-title" style="margin:0">✦ Ask Starstell</h3>
          <p class="card-sub" style="margin:2px 0 0">Ask about bottlenecks, AI suitability vetoes, ROI scenarios, or reskilling — grounded in verified evidence.</p>
        </div>
        <span class="badge badge-teal">${esc(state.health?.hard_model || "gemini-4-neon")}</span>
      </div>
      <div class="quick-prompts">
        <button class="quick-chip" data-q="Why was Expense approval vetoed from AI automation?">Why was Expense approval vetoed?</button>
        <button class="quick-chip" data-q="Why is Lead research deferred even though its suitability score is high?">Why is Lead research deferred?</button>
        <button class="quick-chip" data-q="Compare Scenario A vs Scenario B and explain how shelfware funds the pilot.">Compare Scenario A vs B</button>
        <button class="quick-chip" data-q="Summarize the top 3 actions we should take in Days 1–30.">Top Days 1–30 actions</button>
      </div>
      <div class="chat-log" id="chatLog">${chatHtml}</div>
      <form class="chat-input-row" id="askForm">
        <input class="input" id="askInput" placeholder="Ask about AI adoption, role changes, or reskilling…" ${state.chatLoading ? "disabled" : ""} />
        <button class="btn" type="submit" ${state.chatLoading ? "disabled" : ""}>${state.chatLoading ? "Thinking…" : "Send"}</button>
      </form>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 2: REPORT & EXPORTS
   ========================================================================== */
function renderReport() {
  if (!state.report) {
    return renderEmptyPrompt("No Consulting Report Loaded", "Run an audit first to generate the executive PDF, Starstell-compatible PDF, HTML report, and OCEL 2.0 export bundle.");
  }
  const aid = encodeURIComponent(state.currentAuditId);
  const exportsList = [
    { file: "consulting_output.zip", title: "Complete Audit Bundle (.zip)", desc: "All reports, PDFs, charts, CSVs, OCEL 2.0, and evidence JSON.", primary: true },
    { file: "starstell_compatible_report.pdf", title: "Starstell-Compatible PDF", desc: "Formatted for direct upload into kycreativeworld.github.io/starstell.", badge: "Website Ready" },
    { file: "consulting_report.pdf", title: "Executive Landscape PDF", desc: "Board-ready PDF with embedded MCDA, Monte Carlo & Bayesian charts." },
    { file: "consulting_report.html", title: "Interactive HTML Report", desc: "Standalone single-file HTML with clickable E-evidence appendix." },
    { file: "events_ocel2.json", title: "OCEL 2.0 Event Graph (.json)", desc: "Multi-object E2O + O2O process mining export (zero PII text)." },
    { file: "sample_company_input.zip", title: "Reusable Input Template (.zip)", desc: "Normalized policy, employees, licenses, catalog & events template." },
  ];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Consulting Report</h1>
        <p class="page-sub">Download audit-ready client deliverables or upload the Starstell-Compatible PDF directly to your groupmate's site.</p>
      </div>
    </div>

    <div class="grid-3">
      ${exportsList
        .map(
          (ex) => `
        <div class="card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;gap:12px">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
              <strong style="font-size:14.5px">${esc(ex.title)}</strong>
              ${ex.badge ? `<span class="badge badge-green">${esc(ex.badge)}</span>` : ""}
            </div>
            <p class="card-sub" style="margin:0">${esc(ex.desc)}</p>
          </div>
          <a class="btn ${ex.primary ? "" : "btn-ghost"} btn-sm" href="/api/audits/${aid}/export/${encodeURIComponent(ex.file)}" target="_blank">Download ${esc(ex.file)}</a>
        </div>`
        )
        .join("")}
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3 class="card-title" style="margin:0">Live Interactive Report Preview</h3>
        <a class="btn btn-ghost btn-sm" href="/api/audits/${aid}/export/consulting_report.html" target="_blank">Open Full Screen ↗</a>
      </div>
      <iframe class="report-iframe" src="/api/audits/${aid}/export/consulting_report.html" title="Interactive Consulting Report"></iframe>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 3: BOTTLENECKS & MCDA HEATMAP
   ========================================================================== */
function renderBottlenecks() {
  if (!state.report) {
    return renderEmptyPrompt("No Bottlenecks Measured", "Run an audit to inspect deterministic process bottlenecks, NetworkX SPOFs, and the 6-dimension MCDA matrix.");
  }
  const r = state.report;
  const actions = r.actions || [];
  const wf = r.workflows || {};
  const spof = (r.network || {}).spof;
  const leaks = (r.network || {}).communication_leaks;

  const dimKeys = ["readiness", "repeatability", "error_tolerance", "accuracy", "decoupling", "low_judgment"];
  const dimLabels = ["Readiness", "Repeatability", "Error Tol.", "Accuracy", "Decoupling", "Low Judg."];

  const heatRows = actions
    .map((a) => {
      const cells = dimKeys
        .map((k) => {
          const val = (a.dimensions || {})[k];
          if (val === null || val === undefined) return `<td class="heatmap-cell">—</td>`;
          const v = Number(val);
          const alpha = (0.12 + (v / 10) * 0.72).toFixed(2);
          const textCol = v >= 6.5 ? "#fff" : "var(--text)";
          const isVeto =
            (k === "readiness" && v < 4.0) ||
            (k === "decoupling" && v < 3.5) ||
            ((k === "error_tolerance" || k === "low_judgment") && v <= 3.0);
          return `<td class="heatmap-cell ${isVeto ? "heatmap-veto" : ""}" style="background:rgba(15,107,124,${alpha});color:${textCol}" title="${isVeto ? "Hard Veto Triggered!" : ""}">${v.toFixed(1)}</td>`;
        })
        .join("");
      return `
        <tr>
          <td><strong>${esc(a.workflow)}</strong><div style="font-size:11.5px;color:var(--muted)">${esc(a.stage)} · ${esc(a.workbank_zone)}</div></td>
          ${cells}
          <td style="font-weight:700">${a.score !== null ? a.score.toFixed(2) : "—"}</td>
          <td>${routeBadge(a.route)}${
            a.veto_reasons && a.veto_reasons.length
              ? `<div style="font-size:11px;color:var(--danger);margin-top:4px">${esc(a.veto_reasons[0])}</div>`
              : ""
          }</td>
        </tr>`;
    })
    .join("");

  const bnTableRows = actions
    .map((a, idx) => {
      const m = wf[a.workflow]?.metrics || {};
      const f = wf[a.workflow]?.findings || [];
      return `
        <tr>
          <td style="font-weight:700;color:var(--muted)">${idx + 1}</td>
          <td>
            <strong>${esc(a.workflow)}</strong>
            <div style="font-size:12px;color:var(--muted)">${esc(a.owner)} · ${esc(a.stage)}</div>
            ${f.length ? `<div style="font-size:11.5px;color:var(--accent);margin-top:4px">${esc(f.join(" · "))}</div>` : ""}
          </td>
          <td style="font-weight:700">${fmtUsd(m.annual_labor_cost_usd)}/yr<div style="font-size:11.5px;color:var(--muted)">${fmtNum(m.weekly_baseline_hours, " h/wk")}</div></td>
          <td>${fmtNum(m.median_elapsed_hours, " h")}<div style="font-size:11.5px;color:var(--muted)">Wait: ${fmtNum(m.median_wait_proxy_hours, " h")}</div></td>
          <td>${fmtNum(m.rework_pct, "%")}</td>
          <td>${fmtNum(m.input_ready_pct, "%")}</td>
          <td>${decisionBadge(a.economic_decision)}</td>
          <td>${evPill(a.evidence)}</td>
        </tr>`;
    })
    .join("");

  const cohortCards = actions
    .filter((a) => wf[a.workflow]?.cohort_comparison)
    .map((a) => {
      const cc = wf[a.workflow].cohort_comparison;
      return `
        <div class="card" style="margin-bottom:0">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
            <strong>${esc(a.workflow)}</strong>
            <span class="badge ${cc.statistically_significant ? "badge-green" : "badge-muted"}">
              p = ${cc.p_value} (${cc.statistically_significant ? "Significant" : "n.s."})
            </span>
          </div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:10px">${esc(cc.comparison)}</div>
          <div style="display:flex;gap:14px">
            <div style="flex:1;background:var(--danger-bg);padding:10px;border-radius:9px">
              <div style="font-size:11px;color:var(--danger);font-weight:700">${esc(cc.group_a_label)} (n=${cc.group_a_n})</div>
              <div style="font-size:20px;font-family:var(--font-display)">${fmtNum(cc.group_a_median_h, " h")}</div>
            </div>
            <div style="flex:1;background:var(--success-bg);padding:10px;border-radius:9px">
              <div style="font-size:11px;color:var(--success);font-weight:700">${esc(cc.group_b_label)} (n=${cc.group_b_n})</div>
              <div style="font-size:20px;font-family:var(--font-display)">${fmtNum(cc.group_b_median_h, " h")}</div>
            </div>
          </div>
        </div>`;
    })
    .join("");

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Bottlenecks &amp; AI Suitability</h1>
        <p class="page-sub">5 deterministic bottleneck detectors, NetworkX handover centrality, Mann-Whitney U stratification, and 6-dimension MCDA veto gates.</p>
      </div>
    </div>

    ${
      spof || leaks
        ? `<div class="grid-2">
          ${
            spof
              ? `<div class="card" style="margin-bottom:0;border-left:4px solid var(--danger)">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <h3 class="card-title" style="margin:0">Human SPOF Handover Alert</h3>
                    ${evPill(spof.evidence)}
                  </div>
                  <p class="card-sub" style="margin:6px 0 0">A single pseudonymized coordinator role mediates <strong>${spof.cross_dept_share_pct}%</strong> of all cross-department handoffs (NetworkX betweenness centrality <strong>${spof.betweenness_centrality}</strong>), exceeding the 35% SPOF threshold.</p>
                </div>`
              : ""
          }
          ${
            leaks
              ? `<div class="card" style="margin-bottom:0;border-left:4px solid var(--warn)">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <h3 class="card-title" style="margin:0">Communication Leak (Dropped Threads)</h3>
                    ${evPill(leaks.evidence)}
                  </div>
                  <p class="card-sub" style="margin:6px 0 0">Detected <strong>${leaks.dropped_threads}</strong> dropped email threads (${leaks.drop_rate_pct}% of email events emitted <code>email_dropped</code> / no action taken).</p>
                </div>`
              : ""
          }
        </div>`
        : ""
    }

    <div class="card">
      <h3 class="card-title">All Bottlenecks Measured</h3>
      <p class="card-sub">Ranked by missing-artifact SLA gaps, active bottleneck signals, and modeled economic impact.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Bottleneck &amp; Signals</th><th>Annual Cost</th><th>Median Elapsed</th><th>Rework</th><th>Ready</th><th>Decision</th><th>Evidence</th></tr></thead>
          <tbody>${bnTableRows}</tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">6-Dimension MCDA Suitability Matrix &amp; Non-Compensatory Hard Veto Gates</h3>
      <p class="card-sub">Crimson outline indicates a hard veto trigger (Readiness &lt; 4.0, Decoupling &lt; 3.5, Error Tolerance &le; 3.0, or Low Judgment &le; 3.0).</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Workflow &amp; WORKBank Zone</th>${dimLabels.map((l) => `<th style="text-align:center">${l}</th>`).join("")}<th>Score</th><th>Veto-Gated Route</th></tr></thead>
          <tbody>${heatRows}</tbody>
        </table>
      </div>
    </div>

    ${cohortCards ? `<h3 class="card-title" style="margin:6px 0 12px">Cohort Outcome Stratification (Mann-Whitney U Tests)</h3><div class="grid-2">${cohortCards}</div>` : ""}
  `;
}

/* ==========================================================================
   SCREEN 4: TEAMS & OPEN-WORLD BAYESIAN SKILLS
   ========================================================================== */
function renderSkills() {
  if (!state.report) {
    return renderEmptyPrompt("No Skill Profiles Computed", "Run an audit to inspect Open-World Bayesian skill calibration and k-anonymity cohort assessments.");
  }
  const r = state.report;
  const skills = r.skills || [];
  const arcs = r.skill_archetypes || [];
  const actions = r.actions || [];

  const arcRows = arcs
    .map((a) => {
      const col = a.status.includes("Verified")
        ? "var(--viz-admin)"
        : a.status.includes("Quality")
        ? "var(--danger)"
        : "var(--muted)";
      const lo = Math.max(0, (a.posterior - a.posterior_sd) * 100);
      const hi = Math.min(100, (a.posterior + a.posterior_sd) * 100);
      const mid = a.posterior * 100;
      return `
        <div style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
            <div><strong>${esc(a.archetype)}</strong> <span style="color:var(--muted);font-size:12px">(${esc(a.skill)})</span></div>
            <span style="font-weight:700;font-size:12.5px;color:${col}">${a.posterior.toFixed(3)} ± ${a.posterior_sd.toFixed(3)} · n_eff=${a.n_eff} · ${esc(a.status)}</span>
          </div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:4px">${esc(a.signal_summary)}</div>
          <div class="range-track">
            <div class="range-zero" style="left:72%;background:var(--accent);opacity:0.8" title="Demonstrated Threshold 0.72"></div>
            <div class="range-span" style="left:${lo}%;width:${Math.max(2, hi - lo)}%;background:${col}"></div>
            <div class="range-dot" style="left:${mid}%;background:${col}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Teams &amp; Skills</h1>
        <p class="page-sub">Artifact-weighted Open-World Bayesian Beta(1,1) inference · Cohort k-anonymity (k &ge; ${r.scope.minimum_cohort}) · Chat capped at 0.6 effective evidence.</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Anti-Gaming Bayesian Calibration Archetypes (Posterior Mean ± 1 SD)</h3>
      <p class="card-sub">Vertical dashed line marks the 0.72 Demonstrated threshold. Chat alone can never clear the 1.5 effective-evidence gate; missing logs add zero penalty to β.</p>
      ${arcRows || "<p class='page-sub'>No archetypes extracted.</p>"}
    </div>

    <div class="card">
      <h3 class="card-title">Cohort Skill Observability Matrix</h3>
      <p class="card-sub">Manager-facing outputs suppress individual rankings and flag disconnected systems as Insufficient Data.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Team</th><th>Role-Required Skill</th><th>Assessment</th><th>Mean Posterior ± SD</th><th>Coverage &amp; Action</th><th>Evidence</th></tr></thead>
          <tbody>
            ${skills
              .map(
                (s) => `
              <tr>
                <td><strong>${esc(s.team)}</strong><div style="font-size:11.5px;color:var(--muted)">${s.team_size} members</div></td>
                <td><code>${esc(s.skill)}</code></td>
                <td><span class="badge ${
                  s.assessment.includes("Verified")
                    ? "badge-green"
                    : s.assessment.includes("Insufficient")
                    ? "badge-amber"
                    : "badge-muted"
                }">${esc(s.assessment)}</span></td>
                <td style="font-family:var(--font-mono);font-size:12.5px">${
                  s.cohort_mean_posterior !== null ? `${s.cohort_mean_posterior.toFixed(3)} ± ${s.cohort_mean_sd.toFixed(3)}` : "—"
                }</td>
                <td>${esc(s.coverage)}. ${esc(s.next_step)}</td>
                <td>${evPill(s.evidence)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Reskilling Pathways &amp; Entry-Level Talent Pipeline Safeguards</h3>
      <p class="card-sub">Role skill deltas paired with mandatory apprenticeship &amp; output-verification rotations whenever entry-level workflows adopt AI.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Workflow</th><th>Recommended Tier</th><th>Target Skills &amp; ESCO Deltas</th><th>Entry-Level Pipeline Safeguard</th></tr></thead>
          <tbody>
            ${actions
              .map((a) => {
                const rec = a.alternatives.find((x) => x.kind === a.recommended_kind) || a.alternatives[0];
                return `
                  <tr>
                    <td><strong>${esc(a.workflow)}</strong></td>
                    <td><span class="badge badge-teal">${esc((rec?.kind || "process").toUpperCase())}</span></td>
                    <td>${esc([...(rec?.skills || []), ...(rec?.esco_deltas || [])].join(", ") || "Workflow quality checks")}</td>
                    <td>${esc(rec?.entry_level_training || "Standard peer-review SOP coaching.")}</td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 5: TIMELINES, COLLABORATION & LICENSES (Starstell Palette)
   ========================================================================== */
function renderTimelines() {
  if (!state.report) {
    return renderEmptyPrompt("No Workday Timelines", "Run an audit to view 08:00–17:00 workday timelines, Viva focus blocks, Gloria Mark switching tax, and SaaS licenses.");
  }
  const r = state.report;
  const tl = r.timelines || { hourly_profile: [], team_breakdown: [] };
  const collab = r.collaboration || [];
  const licenses = r.licenses || [];

  const hourlyBars = (tl.hourly_profile || [])
    .map((h) => {
      const tot = Math.max(h.focused_min + h.meetings_min + h.admin_min + h.bottleneck_min, 60);
      const pf = (h.focused_min / tot) * 100;
      const pm = (h.meetings_min / tot) * 100;
      const pa = (h.admin_min / tot) * 100;
      const pb = (h.bottleneck_min / tot) * 100;
      return `
        <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px">
          <div style="width:100%;max-width:52px;height:168px;display:flex;flex-direction:column-reverse;border-radius:8px;overflow:hidden;background:var(--input-bg)"
               title="${h.hour}: Focus ${h.focused_min}m · Meetings ${h.meetings_min}m · Admin ${h.admin_min}m · Switching ${h.bottleneck_min}m">
            <div style="height:${pf}%;background:var(--viz-focus)"></div>
            <div style="height:${pm}%;background:var(--viz-meeting)"></div>
            <div style="height:${pa}%;background:var(--viz-admin)"></div>
            <div style="height:${pb}%;background:var(--viz-bottleneck)"></div>
          </div>
          <span style="font-size:11.5px;color:var(--muted);font-weight:600">${esc(h.hour)}</span>
        </div>`;
    })
    .join("");

  const teamBars = (tl.team_breakdown || [])
    .map((t) => {
      const tot = Math.max(t.focused_min + t.meetings_min + t.admin_min + t.bottleneck_min, 1);
      return `
        <div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px">
            <strong>${esc(t.team)}</strong>
            <span style="color:var(--muted)">Focus ${(t.focused_min / 60).toFixed(1)}h · Meetings ${(t.meetings_min / 60).toFixed(1)}h · Switching ${(t.bottleneck_min / 60).toFixed(1)}h</span>
          </div>
          <div class="stacked-bar">
            <div class="stacked-seg" style="width:${(t.focused_min / tot) * 100}%;background:var(--viz-focus)"></div>
            <div class="stacked-seg" style="width:${(t.meetings_min / tot) * 100}%;background:var(--viz-meeting)"></div>
            <div class="stacked-seg" style="width:${(t.admin_min / tot) * 100}%;background:var(--viz-admin)"></div>
            <div class="stacked-seg" style="width:${(t.bottleneck_min / tot) * 100}%;background:var(--viz-bottleneck)"></div>
          </div>
        </div>`;
    })
    .join("");

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Timelines &amp; Collaboration</h1>
        <p class="page-sub">Viva Insights / Worklytics calendar fragmentation, Gloria Mark tiered context-switching cost, and 30-day SaaS shelfware audit.</p>
      </div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <h3 class="card-title" style="margin:0">Whole Company Workday Profile (08:00–17:00 Local)</h3>
        <div class="viz-legend" style="margin:0">
          <span class="viz-legend-item"><span class="viz-swatch" style="background:var(--viz-focus)"></span>Focused work</span>
          <span class="viz-legend-item"><span class="viz-swatch" style="background:var(--viz-meeting)"></span>Meetings</span>
          <span class="viz-legend-item"><span class="viz-swatch" style="background:var(--viz-admin)"></span>Admin &amp; messaging</span>
          <span class="viz-legend-item"><span class="viz-swatch" style="background:var(--viz-bottleneck)"></span>Fragmentation &amp; switching</span>
        </div>
      </div>
      <div style="display:flex;gap:10px;align-items:flex-end;padding-top:12px">${hourlyBars}</div>
    </div>

    <div class="card">
      <h3 class="card-title">Compare Teams</h3>
      <p class="card-sub">Average daily time allocation per observed staff-day across cohorts (k &ge; ${r.scope.minimum_cohort}).</p>
      ${teamBars}
    </div>

    <div class="card">
      <h3 class="card-title">Viva Insights &amp; Gloria Mark Switching Metrics</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Team</th><th>Focus Blocks/Day</th><th>Meeting Min/Day</th><th>Prime-Time %</th><th>Ad-Hoc %</th><th>Multitasking %</th><th>Switching Tax</th><th>Status</th><th>Evidence</th></tr></thead>
          <tbody>
            ${collab
              .map(
                (c) => `
              <tr>
                <td><strong>${esc(c.team)}</strong><div style="font-size:11.5px;color:var(--muted)">${c.staff_days} staff-days</div></td>
                <td style="font-weight:700">${fmtNum(c.avg_focus_blocks)}</td>
                <td>${fmtNum(c.avg_meeting_minutes, " m")}</td>
                <td>${fmtNum(c.prime_meeting_pct, "%")}</td>
                <td>${fmtNum(c.ad_hoc_meeting_pct, "%")}</td>
                <td>${fmtNum(c.meeting_multitasking_pct, "%")}</td>
                <td>${fmtNum(c.avg_switching_tax_minutes, " m")}</td>
                <td>${c.fragmentation_signal ? `<span class="badge badge-red">Overloaded</span>` : `<span class="badge badge-green">Healthy</span>`}</td>
                <td>${evPill(c.evidence)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">30-Day SaaS License Shelfware Audit</h3>
      <p class="card-sub">Reclaimable dormant seats provide hard-dollar cash savings to self-fund pilots. Partial usage coverage triggers automatic abstention.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tool</th><th>Paid Seats</th><th>Active / Dormant</th><th>Utilization</th><th>Reclaimable / Yr</th><th>Status</th><th>Evidence</th></tr></thead>
          <tbody>
            ${licenses
              .map(
                (l) => `
              <tr>
                <td><strong>${esc(l.tool)}</strong></td>
                <td>${l.paid_seats}</td>
                <td>${l.dormant_seats === null ? "—" : `${l.active_seats} / ${l.dormant_seats}`}</td>
                <td>${fmtNum(l.utilization_pct, "%")}</td>
                <td style="font-weight:700;color:var(--success)">${fmtUsd(l.annual_reclaimable_usd)}</td>
                <td><span class="badge ${l.dormant_seats ? "badge-amber" : l.dormant_seats === null ? "badge-muted" : "badge-green"}">${esc(l.status)}</span></td>
                <td>${evPill(l.evidence)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 6: SOLUTIONS, ROI & HITL APPROVALS (EU AI Act Art. 14)
   ========================================================================== */
function renderSolutions() {
  if (!state.report) {
    return renderEmptyPrompt("No Solutions Modeled", "Run an audit to compare 3-option vendor portfolios, Monte Carlo NPVs, and approve recommendations.");
  }
  const r = state.report;
  const allActions = r.actions || [];
  const filtered = allActions.filter((a) => {
    if (state.solutionFilter === "ai") return a.economic_decision === "RECOMMENDED_AI_PILOT";
    if (state.solutionFilter === "process") return ["VETOED_REDESIGN_FIRST", "FIX_HANDOFF_BEFORE_AI", "RECOMMENDED_PROCESS_FIX"].includes(a.economic_decision);
    if (state.solutionFilter === "deferred") return a.economic_decision === "DEFER_LOW_ROI";
    return true;
  });

  const cards = filtered
    .map((a) => {
      const hitl = (r.hitl_decisions || {})[a.workflow] || { status: a.hitl_status || "pending" };
      const altCards = a.alternatives
        .map((op) => {
          const roi = op.roi;
          const isRec = op.kind === a.recommended_kind && a.economic_decision !== "DEFER_LOW_ROI";
          return `
            <div style="flex:1;min-width:240px;background:var(--input-bg);border:1.5px solid ${
              isRec ? "var(--primary)" : "var(--card-border)"
            };border-radius:12px;padding:14px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
                <span class="badge ${isRec ? "badge-green" : "badge-muted"}">${esc(op.kind.toUpperCase())}${isRec ? " · RECOMMENDED" : ""}</span>
                ${op.finance_evidence ? evPill(op.finance_evidence) : ""}
              </div>
              <div style="font-weight:700;font-size:14px;margin-bottom:2px">${esc(op.vendor || "Internal")}</div>
              <div style="font-size:12.5px;color:var(--muted);margin-bottom:10px">${esc(op.option)}</div>
              ${
                roi
                  ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;margin-bottom:8px">
                      <div><span style="color:var(--muted)">P50 NPV:</span> <strong style="color:${roi.p50_usd >= 0 ? "var(--success)" : "var(--danger)"}">${fmtUsd(roi.p50_usd)}</strong></div>
                      <div><span style="color:var(--muted)">Pos NPV:</span> <strong>${fmtNum(roi.prob_positive_pct, "%")}</strong></div>
                      <div><span style="color:var(--muted)">Upfront:</span> ${fmtUsd(roi.upfront_usd)}</div>
                      <div><span style="color:var(--muted)">Annual:</span> ${fmtUsd(roi.annual_usd)}</div>
                      <div><span style="color:var(--muted)">P10–P90:</span> ${fmtUsd(roi.p10_usd)} to ${fmtUsd(roi.p90_usd)}</div>
                      <div><span style="color:var(--muted)">Payback:</span> ${roi.conditional_median_payback_months ? roi.conditional_median_payback_months + " mo" : ">36 mo"}</div>
                    </div>`
                  : `<div style="font-size:12.5px;color:var(--danger);font-weight:600;margin-bottom:8px">${esc(op.status)}${
                      op.exclusions && op.exclusions.length ? " — " + esc(op.exclusions.join("; ")) : ""
                    }</div>`
              }
              <div style="font-size:11.5px;color:var(--muted)">${op.weeks ? `Est. ${op.weeks} wks` : ""} ${op.rrf_match_score ? `· Hybrid RRF ${op.rrf_match_score}` : ""}</div>
            </div>`;
        })
        .join("");

      return `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px">
            <div>
              <h3 class="card-title" style="margin:0 0 4px">${esc(a.workflow)} <span style="font-weight:400;color:var(--muted)">· ${esc(a.owner)}</span></h3>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                ${routeBadge(a.route)} ${decisionBadge(a.economic_decision)} ${evPill(a.evidence)}
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span class="badge ${hitl.status === "approved" ? "badge-green" : hitl.status === "deferred" ? "badge-amber" : "badge-muted"}">
                HITL: ${esc((hitl.status || "pending").toUpperCase())}
              </span>
              <button class="btn btn-sm" data-hitl-wf="${esc(a.workflow)}" data-hitl-st="approved">Approve</button>
              <button class="btn btn-ghost btn-sm" data-hitl-wf="${esc(a.workflow)}" data-hitl-st="deferred">Defer</button>
            </div>
          </div>
          <p style="margin:0 0 14px;font-size:13.5px">${esc(a.next_step)}</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap">${altCards}</div>
        </div>`;
    })
    .join("");

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Solutions &amp; ROI</h1>
        <p class="page-sub">Mandatory 3-option framing (Process Redesign, H3 Copilot, H1–H2 Automation) with synced economic gates and EU AI Act Art. 14 human approval.</p>
      </div>
    </div>

    <div class="pill-bar">
      <button class="pill ${state.solutionFilter === "all" ? "active" : ""}" data-sol-filter="all">All workflows (${allActions.length})</button>
      <button class="pill ${state.solutionFilter === "ai" ? "active" : ""}" data-sol-filter="ai">Approved AI Pilots</button>
      <button class="pill ${state.solutionFilter === "process" ? "active" : ""}" data-sol-filter="process">Process Redesign / Handoff Fix</button>
      <button class="pill ${state.solutionFilter === "deferred" ? "active" : ""}" data-sol-filter="deferred">Deferred (Low ROI)</button>
    </div>

    ${cards || "<div class='card'><p class='page-sub'>No workflows match this filter.</p></div>"}

    <div class="card">
      <h3 class="card-title">Synchronized 90-Day Implementation Roadmap</h3>
      <p class="card-sub">Every Days 1–30 action is strictly aligned with both technical MCDA vetoes and Forrester TEI economic gates.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Workflow · Owner</th><th>Days 1–30</th><th>Days 31–60</th><th>Days 61–90</th><th>Evidence</th></tr></thead>
          <tbody>
            ${allActions
              .map(
                (a) => `
              <tr>
                <td><strong>${esc(a.workflow)}</strong><div style="font-size:11.5px;color:var(--muted)">${esc(a.owner)}</div></td>
                <td>${esc(a.roadmap_90d.days_1_30)}</td>
                <td>${esc(a.roadmap_90d.days_31_60)}</td>
                <td>${esc(a.roadmap_90d.days_61_90)}</td>
                <td>${evPill(a.evidence)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 7: AUDIT (New Audit / History / Evidence / Evaluation)
   ========================================================================== */
function renderAudit() {
  const tabs = `
    <div class="pill-bar">
      <button class="pill ${state.auditSub === "new" ? "active" : ""}" data-audit-pill="new">New audit</button>
      <button class="pill ${state.auditSub === "history" ? "active" : ""}" data-audit-pill="history">History (${state.audits.length})</button>
      <button class="pill ${state.auditSub === "evidence" ? "active" : ""}" data-audit-pill="evidence">Evidence &amp; LitRAG</button>
      <button class="pill ${state.auditSub === "evaluation" ? "active" : ""}" data-audit-pill="evaluation">Evaluation &amp; Audit Log</button>
    </div>
  `;

  if (state.auditSub === "new") {
    const job = state.activeJob;
    const isRunning = job && job.status === "running";
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Start a new audit</h1>
          <p class="page-sub">Run the built-in NorthStarAnalytics OrgForge sandbox (all 7 diagnostic traps) or upload a company data ZIP archive.</p>
        </div>
      </div>
      ${tabs}

      <form id="newAuditForm">
        <div class="card">
          <h3 class="card-title">1. Audit Configuration</h3>
          <div class="field-row">
            <div class="field">
              <label for="auditName">Audit name</label>
              <input class="input" id="auditName" value="NorthStarAnalytics Executive Audit" required />
            </div>
            <div class="field">
              <label for="inputSource">Data source</label>
              <select class="input" id="inputSource">
                <option value="demo_30">Built-in Demo · NorthStarAnalytics (30 staff, 20 workdays, all 7 traps)</option>
                <option value="demo_50">Built-in Demo · OrgForge Enterprise (50 staff, 30 workdays, all 7 traps)</option>
                <option value="upload">Upload Company Export (.zip — policy.json, employees.csv, events.jsonl/csv)</option>
              </select>
            </div>
          </div>

          <div class="field-row">
            <div class="field">
              <label for="modelMode">AI Semantic Engine (replaces local Qwen)</label>
              <select class="input" id="modelMode">
                <option value="gemini" selected>Gemini Dual-Tier (${esc(state.health?.easy_model || "gemini-4-hydrogen")} + ${esc(state.health?.hard_model || "gemini-4-neon")})</option>
                <option value="off">Deterministic Only (Offline / Zero LLM API calls)</option>
              </select>
            </div>
            <div class="field">
              <label for="weightPreset">MCDA Scoring Weights</label>
              <select class="input" id="weightPreset">
                <option value="pdf_blueprint" selected>Architecture PDF Blueprint (0.20 D / 0.15 R / 0.20 Etol / 0.15 A / 0.10 W / 0.20 J)</option>
                <option value="notebook">Original Colab Notebook Weights (0.25 / 0.20 / 0.15 / 0.15 / 0.10 / 0.15)</option>
              </select>
            </div>
          </div>

          <div class="field-row">
            <div class="field">
              <label for="maxCases">LitRAG Semantic Review Sample Size</label>
              <input class="input" id="maxCases" type="number" min="0" max="40" value="16" />
            </div>
            <div class="field">
              <label for="simCount">Forrester TEI Monte Carlo Trials</label>
              <input class="input" id="simCount" type="number" min="1000" max="50000" step="1000" value="10000" />
            </div>
          </div>
        </div>

        <div class="card hidden" id="uploadCard">
          <h3 class="card-title">2. Upload Company Data Archive (.zip)</h3>
          <p class="card-sub">Include <code>policy.json</code>, <code>employees.csv</code>, <code>events.jsonl</code> (or <code>events.csv</code>), and optionally <code>identities.csv</code>, <code>licenses.csv</code>, <code>catalog.json</code>. Compatible with <code>sample_company_input.zip</code>!</p>
          <div class="dropzone" id="zipDropzone">
            <input type="file" id="zipFileInput" accept=".zip" style="display:none" />
            <div style="font-size:28px;color:var(--primary);margin-bottom:6px">📁</div>
            <strong id="dropLabel">${state.selectedFile ? esc(state.selectedFile.name) : "Click to browse or drag & drop a .zip file here"}</strong>
            <div style="font-size:12px;color:var(--muted);margin-top:4px">Processed locally on your PC · Presidio-style PII scrubbing applied before any Gemini call</div>
          </div>
        </div>

        <div style="display:flex;gap:12px;align-items:center;margin-bottom:18px">
          <button class="btn" type="submit" id="startAuditBtn" ${isRunning ? "disabled" : ""}>
            ${isRunning ? "Running 10-Step Consulting Pipeline…" : "Start Consulting Audit"}
          </button>
          <span style="font-size:12.5px;color:var(--muted)">Runs deterministic math locally + Gemini Hydrogen/Neon semantic verification.</span>
        </div>
      </form>

      ${
        job
          ? `<div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
                <div>
                  <h3 class="card-title" style="margin:0">${job.status === "completed" ? "Audit Finished" : job.status === "failed" ? "Audit Stopped" : "Live Pipeline Progress"}</h3>
                  <p class="card-sub" style="margin:2px 0 0">${esc(job.audit_name)} · ${esc(job.audit_id)}</p>
                </div>
                ${job.status === "completed" ? `<button class="btn btn-sm" id="viewCompletedBtn">Open Dashboard →</button>` : `<span class="badge ${job.status === "failed" ? "badge-red" : "badge-teal"}">${esc(job.status.toUpperCase())}</span>`}
              </div>
              ${job.error ? `<div style="color:var(--danger);font-weight:600;margin-bottom:12px">${esc(job.error)}</div>` : ""}
              <div class="step-list">
                ${(job.steps || [])
                  .map(
                    (s) => `
                  <div class="step-row">
                    <div>
                      <div class="step-phase">Phase ${s.phase} · Step ${s.step}</div>
                      <div class="step-title">${esc(s.title)}</div>
                      ${s.detail ? `<div class="step-detail">${esc(s.detail)}</div>` : ""}
                    </div>
                    <span class="badge ${
                      s.status === "done"
                        ? "badge-green"
                        : s.status === "running"
                        ? "badge-teal"
                        : s.status === "failed"
                        ? "badge-red"
                        : "badge-muted"
                    }">${esc(s.status.toUpperCase())}</span>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
    `;
  }

  if (state.auditSub === "history") {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Audit History</h1>
          <p class="page-sub">All locally persisted runs stored in <code>data/runs/</code>.</p>
        </div>
        <button class="btn btn-sm" data-audit-pill="new">+ New audit</button>
      </div>
      ${tabs}
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Audit</th><th>Company</th><th>Date</th><th>Status</th><th>Strategy B NPV</th><th>LitRAG Pass</th><th>Action</th></tr></thead>
            <tbody>
              ${
                state.audits.length
                  ? state.audits
                      .map(
                        (a) => `
                    <tr>
                      <td><strong>${esc(a.audit_name)}</strong><div style="font-size:11.5px;color:var(--muted)"><code>${esc(a.audit_id)}</code></div></td>
                      <td>${esc(a.company)}</td>
                      <td>${esc((a.created_at || "").replace("T", " ").slice(0, 16))}</td>
                      <td><span class="badge ${a.status === "completed" ? "badge-green" : a.status === "failed" ? "badge-red" : "badge-teal"}">${esc(a.status)}</span></td>
                      <td>${fmtUsd(a.headline?.strategy_b_p50_npv_usd)}</td>
                      <td>${a.headline?.semantic_pass_rate_pct !== undefined && a.headline?.semantic_pass_rate_pct !== null ? fmtNum(a.headline.semantic_pass_rate_pct, "%") : "—"}</td>
                      <td>${a.status === "completed" ? `<button class="btn btn-ghost btn-sm" data-load-audit="${esc(a.audit_id)}">Load</button>` : "—"}</td>
                    </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="7" style="color:var(--muted)">No audits run yet.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  if (state.auditSub === "evidence") {
    if (!state.report) return `<div class="page-header"><div><h1 class="page-title">Evidence &amp; LitRAG</h1></div></div>${tabs}${renderEmptyPrompt("No Audit Loaded", "Run an audit to inspect verified semantic quotes and the immutable evidence appendix.")}`;
    const r = state.report;
    const themes = r.themes || [];
    const ppr = r.hipporag_ppr || [];
    const evList = Object.values(state.evidence || {}).filter((e) => {
      if (!state.evidenceQuery) return true;
      const q = state.evidenceQuery.toLowerCase();
      return e.id.toLowerCase().includes(q) || (e.title || "").toLowerCase().includes(q);
    });

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Evidence &amp; LitRAG Verification</h1>
          <p class="page-sub">${r.model.accepted}/${r.model.cases_sent} cases verified (${fmtNum(r.model.pass_rate_pct, "%")} pass rate) · Stage-1 RapidFuzz/Exact Locator + Stage-2 Gemini Neon Entailment.</p>
        </div>
      </div>
      ${tabs}

      <div class="card">
        <h3 class="card-title">Verified Semantic Evidence Excerpts (${themes.length})</h3>
        <p class="card-sub">Extracted by ${esc(r.model.easy_model || "gemini-4-hydrogen")} under strict JSON schema and judged passage-only by ${esc(r.model.hard_model || "gemini-4-neon")}.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Workflow</th><th>Theme</th><th>Verified Verbatim Quote</th><th>Locator Match</th><th>Neon Judge Rationale</th></tr></thead>
            <tbody>
              ${
                themes.length
                  ? themes
                      .map(
                        (t) => `
                    <tr>
                      <td><strong>${esc(t.workflow)}</strong></td>
                      <td><span class="badge badge-teal">${esc(t.theme.replace(/_/g, " "))}</span></td>
                      <td>“${esc(t.quote || "(withheld)")}”<div style="font-size:11px;color:var(--muted);font-family:var(--font-mono);margin-top:3px">${esc(t.chunk_id)}</div></td>
                      <td><span class="badge badge-green">${esc(t.match_mode || "exact")} (${t.match_score || 100}%)</span></td>
                      <td style="font-size:12.5px;color:var(--muted)">${esc(t.judge_reason || "Passage explicitly supports theme.")}</td>
                    </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="5" style="color:var(--muted)">No semantic themes (model mode off or 0 accepted).</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      ${
        ppr.length
          ? `<div class="card">
              <h3 class="card-title">HippoRAG Personalized PageRank (OCEL 2.0 Causal Cascade Impact)</h3>
              <p class="card-sub">Multi-hop graph propagation seeded on operational friction activities across E2O + O2O objects.</p>
              <div class="grid-3" style="margin-bottom:0">
                ${ppr
                  .slice(0, 6)
                  .map(
                    (p) => `
                  <div style="background:var(--input-bg);border:1px solid var(--card-border);border-radius:10px;padding:12px">
                    <div style="font-size:11px;text-transform:uppercase;color:var(--primary);font-weight:700">${esc(p.object_type)}</div>
                    <div style="font-size:22px;font-family:var(--font-display)">${p.ppr_impact_share_pct}% <span style="font-size:12px;color:var(--muted)">PPR mass</span></div>
                    <div style="font-size:12px;color:var(--muted)">${p.connected_objects} linked graph objects</div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap">
          <h3 class="card-title" style="margin:0">Immutable Evidence Registry (${evList.length} records)</h3>
          <input class="input" id="evFilterInput" style="max-width:280px" placeholder="Filter E-IDs or titles…" value="${esc(state.evidenceQuery)}" />
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Evidence ID</th><th>Title</th><th>Linked Events</th><th>Inspect</th></tr></thead>
            <tbody>
              ${evList
                .map(
                  (e) => `
                <tr>
                  <td>${evPill(e.id)}</td>
                  <td><strong>${esc(e.title)}</strong></td>
                  <td>${(e.event_ids || []).length}</td>
                  <td><button class="btn btn-ghost btn-sm" data-eid="${esc(e.id)}">Inspect →</button></td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // Evaluation & Audit Log subtab
  if (!state.report) return `<div class="page-header"><div><h1 class="page-title">Evaluation Scorecard</h1></div></div>${tabs}${renderEmptyPrompt("No Audit Loaded", "Run an audit to inspect the Four-Pillar Evaluation Scorecard and EU AI Act SHA-256 audit log.")}`;
  const r = state.report;
  const ev = r.evaluation || {};
  const alce = ev.alce_citation_metrics || {};
  const checks = ev.ground_truth_checks || [];
  const log = r.audit_log || [];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Four-Pillar Evaluation &amp; Governance</h1>
        <p class="page-sub">Automated ground-truth trap verification, ALCE citation faithfulness, abstention calibration, and EU AI Act Art. 12 hash-chained audit log.</p>
      </div>
    </div>
    ${tabs}

    <div class="kpi-grid">
      <div class="card kpi-card">
        <div class="kpi-label">Ground-Truth Traps</div>
        <div class="kpi-value">${ev.ground_truth_pass_rate !== null && ev.ground_truth_pass_rate !== undefined ? ev.ground_truth_pass_rate + "%" : "N/A"}</div>
        <div class="kpi-hint">${checks.filter((c) => c.passed).length}/${checks.length} automated assertions passed</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Stage-1 Quote Resolution</div>
        <div class="kpi-value">${alce.stage1_quote_resolution_rate !== null && alce.stage1_quote_resolution_rate !== undefined ? Math.round(alce.stage1_quote_resolution_rate * 100) + "%" : "—"}</div>
        <div class="kpi-hint">0 hallucinated quotes emitted</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">ALCE Citation Recall</div>
        <div class="kpi-value">${alce.citation_recall_entailment !== null && alce.citation_recall_entailment !== undefined ? Math.round(alce.citation_recall_entailment * 100) + "%" : "—"}</div>
        <div class="kpi-hint">Neon passage-only entailment</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Pipeline Runtime</div>
        <div class="kpi-value">${ev.efficiency_benchmark?.automated_runtime_seconds ?? "—"}s</div>
        <div class="kpi-hint">vs. ${esc(ev.efficiency_benchmark?.manual_discovery_benchmark_weeks || "2–4 weeks")}</div>
      </div>
    </div>

    ${
      checks.length
        ? `<div class="card">
            <h3 class="card-title">Planted Ground-Truth Trap Assertions</h3>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Assertion</th><th>Status</th><th>Measured Detail</th></tr></thead>
                <tbody>
                  ${checks
                    .map(
                      (c) => `
                    <tr>
                      <td><strong>${esc(c.check)}</strong></td>
                      <td><span class="badge ${c.passed ? "badge-green" : "badge-red"}">${c.passed ? "PASS" : "FAIL"}</span></td>
                      <td>${esc(c.detail)}</td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>`
        : ""
    }

    <div class="card">
      <h3 class="card-title">EU AI Act Article 12 · Tamper-Evident SHA-256 Audit Log</h3>
      <p class="card-sub">Hash-chained execution trail recording ingestion, PII redactions, deterministic analytics, and Gemini verification.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Seq</th><th>Phase / Step</th><th>Stage</th><th>Detail</th><th>SHA-256 Chain Hash</th></tr></thead>
          <tbody>
            ${log
              .map(
                (item) => `
              <tr>
                <td>${item.seq}</td>
                <td>P${item.phase}·S${item.step}</td>
                <td><strong>${esc(item.title)}</strong></td>
                <td>${esc(item.detail)}</td>
                <td style="font-family:var(--font-mono);font-size:11px;color:var(--muted)">${esc((item.entry_hash || "").slice(0, 18))}…</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ==========================================================================
   SCREEN 8: SETTINGS & BACKEND INTEGRATION
   ========================================================================== */
function renderSettings() {
  const s = state.settings || {};
  const origin = window.location.origin;
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Settings</h1>
        <p class="page-sub">Configure Gemini API routing (Neon for hard reasoning, Hydrogen for fast extraction) and inspect the REST API for Starstell website integration.</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Gemini API &amp; Dual-Tier Model Routing</h3>
      <p class="card-sub">Stored locally in <code>.env</code> on your PC. Current status: <strong>${s.gemini_configured ? "Configured (" + esc(s.gemini_api_key_masked) + ")" : "Not configured"}</strong></p>
      <form id="settingsForm">
        <div class="field" style="margin-bottom:14px">
          <label for="setApiKey">Gemini API Key (leave blank to keep existing key)</label>
          <div style="display:flex;gap:8px">
            <input class="input" id="setApiKey" type="password" placeholder="${s.gemini_configured ? "Saved in .env — enter new key to replace" : "Paste Gemini API key…"}" />
            <button class="btn btn-ghost btn-sm" type="button" id="toggleKeyBtn">Show</button>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="setHardModel">Hard Reasoning Model (Entailment Judge, Executive Synthesis, Ask Starstell)</label>
            <input class="input" id="setHardModel" value="${esc(s.hard_model || "gemini-4-neon")}" />
          </div>
          <div class="field">
            <label for="setEasyModel">Fast Extraction Model (LitRAG Stage-1 Tagging, Structured Parsing)</label>
            <input class="input" id="setEasyModel" value="${esc(s.easy_model || "gemini-4-hydrogen")}" />
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <button class="btn" type="submit">Save Model Settings</button>
          <button class="btn btn-ghost" type="button" id="testGeminiBtn">Test Hydrogen &amp; Neon Connection</button>
          <span id="testGeminiOut" style="font-size:12.5px;color:var(--muted)"></span>
        </div>
      </form>
    </div>

    <div class="card">
      <h3 class="card-title">Starstell Website Integration (Backend REST API)</h3>
      <p class="card-sub">CORS is enabled so your groupmate's site (<code>https://kycreativeworld.github.io/starstell/</code>) can call this FastAPI service directly OR import our generated <code>starstell_compatible_report.pdf</code>.</p>
      <div class="code-box" style="max-height:none;margin-bottom:14px">
Base URL:          ${esc(origin)}
Swagger OpenAPI:   ${esc(origin)}/docs

POST ${esc(origin)}/api/audits/run                # Launch built-in sandbox audit
POST ${esc(origin)}/api/audits/upload             # Upload company ZIP archive
GET  ${esc(origin)}/api/audits/{id}               # Live step progress & full report JSON
GET  ${esc(origin)}/api/audits/{id}/starstell-summary  # Starstell dashboard KPIs & bottlenecks
POST ${esc(origin)}/api/audits/{id}/ask           # Ask Starstell (Gemini 4 Neon grounded Q&A)
POST ${esc(origin)}/api/audits/{id}/decisions     # Save EU AI Act Art. 14 HITL approvals
GET  ${esc(origin)}/api/audits/{id}/export/starstell_compatible_report.pdf
      </div>
      <a class="btn btn-ghost btn-sm" href="/docs" target="_blank">Open Interactive Swagger API Docs ↗</a>
    </div>

    <div class="card">
      <h3 class="card-title">Enterprise Governance &amp; EU AI Act Safeguards</h3>
      <ul style="margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px">
        <li><strong>Cohort k-Anonymity:</strong> Suppresses individual employee rankings whenever team cohorts are below <code>MIN_COHORT = 5</code>.</li>
        <li><strong>Presidio-Style PII Redaction:</strong> Scrubs URLs, emails, SSNs, credit cards, phone numbers, IPs, and Slack mentions before LLM context packing.</li>
        <li><strong>EU AI Act Art. 14 Human-in-the-Loop:</strong> Every recommendation renders as an editable draft requiring explicit manager Approve/Defer action.</li>
        <li><strong>EU AI Act Art. 12 Audit Trail:</strong> Every pipeline run writes a SHA-256 hash-chained execution log.</li>
      </ul>
    </div>
  `;
}

/* ==========================================================================
   MASTER RENDER & EVENT BINDING
   ========================================================================== */
function render() {
  const host = $("mainView");
  const views = {
    dashboard: renderDashboard,
    report: renderReport,
    bottlenecks: renderBottlenecks,
    skills: renderSkills,
    timelines: renderTimelines,
    solutions: renderSolutions,
    audit: renderAudit,
    settings: renderSettings,
  };
  host.innerHTML = (views[state.tab] || renderDashboard)();
  bindDynamicHandlers();
}

function bindDynamicHandlers() {
  // Evidence links everywhere
  document.querySelectorAll("[data-eid]").forEach((el) => {
    el.addEventListener("click", () => openEvidenceDrawer(el.dataset.eid));
  });

  // Empty state quick demo
  const qd = $("emptyQuickDemoBtn");
  if (qd) {
    qd.addEventListener("click", () => {
      setTab("audit", "new");
      startAuditRun({
        audit_name: "NorthStarAnalytics Executive Audit",
        input_mode: "demo",
        demo_profile: "standard_30",
        model_mode: state.health?.gemini_configured ? "gemini" : "off",
      });
    });
  }
  const goNew = $("emptyGoNewAuditBtn");
  if (goNew) goNew.addEventListener("click", () => setTab("audit", "new"));

  // Audit pills
  document.querySelectorAll("[data-audit-pill]").forEach((b) => {
    b.addEventListener("click", () => setTab("audit", b.dataset.auditPill));
  });
  document.querySelectorAll("[data-load-audit]").forEach((b) => {
    b.addEventListener("click", async () => {
      await loadAudit(b.dataset.loadAudit);
      setTab("dashboard");
      showToast("Loaded audit " + b.dataset.loadAudit);
    });
  });

  // Solutions filter
  document.querySelectorAll("[data-sol-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      state.solutionFilter = b.dataset.solFilter;
      render();
    });
  });

  // HITL Approve / Defer buttons
  document.querySelectorAll("[data-hitl-wf]").forEach((b) => {
    b.addEventListener("click", async () => {
      const wf = b.dataset.hitlWf;
      const st = b.dataset.hitlSt;
      try {
        await api(`/api/audits/${encodeURIComponent(state.currentAuditId)}/decisions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workflow: wf, status: st }),
        });
        await loadAudit(state.currentAuditId);
        showToast(`${wf}: marked ${st.toUpperCase()} (saved)`);
      } catch (err) {
        showToast("Error saving decision: " + err.message);
      }
    });
  });

  // Evidence search filter
  const evFilter = $("evFilterInput");
  if (evFilter) {
    evFilter.addEventListener("input", (e) => {
      state.evidenceQuery = e.target.value;
      render();
      const inp = $("evFilterInput");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
  }

  // Ask Starstell Chat
  document.querySelectorAll(".quick-chip").forEach((c) => {
    c.addEventListener("click", () => submitAskQuestion(c.dataset.q));
  });
  const askForm = $("askForm");
  if (askForm) {
    askForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("askInput").value.trim();
      if (q) submitAskQuestion(q);
    });
  }

  // New Audit Form & Drag-Drop ZIP
  const srcSel = $("inputSource");
  const upCard = $("uploadCard");
  if (srcSel && upCard) {
    const syncUploadCard = () => upCard.classList.toggle("hidden", srcSel.value !== "upload");
    srcSel.addEventListener("change", syncUploadCard);
    syncUploadCard();
  }
  const dz = $("zipDropzone");
  const zf = $("zipFileInput");
  if (dz && zf) {
    dz.addEventListener("click", () => zf.click());
    zf.addEventListener("change", () => {
      if (zf.files[0]) {
        state.selectedFile = zf.files[0];
        $("dropLabel").textContent = `${zf.files[0].name} (${(zf.files[0].size / 1024).toFixed(1)} KB)`;
      }
    });
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      if (e.dataTransfer.files[0]) {
        state.selectedFile = e.dataTransfer.files[0];
        $("dropLabel").textContent = `${state.selectedFile.name} (${(state.selectedFile.size / 1024).toFixed(1)} KB)`;
      }
    });
  }

  const newForm = $("newAuditForm");
  if (newForm) {
    newForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const src = $("inputSource").value;
      const auditName = $("auditName").value.trim() || "Starstell Audit";
      const modelMode = $("modelMode").value;
      const weightPreset = $("weightPreset").value;
      const maxCases = parseInt($("maxCases").value, 10) || 16;
      const simulations = parseInt($("simCount").value, 10) || 10000;

      if (src === "upload") {
        if (!state.selectedFile) {
          showToast("Please choose a .zip company export archive first.");
          return;
        }
        const fd = new FormData();
        fd.append("file", state.selectedFile);
        fd.append("audit_name", auditName);
        fd.append("model_mode", modelMode);
        fd.append("weight_preset", weightPreset);
        fd.append("max_model_cases", String(maxCases));
        fd.append("simulations", String(simulations));
        try {
          const job = await api("/api/audits/upload", { method: "POST", body: fd });
          trackJob(job);
        } catch (err) {
          showToast("Upload failed: " + err.message);
        }
      } else {
        await startAuditRun({
          audit_name: auditName,
          input_mode: "demo",
          demo_profile: src === "demo_50" ? "orgforge_50" : "standard_30",
          model_mode: modelMode,
          weight_preset: weightPreset,
          max_model_cases: maxCases,
          simulations,
        });
      }
    });
  }

  const viewDone = $("viewCompletedBtn");
  if (viewDone) {
    viewDone.addEventListener("click", () => setTab("dashboard"));
  }

  // Settings form
  const setForm = $("settingsForm");
  if (setForm) {
    $("toggleKeyBtn").addEventListener("click", () => {
      const inp = $("setApiKey");
      inp.type = inp.type === "password" ? "text" : "password";
      $("toggleKeyBtn").textContent = inp.type === "password" ? "Show" : "Hide";
    });
    setForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        hard_model: $("setHardModel").value.trim(),
        easy_model: $("setEasyModel").value.trim(),
      };
      const k = $("setApiKey").value.trim();
      if (k) payload.gemini_api_key = k;
      try {
        await api("/api/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        showToast("Gemini settings saved to .env");
        await refreshHealthAndRuns(false);
        render();
      } catch (err) {
        showToast("Failed to save settings: " + err.message);
      }
    });
    $("testGeminiBtn").addEventListener("click", async () => {
      const out = $("testGeminiOut");
      out.textContent = "Testing Gemini Hydrogen & Neon…";
      try {
        const res = await api("/api/settings/test", { method: "POST" });
        const summary = Object.entries(res.models || {})
          .map(([m, v]) => `${m}: ${v.ok ? "OK ✓" : "ERR (" + v.error + ")"}`)
          .join(" · ");
        out.textContent = summary || (res.ok ? "Connected ✓" : res.error);
        out.style.color = res.ok ? "var(--success)" : "var(--danger)";
      } catch (err) {
        out.textContent = "Test failed: " + err.message;
        out.style.color = "var(--danger)";
      }
    });
  }
}

async function startAuditRun(payload) {
  try {
    const job = await api("/api/audits/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    trackJob(job);
  } catch (err) {
    showToast("Failed to start audit: " + err.message);
  }
}

function trackJob(job) {
  state.activeJobId = job.audit_id;
  state.activeJob = job;
  render();
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(async () => {
    try {
      const cur = await api(`/api/audits/${encodeURIComponent(state.activeJobId)}`);
      state.activeJob = cur;
      if (cur.status === "completed") {
        clearInterval(state.pollTimer);
        await refreshHealthAndRuns(false);
        await loadAudit(cur.audit_id);
        showToast("Audit completed! Report & Starstell PDF ready.");
      } else if (cur.status === "failed") {
        clearInterval(state.pollTimer);
        showToast("Audit failed: " + cur.error);
      }
      if (state.tab === "audit" && state.auditSub === "new") render();
    } catch (_) {}
  }, 1200);
}

async function submitAskQuestion(question) {
  if (!state.currentAuditId || state.chatLoading) return;
  state.chatHistory.push({ role: "user", content: question });
  state.chatLoading = true;
  render();
  const log = $("chatLog");
  if (log) log.scrollTop = log.scrollHeight;

  try {
    const res = await api(`/api/audits/${encodeURIComponent(state.currentAuditId)}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history: state.chatHistory.slice(-6) }),
    });
    state.chatHistory.push({ role: "assistant", content: res.answer });
  } catch (err) {
    state.chatHistory.push({ role: "assistant", content: "Error querying Gemini: " + err.message });
  } finally {
    state.chatLoading = false;
    render();
    const log2 = $("chatLog");
    if (log2) log2.scrollTop = log2.scrollHeight;
  }
}

/* ---------- Global Search ---------- */
function setupGlobalSearch() {
  const inp = $("globalSearch");
  const box = $("searchResults");
  inp.addEventListener("input", () => {
    const q = inp.value.trim().toLowerCase();
    if (!q || !state.report) {
      box.classList.add("hidden");
      return;
    }
    const hits = [];
    for (const a of state.report.actions || []) {
      if (a.workflow.toLowerCase().includes(q) || a.owner.toLowerCase().includes(q) || a.recommended_vendor.toLowerCase().includes(q)) {
        hits.push({ label: a.workflow, sub: `${a.stage} · ${a.economic_decision}`, action: () => setTab("bottlenecks") });
      }
    }
    for (const s of state.report.skills || []) {
      if (s.team.toLowerCase().includes(q) || s.skill.toLowerCase().includes(q)) {
        hits.push({ label: `${s.team} · ${s.skill}`, sub: s.assessment, action: () => setTab("skills") });
      }
    }
    for (const ev of Object.values(state.evidence || {})) {
      if (ev.id.toLowerCase().includes(q) || (ev.title || "").toLowerCase().includes(q)) {
        hits.push({ label: ev.id, sub: ev.title, action: () => openEvidenceDrawer(ev.id) });
      }
    }
    if (!hits.length) {
      box.innerHTML = `<div class="search-item"><span style="color:var(--muted)">No matching records</span></div>`;
    } else {
      box.innerHTML = hits
        .slice(0, 8)
        .map(
          (h, i) =>
            `<div class="search-item" data-hit="${i}"><div><strong>${esc(h.label)}</strong><div style="font-size:11.5px;color:var(--muted)">${esc(h.sub)}</div></div><span style="color:var(--primary)">→</span></div>`
        )
        .join("");
      box.querySelectorAll("[data-hit]").forEach((el) => {
        el.addEventListener("click", () => {
          hits[Number(el.dataset.hit)].action();
          box.classList.add("hidden");
          inp.value = "";
        });
      });
    }
    box.classList.remove("hidden");
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) box.classList.add("hidden");
  });
}

/* ---------- Initialize App ---------- */
window.addEventListener("DOMContentLoaded", async () => {
  applyTheme(state.theme);

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.tab === "audit") {
        $("auditSubnav").classList.toggle("hidden", state.tab === "audit" && !$("auditSubnav").classList.contains("hidden"));
      }
      setTab(btn.dataset.tab);
    });
  });
  document.querySelectorAll(".nav-sub-item").forEach((btn) => {
    btn.addEventListener("click", () => setTab("audit", btn.dataset.auditSub));
  });
  $("brandHome").addEventListener("click", () => setTab("dashboard"));
  $("topNewAuditBtn").addEventListener("click", () => setTab("audit", "new"));
  $("topSettingsBtn").addEventListener("click", () => setTab("settings"));
  $("avatarBtn").addEventListener("click", () => setTab("settings"));

  $("runSelector").addEventListener("change", (e) => {
    if (e.target.value) loadAudit(e.target.value);
  });

  // Theme Popover
  $("themeBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    $("themePopover").classList.toggle("hidden");
  });
  document.querySelectorAll(".theme-opt").forEach((b) => {
    b.addEventListener("click", () => {
      applyTheme(b.dataset.themeChoice);
      $("themePopover").classList.add("hidden");
    });
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#themePopover") && !e.target.closest("#themeBtn")) {
      $("themePopover").classList.add("hidden");
    }
  });

  // Evidence Drawer close
  $("closeDrawerBtn").addEventListener("click", () => $("evidenceDrawer").classList.add("hidden"));
  $("evidenceDrawer").addEventListener("click", (e) => {
    if (e.target === $("evidenceDrawer")) $("evidenceDrawer").classList.add("hidden");
  });

  setupGlobalSearch();
  await refreshHealthAndRuns(true);
  render();
});
