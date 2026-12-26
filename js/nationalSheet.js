/**
 * Trendz Tracker - National Competition practice, the printed paper (js/nationalSheet.js)
 *
 * Builds the HTML of a whole paper on one long page, laid out like the institute's
 * printed sheets: a boxed heading, orange (or grey) number cells and black lines.
 * - Plus and minus: questions side by side, the answer box under each.
 * - Everything else: groups of 10 questions, read downwards, the answer on the line.
 * The number of columns follows the screen (see sheetLayout), so nobody scrolls sideways.
 * No DOM access here, so the layout can be tested.
 */
import { formatNationalAnswer, formatNationalNumber, formatNationalQuestion } from './nationalPractice.js';

/** Questions in one column of a list block. */
export const LIST_ROWS = 10;

/** Every section count is a multiple of 20, so these all fill their rows. */
export function sheetLayout(width) {
  if (width >= 1100) return { perLine: 20, groups: 4 };
  if (width >= 700) return { perLine: 10, groups: 2 };
  return { perLine: 5, groups: 2 };
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

function input(q, part, ctx) {
  const mark = ctx.marks?.[q.no] || '';
  const label = `Question ${q.no}: ${formatNationalQuestion(q)}, ${part === 'r' ? 'remainder' : 'answer'}${mark ? `, ${mark === 'blank' ? 'left blank' : mark}` : ''}`;
  return `<input type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="9" data-no="${q.no}" data-part="${part}" value="${esc(ctx.answers[q.no]?.[part] ?? '')}" aria-label="${esc(label)}"${mark ? ' readonly' : ''} />`;
}

/** The teacher's red pen: a tick, or a cross with the right answer. A blank gets nothing. */
function redPen(q, ctx) {
  const mark = ctx.marks?.[q.no];
  if (mark === 'correct') return '<span class="np-pen" aria-hidden="true">✓</span>';
  if (mark === 'wrong') return `<span class="np-pen np-fix">✗ ${esc(formatNationalAnswer(q))}</span>`;
  return '';
}

function markClass(q, ctx) {
  const mark = ctx.marks?.[q.no];
  return mark ? ` is-${mark}` : '';
}

function sumBlock(qs, ctx) {
  const row = (cells, cls) => `<tr class="${cls}">${cells}</tr>`;
  const lines = qs[0].numbers.map((_, r) => row(qs.map((q) => `<td>${formatNationalNumber(q.numbers[r], q.places)}</td>`).join(''), 'np-digits'));
  return `<table class="np-block np-sums"><tbody>${row(qs.map((q) => `<th scope="col">${q.no}</th>`).join(''), 'np-nos')}${lines.join('')}${row(
    qs.map((q) => `<td class="np-ans${markClass(q, ctx)}">${input(q, 'a', ctx)}${redPen(q, ctx)}</td>`).join(''),
    'np-answers'
  )}</tbody></table>`;
}

function listCell(q, ctx) {
  let body;
  if (q.kind === 'rev') body = `<span>${q.a} x</span>${input(q, 'a', ctx)}<span class="np-tail">= ${q.product}</span>`;
  else if (q.kind === 'div') body = `<span>${q.a} ÷ ${q.b} =</span>${input(q, 'a', ctx)}${q.exact ? '' : `<span class="np-r">R</span>${input(q, 'r', ctx)}`}`;
  else body = `<span>${q.a} x ${q.b} =</span>${input(q, 'a', ctx)}`;
  return `<th scope="row">${q.no}</th><td class="np-item${markClass(q, ctx)}"><div class="np-line">${body}</div>${redPen(q, ctx)}</td>`;
}

function listBlock(qs, ctx) {
  const rows = [];
  for (let r = 0; r < LIST_ROWS; r += 1) {
    let cells = '';
    for (let g = 0; g * LIST_ROWS + r < qs.length; g += 1) cells += listCell(qs[g * LIST_ROWS + r], ctx);
    rows.push(`<tr>${cells}</tr>`);
  }
  // A half-filled last block keeps the column width of the others.
  const width = (qs.length / LIST_ROWS / ctx.layout.groups) * 100;
  return `<table class="np-block np-list"${width < 100 ? ` style="width:${width}%"` : ''}><tbody>${rows.join('')}</tbody></table>`;
}

function headingHtml(paper, ctx) {
  const h = ctx.heading;
  const r = ctx.result;
  return `<header class="np-head">
      <p class="np-title">Trendz Abacus Mental Maths National Competition</p>
      <div class="np-meta">
        <p><b>Paper-${paper.no}</b> ${esc(paper.title)}</p>
        <p><b>${esc(h.level)}</b> (Set-${h.set})</p>
        <p>Marks Secured <span class="np-marks">${r ? r.correct : ''}</span></p>
        <p>Max Marks <b>${paper.total}</b></p>
      </div>
    </header>`;
}

/** The result, printed under the heading after finishing. */
function resultHtml(paper, r, time) {
  const rows = paper.sections
    .map((s, i) => [s.label, r.sections[i]])
    .map(([label, x]) => `<tr><td>${esc(label)}</td><td>${x.total}</td><td>${x.correct}</td><td>${x.wrong}</td><td>${x.blank}</td></tr>`)
    .join('');
  return `<section class="np-result" aria-label="Result">
      <p><b>${r.correct}</b> correct, <b>${r.wrong}</b> wrong, <b>${r.blank}</b> left blank (not counted as wrong). Time ${esc(time)}.${r.accuracy === null ? '' : ` ${r.accuracy}% of your answers are right.`}</p>
      <table><thead><tr><th>Type</th><th>Questions</th><th>Correct</th><th>Wrong</th><th>Blank</th></tr></thead><tbody>${rows}</tbody></table>
    </section>`;
}

/**
 * The whole paper.
 * @param {object} paper from getNationalPaper
 * @param {object[]} questions from buildNationalPaper
 * @param {{ answers: object, layout: { perLine: number, groups: number }, heading: { level: string, set: number }, grey?: boolean, marks?: object, result?: object, time?: string }} ctx
 */
export function paperHtml(paper, questions, ctx) {
  const isSum = questions[0].kind === 'sum';
  const size = isSum ? ctx.layout.perLine : ctx.layout.groups * LIST_ROWS;
  const blocks = [];
  for (let i = 0; i < questions.length; i += size) {
    const qs = questions.slice(i, i + size);
    blocks.push((isSum ? sumBlock : listBlock)(qs, ctx));
  }
  return `<article class="np-paper${ctx.grey ? ' is-grey' : ''}${isSum ? ` cols-${ctx.layout.perLine}` : ''}">${headingHtml(paper, ctx)}${ctx.result ? resultHtml(paper, ctx.result, ctx.time) : ''}${blocks.join('')}</article>`;
}

/** First question of each section, for the "go to" buttons. */
export function sectionStarts(paper) {
  let no = 1;
  return paper.sections.map((s) => {
    const start = { label: s.label, no };
    no += s.count;
    return start;
  });
}
