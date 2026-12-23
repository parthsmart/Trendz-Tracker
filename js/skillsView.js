/**
 * Trendz Tracker — skills list and exam readiness markup (js/skillsView.js)
 *
 * Pure string builders (no DOM, no network) so the student Progress page, the
 * teacher student view and a future parent view all show the same thing:
 *   skillPanelHtml(data, { level, drillHref, canDrill })
 * where `data` is what loadSkillStats() returns ({ skills, trend, srs }).
 *
 * Every skill is said in words: Strong, Nearly there, Practise or Too few answers, with
 * its correct answers and time beside the goal.
 *
 * Each block carries data-feature="…" so the feature switches
 * (js/featureFlags.js) hide it for viewers who should not see it yet:
 *   exam_readiness → readiness lines, skill_heatmap → skills list and times tables,
 *   weak_spot_drills → drill buttons.
 */
import {
  MASTERY_ACCURACY,
  heatColour,
  isDrillable,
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

const secs = (ms) => (ms === null || ms === undefined ? '–' : `${Number((ms / 1000).toFixed(ms < 10000 ? 1 : 0))} sec`);
const pct = (x) => `${Math.round((Number(x) || 0) * 100)}%`;

export const SKILL_PANEL_CSS = `
.skp { display: grid; gap: var(--space-4, 16px); }
.skp-ready { display: grid; gap: 10px; }
.skp-ready-line { font-weight: 700; font-size: 1.05rem; margin: 0; }
.skp-ready-bar { height: 8px; border-radius: 999px; background: rgba(0,0,0,.08); overflow: hidden; }
.skp-ready-bar > span { display: block; height: 100%; background: linear-gradient(90deg,#f59e0b,#16a34a); }
.skp-hold { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: .85rem; color: var(--text-muted); }
.skp-hold a, .skp-hold span.skp-chip { font-size: .8rem; }
.skp-cell { border-radius: 8px; padding: 6px 8px; font-size: .78rem; line-height: 1.25; min-width: 0; max-width: 100%; border: 1px solid transparent; }
.skp-cell b { display: block; font-size: .8rem; }
.skp-green { background: #dcfce7; border-color: #86efac; color: #14532d; }
.skp-yellow { background: #fef9c3; border-color: #fde047; color: #713f12; }
.skp-red { background: #fee2e2; border-color: #fca5a5; color: #7f1d1d; }
.skp-grey { background: rgba(0,0,0,.04); border-color: rgba(0,0,0,.08); color: var(--text-muted); }
.skp-sum { margin: 0; font-size: 1.15rem; font-weight: 700; color: var(--text-main); }
.skp-note { margin: 2px 0 0; font-size: .875rem; color: var(--text-muted); }
.skp h3 { margin: 22px 0 4px; font-size: 1rem; }
.skp-first { list-style: none; margin: 0; padding: 0; }
.skp-first li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 16px; min-height: 56px; padding: 8px 0; border-top: 1px solid var(--border-hairline); }
.skp-first li:first-child { border-top: 0; }
.skp-first b { display: block; }
.skp-first .btn, .skp-facts .btn { min-height: 44px; }
.skp-table { width: 100%; border-collapse: collapse; font-size: .95rem; font-variant-numeric: tabular-nums; }
.skp-table th, .skp-table td { padding: 10px 8px; text-align: left; border-top: 1px solid var(--border-hairline); }
.skp-table thead th { border-top: 0; font-size: .8125rem; font-weight: 600; color: var(--text-muted); }
.skp-table tbody th { font-weight: 600; font-variant-numeric: normal; }
.skp-table td, .skp-nb { white-space: nowrap; }
.skp-table small { display: block; font-size: .8125rem; color: var(--text-muted); }
.skp-tag { display: inline-block; padding: 3px 10px; border: 1px solid transparent; border-radius: 6px; font-size: .8125rem; font-weight: 700; white-space: nowrap; }
.skp-facts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.skp-more summary { min-height: 44px; display: flex; align-items: center; font-weight: 600; color: var(--color-primary); cursor: pointer; }
.skp-more summary::before { content: '+'; margin-right: 8px; font-size: 1.1rem; }
.skp-more[open] summary::before { content: '−'; }
.skp-grid { display: grid; grid-template-columns: 28px repeat(8, minmax(0, 1fr)); gap: 4px; max-width: 480px; font-size: .875rem; }
.skp-grid > div { text-align: center; padding: 6px 0; border-radius: 4px; }
.skp-grid .skp-h { color: var(--text-muted); font-weight: 700; }
.skp-legend { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
@media (max-width: 480px) { .skp-table th, .skp-table td { padding: 10px 4px; } .skp-table { font-size: .875rem; } .skp-tag { padding: 3px 7px; font-size: .75rem; } }
.skp-empty { color: var(--text-muted); margin: 0; }
`;

/** Fewer answers than this cannot be judged (the same rule as isMastered). */
const MIN_ANSWERS = 5;

/** colour is the CSS class; label is what the reader sees. */
const STATUS = Object.freeze({
  practise: { label: 'Practise', colour: 'red', order: 0 },
  nearly: { label: 'Nearly there', colour: 'yellow', order: 1 },
  strong: { label: 'Strong', colour: 'green', order: 2 },
  few: { label: 'Too few answers', colour: 'grey', order: 3 },
});

export function skillStatus(s, level) {
  if (!s || s.attempts < MIN_ANSWERS) return 'few';
  if (isMastered(s, level)) return 'strong';
  return heatColour(s, level) === 'red' ? 'practise' : 'nearly';
}

/** What is missing, in words: correct answers first, then time. */
export function skillReason(s, level) {
  const goal = targetMs(s.skill_key, level);
  const out = [];
  if (s.accuracy < MASTERY_ACCURACY) out.push(`${pct(s.accuracy)} correct. Goal: ${pct(MASTERY_ACCURACY)}.`);
  if (s.median_ms > goal) out.push(`Takes ${secs(s.median_ms)} for one question. Goal: ${secs(goal)}.`);
  return out.join(' ') || 'No time saved for this skill yet.';
}

const tag = (key) => `<span class="skp-tag skp-${STATUS[key].colour}">${STATUS[key].label}</span>`;
const isFact = (s) => s.skill_key.startsWith('mul:1x1:');
const factName = (s) => s.skill_key.slice(8).replace('x', ' × ');
const drillLink = (key, name, text, { drillHref, canDrill }) => (canDrill && isDrillable(key)
  ? `<a class="btn btn-outline btn-sm" data-feature="weak_spot_drills" href="${esc(`${drillHref}?focus=${encodeURIComponent(key)}`)}" aria-label="Practise ${esc(name)}">${esc(text)}</a>`
  : '');

/** 2–9 times-table grid. */
function factGridHtml(stats, level) {
  const by = new Map(stats.map((s) => [s.skill_key, s]));
  const nums = [2, 3, 4, 5, 6, 7, 8, 9];
  const head = `<div class="skp-h" aria-hidden="true">×</div>${nums.map((b) => `<div class="skp-h" aria-hidden="true">${b}</div>`).join('')}`;
  const cells = nums.map((a) => `<div class="skp-h" aria-hidden="true">${a}</div>${nums.map((b) => {
    const s = by.get(`mul:1x1:${Math.min(a, b)}x${Math.max(a, b)}`);
    const st = STATUS[skillStatus(s, level)];
    const said = `${a} × ${b}: ${st.label}${s ? `, ${pct(s.accuracy)} correct, ${secs(s.median_ms)}` : ''}`;
    return `<div class="skp-${st.colour}" title="${esc(said)}"><span aria-hidden="true">${a * b}</span><span class="sr-only">${esc(said)}</span></div>`;
  }).join('')}`).join('');
  return `<div class="skp-legend" aria-hidden="true">${Object.keys(STATUS).map(tag).join('')}</div><div class="skp-grid">${head}${cells}</div>`;
}

function factsHtml(facts, level, opts) {
  const judged = facts.filter((s) => skillStatus(s, level) !== 'few');
  const weak = judged.filter((s) => skillStatus(s, level) !== 'strong').sort((a, b) => weakness(b, level) - weakness(a, level));
  const line = !judged.length ? 'Too few answers yet.'
    : weak.length ? `${judged.length - weak.length} of ${judged.length} are strong. Practise ${weak.length === 1 ? 'this one' : 'these'}:`
      : `All ${judged.length} practised so far are strong.`;
  return `<h3>Times tables, 2 to 9</h3><p class="skp-note">${line}</p>
    ${weak.length ? `<div class="skp-facts">${weak.slice(0, 8).map((s) => drillLink(s.skill_key, factName(s), factName(s), opts) || `<span class="skp-tag skp-yellow">${factName(s)}</span>`).join('')}</div>` : ''}
    <details class="skp-more"><summary>See the whole table</summary>${factGridHtml(facts, level)}</details>`;
}

const rowHtml = (s, level) => `<tr><th scope="row">${esc(skillLabel(s.skill_key)).replace(/([×÷] )?\d-digit/g, '<span class="skp-nb">$&</span>')}</th><td>${pct(s.accuracy)}</td><td>${secs(s.median_ms)}<small>goal ${secs(targetMs(s.skill_key, level))}</small></td><td>${tag(skillStatus(s, level))}</td></tr>`;
const tableHtml = (rows, level) => `<table class="skp-table"><thead><tr><th scope="col">Skill</th><th scope="col">Correct</th><th scope="col">Time for one</th><th scope="col">Result</th></tr></thead><tbody>${rows.map((s) => rowHtml(s, level)).join('')}</tbody></table>`;

/** Skills in plain words: a count, what to practise first, every skill beside its goal, and the times tables. */
export function heatmapHtml(data, { level, drillHref = '/pages/skills.html', canDrill = false } = {}) {
  const stats = data?.skills || [];
  if (!stats.length) return '<p class="skp-empty">No answers yet. Practise Basics, Simple or Memoriad online and the skills appear here.</p>';
  const opts = { drillHref, canDrill };
  const facts = stats.filter(isFact);
  const order = (s) => STATUS[skillStatus(s, level)].order;
  const rows = stats.filter((s) => !isFact(s)).sort((a, b) => order(a) - order(b) || weakness(b, level) - weakness(a, level));
  const judged = rows.filter((s) => skillStatus(s, level) !== 'few');
  const weak = judged.filter((s) => skillStatus(s, level) !== 'strong');
  const count = !judged.length ? ''
    : weak.length ? `${judged.length - weak.length} of ${judged.length} skills are strong`
      : judged.length === 1 ? 'The 1 skill practised so far is strong' : `All ${judged.length} skills practised so far are strong`;
  const few = rows.length - judged.length;
  const first = weak.length
    ? `<h3>Practise first</h3><ul class="skp-first">${weak.slice(0, 3).map((s) => `<li><span><b>${esc(skillLabel(s.skill_key))}</b><span class="skp-note">${esc(skillReason(s, level))}</span></span>${drillLink(s.skill_key, skillLabel(s.skill_key), 'Practise', opts)}</li>`).join('')}</ul>`
    : '';
  const SHOWN = 8;
  const all = rows.length
    ? `<h3>Every skill</h3>${tableHtml(rows.slice(0, SHOWN), level)}${rows.length > SHOWN ? `<details class="skp-more"><summary>Show ${rows.length - SHOWN} more</summary>${tableHtml(rows.slice(SHOWN), level)}</details>` : ''}`
    : '';
  return `${count ? `<p class="skp-sum">${count}</p>` : ''}
    <p class="skp-note">Strong means ${pct(MASTERY_ACCURACY)} correct or more, within the goal time. From online practice in the last 8 weeks.${few ? ` ${few} more ${few === 1 ? 'skill needs' : 'skills need'} at least ${MIN_ANSWERS} answers first.` : ''}</p>
    ${first}${facts.length ? factsHtml(facts, level, opts) : ''}${all}`;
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

/** Whole panel: readiness, then skills. */
export function skillPanelHtml(data, { level, group = 'junior1', drillHref = '/pages/skills.html', canDrill = false } = {}) {
  return `<div class="skp">
    <section data-feature="exam_readiness" aria-label="Exam readiness">${readinessHtml(data, { group, drillHref, canDrill })}</section>
    <section data-feature="skill_heatmap" aria-label="Skills">${heatmapHtml(data, { level, drillHref, canDrill })}</section>
  </div>`;
}

/** JMCWC group for a level (used when the student's own group is not known). */
export function jmcwcGroupForLevel(level) {
  const l = String(level || '');
  if (/^(KA-|Level [12]$)/.test(l)) return 'junior1';
  if (/^Level [34]$/.test(l)) return 'junior2';
  return 'senior';
}
