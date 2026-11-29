/**
 * Trendz Tracker — "Fix my weak spots" daily drill (pages/skills.html)
 *
 * 1. Loads the student's skill stats and Leitner boxes (skill_stats).
 * 2. pickDrillSkills() chooses up to 4 skills: due reviews, then the weakest,
 *    then level starters (?focus=<skill> from a readiness link goes first).
 * 3. A 3-minute round, one question at a time, checked straight away; a wrong
 *    answer shows the right one (learning first, no penalty beyond the box).
 * 4. nextReview() moves each skill through the boxes; skill_drill_finish saves
 *    the boxes and awards XP once per day through the normal XP system.
 * Gated by the weak_spot_drills feature switch (shared/featureFlags.js paths).
 */
import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { practiceStarted, practiceEnded } from './feedback.js';
import { finishDrill, loadSkillStats, logSkillAnswers, todayIst } from './skillData.js';
import { esc } from './skillsView.js';
import {
  DRILL_SECONDS,
  GRADUATED_BOX,
  buildDrillQueue,
  drillOutcomes,
  isDrillable,
  nextReview,
  pickDrillSkills,
  skillLabel,
} from '../shared/skills.js';

const $ = (id) => document.getElementById(id);
const state = { profile: null, data: null, skills: [], run: null };

function whyText(key) {
  const srs = (state.data?.srs || []).find((r) => r.skill_key === key);
  const stat = (state.data?.skills || []).find((s) => s.skill_key === key);
  if (srs) return `Review · box ${Number(srs.box) + 1} of ${GRADUATED_BOX + 1}`;
  if (stat && stat.attempts >= 3) return `${Math.round(stat.accuracy * 100)}% right so far`;
  return 'New for your level';
}

