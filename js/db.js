export const DB_NAME = 'vokabelmonster';
export const DB_VERSION = 3;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      const oldVersion = event.oldVersion;

      if (oldVersion < 1) {
        const cards = db.createObjectStore('cards', {
          keyPath: 'id',
          autoIncrement: true,
        });
        cards.createIndex('lemmaNorm', 'lemmaNorm', { unique: true });
        cards.createIndex('srsDue', 'srs.due', { unique: false });
        cards.createIndex('tags', 'tags', { unique: false, multiEntry: true });

        const reviewLog = db.createObjectStore('reviewLog', {
          keyPath: 'id',
          autoIncrement: true,
        });
        reviewLog.createIndex('cardId', 'cardId', { unique: false });
        reviewLog.createIndex('ts', 'ts', { unique: false });

        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('dictCache', { keyPath: 'key' });
      }

      if (oldVersion < 2) {
        const snapshots = db.createObjectStore('snapshots', { keyPath: 'key' });
        const snapshot = { key: 'before-db-v2', createdAt: Date.now(), stores: {} };
        const names = ['cards', 'reviewLog', 'settings', 'dictCache'].filter((name) => db.objectStoreNames.contains(name));
        let remaining = names.length;
        const saveSnapshot = () => { snapshots.put(snapshot); };
        for (const name of names) {
          const request = event.target.transaction.objectStore(name).getAll();
          request.onsuccess = () => {
            snapshot.stores[name] = request.result || [];
            remaining -= 1;
            if (!remaining) saveSnapshot();
          };
        }
        if (!remaining) saveSnapshot();
        db.createObjectStore('wordLists', { keyPath: 'id', autoIncrement: true });
        const items = db.createObjectStore('wordListItems', { keyPath: 'id', autoIncrement: true });
        items.createIndex('listId', 'listId', { unique: false });
      }

      if (oldVersion < 3) {
        // A v2 database may have been created by a build that never added list stores.
        // Snapshot existing learning data in the upgrade transaction before repairing
        // missing stores; existing stores and records are never deleted or replaced.
        if (!db.objectStoreNames.contains('snapshots')) {
          db.createObjectStore('snapshots', { keyPath: 'key' });
        }
        const snapshots = event.target.transaction.objectStore('snapshots');
        const snapshot = { key: `before-db-v3-${Date.now()}`, createdAt: Date.now(), stores: {} };
        const names = ['cards', 'reviewLog', 'settings', 'dictCache'].filter((name) => db.objectStoreNames.contains(name));
        let remaining = names.length;
        const saveSnapshot = () => snapshots.put(snapshot);
        for (const name of names) {
          const request = event.target.transaction.objectStore(name).getAll();
          request.onsuccess = () => {
            snapshot.stores[name] = request.result || [];
            remaining -= 1;
            if (!remaining) saveSnapshot();
          };
        }
        if (!remaining) saveSnapshot();
        if (!db.objectStoreNames.contains('wordLists')) {
          db.createObjectStore('wordLists', { keyPath: 'id', autoIncrement: true });
        }
        if (!db.objectStoreNames.contains('wordListItems')) {
          const items = db.createObjectStore('wordListItems', { keyPath: 'id', autoIncrement: true });
          items.createIndex('listId', 'listId', { unique: false });
        } else {
          const items = event.target.transaction.objectStore('wordListItems');
          if (!items.indexNames.contains('listId')) items.createIndex('listId', 'listId', { unique: false });
        }
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

export async function getSetting(key, fallback = null) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readonly');
    const req = tx.objectStore('settings').get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => reject(req.error);
  });
}

