/**
 * Trendz Tracker — skill heatmap and exam readiness markup (js/skillsView.js)
 *
 * Pure string builders (no DOM, no network) so the student Progress page, the
 * teacher student view and a future parent view all show the same thing:
 *   skillPanelHtml(data, { level, drillHref, canDrill })
 * where `data` is what loadSkillStats() returns ({ skills, trend, srs }).
 *
 * Each block carries data-feature="…" so the feature switches
 * (js/featureFlags.js) hide it for viewers who should not see it yet:
 *   exam_readiness → readiness lines, skill_heatmap → heatmap + trend,
 *   weak_spot_drills → drill buttons.
 */
import {
  SKILL_OPS,
  heatColour,
  isMastered,
  jmcwcReadiness,
  memoriadReadiness,
  readinessLine,
  skillLabel,
  targetMs,
  weakness,
} from '../shared/skills.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

const secs = (ms) => (ms === null || ms === undefined ? '–' : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`);
const pct = (x) => `${Math.round((Number(x) || 0) * 100)}%`;

export const SKILL_PANEL_CSS = `
.skp { display: grid; gap: var(--space-4, 16px); }
.skp-ready { display: grid; gap: 10px; }
.skp-ready-line { font-weight: 700; font-size: 1.05rem; margin: 0; }
.skp-ready-bar { height: 8px; border-radius: 999px; background: rgba(0,0,0,.08); overflow: hidden; }
.skp-ready-bar > span { display: block; height: 100%; background: linear-gradient(90deg,#f59e0b,#16a34a); }
.skp-hold { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: .85rem; color: var(--text-muted); }
.skp-hold a, .skp-hold span.skp-chip { font-size: .8rem; }
.skp-op { border-top: 1px solid rgba(0,0,0,.06); padding-top: 10px; }
.skp-op-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
.skp-op-head h4 { margin: 0; font-size: .95rem; }
.skp-cells { display: flex; flex-wrap: wrap; gap: 6px; }
.skp-cell { border-radius: 8px; padding: 6px 8px; font-size: .78rem; line-height: 1.25; min-width: 0; max-width: 100%; border: 1px solid transparent; }
.skp-cell b { display: block; font-size: .8rem; }
.skp-green { background: #dcfce7; border-color: #86efac; color: #14532d; }
.skp-yellow { background: #fef9c3; border-color: #fde047; color: #713f12; }
.skp-red { background: #fee2e2; border-color: #fca5a5; color: #7f1d1d; }
.skp-grey { background: rgba(0,0,0,.04); border-color: rgba(0,0,0,.08); color: var(--text-muted); }
.skp-grid { display: grid; grid-template-columns: 22px repeat(8, minmax(0, 1fr)); gap: 3px; max-width: 360px; font-size: .72rem; }
.skp-grid > div { text-align: center; padding: 4px 0; border-radius: 4px; }
.skp-grid .skp-h { color: var(--text-muted); font-weight: 700; }
.skp-grid .skp-none { background: transparent; }
.skp-spark { display: inline-flex; align-items: center; gap: 6px; font-size: .75rem; color: var(--text-muted); }
.skp-legend { display: flex; flex-wrap: wrap; gap: 8px; font-size: .75rem; color: var(--text-muted); }
.skp-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 4px; vertical-align: -1px; }
.skp-empty { color: var(--text-muted); margin: 0; }
`;

/** Weekly median seconds as a tiny SVG line (oldest → newest). */
export function sparklineSvg(points, { width = 96, height = 24 } = {}) {
  const vals = points.filter((p) => Number.isFinite(p)).slice(-8);
  if (vals.length < 2) return '';
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const span = max - min || 1;
  const step = width / (vals.length - 1);
  const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(2 + (height - 4) * (1 - (v - min) / span)).toFixed(1)}`).join(' ');
  const faster = vals[vals.length - 1] < vals[0];
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Median answer time per week, ${faster ? 'getting faster' : 'not faster yet'}"><polyline fill="none" stroke="${faster ? '#16a34a' : '#d97706'}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/></svg>`;
}

function cellTitle(s, level) {
  return `${skillLabel(s.skill_key)}: ${pct(s.accuracy)} right over ${s.attempts} answers, median ${secs(s.median_ms)} (goal ${secs(targetMs(s.skill_key, level))})`;
}

/** 2–9 times-table grid for mul:1x1 fact families. */
function factGridHtml(stats, level) {
  const by = new Map(stats.map((s) => [s.skill_key, s]));
  let html = '<div class="skp-grid" role="table" aria-label="Times tables 2 to 9"><div class="skp-h" role="columnheader">×</div>';
  for (let b = 2; b <= 9; b += 1) html += `<div class="skp-h" role="columnheader">${b}</div>`;
  for (let a = 2; a <= 9; a += 1) {
    html += `<div class="skp-h" role="rowheader">${a}</div>`;
    for (let b = 2; b <= 9; b += 1) {
      const s = by.get(`mul:1x1:${Math.min(a, b)}x${Math.max(a, b)}`);
      if (!s) { html += '<div class="skp-grey" role="cell" title="Not practised yet">·</div>'; continue; }
      html += `<div class="skp-${heatColour(s, level)}" role="cell" title="${esc(cellTitle(s, level))}">${a * b}</div>`;
    }
  }
  return `${html}</div>`;
}

/** Heatmap: one block per operation with coloured cells and a weekly trend line. */
export function heatmapHtml(data, { level } = {}) {
  const stats = data?.skills || [];
  if (!stats.length) return '<p class="skp-empty">No answers logged yet. Practise Basics, Simple or Memoriad online and your skills appear here.</p>';
  const trend = data?.trend || [];
  let html = `<div class="skp-legend" aria-hidden="true"><span><i class="skp-green"></i>Fast and accurate</span><span><i class="skp-yellow"></i>Getting there</span><span><i class="skp-red"></i>Needs work</span><span><i class="skp-grey"></i>Too few answers</span></div>`;
  for (const op of SKILL_OPS) {
    const rows = stats.filter((s) => s.op === op.key || String(s.skill_key).startsWith(`${op.key}:`));
    if (!rows.length) continue;
    const weeks = trend.filter((t) => t.op === op.key).map((t) => t.median_ms);
    const spark = sparklineSvg(weeks);
    const facts = op.key === 'mul' ? rows.filter((s) => s.skill_key.startsWith('mul:1x1:')) : [];
    const others = rows.filter((s) => !facts.includes(s))
      .sort((a, b) => (weakness(b, level) ?? 0) - (weakness(a, level) ?? 0));
    html += `<div class="skp-op"><div class="skp-op-head"><h4>${esc(op.label)}</h4>${spark ? `<span class="skp-spark">${spark}<span>weekly time</span></span>` : ''}</div>`;
    if (facts.length) html += factGridHtml(facts, level);
    if (others.length) {
      html += `<div class="skp-cells"${facts.length ? ' style="margin-top:6px"' : ''}>${others.slice(0, 24).map((s) => `<div class="skp-cell skp-${heatColour(s, level)}" title="${esc(cellTitle(s, level))}"><b>${esc(skillLabel(s.skill_key))}</b>${pct(s.accuracy)} · ${secs(s.median_ms)}${isMastered(s, level) ? ' ✓' : ''}</div>`).join('')}</div>`;
    }
    html += '</div>';
  }
  return html;
}

function readinessBlock(r, examLabel, { drillHref, canDrill }) {
  const line = readinessLine(r, examLabel);
  if (r.percent === null) return `<div><p class="skp-ready-line" style="font-weight:600">${esc(line)}</p></div>`;
  const hold = r.holding_back.map((p) => {
    const label = `${esc(p.label)} (${pct(p.score)})`;
    return canDrill && p.drill
      ? `<a class="btn btn-outline btn-sm" data-feature="weak_spot_drills" href="${esc(`${drillHref}?focus=${encodeURIComponent(p.drill)}`)}" title="Accuracy ${pct(p.accuracy)}, speed ${pct(p.speed)} of the official pace">${label}</a>`
      : `<span class="skp-chip skp-cell skp-yellow" title="Accuracy ${pct(p.accuracy)}, speed ${pct(p.speed)} of the official pace">${label}</span>`;
  }).join('');
  return `<div>
    <p class="skp-ready-line">${esc(line)}</p>
    <div class="skp-ready-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${r.percent}" aria-label="${esc(examLabel)} medal pace"><span style="width:${Math.min(100, r.percent)}%"></span></div>
    <p style="margin:4px 0 0;font-size:.75rem;color:var(--text-muted)">Based on ${r.covered} of ${r.possible} ${examLabel === 'JMCWC' ? 'sheets' : 'events'}: accuracy × share of the paper reached in the official time.</p>
    ${hold ? `<div class="skp-hold"><span>Holding you back:</span>${hold}</div>` : ''}
  </div>`;
}

/** Readiness lines for JMCWC and Memoriad. */
export function readinessHtml(data, { group = 'junior1', drillHref = '/pages/skills.html', canDrill = false } = {}) {
  const stats = data?.skills || [];
  return `<div class="skp-ready">${readinessBlock(jmcwcReadiness(stats, group), 'JMCWC', { drillHref, canDrill })}${readinessBlock(memoriadReadiness(stats), 'Memoriad', { drillHref, canDrill })}</div>`;
}

/** Whole panel: readiness, then heatmap. */
export function skillPanelHtml(data, { level, group = 'junior1', drillHref = '/pages/skills.html', canDrill = false } = {}) {
  return `<div class="skp">
    <section data-feature="exam_readiness" aria-label="Exam readiness">${readinessHtml(data, { group, drillHref, canDrill })}</section>
    <section data-feature="skill_heatmap" aria-label="Skill heatmap">${heatmapHtml(data, { level })}</section>
  </div>`;
}

/** JMCWC group for a level (used when the student's own group is not known). */
export function jmcwcGroupForLevel(level) {
  const l = String(level || '');
  if (/^(KA-|Level [12]$)/.test(l)) return 'junior1';
  if (/^Level [34]$/.test(l)) return 'junior2';
  return 'senior';
}