function renderIntro() {
  const list = $('wd-skill-list');
  if (!state.skills.length) {
    list.innerHTML = '<li>All your skills are fast and accurate. Come back tomorrow for reviews!</li>';
    $('wd-start').disabled = true;
    return;
  }
  list.innerHTML = state.skills
    .map((k) => `<li><strong>${esc(skillLabel(k))}</strong><span class="wd-why">${esc(whyText(k))}</span></li>`)
    .join('');
  $('wd-start').disabled = false;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

function showQuestion() {
  const run = state.run;
  if (run.index >= run.queue.length) run.queue.push(...buildDrillQueue(state.skills, 20));
  const q = run.queue[run.index];
  $('wd-question').textContent = q.text;
  $('wd-skill-name').textContent = skillLabel(q.skill_key);
  $('wd-count').textContent = `${run.answers.length} answered`;
  $('wd-answer').value = '';
  $('wd-answer').disabled = false;
  $('wd-answer').focus();
  run.shownAt = performance.now();
}

function tick() {
  const run = state.run;
  if (!run || run.done) return;
  const elapsed = (performance.now() - run.startedAt) / 1000;
  $('wd-clock').textContent = clock(Math.ceil(DRILL_SECONDS - elapsed));
  $('wd-time-fill').style.width = `${Math.min(100, (elapsed / DRILL_SECONDS) * 100)}%`;
  if (elapsed >= DRILL_SECONDS) finish();
}

function start() {
  state.run = {
    queue: buildDrillQueue(state.skills, 40),
    index: 0,
    answers: [],
    startedAt: performance.now(),
    timer: setInterval(tick, 250),
    done: false,
    waiting: false,
  };
  $('wd-intro').hidden = true;
  $('wd-play').hidden = false;
  $('wd-feedback').textContent = '';
  practiceStarted('practice');
  showQuestion();
}

function submitAnswer(e) {
  e.preventDefault();
  const run = state.run;
  if (!run || run.done || run.waiting) return;
  const raw = String($('wd-answer').value || '').trim().replace(/[\s,]/g, '').replace(/^−/, '-');
  if (!/^-?\d{1,12}$/.test(raw)) {
    $('wd-feedback').textContent = 'Type a number.';
    $('wd-feedback').className = 'wd-feedback';
    return;
  }
  const q = run.queue[run.index];
  const correct = Number(raw) === q.answer;
  run.answers.push({ skill_key: q.skill_key, correct, ms: Math.round(performance.now() - run.shownAt) });
  run.index += 1;
  const fb = $('wd-feedback');
  if (correct) {
    fb.textContent = '✓ Right';
    fb.className = 'wd-feedback wd-ok';
    showQuestion();
  } else {
    fb.textContent = `${q.text} = ${q.answer}`;
    fb.className = 'wd-feedback wd-no';
    run.waiting = true;
    $('wd-answer').disabled = true;
    setTimeout(() => {
      run.waiting = false;
      if (!run.done) showQuestion();
    }, 1200);
  }
}

async function finish() {
  const run = state.run;
  if (!run || run.done) return;
  run.done = true;
  clearInterval(run.timer);
  practiceEnded();
  $('wd-play').hidden = true;
  $('wd-done').hidden = false;

  const seconds = Math.min(DRILL_SECONDS, Math.round((performance.now() - run.startedAt) / 1000));
  const correct = run.answers.filter((a) => a.correct).length;
  $('wd-score').textContent = `${correct}/${run.answers.length}`;
  logSkillAnswers('drill', run.answers);

  const today = state.data?.today || todayIst();
  const level = state.data?.level || state.profile.level;
  const srsBy = new Map((state.data?.srs || []).map((r) => [r.skill_key, r]));
  const boxes = drillOutcomes(run.answers).map((o) => ({ skill_key: o.skill_key, outcome: o, ...nextReview(srsBy.get(o.skill_key), o, today, level) }));

  $('wd-result-list').innerHTML = boxes.length
    ? boxes.map((b) => {
      const before = Number(srsBy.get(b.skill_key)?.box) || 0;
      const move = b.graduated ? '🎓 Graduated!' : b.box > before ? `⬆ Up to box ${b.box + 1}` : b.box < before || b.box === 0 ? 'Practise again soon' : 'Same box — keep going';
      return `<li><strong>${esc(skillLabel(b.skill_key))}</strong> · ${b.outcome.correct}/${b.outcome.total} right · ${move}<br><span style="font-size:var(--text-xs);color:var(--text-muted)">Next review ${esc(b.due_on)}</span></li>`;
    }).join('')
    : '<li>No answers this time — try again when you are ready.</li>';

  if (!run.answers.length) { $('wd-save').textContent = 'Nothing to save.'; return; }
  $('wd-save').textContent = 'Saving…';
  try {
    const res = await finishDrill(boxes, correct, run.answers.length, seconds);
    $('wd-xp').textContent = `+${Number(res?.xp) || 0}`;
    $('wd-save').textContent = Number(res?.xp) > 0
      ? 'Saved. XP added to your total.'
      : 'Saved. Today\'s drill XP was already earned — reviews still count!';
  } catch (err) {
    $('wd-save').textContent = state.profile.role === 'student'
      ? `Could not save: ${err.message}`
      : 'Preview only: staff drills are not saved.';
  }
}

async function init() {
  const profile = await requireAuth(['student', 'admin', 'teacher']);
  if (!profile) return;
  state.profile = profile;
  $('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });
  $('wd-start').addEventListener('click', start);
  $('wd-form').addEventListener('submit', submitAnswer);
  $('wd-finish').addEventListener('click', finish);

  try {
    state.data = await loadSkillStats(profile.role === 'student' ? profile.id : null, profile.level);
  } catch (err) {
    state.data = { skills: [], srs: [], trend: [], today: todayIst(), level: profile.level };
    showToast('error', err.message || 'Could not load your skills.');
  }
  const focus = new URLSearchParams(location.search).get('focus');
  state.skills = pickDrillSkills({
    stats: state.data.skills || [],
    srs: state.data.srs || [],
    today: state.data.today || todayIst(),
    level: state.data.level || profile.level,
    focus: focus && isDrillable(focus) ? focus : null,
  });
  renderIntro();
}

init();
