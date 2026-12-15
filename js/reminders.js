import { getAllCards, getReviewLogsSince, getSetting, setSetting } from './db.js';
import { buildReviewQueue, getStudyDayStart } from './srs.js';

export async function getDueCards() {
  const [cards, todayLogs, newPerDay, maxReviewsPerDay] = await Promise.all([
    getAllCards(),
    getReviewLogsSince(getStudyDayStart()),
    getSetting('newPerDay', 10),
    getSetting('maxReviewsPerDay', 100),
  ]);
  return buildReviewQueue(cards, todayLogs, { newPerDay, maxReviewsPerDay });
}

export async function getDueCount() {
  return (await getDueCards()).length;
}

export async function updateDueCountBadge() {
  if (!('setAppBadge' in navigator)) return null;
  try {
    const count = await getDueCount();
    if (count > 0) {
      try { await navigator.setAppBadge(count); } catch { /* Badge permission/API may be unavailable. */ }
    } else if (typeof navigator.clearAppBadge === 'function') {
      try { await navigator.clearAppBadge(); } catch { /* Ignore unsupported badge clearing. */ }
    } else {
      try { await navigator.setAppBadge(0); } catch { /* Ignore unsupported badge clearing. */ }
    }
    return count;
  } catch {
    return null;
  }
}

export async function createStudyPrompt(dueCount, { isReview = false } = {}) {
  const card = document.createElement('section');
  card.className = `card study-prompt ${dueCount > 0 ? 'is-hungry' : 'is-full'}`;
  card.setAttribute('aria-label', 'Daily study reminder');

  const mascot = document.createElement('img');
  mascot.className = 'study-prompt-mascot';
  mascot.src = './assets/monster-brand.png';
  mascot.alt = dueCount > 0 ? 'Hungry Vokabelmonster' : 'Happy Vokabelmonster';
  mascot.width = 512;
  mascot.height = 467;

  const content = document.createElement('div');
  content.className = 'study-prompt-content';
  const message = document.createElement('p');
  message.className = 'study-prompt-message';
  message.dir = 'rtl';
  message.textContent = `امروز ${dueCount} کارت منتظر توست`;
  const start = document.createElement('button');
  start.type = 'button';
  start.className = 'btn btn-primary study-prompt-start';
  start.textContent = 'Start';
  start.onclick = () => {
    if (!isReview) {
      window.location.hash = '#/review';
      return;
    }
    document.querySelector('.review-flashcard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  content.append(message, start);
  card.append(mascot, content);

  let enabled = false;
  let dismissed = false;
  try {
    [enabled, dismissed] = await Promise.all([
      getSetting('reminderEnabled', false),
      getSetting('reminderNudgeDismissed', false),
    ]);
  } catch { /* Keep the prompt available if settings cannot be read. */ }

  if (!enabled && !dismissed) {
    const suggestion = document.createElement('aside');
    suggestion.className = 'reminder-setup-suggestion';
    const text = document.createElement('span');
    text.dir = 'rtl';
    text.textContent = 'یادآور روزانه را از تنظیمات اضافه کن.';
    const link = document.createElement('a');
    link.href = '#/settings';
    link.textContent = 'تنظیم یادآور';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'reminder-suggestion-dismiss';
    close.setAttribute('aria-label', 'بستن پیشنهاد یادآور');
    close.textContent = '×';
    close.onclick = async () => {
      try { await setSetting('reminderNudgeDismissed', true); } catch { /* Dismiss for this view. */ }
      suggestion.remove();
    };
    suggestion.append(text, link, close);
    card.appendChild(suggestion);
  }
  return card;
}
