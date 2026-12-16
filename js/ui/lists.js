import {
  getAllCards, getAllWordLists, getWordListItems, createWordList, updateWordList,
  updateWordListItem, deleteWordListItem, deleteWordList, addCard, deleteCard, getCardById, getDictCache,
  setDictCache, getSetting, exportWordListShare, replaceWordListItems,
} from '../db.js';
import { lookupWord } from '../dictionary.js';
import { speakGerman } from '../tts.js';
import { isWordInDeck, parseWordListText, splitArticle, validateGoetheList } from '../word-lists.js';

const LEVELS = [
  { level: 'A1', name: 'Goethe A1', label: 'Beginner' },
  { level: 'A2', name: 'Goethe A2', label: 'Elementary' },
  { level: 'B1', name: 'Goethe B1', label: 'Intermediate' },
];
const PAGE_SIZE = 50;
const state = { listId: null, createOpen: false, showImportChooser: false, editingList: false, search: '', statusFilter: 'all', topicFilter: 'all', page: 1, multi: false, selected: new Set(), confirm: null, editingItem: null, parsed: null, busy: false, pendingLevelImport: null };

function button(label, action, cls = 'btn btn-sm') {
  const el = document.createElement('button');
  el.type = 'button'; el.className = cls; el.textContent = label; el.onclick = action;
  return el;
}

