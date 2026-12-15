import {
  getAllCards,
  updateCard,
  addReviewLog,
  deleteReviewLog,
  getReviewLogsSince,
  getSetting,
} from '../db.js';
import {
  RATING,
  schedule,
  formatInterval,
  getStudyDayStart,
  buildReviewQueue,
} from '../srs.js';
import { speakGerman } from '../tts.js';
import { createStudyPrompt, updateDueCountBadge } from '../reminders.js';

let reviewState = {
  allCards: [],
  queue: [],
  mode: 'flashcard', // 'flashcard' | 'type' | 'mc' | 'cloze' | 'article'
  flipped: false,
  feedback: null, // { correct: boolean, message: string }
  reviewedCount: 0,
  lastAction: null,
  isChewing: false,
  isSaving: false,
  loaded: false,
  error: null,
};

async function loadQueue() {
  try {
    const [cards, todayLogs, newPerDay, maxReviewsPerDay] = await Promise.all([
      getAllCards(),
      getReviewLogsSince(getStudyDayStart()),
      getSetting('newPerDay', 10),
      getSetting('maxReviewsPerDay', 100),
    ]);
    reviewState.allCards = cards;
    reviewState.queue = buildReviewQueue(cards, todayLogs, {
      newPerDay,
      maxReviewsPerDay,
    });
    reviewState.flipped = false;
    reviewState.feedback = null;
    reviewState.loaded = true;
    reviewState.error = null;
  } catch (err) {
    reviewState.error = err.message || 'Failed to load review queue.';
    reviewState.loaded = true;
  }
}

async function applyRating(card, rating, rerender) {
  if (reviewState.isSaving) return;
  reviewState.isSaving = true;
  const prevSrs = card.srs;
  const newSrs = schedule(prevSrs, rating, Date.now());
  let cardUpdated = false;
  try {
    await updateCard(card.id, { srs: newSrs });
    cardUpdated = true;
    const logId = await addReviewLog({
      cardId: card.id,
      ts: Date.now(),
      rating,
      prevInterval: prevSrs?.interval ?? 0,
      newInterval: newSrs.interval,
    });
    reviewState.queue.shift();
    reviewState.reviewedCount += 1;
    reviewState.lastAction = { card, prevSrs, logId };
    void updateDueCountBadge();
    reviewState.isSaving = false;
    reviewState.isChewing = true;
    reviewState.flipped = false;
    reviewState.feedback = null;
    rerender();
  } catch (err) {
    reviewState.isSaving = false;
    if (cardUpdated) {
      try {
        await updateCard(card.id, { srs: prevSrs });
      } catch (rollbackError) {
        reviewState.error = `Review save failed (${err.message}); rollback failed (${rollbackError.message}). Refresh to resync.`;
        rerender();
        return;
      }
    }
    reviewState.error = `Failed to save review: ${err.message}`;
    rerender();
  }
}

