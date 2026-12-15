import { lookupWord } from '../dictionary.js';
import { getCardByLemma, getDictCache, setDictCache } from '../db.js';
import { setPendingPrefill } from './words.js';
import { speakGerman } from '../tts.js';
import { createStudyPrompt, getDueCount } from '../reminders.js';

let searchState = {
  query: '',
  loading: false,
  error: null,
  result: null,
  suggestions: [],
  fromCache: false,
  alreadyInList: false,
};

let debounceTimer = null;
let activeController = null;

function renderResults(resultsContainer) {
  resultsContainer.innerHTML = '';

  if (searchState.loading) {
    const loadCard = document.createElement('section');
    loadCard.className = 'card search-state-card search-loading-card';
    const p = document.createElement('p');
    p.className = 'muted search-loading-text';
    p.textContent = 'Searching Wiktionary & MyMemory...';
    loadCard.appendChild(p);
    resultsContainer.appendChild(loadCard);
    return;
  }

  if (searchState.error) {
    const errCard = document.createElement('section');
    errCard.className = 'card search-state-card search-error-card';

    const banner = document.createElement('div');
    banner.className = 'banner banner-error';
    banner.textContent = searchState.error;
    errCard.appendChild(banner);

    if (searchState.suggestions && searchState.suggestions.length > 0) {
      const sugLabel = document.createElement('div');
      sugLabel.className = 'muted search-suggestions-label';
      sugLabel.textContent = 'Did you mean:';
      const sugRow = document.createElement('div');
      sugRow.className = 'chips-row search-suggestions';
      for (const s of searchState.suggestions) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = s;
        chip.onclick = () => {
          const inp = document.querySelector('#app-main input[type="search"]');
          if (inp) inp.value = s;
          runSearch(s, resultsContainer);
        };
        sugRow.appendChild(chip);
      }
      errCard.append(sugLabel, sugRow);
    }

    const manualBtn = document.createElement('button');
    manualBtn.type = 'button';
    manualBtn.className = 'btn btn-primary search-manual-button';
    manualBtn.textContent = 'Add Manually';
    manualBtn.onclick = () => {
      setPendingPrefill({ lemma: searchState.query.trim() });
      window.location.hash = '#/words';
    };

    errCard.append(manualBtn);
    resultsContainer.appendChild(errCard);
    return;
  }

  if (!searchState.result) {
    const emptyCard = document.createElement('section');
    emptyCard.className = 'card empty-state search-empty-state';
    emptyCard.textContent =
      'Search any German word to see its article, plural, Persian meaning, and examples.';
    resultsContainer.appendChild(emptyCard);
    return;
  }

  const r = searchState.result;
  const resCard = document.createElement('section');
  resCard.className = 'card search-result-card';

  const head = document.createElement('div');
  head.className = 'word-head search-result-head';

  const lemmaWrap = document.createElement('div');
  lemmaWrap.className = 'word-lemma search-result-lemma';
  if (r.article) {
    const art = document.createElement('span');
    art.className = `article-${r.article}`;
    art.textContent = `${r.article} `;
    lemmaWrap.appendChild(art);
  }
  const lem = document.createElement('span');
  lem.textContent = r.lemma;
  lemmaWrap.appendChild(lem);

  if (r.plural) {
    const pl = document.createElement('span');
    pl.className = 'muted';
    pl.textContent = ` (Pl. ${r.plural})`;
    lemmaWrap.appendChild(pl);
  }

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = searchState.fromCache ? `${r.pos} · cached` : r.pos;

  const speakBtn = document.createElement('button');
  speakBtn.type = 'button';
  speakBtn.className = 'btn btn-sm';
  speakBtn.setAttribute('aria-label', 'Pronounce word');
  speakBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></svg>';
  speakBtn.onclick = () => speakGerman(r.article ? `${r.article} ${r.lemma}` : r.lemma);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'search-result-actions';
  rightGroup.append(speakBtn, badge);

  head.append(lemmaWrap, rightGroup);
  resCard.appendChild(head);

  if (r.meaningFa) {
    const fa = document.createElement('div');
    fa.className = 'word-meaning-fa search-meaning-fa';
    fa.dir = 'rtl';
    fa.textContent = r.meaningFa;
    resCard.appendChild(fa);
  }

  if (r.meaningEn) {
    const en = document.createElement('div');
    en.className = 'muted search-meaning-en';
    en.textContent = r.meaningEn;
    resCard.appendChild(en);
  }

  if (r.verbForms) {
    const vf = document.createElement('div');
    vf.className = 'muted search-verb-forms';
    vf.textContent = `Verb forms: ${[
      r.verbForms.praeteritum,
      r.verbForms.partizip2,
      r.verbForms.hilfsverb,
    ]
      .filter(Boolean)
      .join(' · ')}`;
    resCard.appendChild(vf);
  }

  if (r.examples && r.examples.length > 0) {
    const exBox = document.createElement('div');
    exBox.className = 'search-examples';
    const exampleHeading = document.createElement('h3');
    exampleHeading.className = 'search-example-heading';
    exampleHeading.textContent = 'Beispiel';
    exBox.appendChild(exampleHeading);
    for (const ex of r.examples) {
      const example = document.createElement('div');
      example.className = 'search-example';
      const german = document.createElement('p');
      german.className = 'search-example-de';
      german.lang = 'de';
      german.textContent = ex.de || '';
      example.appendChild(german);
      if (ex.fa) {
        const persian = document.createElement('p');
        persian.className = 'search-example-fa';
        persian.dir = 'rtl';
        persian.textContent = ex.fa;
        example.appendChild(persian);
      }
      exBox.appendChild(example);
    }
    resCard.appendChild(exBox);
  }

  const footer = document.createElement('div');
  footer.className = 'search-result-footer';

  if (searchState.alreadyInList) {
    const inList = document.createElement('span');
    inList.className = 'badge search-already-added';
    inList.textContent = '✓ Already in your list';
    footer.appendChild(inList);
  } else {
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-primary search-add-button';
    const homeIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    homeIcon.setAttribute('viewBox', '0 0 24 24');
    homeIcon.setAttribute('aria-hidden', 'true');
    homeIcon.innerHTML = '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10z"/><path d="M2 10h20"/>';
    addBtn.append(homeIcon, document.createTextNode('Add to my words'));
    addBtn.onclick = () => {
      setPendingPrefill(r);
      window.location.hash = '#/words';
    };
    footer.appendChild(addBtn);
  }

  resCard.appendChild(footer);
  resultsContainer.appendChild(resCard);
}

