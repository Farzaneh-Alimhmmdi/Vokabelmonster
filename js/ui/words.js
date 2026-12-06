import {
  getAllCards,
  addCard,
  updateCard,
  deleteCard,
  exportFullBackup,
  setSetting,
} from '../db.js';
import { speakGerman } from '../tts.js';

const DEFAULT_TAGS = [
  'A1',
  'A2',
  'B1',
  'Behörden',
  'Arbeit',
  'Wohnung',
  'Arzt',
  'Alltag',
  'Einkaufen',
  'Verkehr',
];

let state = {
  search: '',
  activeTag: 'ALL',
  activeState: 'ALL',
  editingCard: null,
  showForm: false,
  banner: null,
  confirmDeleteId: null,
  visibleLimit: 50,
};

export function setPendingPrefill(prefillData) {
  state.editingCard = prefillData || null;
  state.showForm = true;
  state.banner = null;
}

function setBanner(type, text) {
  state.banner = text ? { type, text } : null;
}

function renderBanner(container) {
  if (!state.banner) return;
  const div = document.createElement('div');
  div.className = `banner ${state.banner.type === 'error' ? 'banner-error' : 'banner-success'}`;
  div.textContent = state.banner.text;
  container.appendChild(div);
}

function renderForm(container, onDone) {
  const card = state.editingCard;
  const isEdit = Boolean(card && card.id);
  const selectedTags = new Set(card?.tags || []);

  const section = document.createElement('section');
  section.className = 'card';

  const header = document.createElement('div');
  header.className = 'row-between';
  const h2 = document.createElement('h2');
  h2.textContent = isEdit ? 'Edit Word' : 'Add Word';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-sm';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.onclick = () => {
    state.showForm = false;
    state.editingCard = null;
    setBanner(null, '');
    onDone();
  };
  header.append(h2, cancelBtn);
  section.appendChild(header);

  renderBanner(section);

  const form = document.createElement('form');

  const makeField = (labelText, inputEl) => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const label = document.createElement('label');
    label.textContent = labelText;
    wrap.append(label, inputEl);
    return wrap;
  };

  const lemmaInput = document.createElement('input');
  lemmaInput.className = 'input';
  lemmaInput.required = true;
  lemmaInput.placeholder = 'e.g. Haus, gehen, schnell';
  lemmaInput.value = card?.lemma || '';

  const articleSelect = document.createElement('select');
  articleSelect.className = 'select';
  for (const opt of [
    { v: '', t: 'No article' },
    { v: 'der', t: 'der (masculine)' },
    { v: 'die', t: 'die (feminine)' },
    { v: 'das', t: 'das (neuter)' },
  ]) {
    const o = document.createElement('option');
    o.value = opt.v;
    o.textContent = opt.t;
    if ((card?.article || '') === opt.v) o.selected = true;
    articleSelect.appendChild(o);
  }

  const posSelect = document.createElement('select');
  posSelect.className = 'select';
  for (const p of ['noun', 'verb', 'adj', 'adv', 'phrase', 'other']) {
    const o = document.createElement('option');
    o.value = p;
    o.textContent = p;
    if ((card?.pos || 'noun') === p) o.selected = true;
    posSelect.appendChild(o);
  }

  const pluralInput = document.createElement('input');
  pluralInput.className = 'input';
  pluralInput.placeholder = 'e.g. Häuser';
  pluralInput.value = card?.plural || '';

  const levelSelect = document.createElement('select');
  levelSelect.className = 'select';
  for (const lvl of ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']) {
    const o = document.createElement('option');
    o.value = lvl;
    o.textContent = lvl || 'No level';
    if ((card?.level || '') === lvl) o.selected = true;
    levelSelect.appendChild(o);
  }

  const meaningFaInput = document.createElement('input');
  meaningFaInput.className = 'input';
  meaningFaInput.dir = 'rtl';
  meaningFaInput.placeholder = 'معنی فارسی...';
  meaningFaInput.value = card?.meaningFa || '';

  const meaningEnInput = document.createElement('input');
  meaningEnInput.className = 'input';
  meaningEnInput.placeholder = 'English meaning (optional)';
  meaningEnInput.value = card?.meaningEn || '';

  const exDeInput = document.createElement('input');
  exDeInput.className = 'input';
  exDeInput.placeholder = 'Beispielsatz auf Deutsch';
  exDeInput.value = card?.examples?.[0]?.de || '';

  const exFaInput = document.createElement('input');
  exFaInput.className = 'input';
  exFaInput.dir = 'rtl';
  exFaInput.placeholder = 'ترجمه جمله مثال (اختیاری)';
  exFaInput.value = card?.examples?.[0]?.fa || '';

  const notesInput = document.createElement('textarea');
  notesInput.className = 'textarea';
  notesInput.placeholder = 'Notes, grammar hints...';
  notesInput.value = card?.notes || '';

  // Tag picker
  const tagWrap = document.createElement('div');
  tagWrap.className = 'field';
  const tagLabel = document.createElement('label');
  tagLabel.textContent = 'Tags';
  const chipsRow = document.createElement('div');
  chipsRow.className = 'chips-row';

  const allSuggested = Array.from(new Set([...DEFAULT_TAGS, ...selectedTags]));
  const renderChips = () => {
    chipsRow.innerHTML = '';
    for (const tag of allSuggested) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip ${selectedTags.has(tag) ? 'active' : ''}`;
      btn.textContent = tag;
      btn.onclick = () => {
        if (selectedTags.has(tag)) selectedTags.delete(tag);
        else selectedTags.add(tag);
        renderChips();
      };
      chipsRow.appendChild(btn);
    }
  };
  renderChips();

  const customTagRow = document.createElement('div');
  customTagRow.className = 'row-between words-custom-tag-row';
  const customTagInput = document.createElement('input');
  customTagInput.className = 'input';
  customTagInput.placeholder = 'Add custom tag...';
  const addTagBtn = document.createElement('button');
  addTagBtn.type = 'button';
  addTagBtn.className = 'btn btn-sm';
  addTagBtn.textContent = 'Add';
  addTagBtn.onclick = () => {
    const val = customTagInput.value.trim();
    if (!val) return;
    if (!allSuggested.includes(val)) allSuggested.push(val);
    selectedTags.add(val);
    customTagInput.value = '';
    renderChips();
  };
  customTagRow.append(customTagInput, addTagBtn);
  tagWrap.append(tagLabel, chipsRow, customTagRow);

  const row1 = document.createElement('div');
  row1.className = 'grid-2';
  row1.append(
    makeField('Article', articleSelect),
    makeField('Part of speech', posSelect)
  );

  const row2 = document.createElement('div');
  row2.className = 'grid-2';
  row2.append(
    makeField('Plural', pluralInput),
    makeField('Level', levelSelect)
  );

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'btn btn-primary words-form-submit';
  submitBtn.textContent = isEdit ? 'Save Changes' : 'Save Word';

  form.append(
    makeField('German Word (Lemma) *', lemmaInput),
    row1,
    row2,
    makeField('Persian Meaning', meaningFaInput),
    makeField('English Meaning', meaningEnInput),
    makeField('Example (German)', exDeInput),
    makeField('Example (Persian)', exFaInput),
    tagWrap,
    makeField('Notes', notesInput),
    submitBtn
  );

  form.onsubmit = async (e) => {
    e.preventDefault();
    const examples = [];
    if (exDeInput.value.trim()) {
      examples.push({
        de: exDeInput.value.trim(),
        fa: exFaInput.value.trim() || undefined,
      });
    }

    const payload = {
      lemma: lemmaInput.value.trim(),
      article: articleSelect.value || null,
      pos: posSelect.value || 'noun',
      plural: pluralInput.value.trim(),
      level: levelSelect.value || null,
      meaningFa: meaningFaInput.value.trim(),
      meaningEn: meaningEnInput.value.trim(),
      examples,
      notes: notesInput.value.trim(),
      tags: Array.from(selectedTags),
      verbForms: card?.verbForms || null,
    };

    try {
      if (isEdit) {
        await updateCard(card.id, payload);
        setBanner('success', `"${payload.lemma}" updated.`);
      } else {
        await addCard(payload);
        setBanner('success', `"${payload.lemma}" added.`);
      }
      state.showForm = false;
      state.editingCard = null;
      onDone();
    } catch (err) {
      setBanner('error', err.message || 'Could not save word.');
      onDone();
    }
  };

  section.appendChild(form);
  container.appendChild(section);
}

export async function renderWords(container) {
  container.classList.add('words-screen');
  container.innerHTML = '';

  const rerender = () => renderWords(container);

  if (state.showForm) {
    renderForm(container, rerender);
    return;
  }

  let cards = [];
  try {
    cards = await getAllCards();
  } catch (err) {
    setBanner('error', `Failed to load words: ${err.message}`);
  }

  // Header card
  const topCard = document.createElement('section');
  topCard.className = 'card';

  const topRow = document.createElement('div');
  topRow.className = 'row-between';
  const title = document.createElement('h2');
  title.className = 'words-title';
  title.textContent = 'My words';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-primary words-fab';
  addBtn.setAttribute('aria-label', 'Add word');
  addBtn.textContent = '+';
  addBtn.onclick = () => {
    state.editingCard = null;
    state.showForm = true;
    setBanner(null, '');
    rerender();
  };

  const backupBtn = document.createElement('button');
  backupBtn.type = 'button';
  backupBtn.className = 'btn btn-sm';
  backupBtn.textContent = 'Backup now';
  backupBtn.onclick = async () => {
    try {
      const data = await exportFullBackup();
      const content = JSON.stringify(data, null, 2);
      const filename = `vokabelmonster-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File([content], filename, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'Vokabelmonster Backup', files: [file] });
      } else {
        const blob = new Blob([content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
      await setSetting('lastBackupTs', Date.now());
      setBanner('success', 'Backup created!');
      rerender();
    } catch (err) {
      setBanner('error', `Backup failed: ${err.message}`);
      rerender();
    }
  };

  const btnGroup = document.createElement('div');
  btnGroup.className = 'words-header-actions';
  btnGroup.appendChild(backupBtn);

  topRow.append(title, btnGroup);
  topCard.appendChild(topRow);
  const wordsCount = document.createElement('p');
  wordsCount.className = 'words-count';
  wordsCount.textContent = `${cards.length.toLocaleString()} ${cards.length === 1 ? 'word' : 'words'}`;
  topCard.appendChild(wordsCount);

  renderBanner(topCard);

  // Search input (created once, filters in-memory into listContainer)
  const searchInput = document.createElement('input');
  searchInput.className = 'input';
  searchInput.type = 'search';
  searchInput.autocomplete = 'off';
  searchInput.setAttribute('autocorrect', 'off');
  searchInput.autocapitalize = 'off';
  searchInput.spellcheck = false;
  searchInput.placeholder = 'Search words, meanings, notes...';
  searchInput.value = state.search;
  const searchWrap = document.createElement('div');
  searchWrap.className = 'words-search';
  const searchIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  searchIcon.setAttribute('viewBox', '0 0 24 24');
  searchIcon.setAttribute('aria-hidden', 'true');
  searchIcon.classList.add('words-search-icon');
  searchIcon.innerHTML = '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>';
  const clearSearch = document.createElement('button');
  clearSearch.type = 'button';
  clearSearch.className = 'words-search-clear';
  clearSearch.setAttribute('aria-label', 'Clear word search');
  clearSearch.textContent = '×';
  clearSearch.hidden = !searchInput.value;
  searchWrap.append(searchIcon, searchInput, clearSearch);
  topCard.appendChild(searchWrap);

  const listContainer = document.createElement('div');
  let wordsDebounce = null;

  const renderListOnly = () => {
    listContainer.innerHTML = '';
    const q = state.search.trim().toLowerCase();
    const filtered = cards.filter((c) => {
      const cardState = c.srs?.state || 'new';
      if (state.activeState !== 'ALL' && cardState !== state.activeState.toLowerCase()) return false;
      if (state.activeTag !== 'ALL' && !(c.tags || []).includes(state.activeTag)) {
        return false;
      }
      if (!q) return true;
      return (
        (c.lemma || '').toLowerCase().includes(q) ||
        (c.meaningFa || '').toLowerCase().includes(q) ||
        (c.meaningEn || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
      );
    });

    const listCard = document.createElement('section');
    listCard.className = 'card words-list-card';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        cards.length === 0
          ? 'No words yet. Tap "+ Add Word" to add your first German word!'
          : 'No words match your search or tag filter.';
      listCard.appendChild(empty);
      listContainer.appendChild(listCard);
      return;
    }

    const visibleCards = filtered.slice(0, state.visibleLimit);
    for (const card of visibleCards) {
      const item = document.createElement('div');
      item.className = 'word-item';

      const kind = document.createElement('div');
      kind.className = 'word-kind';
      if (card.article) {
        const art = document.createElement('span');
        art.className = `article-${card.article}`;
        art.textContent = card.article;
        kind.appendChild(art);
      } else {
        const pos = document.createElement('span');
        pos.className = 'word-pos-chip';
        pos.textContent = card.pos || 'other';
        kind.appendChild(pos);
      }

      const content = document.createElement('div');
      content.className = 'word-row-content';
      const lemmaWrap = document.createElement('div');
      lemmaWrap.className = 'word-lemma';
      const lem = document.createElement('span');
      lem.textContent = card.lemma;
      lemmaWrap.appendChild(lem);
      if (card.plural) {
        const pl = document.createElement('span');
        pl.className = 'word-plural muted';
        pl.textContent = ` (Pl. ${card.plural})`;
        lemmaWrap.appendChild(pl);
      }
      content.appendChild(lemmaWrap);

      if (card.meaningFa) {
        const fa = document.createElement('div');
        fa.className = 'word-meaning-fa';
        fa.dir = 'rtl';
        fa.textContent = card.meaningFa;
        content.appendChild(fa);
      }
      if (card.meaningEn) {
        const en = document.createElement('div');
        en.className = 'word-meaning-en muted';
        en.textContent = card.meaningEn;
        content.appendChild(en);
      }

      const side = document.createElement('div');
      side.className = 'word-row-side';
      const speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'icon-button words-speaker';
      speakBtn.setAttribute('aria-label', `Pronounce ${card.lemma}`);
      speakBtn.textContent = '🔊';
      speakBtn.onclick = () =>
        speakGerman(card.article ? `${card.article} ${card.lemma}` : card.lemma);
      const srsState = card.srs?.state || 'new';
      const status = document.createElement('span');
      status.className = `word-status-dot state-${['new', 'learning', 'review'].includes(srsState) ? srsState : 'new'}`;
      status.setAttribute('aria-label', `Card state: ${srsState}`);
      side.append(speakBtn, status);

      item.append(kind, content, side);

      if (card.tags && card.tags.length > 0) {
        const tagsRow = document.createElement('div');
        tagsRow.className = 'chips-row words-tags';
        for (const tag of card.tags) {
          const badge = document.createElement('span');
          badge.className = 'badge';
          badge.textContent = tag;
          tagsRow.appendChild(badge);
        }
        item.appendChild(tagsRow);
      }

      const actions = document.createElement('div');
      actions.className = 'word-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.onclick = () => {
        state.editingCard = card;
        state.showForm = true;
        setBanner(null, '');
        rerender();
      };
      actions.appendChild(editBtn);

      if (state.confirmDeleteId === card.id) {
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-danger btn-sm';
        confirmBtn.textContent = 'Confirm Delete';
        confirmBtn.onclick = async () => {
          try {
            await deleteCard(card.id);
            state.confirmDeleteId = null;
            setBanner('success', `"${card.lemma}" deleted.`);
            rerender();
          } catch (err) {
            setBanner('error', `Delete failed: ${err.message}`);
            rerender();
          }
        };
        const cancelDelBtn = document.createElement('button');
        cancelDelBtn.type = 'button';
        cancelDelBtn.className = 'btn btn-sm';
        cancelDelBtn.textContent = 'Cancel';
        cancelDelBtn.onclick = () => {
          state.confirmDeleteId = null;
          renderListOnly();
        };
        actions.append(confirmBtn, cancelDelBtn);
      } else {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger btn-sm';
        delBtn.textContent = 'Delete';
        delBtn.onclick = () => {
          state.confirmDeleteId = card.id;
          renderListOnly();
        };
        actions.appendChild(delBtn);
      }
      const manage = document.createElement('details');
      manage.className = 'word-manage';
      manage.open = state.confirmDeleteId === card.id;
      const manageSummary = document.createElement('summary');
      manageSummary.textContent = 'Manage word';
      manage.append(manageSummary, actions);
      item.appendChild(manage);
      listCard.appendChild(item);
    }

    listContainer.appendChild(listCard);

    if (filtered.length > state.visibleLimit) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'btn words-load-more';
      moreBtn.textContent = `Load more (${filtered.length - state.visibleLimit} remaining)`;
      moreBtn.onclick = () => {
        state.visibleLimit += 50;
        renderListOnly();
      };
      listContainer.appendChild(moreBtn);
    }
  };

  const triggerFilter = (val) => {
    state.search = val;
    clearTimeout(wordsDebounce);
    wordsDebounce = setTimeout(() => {
      renderListOnly();
    }, 400);
  };

  clearSearch.onclick = () => {
    clearTimeout(wordsDebounce);
    searchInput.value = '';
    clearSearch.hidden = true;
    state.search = '';
    renderListOnly();
    searchInput.focus();
  };

  searchInput.addEventListener('input', (e) => {
    clearSearch.hidden = !e.target.value;
    if (e.isComposing) return;
    triggerFilter(e.target.value);
  });

  searchInput.addEventListener('compositionend', (e) => {
    clearSearch.hidden = !e.target.value;
    triggerFilter(e.target.value);
  });

  const statusFilters = document.createElement('div');
  statusFilters.className = 'chips-row words-filter-row';
  for (const [label, value] of [['All', 'ALL'], ['New', 'NEW'], ['Learning', 'LEARNING'], ['Review', 'REVIEW']]) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip ${state.activeState === value ? 'active' : ''}`;
    chip.textContent = label;
    chip.onclick = () => { state.activeState = value; rerender(); };
    statusFilters.appendChild(chip);
  }
  topCard.appendChild(statusFilters);

  const usedTags = new Set();
  for (const c of cards) for (const tag of c.tags || []) usedTags.add(tag);
  if (usedTags.size > 0) {
    const tagDetails = document.createElement('details');
    tagDetails.className = 'words-tag-filter';
    const tagSummary = document.createElement('summary');
    tagSummary.textContent = state.activeTag === 'ALL' ? 'Filter by tag' : `Tag: ${state.activeTag}`;
    const tagRow = document.createElement('div');
    tagRow.className = 'chips-row words-tag-row';
    const addTagChip = (label, value) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `chip ${state.activeTag === value ? 'active' : ''}`;
      chip.textContent = label;
      chip.onclick = () => { state.activeTag = value; rerender(); };
      tagRow.appendChild(chip);
    };
    addTagChip('All tags', 'ALL');
    for (const tag of [...usedTags].sort()) addTagChip(tag, tag);
    tagDetails.append(tagSummary, tagRow);
    topCard.appendChild(tagDetails);
  }

  container.appendChild(topCard);

  container.appendChild(listContainer);
  renderListOnly();
  container.appendChild(addBtn);
}