export async function setSetting(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStoreCounts() {
  const db = await openDB();
  const stores = ['cards', 'reviewLog', 'settings', 'dictCache', 'wordLists', 'wordListItems'];
  const counts = {};
  for (const name of stores) {
    counts[name] = await new Promise((resolve, reject) => {
      const tx = db.transaction(name, 'readonly');
      const req = tx.objectStore(name).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return counts;
}

export function normalizeLemma(lemma) {
  return String(lemma || '').trim().toLowerCase();
}

export function createDefaultSrs(now = Date.now()) {
  return {
    due: now,
    interval: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    state: 'new',
    lastReview: null,
  };
}

export async function getAllCards() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readonly');
    const req = tx.objectStore('cards').getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getCardById(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readonly');
    const req = tx.objectStore('cards').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function getCardByLemma(lemma) {
  const norm = normalizeLemma(lemma);
  if (!norm) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readonly');
    const req = tx.objectStore('cards').index('lemmaNorm').get(norm);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function addCard(cardData) {
  const lemma = String(cardData.lemma || '').trim();
  const lemmaNorm = normalizeLemma(lemma);
  if (!lemmaNorm) {
    throw new Error('Lemma is required');
  }

  const existing = await getCardByLemma(lemmaNorm);
  if (existing) {
    const err = new Error(`"${lemma}" is already in your word list.`);
    err.code = 'DUPLICATE_LEMMA';
    throw err;
  }

  const now = Date.now();
  const record = {
    lemma,
    lemmaNorm,
    article: cardData.article || null,
    pos: cardData.pos || 'noun',
    plural: String(cardData.plural || '').trim(),
    meaningFa: String(cardData.meaningFa || '').trim(),
    meaningEn: String(cardData.meaningEn || '').trim(),
    examples: Array.isArray(cardData.examples) ? cardData.examples : [],
    notes: String(cardData.notes || '').trim(),
    tags: Array.isArray(cardData.tags) ? cardData.tags : [],
    level: cardData.level || null,
    verbForms: cardData.verbForms || null,
    createdAt: now,
    srs: cardData.srs || createDefaultSrs(now),
  };

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readwrite');
    const req = tx.objectStore('cards').add(record);
    req.onsuccess = () => resolve({ ...record, id: req.result });
    req.onerror = () => reject(req.error);
  });
}

export async function updateCard(id, patch) {
  const current = await getCardById(id);
  if (!current) {
    throw new Error('Card not found');
  }

  const nextLemma =
    patch.lemma !== undefined ? String(patch.lemma).trim() : current.lemma;
  const nextNorm = normalizeLemma(nextLemma);
  if (!nextNorm) {
    throw new Error('Lemma is required');
  }

  if (nextNorm !== current.lemmaNorm) {
    const existing = await getCardByLemma(nextNorm);
    if (existing && existing.id !== id) {
      const err = new Error(`"${nextLemma}" is already in your word list.`);
      err.code = 'DUPLICATE_LEMMA';
      throw err;
    }
  }

  const updated = {
    ...current,
    ...patch,
    id,
    lemma: nextLemma,
    lemmaNorm: nextNorm,
  };

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readwrite');
    const req = tx.objectStore('cards').put(updated);
    req.onsuccess = () => resolve(updated);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteCard(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cards', 'readwrite');
    tx.objectStore('cards').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDictCache(key) {
  const norm = normalizeLemma(key);
  if (!norm) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('dictCache', 'readonly');
    const req = tx.objectStore('dictCache').get(norm);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function setDictCache(key, data) {
  const norm = normalizeLemma(key);
  if (!norm) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('dictCache', 'readwrite');
    tx.objectStore('dictCache').put({ key: norm, data, ts: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addReviewLog(entry) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reviewLog', 'readwrite');
    const req = tx.objectStore('reviewLog').add(entry);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteReviewLog(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reviewLog', 'readwrite');
    tx.objectStore('reviewLog').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getReviewLogsSince(ts) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reviewLog', 'readonly');
    const index = tx.objectStore('reviewLog').index('ts');
    const range = IDBKeyRange.lowerBound(ts);
    const req = index.getAll(range);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllWordLists() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordLists', 'readonly');
    const req = tx.objectStore('wordLists').getAll();
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    req.onerror = () => reject(req.error);
  });
}

export async function getWordListItems(listId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordListItems', 'readonly');
    const req = tx.objectStore('wordListItems').index('listId').getAll(listId);
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => a.order - b.order));
    req.onerror = () => reject(req.error);
  });
}

export async function getAllWordListItems() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordListItems', 'readonly');
    const req = tx.objectStore('wordListItems').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function createWordList(name, source, items = [], metadata = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('List name is required.');
  if (items.length > 20000) throw new Error('A list can contain at most 20,000 words.');
  const cleanItems = items.filter((item) => String(item?.lemma || '').trim());
  const db = await openDB();
  const now = Date.now();
  const list = await new Promise((resolve, reject) => {
    const tx = db.transaction('wordLists', 'readwrite');
    const record = { name: cleanName, source: String(source || '').trim(), createdAt: now, itemCount: cleanItems.length, ...(metadata.level ? { level: String(metadata.level).toUpperCase() } : {}) };
    const req = tx.objectStore('wordLists').add(record);
    req.onsuccess = () => resolve({ ...record, id: req.result });
    req.onerror = () => reject(req.error);
  });
  for (let offset = 0; offset < cleanItems.length; offset += 200) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('wordListItems', 'readwrite');
      const store = tx.objectStore('wordListItems');
      cleanItems.slice(offset, offset + 200).forEach((item, index) => {
        const lemma = String(item.lemma || '').trim();
        if (!lemma) return;
        store.add({
          listId: list.id, lemma, article: item.article || null, plural: item.plural || null,
          meaningFa: item.meaningFa || null, meaningEn: item.meaningEn || null,
          example: item.example || null, pos: item.pos || null, topic: item.topic || null, notes: item.notes || null,
          order: Number.isInteger(item.order) ? item.order : offset + index, cardId: null,
        });
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Could not save list items.'));
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return list;
}

export async function replaceWordListItems(listId, name, source, items, metadata = {}) {
  const cleanItems = (items || []).filter((item) => String(item?.lemma || '').trim());
  if (cleanItems.length > 20000) throw new Error('A list can contain at most 20,000 words.');
  const db = await openDB();
  const existing = await getWordListItems(listId);
  for (let offset = 0; offset < existing.length; offset += 200) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('wordListItems', 'readwrite');
      existing.slice(offset, offset + 200).forEach((item) => tx.objectStore('wordListItems').delete(item.id));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  }
  for (let offset = 0; offset < cleanItems.length; offset += 200) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('wordListItems', 'readwrite');
      const store = tx.objectStore('wordListItems');
      cleanItems.slice(offset, offset + 200).forEach((item, index) => store.add({
        listId, lemma: String(item.lemma).trim(), article: item.article || null, plural: item.plural || null,
        meaningFa: item.meaningFa || null, meaningEn: item.meaningEn || null, example: item.example || null,
        pos: item.pos || null, topic: item.topic || null, notes: item.notes || null,
        order: Number.isInteger(item.order) ? item.order : offset + index, cardId: null,
      }));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return updateWordList(listId, { name, source, level: metadata.level || null, itemCount: cleanItems.length });
}

export async function updateWordList(id, patch) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordLists', 'readwrite');
    const store = tx.objectStore('wordLists');
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) return reject(new Error('List not found.'));
      const updated = { ...req.result, ...patch, id, name: String(patch.name ?? req.result.name).trim(), source: String(patch.source ?? req.result.source).trim() };
      store.put(updated);
      tx.oncomplete = () => resolve(updated);
    };
    req.onerror = () => reject(req.error);
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateWordListItem(id, patch) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordListItems', 'readwrite');
    const store = tx.objectStore('wordListItems');
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) return reject(new Error('List item not found.'));
      const updated = { ...req.result, ...patch, id, listId: req.result.listId };
      store.put(updated);
      tx.oncomplete = () => resolve(updated);
    };
    req.onerror = () => reject(req.error);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteWordListItem(id, listId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['wordListItems', 'wordLists'], 'readwrite');
    tx.objectStore('wordListItems').delete(id);
    const listStore = tx.objectStore('wordLists');
    const req = listStore.get(listId);
    req.onsuccess = () => { if (req.result) listStore.put({ ...req.result, itemCount: Math.max(0, req.result.itemCount - 1) }); };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteWordList(id) {
  const db = await openDB();
  const items = await getWordListItems(id);
  for (let i = 0; i < items.length; i += 100) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('wordListItems', 'readwrite');
      items.slice(i, i + 100).forEach((item) => tx.objectStore('wordListItems').delete(item.id));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction('wordLists', 'readwrite');
    tx.objectStore('wordLists').delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function exportFullBackup() {
  const [cards, reviewLog, wordLists, wordListItems] = await Promise.all([
    getAllCards(), getReviewLogsSince(0), getAllWordLists(), getAllWordListItems(),
  ]);
  return {
    type: 'vokabelmonster-backup', dbVersion: DB_VERSION, exportedAt: Date.now(),
    cards, reviewLog, wordLists, wordListItems,
  };
}

export async function exportShareList() {
  const cards = await getAllCards();
  const stripped = cards.map((c) => ({
    lemma: c.lemma,
    article: c.article || null,
    pos: c.pos || 'noun',
    plural: c.plural || '',
    meaningFa: c.meaningFa || '',
    meaningEn: c.meaningEn || '',
    examples: c.examples || [],
    notes: c.notes || '',
    tags: c.tags || [],
    level: c.level || null,
    verbForms: c.verbForms || null,
  }));
  return {
    type: 'vokabelmonster-share',
    exportedAt: Date.now(),
    cards: stripped,
  };
}

export async function importCardsMerge(incomingCards, { includeSrs = false } = {}) {
  let added = 0;
  let skipped = 0;
  for (const c of incomingCards) {
    const norm = normalizeLemma(c.lemma);
    if (!norm) {
      skipped++;
      continue;
    }
    const existing = await getCardByLemma(norm);
    if (existing) {
      skipped++;
      continue;
    }
    await addCard({
      ...c,
      srs: includeSrs && c.srs ? c.srs : undefined,
    });
    added++;
  }
  return { added, skipped };
}

export async function exportWordListShare(listId) {
  const list = (await getAllWordLists()).find((entry) => entry.id === listId);
  if (!list) throw new Error('List not found.');
  const items = (await getWordListItems(listId)).map((item) => ({
    lemma: item.lemma, article: item.article || null, plural: item.plural || null,
    meaningFa: item.meaningFa || null, meaningEn: item.meaningEn || null,
    example: item.example || null, pos: item.pos || null, topic: item.topic || null, notes: item.notes || null, order: item.order,
  }));
  return { type: 'vokabelmonster-share-list', exportedAt: Date.now(), name: list.name, source: list.source, level: list.level || null, items };
}

export async function takeAutomaticSnapshot() {
  const [cards, reviewLog, settings, dictCache, wordLists, wordListItems] = await Promise.all([
    getAllCards(), getReviewLogsSince(0), getAllSettings(), getAllFromStore('dictCache'), getAllWordLists(), getAllWordListItems(),
  ]);
  const snapshot = { key: `manual-${Date.now()}`, createdAt: Date.now(), stores: { cards, reviewLog, settings, dictCache, wordLists, wordListItems } };
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite');
    tx.objectStore('snapshots').put(snapshot);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return snapshot;
}

async function getAllFromStore(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, 'readonly');
    const req = tx.objectStore(name).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function getAllSettings() {
  return getAllFromStore('settings');
}

async function importWordLists(lists, items) {
  let added = 0;
  const oldLists = await getAllWordLists();
  for (const list of lists || []) {
    if (oldLists.some((old) => old.name === list.name && old.source === (list.source || ''))) continue;
    const sourceItems = (items || []).filter((item) => item.listId === list.id).sort((a, b) => a.order - b.order);
    const created = await createWordList(list.name, list.source, sourceItems, { level: list.level });
    if (list.createdAt) await updateWordList(created.id, { createdAt: list.createdAt, level: list.level || null });
    added++;
  }
  return added;
}

export async function importFullBackup(data) {
  await takeAutomaticSnapshot();
  const cards = Array.isArray(data?.cards) ? data.cards : [];
  const res = await importCardsMerge(cards, { includeSrs: true });
  const logs = Array.isArray(data?.reviewLog) ? data.reviewLog : [];
  for (const l of logs) {
    if (l && l.cardId && l.ts) {
      await addReviewLog({ cardId: l.cardId, ts: l.ts, rating: l.rating, prevInterval: l.prevInterval ?? 0, newInterval: l.newInterval ?? 0 });
    }
  }
  res.listsAdded = await importWordLists(data?.wordLists, data?.wordListItems);
  return res;
}