function escapeRegExp(value) {
  const specialChars = new Set(['\\', '.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']']);
  return [...String(value)].map((char) => specialChars.has(char) ? `\\${char}` : char).join('');
}
function shuffled(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function getDistractors(card, allCards, count = 3) {
  const pool = allCards.filter(
    (c) => c.id !== card.id && (c.meaningFa || c.meaningEn)
  );
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export async function renderReview(container) {
  container.classList.add('review-screen');
  if (!reviewState.loaded) {
    await loadQueue();
  }

  container.innerHTML = '';
  const rerender = () => renderReview(container);

  if (reviewState.error) {
    const errCard = document.createElement('section');
    errCard.className = 'card review-error-card';
    const b = document.createElement('div');
    b.className = 'banner banner-error';
    b.textContent = reviewState.error;
    errCard.appendChild(b);
    container.appendChild(errCard);
    return;
  }

  const pageTitle = document.createElement('h1');
  pageTitle.className = 'screen-title review-page-title';
  pageTitle.textContent = 'Review';
  container.appendChild(pageTitle);
  container.appendChild(await createStudyPrompt(reviewState.queue.length, { isReview: true }));

  // Keep the session tally playful: cards are eaten, not measured with a progress bar.
  const isChewing = reviewState.isChewing;
  reviewState.isChewing = false;

  // Top bar
  const topBar = document.createElement('div');
  topBar.className = 'row-between review-toolbar';

  const countBadge = document.createElement('span');
  countBadge.className = 'badge review-count';
  countBadge.textContent = `${reviewState.queue.length} to gobble · ${reviewState.reviewedCount} gobbled`;

  const btnGroup = document.createElement('div');
  btnGroup.className = 'review-toolbar-actions';
  const optionsMenu = document.createElement('details');
  optionsMenu.className = 'review-options-menu';
  const optionsSummary = document.createElement('summary');
  optionsSummary.setAttribute('aria-label', 'Review options');
  optionsSummary.textContent = '•••';
  const optionsContent = document.createElement('div');
  optionsContent.className = 'review-options-content';
  optionsMenu.append(optionsSummary, optionsContent);
  btnGroup.appendChild(optionsMenu);

  if (reviewState.lastAction) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-sm';
    undoBtn.textContent = 'Undo';
    undoBtn.disabled = reviewState.isSaving;
    undoBtn.onclick = async () => {
      if (reviewState.isSaving) return;
      reviewState.isSaving = true;
      const { card, prevSrs, logId } = reviewState.lastAction;
      try {
        const restored = await updateCard(card.id, { srs: prevSrs });
        if (logId) await deleteReviewLog(logId);
        reviewState.queue.unshift(restored);
        reviewState.reviewedCount = Math.max(0, reviewState.reviewedCount - 1);
        reviewState.lastAction = null;
        void updateDueCountBadge();
        reviewState.isSaving = false;
        reviewState.isChewing = false;
        reviewState.flipped = false;
        reviewState.feedback = null;
        rerender();
      } catch (err) {
        reviewState.isSaving = false;
        reviewState.error = `Undo failed: ${err.message}`;
        rerender();
      }
    };
    optionsContent.appendChild(undoBtn);
  }

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'btn btn-sm';
  refreshBtn.textContent = 'Refresh';
  refreshBtn.disabled = reviewState.isSaving;
  refreshBtn.onclick = async () => {
    reviewState.loaded = false;
    await loadQueue();
    rerender();
  };
  optionsContent.appendChild(refreshBtn);

  topBar.append(countBadge, btnGroup);
  container.appendChild(topBar);

  // Monster status and word-eaten session tally.
  const isHungry = reviewState.queue.length > 0;
  const monsterBar = document.createElement('section');
  monsterBar.className = `card review-mascot ${isHungry ? 'is-hungry' : 'is-full'}${isChewing ? ' is-chewing' : ''}`;
  monsterBar.setAttribute('aria-live', 'polite');

  const monsterFigure = document.createElement('img');
  monsterFigure.className = 'review-mascot-figure';
  monsterFigure.src = './assets/monster-brand.png';
  monsterFigure.alt = isHungry ? 'Hungry green Vokabelmonster' : 'Full and happy green Vokabelmonster';
  monsterFigure.width = 512;
  monsterFigure.height = 467;
  monsterFigure.decoding = 'async';

  const monsterText = document.createElement('div');
  monsterText.className = 'review-mascot-copy';
  const deMsg = document.createElement('div');
  deMsg.className = 'review-mascot-de';
  deMsg.textContent = isHungry
    ? 'Ich habe Hunger! Füttere mich!'
    : 'Satt und glücklich! Gut gemacht!';

  const faMsg = document.createElement('div');
  faMsg.className = 'muted review-mascot-fa';
  faMsg.dir = 'rtl';
  faMsg.textContent = isHungry
    ? 'گرسنه‌ام! با مرور واژه‌ها سیرم کن.'
    : 'سیر و خوشحالم! عالی بود.';

  const biteTally = document.createElement('div');
  biteTally.className = 'review-bites';
  const biteNumber = document.createElement('strong');
  biteNumber.className = 'review-bites-count';
  biteNumber.textContent = String(isHungry ? reviewState.queue.length : reviewState.reviewedCount);
  const biteLabel = document.createElement('span');
  biteLabel.className = 'review-bites-label';
  biteLabel.textContent = isHungry ? 'words to full' : 'words gobbled';
  biteTally.append(biteNumber, biteLabel);

  monsterText.append(deMsg, faMsg, biteTally);
  monsterBar.append(monsterFigure, monsterText);
  container.appendChild(monsterBar);

  // Mode selector
  const modesRow = document.createElement('div');
  modesRow.className = 'chips-row review-mode-row';
  for (const m of [
    { id: 'flashcard', label: 'Flashcard' },
    { id: 'type', label: 'Type' },
    { id: 'mc', label: 'Multiple Choice' },
    { id: 'cloze', label: 'Cloze' },
    { id: 'article', label: 'Article' },
  ]) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip ${reviewState.mode === m.id ? 'active' : ''}`;
    chip.textContent = m.label;
    chip.onclick = () => {
      reviewState.mode = m.id;
      reviewState.flipped = false;
      reviewState.feedback = null;
      rerender();
    };
    modesRow.appendChild(chip);
  }
  optionsContent.appendChild(modesRow);

  if (reviewState.queue.length === 0) {
    const doneCard = document.createElement('section');
    doneCard.className = 'card empty-state review-empty-state';
    const h2 = document.createElement('h2');
    h2.textContent = 'All caught up!';
    const p = document.createElement('p');
    p.className = 'muted review-empty-copy';
    p.textContent =
      reviewState.reviewedCount > 0
        ? `Great job! You reviewed ${reviewState.reviewedCount} card(s) in this session.`
        : 'No cards due right now. Add more words or come back later!';
    doneCard.append(h2, p);
    container.appendChild(doneCard);
    return;
  }

  const card = reviewState.queue[0];

  // Determine effective mode (fallback if card lacks required data)
  let effectiveMode = reviewState.mode;
  if (effectiveMode === 'article' && !card.article) {
    effectiveMode = 'flashcard';
  }
  if (
    effectiveMode === 'cloze' &&
    !(card.examples?.[0]?.de && card.examples[0].de.toLowerCase().includes(card.lemma.toLowerCase()))
  ) {
    effectiveMode = 'type';
  }
  if (effectiveMode === 'mc' && reviewState.allCards.length < 2) {
    effectiveMode = 'flashcard';
  }

  const flashcard = document.createElement('section');
  flashcard.className = `card review-flashcard ${reviewState.flipped ? 'is-revealed' : 'is-ready'}`;

  const topCardRow = document.createElement('div');
  topCardRow.className = 'row-between review-card-top';
  const meta = document.createElement('span');
  meta.className = 'muted review-card-meta';
  meta.textContent = [card.pos, card.level].filter(Boolean).join(' · ');

  const speakBtn = document.createElement('button');
  speakBtn.type = 'button';
  speakBtn.className = 'btn btn-sm review-pronounce';
  speakBtn.setAttribute('aria-label', 'Pronounce word');
  speakBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></svg>';
  speakBtn.onclick = () =>
    speakGerman(card.article ? `${card.article} ${card.lemma}` : card.lemma);

  topCardRow.append(meta, speakBtn);
  flashcard.appendChild(topCardRow);

  if (effectiveMode === 'type' || effectiveMode === 'cloze') {
    const promptEl = document.createElement('div');
    promptEl.className = `review-prompt${effectiveMode === 'cloze' ? ' review-prompt-cloze' : ''}`;
    if (effectiveMode === 'cloze') {
      const ex = card.examples[0].de;
      const masked = ex.replace(new RegExp(escapeRegExp(card.lemma), 'i'), '______');

      promptEl.textContent = masked;
    } else {
      promptEl.dir = card.meaningFa ? 'rtl' : 'ltr';
      promptEl.classList.add('review-prompt-meaning');
      promptEl.textContent = card.meaningFa || card.meaningEn || '(No meaning)';
    }
    flashcard.appendChild(promptEl);

    if (reviewState.feedback) {
      const fb = document.createElement('div');
      fb.className = `banner review-feedback ${reviewState.feedback.correct ? 'banner-success' : 'banner-error'}`;
      fb.textContent = reviewState.feedback.message;
      flashcard.appendChild(fb);

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-primary review-primary-action';
      nextBtn.textContent = 'Continue';
      nextBtn.onclick = () =>
        applyRating(
          card,
          reviewState.feedback.correct ? RATING.GOOD : RATING.AGAIN,
          rerender
        );
      flashcard.appendChild(nextBtn);
    } else {
      const form = document.createElement('form');
      const input = document.createElement('input');
      input.className = 'input review-answer-input';
      input.placeholder = 'Type the German word...';
      input.autocomplete = 'off';
      input.autocapitalize = 'none';

      const checkBtn = document.createElement('button');
      checkBtn.type = 'submit';
      checkBtn.className = 'btn btn-primary review-primary-action';
      checkBtn.textContent = 'Check';

      form.className = 'review-answer-form';
      form.onsubmit = (e) => {
        e.preventDefault();
        const ans = input.value.trim().toLowerCase();
        const target = card.lemma.trim().toLowerCase();
        const ok = ans === target;
        reviewState.feedback = {
          correct: ok,
          message: ok ? `Correct! (${card.lemma})` : `Wrong — answer: ${card.lemma}`,
        };
        rerender();
      };
      form.append(input, checkBtn);
      flashcard.appendChild(form);
    }

    container.appendChild(flashcard);
    return;
  }

  if (effectiveMode === 'article') {
    const lemmaEl = document.createElement('div');
    lemmaEl.className = 'review-lemma-prompt';
    lemmaEl.textContent = card.lemma;
    flashcard.appendChild(lemmaEl);

    if (reviewState.feedback) {
      const fb = document.createElement('div');
      fb.className = `banner review-feedback ${reviewState.feedback.correct ? 'banner-success' : 'banner-error'}`;
      fb.textContent = reviewState.feedback.message;
      flashcard.appendChild(fb);

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-primary review-primary-action';
      nextBtn.textContent = 'Continue';
      nextBtn.onclick = () =>
        applyRating(
          card,
          reviewState.feedback.correct ? RATING.GOOD : RATING.AGAIN,
          rerender
        );
      flashcard.appendChild(nextBtn);
    } else {
      const row = document.createElement('div');
      row.className = 'review-article-options';
      for (const art of ['der', 'die', 'das']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn review-article-option article-${art}`;
        b.textContent = art;
        b.onclick = () => {
          const ok = art === card.article;
          reviewState.feedback = {
            correct: ok,
            message: ok
              ? `Correct! ${card.article} ${card.lemma}`
              : `Wrong — it is ${card.article} ${card.lemma}`,
          };
          rerender();
        };
        row.appendChild(b);
      }
      flashcard.appendChild(row);
    }

    container.appendChild(flashcard);
    return;
  }

  if (effectiveMode === 'mc') {
    const lemmaEl = document.createElement('div');
    lemmaEl.className = 'review-lemma-prompt';
    lemmaEl.textContent = card.article ? `${card.article} ${card.lemma}` : card.lemma;
    flashcard.appendChild(lemmaEl);

    if (reviewState.feedback) {
      const fb = document.createElement('div');
      fb.className = `banner review-feedback ${reviewState.feedback.correct ? 'banner-success' : 'banner-error'}`;
      fb.textContent = reviewState.feedback.message;
      flashcard.appendChild(fb);

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-primary review-primary-action';
      nextBtn.textContent = 'Continue';
      nextBtn.onclick = () =>
        applyRating(
          card,
          reviewState.feedback.correct ? RATING.GOOD : RATING.AGAIN,
          rerender
        );
      flashcard.appendChild(nextBtn);
    } else {
      const distractors = getDistractors(card, reviewState.allCards, 3);
      const options = shuffled([card, ...distractors]);
      const optsWrap = document.createElement('div');
      optsWrap.className = 'review-options';

      for (const opt of options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn review-option';
        b.dir = opt.meaningFa ? 'rtl' : 'ltr';
        b.textContent = opt.meaningFa || opt.meaningEn || opt.lemma;
        b.onclick = () => {
          const ok = opt.id === card.id;
          const correctText = card.meaningFa || card.meaningEn || card.lemma;
          reviewState.feedback = {
            correct: ok,
            message: ok ? 'Correct!' : `Wrong — meaning: ${correctText}`,
          };
          rerender();
        };
        optsWrap.appendChild(b);
      }
      flashcard.appendChild(optsWrap);
    }

    container.appendChild(flashcard);
    return;
  }

  // Default: Flashcard mode
  const lemmaEl = document.createElement('div');
  lemmaEl.className = 'card-word';
  lemmaEl.lang = 'de';

  if (card.article) {
    const art = document.createElement('span');
    art.className = `article article-${card.article}`;
    art.textContent = card.article;
    lemmaEl.appendChild(art);
  }
  const lem = document.createElement('span');
  lem.textContent = card.lemma;
  lemmaEl.appendChild(lem);
  flashcard.appendChild(lemmaEl);

  if (!reviewState.flipped) {
    const flipBtn = document.createElement('button');
    flipBtn.type = 'button';
    flipBtn.className = 'btn btn-primary review-primary-action';
    flipBtn.textContent = 'Show Answer';
    flipBtn.onclick = () => {
      reviewState.flipped = true;
      rerender();
    };
    flashcard.appendChild(flipBtn);
    container.appendChild(flashcard);
    return;
  }

  const divider = document.createElement('hr');
  divider.className = 'review-divider';
  flashcard.appendChild(divider);

  if (card.meaningFa) {
    const fa = document.createElement('div');
    fa.className = 'card-word-meaning-fa';
    fa.dir = 'rtl';

    fa.textContent = card.meaningFa;
    flashcard.appendChild(fa);
  }

  if (card.meaningEn) {
    const en = document.createElement('div');
    en.className = 'muted review-detail review-detail-en';
    en.textContent = card.meaningEn;
    flashcard.appendChild(en);
  }

  if (card.plural) {
    const pl = document.createElement('div');
    pl.className = 'muted review-detail';
    pl.textContent = `Plural: ${card.plural}`;
    flashcard.appendChild(pl);
  }

  if (card.examples && card.examples.length > 0) {
    const ex = document.createElement('div');
    ex.className = 'muted review-detail review-detail-example';
    ex.textContent = `“${card.examples[0].de}”`;
    flashcard.appendChild(ex);
  }

  if (card.notes) {
    const notes = document.createElement('div');
    notes.className = 'muted review-detail';
    notes.textContent = card.notes;
    flashcard.appendChild(notes);
  }

  container.appendChild(flashcard);

  const ratingsGrid = document.createElement('div');
  ratingsGrid.className = 'grid-2 review-ratings';

  const buttons = [
    { label: 'Again', rating: RATING.AGAIN, cls: 'btn btn-danger' },
    { label: 'Hard', rating: RATING.HARD, cls: 'btn' },
    { label: 'Good', rating: RATING.GOOD, cls: 'btn btn-primary' },
    { label: 'Easy', rating: RATING.EASY, cls: 'btn' },
  ];

  const ratingIcons = {
    again: '<path d="M3 11a9 9 0 1 1 2.2 6"/><path d="M3 4v7h7"/>',
    hard: '<path d="M3 12h18"/><path d="M6 8v8M4 9v6M18 8v8M20 9v6"/>',
    good: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
    easy: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z"/>',
  };
  const now = Date.now();
  for (const b of buttons) {
    const preview = schedule(card.srs, b.rating, now);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `${b.cls} review-rating-button`;
    btn.dataset.rating = b.label.toLowerCase();
    btn.disabled = reviewState.isSaving;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = ratingIcons[b.label.toLowerCase()];
    const label = document.createElement('span');
    label.className = 'review-rating-label';
    label.textContent = b.label;
    const interval = document.createElement('span');
    interval.className = 'review-rating-interval';
    interval.textContent = formatInterval(preview.interval);
    btn.append(icon, label, interval);
    btn.onclick = () => applyRating(card, b.rating, rerender);
    ratingsGrid.appendChild(btn);
  }

  container.appendChild(ratingsGrid);
}
