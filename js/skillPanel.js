/**
 * Trendz Tracker — mounts the skill panel into a page (js/skillPanel.js)
 *
 * mountSkillPanel(container, { studentId, level, viewer, canDrill })
 * Loads skill_stats (the database decides who may see whom) and renders
 * js/skillsView.js. The card stays hidden when the viewer has neither the
 * skill_heatmap nor the exam_readiness feature.
 */
import { isFeatureVisible } from './featureFlags.js';
import { loadSkillStats } from './skillData.js';
import { SKILL_PANEL_CSS, esc, jmcwcGroupForLevel, skillPanelHtml } from './skillsView.js';

function ensureCss(doc = document) {
  if (doc.getElementById('skp-css')) return;
  const style = doc.createElement('style');
  style.id = 'skp-css';
  style.textContent = SKILL_PANEL_CSS;
  doc.head.appendChild(style);
}

export async function mountSkillPanel(container, { studentId = null, level = null, viewer = null, canDrill = false } = {}) {
  if (!container) return;
  const card = container.closest('[data-skill-card]') || container;
  if (!isFeatureVisible('skill_heatmap', viewer) && !isFeatureVisible('exam_readiness', viewer)) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  ensureCss();
  container.innerHTML = '<p class="skp-empty">Loading skills…</p>';
  try {
    const data = await loadSkillStats(studentId, level);
    const lvl = data.level || level;
    container.innerHTML = skillPanelHtml(data, {
      level: lvl,
      group: jmcwcGroupForLevel(lvl),
      canDrill: canDrill && isFeatureVisible('weak_spot_drills', viewer),
    });
  } catch (err) {
    container.innerHTML = `<p class="skp-empty">${esc(err.message || 'Could not load skills.')}</p>`;
  }
}
