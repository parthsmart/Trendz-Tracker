/**
 * Trendz Tracker - National Competition practice, the Excel-style sheet (js/nationalSheet.js)
 *
 * Builds the HTML of one page of a paper as a spreadsheet: column letters, row numbers,
 * and the same layout as the institute's printed sheets.
 * - Plus and minus: blocks of 10 questions side by side, the answer cell under each.
 * - Everything else: 4 groups of 10 questions, read downwards.
 * No DOM access here, so the layout can be tested.
 */
import { NATIONAL_PAGE_SIZE, formatNationalAnswer, formatNationalNumber, formatNationalQuestion } from './nationalPractice.js';

const PER_LINE = 10;
/** Empty cells around the paper, so the window looks like a real spreadsheet (hidden on phones). */
const LAST_COLUMN = 26;
const EXTRA_ROWS = 14;

export function columnLetter(index) {
  return String.fromCharCode(65 + index);
}

export function pageCount(questions) {
  return Math.ceil(questions.length / NATIONAL_PAGE_SIZE);
}

export function pageQuestions(questions, page) {
  return questions.slice((page - 1) * NATIONAL_PAGE_SIZE, page * NATIONAL_PAGE_SIZE);
}

function emptyCells(from) {
  return '<td class="xl-x" aria-hidden="true"></td>'.repeat(LAST_COLUMN - from);
}

function columnHeads(used) {
  return Array.from({ length: LAST_COLUMN }, (_, i) => `<th class="xl-colhead${i < used ? '' : ' xl-x'}" scope="col">${columnLetter(i)}</th>`).join('');
}

