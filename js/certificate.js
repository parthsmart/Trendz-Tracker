/**
 * Trendz Tracker - certificate (js/certificate.js)
 *
 * /pages/certificate.html?m=<moment id>[&student=<id>]   (migration 62: badges, awards, level-ups)
 * /pages/certificate.html?badge=<key>[&student=<id>]     (older links, still work)
 *
 * With the achievement_sharing switch on, the page reads achievement_share_info and also
 * offers a PNG download, and Share opens the first-name share card for social media. Otherwise it falls back to the
 * `my_profile` badge certificate (print / save as PDF only). The database decides what
 * was earned and when. The certificate carries the full name; share cards do not.
 */

import { requireAuth } from './guard.js';
import { callXpRpc } from './xpRewards.js';
import { buildCertificateModel } from './arenaView.js';
import { celebrateOnce } from './motion.js';
import { isFeatureVisible } from './featureFlags.js';
import {
  canvasToBlob,
  certificateModelFromMoment,
  downloadBlob,
  drawCertificate,
  isCertificateMoment,
  momentFromLegacyBadge,
  shareCardModel,
  shareFileName,
} from './shareCard.js';

const $ = (id) => document.getElementById(id);

async function modelFromShareInfo(viewer, student, momentId, badge) {
  if (!isFeatureVisible('achievement_sharing', viewer)) return null;
  const { loadShareInfo } = await import('./shareDialog.js');
  const info = await loadShareInfo(viewer.role === 'student' ? null : student);
  if (!info) return null;
  const moment = momentId
    ? (info.moments || []).find((m) => m.id === momentId)
    : momentFromLegacyBadge(info, badge);
  if (!moment || !isCertificateMoment(moment)) return null;
  return { ...certificateModelFromMoment(info, moment), key: moment.id, info, moment };
}

async function initCertificatePage() {
  const viewer = await requireAuth(['student', 'teacher', 'admin']);
  if (!viewer) return;
  const params = new URLSearchParams(window.location.search);
  const badge = params.get('badge') || '';
  const momentId = params.get('m') || '';
  const student = params.get('student');
  const status = $('ce-status');
  if (viewer.role !== 'student' && !(student && /^[0-9a-f-]{36}$/i.test(student))) {
    status.textContent = 'Open certificates from a student’s profile.';
    return;
  }
  if (viewer.role !== 'student') {
    $('ce-back').href = `/pages/profile.html?student=${encodeURIComponent(student)}`;
  }

  let model = await modelFromShareInfo(viewer, student, momentId, badge).catch(() => null);
  const rich = Boolean(model);
  if (!model && badge) {
    const data = await callXpRpc('my_profile', viewer.role === 'student' ? {} : { p_student: student });
    model = data ? buildCertificateModel(data, badge) : null;
  }
  if (!model) {
    status.textContent = 'This certificate is not available yet — the achievement has not been earned.';
    return;
  }
  $('ce-name').textContent = model.name;
  $('ce-icon').textContent = model.icon || '🏅';
  $('ce-title').textContent = model.title;
  $('ce-detail').textContent = model.detail;
  $('ce-date').textContent = model.date;
  $('ce-level').textContent = model.level || '—';
  if (model.centre) $('ce-sign').textContent = `Centre Head · ${model.centre}`;
  document.title = `${model.title} certificate - Trendz Tracker`;
  status.hidden = true;
  $('ce-sheet').hidden = false;
  celebrateOnce(`cert_${model.key || badge}`, 'big', $('ce-title'));
  const print = $('ce-print');
  print.disabled = false;
  print.addEventListener('click', () => window.print());

  if (!rich) return;
  const canvas = document.createElement('canvas');
  const ready = drawCertificate(canvas, model).then(() => canvasToBlob(canvas)).catch(() => null);
  const name = shareFileName(model, 'certificate');
  const png = $('ce-png');
  const share = $('ce-share');
  png.hidden = false;
  share.hidden = false;
  png.addEventListener('click', async () => {
    const blob = await ready;
    if (blob) downloadBlob(blob, name);
  });
  // Social posts use the share card (first name + centre), never the full-name certificate.
  share.addEventListener('click', async () => {
    const { openShareDialog } = await import('./shareDialog.js');
    openShareDialog({ model: shareCardModel(model.info, model.moment) });
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initCertificatePage);
}