function toast(message, error = false, undo = null) {
  document.querySelector('.list-toast')?.remove();
  const el = document.createElement('div'); el.className = `list-toast${error ? ' error' : ''}`;
  el.setAttribute('role', 'status');
  const text = document.createElement('span'); text.textContent = message; el.appendChild(text);
  if (undo) {
    const action = button('Undo', async () => { action.disabled = true; try { await undo(); toast('Added words were undone.'); } catch (e) { toast(`Undo failed: ${e.message}`, true); } });
    el.appendChild(action);
  }
  document.body.appendChild(el);
  setTimeout(() => el.remove(), undo ? 7000 : 3800);
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareList(list) {
  const data = await exportWordListShare(list.id);
  const file = new File([JSON.stringify(data, null, 2)], `${list.name.replace(/[^\p{L}\p{N}-]+/gu, '-')}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: list.name, files: [file] });
  else downloadJson(file.name, data);
}

function baseCard(title) {
  const el = document.createElement('section'); el.className = 'card';
  const h2 = document.createElement('h2'); h2.textContent = title; el.appendChild(h2); return el;
}

function makeInput(labelText, value = '', opts = {}) {
  const wrap = document.createElement('div'); wrap.className = 'field';
  const label = document.createElement('label'); label.textContent = labelText;
  const input = opts.multiline ? document.createElement('textarea') : document.createElement('input');
  input.className = opts.multiline ? 'textarea' : 'input'; input.value = value || '';
  if (opts.placeholder) input.placeholder = opts.placeholder;
  if (opts.rtl) input.dir = 'rtl';
  wrap.append(label, input); return { wrap, input };
}

function normalizeItems(items) {
  return items.map((item, index) => {
    const parsed = splitArticle(item.lemma, item.article);
    return { ...item, lemma: parsed.lemma, article: parsed.article || null, order: index };
  }).filter((item) => item.lemma);
}

export async function renderLists(container) {
  const rerender = () => renderLists(container);
  container.classList.add('lists-screen');
  container.classList.toggle('list-detail-container', state.listId !== null);
  container.innerHTML = '';
  if (state.listId !== null) {
    const list = (await getAllWordLists()).find((entry) => entry.id === state.listId);
    if (!list) { state.listId = null; return rerender(); }
    await renderListDetail(container, list, rerender);
    return;
  }

  const lists = await getAllWordLists();
  const cards = await getAllCards();
  const pageTitle = document.createElement('h1'); pageTitle.className = 'screen-title lists-page-title'; pageTitle.textContent = 'Word lists';
  container.appendChild(pageTitle);
  renderLevelLibrary(container, lists, cards, rerender);

  const header = document.createElement('div'); header.className = 'row-between list-header';
  const title = document.createElement('h2'); title.textContent = 'My lists'; title.className = 'lists-title';
  header.appendChild(title);
  container.appendChild(header);
  if (state.createOpen) renderCreateForm(container, rerender);

  const regularLists = lists.filter((list) => !LEVELS.some((entry) => entry.level === list.level));
  if (!regularLists.length) {
    const empty = baseCard('No personal lists yet'); const p = document.createElement('p'); p.className = 'empty-state';
    p.textContent = 'Create a personal list or open a Goethe level list above.'; empty.appendChild(p); container.appendChild(empty);
  }
  for (const list of regularLists) {
    const items = await getWordListItems(list.id);
    const added = items.filter((item) => isWordInDeck(item, cards)).length;
    const card = document.createElement('section'); card.className = 'card list-summary';
    const top = document.createElement('div'); top.className = 'row-between';
    const name = document.createElement('button'); name.type = 'button'; name.className = 'list-title-link'; name.textContent = list.name;
    name.onclick = () => { state.listId = list.id; state.search = ''; state.statusFilter = 'all'; state.topicFilter = 'all'; state.page = 1; state.multi = false; state.selected.clear(); rerender(); };
    top.appendChild(name); card.appendChild(top);
    const source = document.createElement('p'); source.className = 'muted list-source'; source.textContent = `${items.length.toLocaleString()} words`; card.appendChild(source);
    const addToReview = button('Add to Review', async () => {
      try {
        const [listItems, currentCards] = await Promise.all([getWordListItems(list.id), getAllCards()]);
        const pending = listItems.filter((item) => !isWordInDeck(item, currentCards));
        if (!pending.length) { toast('All words in this list are already in your deck.'); return; }
        state.listId = list.id;
        state.search = ''; state.statusFilter = 'all'; state.topicFilter = 'all'; state.page = 1;
        state.multi = false; state.selected.clear();
        state.confirm = {
          kind: 'add', title: 'all words not yet added',
          itemIds: pending.map((item) => item.id), count: pending.length,
        };
        rerender();
      } catch (error) { toast(`Could not prepare this list: ${error.message}`, true); }
    }, 'btn btn-primary list-review-cta');
    card.appendChild(addToReview);
    const actions = document.createElement('div'); actions.className = 'list-actions';
    actions.append(button('Open list', () => { state.listId = list.id; state.search = ''; state.statusFilter = 'all'; state.topicFilter = 'all'; state.page = 1; state.multi = false; state.selected.clear(); rerender(); }), button('Edit', () => { state.listId = list.id; state.editingList = true; rerender(); }), button('Share list', async () => { try { await shareList(list); toast('List exported.'); } catch (e) { toast(e.message, true); } }));
    actions.append(button('Delete', () => { state.confirm = { kind: 'delete-list', list }; rerender(); }, 'btn btn-danger btn-sm'));
    const manage = document.createElement('details'); manage.className = 'list-manage';
    const manageSummary = document.createElement('summary'); manageSummary.textContent = `${added} added · Manage`;
    manage.append(manageSummary, actions);
    card.appendChild(manage);
    if (state.confirm?.kind === 'delete-list' && state.confirm.list.id === list.id) {
      const confirm = document.createElement('div'); confirm.className = 'list-confirm';
      confirm.append(document.createTextNode(`Delete “${list.name}” and its list items? Added cards stay in Words.`), button('Confirm delete', async () => { await deleteWordList(list.id); state.confirm = null; toast('List deleted.'); rerender(); }, 'btn btn-danger btn-sm'), button('Cancel', () => { state.confirm = null; rerender(); }));
      card.appendChild(confirm);
    }
    container.appendChild(card);
  }

  const homeActions = document.createElement('div');
  homeActions.className = 'list-home-actions';
  const importListButton = button('Import a Goethe list', () => {
    state.showImportChooser = !state.showImportChooser;
    rerender();
  }, 'btn list-global-import');
  importListButton.setAttribute('aria-expanded', String(state.showImportChooser));
  homeActions.append(
    importListButton,
    button(state.createOpen ? 'Close new list' : 'New list', () => {
      state.createOpen = !state.createOpen;
      state.showImportChooser = false;
      state.parsed = null;
      rerender();
    }, 'btn btn-primary list-global-new'),
  );
  if (state.showImportChooser) {
    const chooser = document.createElement('div');
    chooser.className = 'list-level-chooser';
    chooser.setAttribute('role', 'group');
    chooser.setAttribute('aria-label', 'Choose a Goethe list level');
    for (const level of LEVELS) {
      const chooseLevel = button(`${level.level} · ${level.label}`, () => {
        const picker = container.querySelector(`[data-goethe-level="${level.level}"]`);
        state.showImportChooser = false;
        chooser.remove();
        importListButton.setAttribute('aria-expanded', 'false');
        if (picker) picker.click();
        else toast(`${level.level} import is unavailable.`, true);
      }, 'btn list-level-choice');
      chooser.appendChild(chooseLevel);
    }
    homeActions.appendChild(chooser);
  }
  container.appendChild(homeActions);
}

function renderLevelLibrary(container, lists, cards, rerender) {
  const section = document.createElement('section'); section.className = 'level-library';
  const heading = document.createElement('h2'); heading.textContent = 'Goethe vocabulary'; section.appendChild(heading);
  const grid = document.createElement('div'); grid.className = 'level-grid';
  for (const config of LEVELS) {
    const list = lists.find((entry) => entry.level === config.level);
    const card = document.createElement('article'); card.className = 'card level-card'; card.dataset.level = config.level;
    const icon = document.createElement('span'); icon.className = 'level-icon'; icon.textContent = config.level; icon.setAttribute('aria-hidden', 'true');
    const titleStack = document.createElement('div'); titleStack.className = 'level-title-stack';
    const name = document.createElement('h3');
    if (list) {
      const openList = button(config.label, () => {
        state.listId = list.id; state.search = ''; state.statusFilter = 'all'; state.topicFilter = 'all'; state.page = 1; state.multi = false; state.selected.clear(); state.showImportChooser = false; rerender();
      }, 'btn level-open-button');
      name.appendChild(openList);
    } else {
      name.textContent = config.label;
    }
    titleStack.appendChild(name);
    const titleRow = document.createElement('div'); titleRow.className = 'level-card-heading'; titleRow.append(icon, titleStack); card.appendChild(titleRow);
    const summary = document.createElement('p'); summary.className = 'level-count';
    const progress = document.createElement('div'); progress.className = 'level-progress-ring';
    progress.setAttribute('role', 'progressbar'); progress.setAttribute('aria-valuemin', '0');
    const progressValue = document.createElement('span'); progressValue.className = 'level-progress-value';
    progress.appendChild(progressValue);
    const setProgress = (added, total) => {
      const percent = total > 0 ? Math.round((added / total) * 100) : 0;
      progress.style.setProperty('--progress-angle', `${percent * 3.6}deg`);
      progress.setAttribute('aria-valuemax', String(total));
      progress.setAttribute('aria-valuenow', String(added));
      progress.setAttribute('aria-label', `${percent}% of ${config.level} list added to your deck`);
      progressValue.textContent = `${percent}%`;
    };
    setProgress(0, list?.itemCount || 0);
    const counts = document.createElement('div'); counts.className = 'level-progress-row';
    const status = document.createElement('span'); status.className = 'muted';
    if (list) {
      getWordListItems(list.id).then((listItems) => {
        const added = listItems.filter((item) => isWordInDeck(item, cards)).length;
        setProgress(added, listItems.length);
        summary.textContent = `${listItems.length.toLocaleString()} words`;
        status.textContent = `${added.toLocaleString()} in your deck`;
      }).catch((error) => {
        summary.textContent = 'Could not load this list.';
        status.textContent = error.message || 'Check IndexedDB and retry.';
      });
    } else {
      summary.textContent = 'Not imported yet'; status.textContent = 'Import the official JSON list';
    }
    counts.appendChild(progress);
    card.append(counts, summary, status);

    const picker = document.createElement('input'); picker.type = 'file'; picker.accept = '.json,application/json'; picker.dataset.goetheLevel = config.level; picker.hidden = true;
    picker.onchange = async () => {
      const file = picker.files?.[0]; if (!file) return;
      picker.value = '';
      try {
        const data = validateGoetheList(JSON.parse(await file.text()), config.level);
        const parsedItems = normalizeItems(data.words);
        const payload = { level: config.level, name: data.name, source: data.source, items: parsedItems };
        if (list) { state.pendingLevelImport = { ...payload, listId: list.id }; rerender(); }
        else {
          await createWordList(payload.name, payload.source, payload.items, { level: payload.level });
          toast(`${payload.items.length} ${config.level} words imported.`); rerender();
        }
      } catch (error) { toast(`Import failed: ${error.message || String(error)}`, true); }
    };
    card.appendChild(picker);
    const pending = state.pendingLevelImport;
    if (pending?.level === config.level && list?.id === pending.listId) {
      const confirm = document.createElement('div'); confirm.className = 'list-confirm level-replace-confirm';
      const msg = document.createElement('p'); msg.textContent = `Replace ${list.itemCount || 'current'} list items with ${pending.items.length} imported entries? Cards already in Words will not be changed.`;
      confirm.append(msg,
        button('Replace list items', async () => {
          try {
            await replaceWordListItems(list.id, pending.name, pending.source, pending.items, { level: pending.level });
            state.pendingLevelImport = null; toast(`${pending.items.length} ${pending.level} entries replaced.`); rerender();
          } catch (error) { toast(`Replace failed: ${error.message}`, true); }
        }, 'btn btn-primary'),
        button('Cancel', () => { state.pendingLevelImport = null; rerender(); }));
      card.appendChild(confirm);
    }
    grid.appendChild(card);
  }
  section.appendChild(grid);
  container.appendChild(section);
}

function renderCreateForm(container, rerender) {
  const card = baseCard(state.editingList ? 'Edit list details' : 'Create a word list');
  const name = makeInput('List name', '', { placeholder: 'e.g. Menschen A1.1' });
  const source = makeInput('Source', '', { placeholder: 'Book, course, or other source' });
  const text = makeInput('Paste entries (one word per line)', '', { multiline: true, placeholder: 'das Haus, Häuser, خانه\ngehen - رفتن' });
  let importMetadata = {};
  text.input.rows = 7;
  card.append(name.wrap, source.wrap, text.wrap);
  const importLabel = document.createElement('label'); importLabel.className = 'btn list-import-label'; importLabel.textContent = 'Import CSV / JSON';
  const fileInput = document.createElement('input'); fileInput.type = 'file'; fileInput.accept = '.csv,.json,text/csv,application/json'; fileInput.hidden = true;
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0]; if (!file) return;
    try {
      text.input.value = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        const shared = JSON.parse(text.input.value);
        if (shared.name) name.input.value = shared.name;
        if (shared.source) source.input.value = shared.source;
        importMetadata = { level: shared.level || null };
      }
      state.parsed = normalizeItems(parseWordListText(text.input.value)); renderPreview();
    } catch (e) { toast(e.message, true); }
  };
  importLabel.appendChild(fileInput); card.appendChild(importLabel);
  const preview = document.createElement('div'); card.appendChild(preview);
  function renderPreview() {
    preview.innerHTML = '';
    if (!state.parsed) return;
    const p = document.createElement('p'); p.className = 'banner banner-success'; p.textContent = `Preview: ${state.parsed.length} entries. First entries: ${state.parsed.slice(0, 8).map((x) => `${x.article ? `${x.article} ` : ''}${x.lemma}`).join(', ')}`;
    preview.appendChild(p);
  }
  text.input.addEventListener('input', () => { state.parsed = null; });
  card.appendChild(button('Preview entries', () => {
    try {
      const lines = text.input.value.trim().split(/\r?\n/).filter((line) => line.trim());
      if (lines.length > 2000) throw new Error('A list can contain at most 2000 lines.');
      state.parsed = normalizeItems(parseWordListText(text.input.value));
      renderPreview();
    } catch (e) { toast(e.message, true); }
  }, 'btn'));
  const save = button('Save list', async () => {
    try {
      if (!name.input.value.trim()) throw new Error('Please enter a list name.');
      if (!state.parsed) { state.parsed = normalizeItems(parseWordListText(text.input.value)); renderPreview(); }
      const savedCount = state.parsed.length;
      await createWordList(name.input.value, source.input.value, state.parsed, importMetadata);
      state.createOpen = false; state.parsed = null; toast(`${savedCount} words saved.`); rerender();
    } catch (e) { toast(e.message, true); }
  }, 'btn btn-primary');
  save.classList.add('list-save-button'); card.appendChild(save); container.appendChild(card);
  renderPreview();
}

async function renderListDetail(container, list, rerender) {
  const items = await getWordListItems(list.id); const cards = await getAllCards();
  const addedIds = new Set(items.filter((item) => isWordInDeck(item, cards)).map((item) => item.id));
  const top = document.createElement('div'); top.className = 'list-header list-detail-sticky';
  const back = button('← Lists', () => { state.listId = null; state.editingList = false; state.confirm = null; rerender(); });
  const stickyTitle = document.createElement('div'); stickyTitle.className = 'list-sticky-title';
  const stickyName = document.createElement('strong'); stickyName.textContent = list.name;
  const stickyMeta = document.createElement('span'); stickyMeta.className = 'muted'; stickyMeta.textContent = `${addedIds.size.toLocaleString()} / ${items.length.toLocaleString()} added`;
  const stickyProgress = document.createElement('progress'); stickyProgress.className = 'level-progress'; stickyProgress.max = Math.max(1, items.length); stickyProgress.value = addedIds.size;
  stickyTitle.append(stickyName, stickyMeta, stickyProgress); top.append(back, stickyTitle);
  container.appendChild(top);

  if (state.editingList) {
    const edit = baseCard('Edit list'); const name = makeInput('List name', list.name); const source = makeInput('Source', list.source);
    const save = button('Save changes', async () => { if (!name.input.value.trim()) { toast('List name is required.', true); return; } await updateWordList(list.id, { name: name.input.value, source: source.input.value }); state.editingList = false; toast('List updated.'); rerender(); }, 'btn btn-primary');
    edit.append(name.wrap, source.wrap, save, button('Cancel', () => { state.editingList = false; rerender(); })); container.appendChild(edit);
  }

  const header = document.createElement('section'); header.className = 'card list-detail-controls';
  const info = document.createElement('p'); info.className = 'muted'; info.textContent = list.source || 'Goethe-Institut';
  header.appendChild(info);
  const actions = document.createElement('div'); actions.className = 'list-actions';
  actions.append(button(state.multi ? 'Done selecting' : 'Select words', () => { state.multi = !state.multi; state.selected.clear(); rerender(); }),
    button('Add next 20 words', () => {
      const pending = items.filter((item) => !addedIds.has(item.id)).slice(0, 20);
      if (!pending.length) { toast('All words are already in your deck.'); return; }
      state.confirm = { kind: 'add', title: 'next 20 words', itemIds: pending.map((item) => item.id), count: pending.length }; rerender();
    }, 'btn btn-primary'),
    button('Add all to Review', () => {
      const pending = items.filter((item) => !addedIds.has(item.id));
      if (!pending.length) { toast('All words are already in your deck.'); return; }
      state.confirm = { kind: 'add', title: 'all words not yet added', itemIds: pending.map((item) => item.id), count: pending.length }; rerender();
    }),
    button('Edit list', () => { state.editingList = true; rerender(); }),
    button('Share list', async () => { try { await shareList(list); toast('List exported.'); } catch (e) { toast(e.message, true); } }));
  header.appendChild(actions);
  let selectedButton = null;
  if (state.multi) {
    selectedButton = button(`Add selected (${state.selected.size})`, () => {
      const ids = [...state.selected].filter((id) => !addedIds.has(id));
      if (!ids.length) { toast('Select words that are not already added.', true); return; }
      state.confirm = { kind: 'add', title: 'selected words', itemIds: ids, count: ids.length }; rerender();
    }, 'btn btn-primary');
    header.appendChild(selectedButton);
  }
  if (state.confirm?.kind === 'add') {
    const confirm = document.createElement('div'); confirm.className = 'list-confirm';
    const msg = document.createElement('p'); msg.textContent = `Add ${state.confirm.count.toLocaleString()} ${state.confirm.title} to Words? Existing cards will be skipped. New cards become available in Review (daily new-card limits still apply).`;
    confirm.append(msg, button('Confirm add', async () => { const ids = state.confirm.itemIds; state.confirm = null; await addItems(ids, list, items, cards, rerender); }, 'btn btn-primary'), button('Cancel', () => { state.confirm = null; rerender(); })); header.appendChild(confirm);
  }
  container.appendChild(header);

  const tools = document.createElement('div'); tools.className = 'list-tools';
  const search = document.createElement('input'); search.className = 'input'; search.type = 'search'; search.placeholder = 'Search this list'; search.value = state.search;
  search.oninput = () => { state.search = search.value; state.page = 1; renderRows(); };
  const filter = document.createElement('select'); filter.className = 'select';
  [['all', 'All words'], ['not-added', 'Not added yet'], ['added', 'Already added']].forEach(([value, label]) => {
    const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = state.statusFilter === value; filter.appendChild(option);
  });
  filter.onchange = () => { state.statusFilter = filter.value; state.page = 1; renderRows(); };
  const topics = [...new Set(items.map((item) => item.topic).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  tools.append(search, filter);
  if (topics.length) {
    const topicSelect = document.createElement('select'); topicSelect.className = 'select';
    [['all', 'All topics'], ...topics.map((topic) => [topic, topic])].forEach(([value, label]) => {
      const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = state.topicFilter === value; topicSelect.appendChild(option);
    });
    topicSelect.onchange = () => { state.topicFilter = topicSelect.value; state.page = 1; renderRows(); };
    tools.appendChild(topicSelect);
  }
  container.appendChild(tools);
  const rows = document.createElement('section'); rows.className = 'card list-items-scroll'; container.appendChild(rows);

  function renderRows() {
    rows.innerHTML = '';
    const term = state.search.toLocaleLowerCase();
    const visible = items.filter((item) => {
      const isAdded = addedIds.has(item.id);
      if (state.statusFilter === 'not-added' && isAdded) return false;
      if (state.statusFilter === 'added' && !isAdded) return false;
      if (state.topicFilter !== 'all' && item.topic !== state.topicFilter) return false;
      const combined = `${item.lemma} ${item.article || ''} ${item.meaningFa || ''} ${item.meaningEn || ''} ${item.topic || ''}`.toLocaleLowerCase();
      return !term || combined.includes(term);
    });
    if (!visible.length) {
      const p = document.createElement('p'); p.className = 'empty-state';
      p.textContent = addedIds.size === items.length ? 'All list words are already in your deck!' : 'No matching words.';
      rows.appendChild(p); return;
    }
    const shown = visible.slice(0, state.page * PAGE_SIZE);
    for (const item of shown) {
      const isAdded = addedIds.has(item.id);
      const row = document.createElement('article'); row.className = `list-word-row${isAdded ? ' is-added' : ''}`;
      if (state.multi && !isAdded) {
        const select = document.createElement('input'); select.type = 'checkbox'; select.checked = state.selected.has(item.id); select.setAttribute('aria-label', `Select ${item.lemma}`);
        select.onchange = () => { select.checked ? state.selected.add(item.id) : state.selected.delete(item.id); if (selectedButton) selectedButton.textContent = `Add selected (${state.selected.size})`; };
        row.appendChild(select);
      }
      const kind = document.createElement('div'); kind.className = 'list-item-kind';
      if (item.article) {
        const badge = document.createElement('span'); badge.className = `article-${item.article}`; badge.textContent = item.article; kind.appendChild(badge);
      } else {
        const pos = document.createElement('span'); pos.className = 'word-pos-chip'; pos.textContent = item.pos || 'other'; kind.appendChild(pos);
      }
      const text = document.createElement('div'); text.className = 'list-word-text';
      const lemma = document.createElement('div'); lemma.className = 'word-lemma'; lemma.textContent = item.lemma; text.appendChild(lemma);
      if (item.meaningFa) { const meaning = document.createElement('div'); meaning.className = 'list-meaning'; meaning.dir = 'rtl'; meaning.textContent = item.meaningFa; text.appendChild(meaning); }
      if (item.meaningEn) { const en = document.createElement('div'); en.className = 'list-meaning-en muted'; en.textContent = item.meaningEn; text.appendChild(en); }
      if (item.topic) { const topic = document.createElement('span'); topic.className = 'topic-chip'; topic.textContent = item.topic; text.appendChild(topic); }
      const meta = [item.plural, item.example, item.notes].filter(Boolean).join(' · ');
      if (meta) { const note = document.createElement('div'); note.className = 'muted list-item-meta'; note.textContent = meta; text.appendChild(note); }
      row.appendChild(kind);
      row.appendChild(text);
      const rowActions = document.createElement('div'); rowActions.className = 'list-row-actions';
      const speaker = button('🔊', () => { const result = speakGerman(item.lemma); if (!result.ok) toast(result.error, true); }, 'icon-button speaker-btn');
      speaker.setAttribute('aria-label', `Speak ${item.lemma}`); rowActions.appendChild(speaker);
      if (isAdded) { const check = document.createElement('span'); check.className = 'list-added'; check.textContent = '✓'; check.setAttribute('aria-label', 'Already in your deck'); rowActions.appendChild(check); }
      else rowActions.appendChild(button('+', async () => { await addItems([item.id], list, items, cards, rerender); }, 'btn btn-primary list-add-btn'));
      row.appendChild(rowActions);

      const management = document.createElement('div'); management.className = 'list-item-manage';
      management.append(button('Edit', () => { state.editingItem = state.editingItem === item.id ? null : item.id; rerender(); }));
      management.append(button('×', () => { state.confirm = { kind: 'delete-item', item }; rerender(); }, 'btn btn-sm'));
      if (state.confirm?.kind === 'delete-item' && state.confirm.item.id === item.id) {
        management.append(button('Confirm remove', async () => { await deleteWordListItem(item.id, list.id); state.confirm = null; toast('Word removed from list.'); rerender(); }, 'btn btn-danger btn-sm'));
      }
      row.appendChild(management);
      if (state.editingItem === item.id) row.appendChild(renderItemEdit(item, list, rerender));
      rows.appendChild(row);
    }
    if (shown.length < visible.length) {
      rows.appendChild(button(`Show next ${Math.min(PAGE_SIZE, visible.length - shown.length)} words`, () => { state.page++; renderRows(); }, 'btn list-more-btn'));
    }
  }
  renderRows();
}

function renderItemEdit(item, list, rerender) {
  const wrap = document.createElement('div'); wrap.className = 'list-item-edit';
  const lemma = document.createElement('input'); lemma.className = 'input'; lemma.value = item.lemma; lemma.setAttribute('aria-label', 'Lemma');
  const fa = document.createElement('input'); fa.className = 'input'; fa.value = item.meaningFa || ''; fa.dir = 'rtl'; fa.placeholder = 'معنی فارسی';
  const en = document.createElement('input'); en.className = 'input'; en.value = item.meaningEn || ''; en.placeholder = 'English meaning';
  const save = button('Save', async () => { if (!lemma.value.trim()) { toast('Word is required.', true); return; } const entered = splitArticle(lemma.value); const parsed = { lemma: entered.lemma, article: entered.article || item.article }; await updateWordListItem(item.id, { lemma: parsed.lemma, article: parsed.article, meaningFa: fa.value || null, meaningEn: en.value || null }); state.editingItem = null; toast('Word updated.'); rerender(); }, 'btn btn-primary btn-sm');
  wrap.append(lemma, fa, en, save); return wrap;
}

async function getEnrichment(lemma) {
  const cached = await getDictCache(lemma);
  if (cached?.data) return cached.data;
  const mode = await getSetting('dictMode', 'online');
  if (mode === 'offline' || !navigator.onLine) throw new Error('Dictionary offline');
  const result = await lookupWord(lemma);
  await setDictCache(lemma, result);
  return result;
}

async function addItems(ids, list, items, initialCards, rerender) {
  if (state.busy || !ids.length) { if (!ids.length) toast('Select at least one word.', true); return; }
  state.busy = true;
  let added = 0; let existed = 0; let failed = 0;
  const deck = [...initialCards];
  const addedRefs = [];
  const level = list.level || `${list.name} ${list.source}`.match(/\b([ABC][12])(?:\.\d)?\b/i)?.[1]?.toUpperCase() || null;
  try {
    for (let index = 0; index < ids.length; index++) {
      const item = items.find((entry) => entry.id === ids[index]);
      if (!item) continue;
      if (isWordInDeck(item, deck)) { existed++; continue; }
      let enrichment = {};
      let enrichmentFailed = false;
      try { enrichment = await getEnrichment(item.lemma); } catch { failed++; enrichmentFailed = true; }
      const article = item.article || enrichment.article || null;
      const plural = item.plural || enrichment.plural || '';
      const pos = item.pos || enrichment.pos || (article ? 'noun' : 'other');
      const meaningFa = item.meaningFa || enrichment.meaningFa || '';
      const meaningEn = item.meaningEn || enrichment.meaningEn || '';
      const verbForms = enrichment.verbForms || null;
      const missingData = enrichmentFailed || (pos === 'noun' && (!article || !plural)) || (!meaningFa && !meaningEn) || (pos === 'verb' && !verbForms);
      const tags = [...new Set([level, list.name].filter(Boolean))];
      if (missingData) tags.push('needs-review');
      try {
        const card = await addCard({
          lemma: item.lemma, article, pos, plural, meaningFa, meaningEn,
          examples: item.example ? [{ de: item.example }] : (enrichment.examples || []),
          notes: [item.notes, item.topic ? `Topic: ${item.topic}` : null].filter(Boolean).join('\n'),
          level, tags, verbForms,
        });
        deck.push(card); addedRefs.push({ itemId: item.id, cardId: card.id });
        await updateWordListItem(item.id, { cardId: card.id }); added++;
      } catch (error) {
        if (error.code === 'DUPLICATE_LEMMA') existed++;
        else throw error;
      }
      if ((index + 1) % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    state.selected.clear(); state.multi = false;
    const undo = addedRefs.length ? async () => {
      const currentCards = await Promise.all(addedRefs.map((ref) => getCardById(ref.cardId)));
      if (currentCards.some((card) => card && (card.srs?.state !== 'new' || card.srs?.reps > 0))) throw new Error('Some added words have already been reviewed; they were kept.');
      for (const ref of addedRefs) {
        if (await getCardById(ref.cardId)) await deleteCard(ref.cardId);
        await updateWordListItem(ref.itemId, { cardId: null });
      }
      rerender();
    } : null;
    toast(`${added} words added, ${existed} already existed${failed ? `, ${failed} need review` : ''}.`, false, undo);
  } catch (error) { toast(`Add failed: ${error.message}`, true); }
  finally { state.busy = false; rerender(); }
}