/** Empty numbered rows under the paper. */
function extraRows(used, columns) {
  return Array.from(
    { length: EXTRA_ROWS },
    (_, i) => `<tr class="xl-x" aria-hidden="true"><th class="xl-rowhead">${used + i + 1}</th>${'<td></td>'.repeat(columns)}${emptyCells(columns)}</tr>`
  ).join('');
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

function answerCell(q, part, ref, ctx, colspan = 1) {
  const given = ctx.answers[q.no]?.[part] ?? '';
  const mark = ctx.marks?.[q.no] || '';
  const label = `Question ${q.no}: ${formatNationalQuestion(q)}, ${part === 'r' ? 'remainder' : 'answer'}`;
  const state = mark ? `, ${mark === 'blank' ? 'left blank' : mark}` : '';
  // The right answer is printed under a wrong one, once per question.
  const fix = mark === 'wrong' && part === 'a' ? `<small class="xl-fix">${esc(formatNationalAnswer(q))}</small>` : '';
  return `<td class="xl-ans${part === 'r' ? ' xl-rem' : ''}${mark ? ` is-${mark}` : ''}"${colspan > 1 ? ` colspan="${colspan}"` : ''}><input type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="9" data-no="${q.no}" data-part="${part}" data-ref="${ref}" value="${esc(given)}" aria-label="${esc(label + state)}"${part === 'r' ? ' placeholder="R"' : ''}${mark ? ' readonly' : ''} />${fix}</td>`;
}

/**
 * @param {object[]} questions the whole paper
 * @param {number} page 1..pageCount
 * @param {{ answers: object, marks?: object|null, heading: { paper: string, title: string, level: string, set: number }, grey?: boolean }} ctx
 */
export function sheetPageHtml(questions, page, ctx) {
  const qs = pageQuestions(questions, page);
  const isSum = qs[0].kind === 'sum';
  const hasTail = qs.some((q) => q.kind === 'rev' || q.kind === 'div');
  const groupWidth = isSum ? 1 : hasTail ? 4 : 3;
  const columns = isSum ? PER_LINE : groupWidth * 4;
  const rows = [];
  const nextRef = (col) => `${columnLetter(col)}${rows.length + 1}`;
  const push = (cells, cls = '') => {
    rows.push(`<tr${cls ? ` class="${cls}"` : ''}><th class="xl-rowhead" scope="row">${rows.length + 1}</th>${cells}${emptyCells(columns)}</tr>`);
  };

  const h = ctx.heading;
  push(`<td class="xl-title" colspan="${columns}">National Competition Practice Paper</td>`);
  const left = Math.floor(columns / 4);
  push(
    `<td class="xl-meta" colspan="${left}">${esc(h.paper)}</td><td class="xl-meta" colspan="${columns - left * 3}">${esc(h.title)}</td>` +
      `<td class="xl-meta" colspan="${left}">${esc(h.level)}</td><td class="xl-meta xl-right" colspan="${left}">Set ${h.set}, Pg-${page}</td>`
  );

  if (isSum) {
    for (let start = 0; start < qs.length; start += PER_LINE) {
      const block = qs.slice(start, start + PER_LINE);
      push(block.map((q) => `<td class="xl-no">${q.no}</td>`).join(''));
      for (let r = 0; r < block[0].numbers.length; r += 1) {
        push(block.map((q) => `<td class="xl-num">${formatNationalNumber(q.numbers[r], q.places)}</td>`).join(''));
      }
      push(block.map((q, c) => answerCell(q, 'a', nextRef(c), ctx)).join(''), 'xl-answers');
      push(`<td class="xl-gap" colspan="${columns}"></td>`);
    }
  } else {
    for (let r = 0; r < PER_LINE; r += 1) {
      let cells = '';
      for (let g = 0; g * PER_LINE + r < qs.length; g += 1) {
        const q = qs[g * PER_LINE + r];
        const col = g * groupWidth;
        cells += `<td class="xl-no">${q.no}</td>`;
        if (q.kind === 'rev') {
          cells += `<td class="xl-q">${q.a} x</td>${answerCell(q, 'a', nextRef(col + 2), ctx)}<td class="xl-q">= ${q.product}</td>`;
        } else if (q.kind === 'div') {
          cells += `<td class="xl-q">${q.a} ÷ ${q.b} =</td>${answerCell(q, 'a', nextRef(col + 2), ctx, q.exact ? 2 : 1)}`;
          if (!q.exact) cells += answerCell(q, 'r', nextRef(col + 3), ctx);
        } else {
          cells += `<td class="xl-q">${q.a} x ${q.b} =</td>${answerCell(q, 'a', nextRef(col + 2), ctx)}`;
        }
      }
      push(cells);
    }
  }

  if (ctx.marks) {
    const right = qs.filter((q) => ctx.marks[q.no] === 'correct').length;
    push(`<td class="xl-meta xl-right" colspan="${columns - 2}">Page ${page} Total</td><td class="xl-meta" colspan="2">${right} / ${qs.length}</td>`);
  }

  return `<table class="xl-table ${isSum ? 'is-sum' : `is-list w${groupWidth}`}${ctx.grey ? ' is-grey' : ''}"><thead><tr><th class="xl-corner" aria-label="Rows"></th>${columnHeads(columns)}</tr></thead><tbody>${rows.join('')}${extraRows(rows.length, columns)}</tbody></table>`;
}

/** The "Result" sheet shown after finishing. */
export function resultSheetHtml(paper, result, { level, set, time }) {
  const line = (n, cells) => `<tr><th class="xl-rowhead" scope="row">${n}</th>${cells}${emptyCells(5)}</tr>`;
  const pair = (label, value, cls = '') => `<td class="xl-key" colspan="3">${label}</td><td class="xl-val ${cls}" colspan="2">${value}</td>`;
  const rows = [
    '<td class="xl-title" colspan="5">National Competition Practice Result</td>',
    `<td class="xl-meta" colspan="5">${esc(level)}, Paper-${paper.no} ${esc(paper.title)}, Set ${set}</td>`,
    pair('Marks secured', `${result.correct} / ${result.total}`, 'xl-big'),
    pair('Correct', result.correct, 'is-correct'),
    pair('Wrong', result.wrong, result.wrong ? 'is-wrong' : ''),
    pair('Left blank (not counted as wrong)', result.blank),
    pair('Accuracy of answered questions', result.accuracy === null ? '-' : `${result.accuracy}%`),
    pair('Time taken', esc(time)),
    '<td class="xl-gap" colspan="5"></td>',
    ['Type', 'Questions', 'Correct', 'Wrong', 'Blank'].map((x) => `<td class="xl-no">${x}</td>`).join(''),
    ...paper.sections.map((s, i) => {
      const r = result.sections[i];
      return `<td class="xl-key">${esc(s.label)}</td><td class="xl-num">${r.total}</td><td class="xl-num">${r.correct}</td><td class="xl-num">${r.wrong}</td><td class="xl-num">${r.blank}</td>`;
    }),
  ];
  return `<table class="xl-table is-result"><thead><tr><th class="xl-corner" aria-label="Rows"></th>${columnHeads(5)}</tr></thead><tbody>${rows.map((c, i) => line(i + 1, c)).join('')}${extraRows(rows.length, 5)}</tbody></table>`;
}