async function runSearch(query, resultsContainer) {
  const q = String(query || '').trim();
  searchState.query = q;

  if (activeController) {
    activeController.abort();
    activeController = null;
  }

  if (q.length < 2) {
    searchState.loading = false;
    searchState.error = null;
    searchState.result = null;
    searchState.fromCache = false;
    searchState.alreadyInList = false;
    renderResults(resultsContainer);
    return;
  }

  const controller = new AbortController();
  activeController = controller;

  searchState.loading = true;
  searchState.error = null;
  renderResults(resultsContainer);

  try {
    const cached = await getDictCache(q);
    if (q !== searchState.query) return;

    let data = cached?.data || null;
    let fromCache = Boolean(data);

    if (!data) {
      if (!navigator.onLine) {
        throw new Error('You are offline and this word is not cached.');
      }
      data = await lookupWord(q, controller.signal);
      if (q !== searchState.query) return;
      await setDictCache(q, data);
      fromCache = false;
    }

    const existing = await getCardByLemma(data.lemma);
    if (q !== searchState.query) return;

    searchState.result = data;
    searchState.suggestions = data.suggestions || [];
    searchState.fromCache = fromCache;
    searchState.alreadyInList = Boolean(existing);
    searchState.loading = false;
    renderResults(resultsContainer);
  } catch (err) {
    if (err.name === 'AbortError' || q !== searchState.query) return;
    searchState.loading = false;
    searchState.result = null;
    searchState.suggestions = err.suggestions || [];
    searchState.error = err.message || 'Lookup failed.';
    renderResults(resultsContainer);
  }
}

export async function renderSearch(container) {
  container.classList.add('search-screen');
  container.innerHTML = '';

  const searchCard = document.createElement('section');
  searchCard.className = 'card search-panel';

  const h2 = document.createElement('h1');
  h2.className = 'search-page-title';
  h2.textContent = 'German vocabulary';
  searchCard.appendChild(h2);

  const form = document.createElement('form');
  form.className = 'search-form';

  const input = document.createElement('input');
  input.className = 'input search-input';
  input.type = 'search';
  input.autocomplete = 'off';
  input.setAttribute('autocorrect', 'off');
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.placeholder = 'Type a German word (e.g. Haus, gehen)...';
  input.value = searchState.query;

  const inputWrap = document.createElement('div');
  inputWrap.className = 'search-input-wrap';
  const searchIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  searchIcon.setAttribute('viewBox', '0 0 24 24');
  searchIcon.setAttribute('aria-hidden', 'true');
  searchIcon.classList.add('search-icon');
  searchIcon.innerHTML = '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>';
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'search-clear';
  clearBtn.setAttribute('aria-label', 'Clear search');
  clearBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  clearBtn.hidden = !input.value;
  inputWrap.append(searchIcon, input, clearBtn);

  const resultsContainer = document.createElement('div');
  resultsContainer.className = 'search-results';

  clearBtn.onclick = () => {
    clearTimeout(debounceTimer);
    activeController?.abort();
    searchState.query = '';
    searchState.loading = false;
    searchState.error = null;
    searchState.result = null;
    searchState.suggestions = [];
    searchState.fromCache = false;
    searchState.alreadyInList = false;
    input.value = '';
    clearBtn.hidden = true;
    renderResults(resultsContainer);
    input.focus();
  };

  const scheduleSearch = (val) => {
    searchState.query = val.trim();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runSearch(val, resultsContainer);
    }, 600);
  };

  input.addEventListener('input', (e) => {
    clearBtn.hidden = !e.target.value;
    if (e.isComposing) return;
    scheduleSearch(e.target.value);
  });

  input.addEventListener('compositionend', (e) => {
    clearBtn.hidden = !e.target.value;
    scheduleSearch(e.target.value);
  });

  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.className = 'btn btn-primary search-submit';
  btn.textContent = 'Search';

  form.onsubmit = (e) => {
    e.preventDefault();
    clearTimeout(debounceTimer);
    runSearch(input.value, resultsContainer);
  };

  form.append(inputWrap, btn);
  searchCard.appendChild(form);
  container.append(searchCard);
  try {
    container.appendChild(await createStudyPrompt(await getDueCount()));
  } catch {
    container.appendChild(await createStudyPrompt(0));
  }
  container.appendChild(resultsContainer);

  renderResults(resultsContainer);
}
