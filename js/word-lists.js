import { parseCsvLine, parseCsvToCards } from './csv.js';

const ARTICLES = new Set(['der', 'die', 'das']);

export function normalizeListLemma(value) {
  return String(value || '')
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase('de-DE')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');
}

export function splitArticle(lemma, article = null) {
  const text = String(lemma || '').trim();
  const match = text.match(/^(der|die|das)\s+(.+)$/i);
  return {
    lemma: (match ? match[2] : text).trim(),
    article: article || (match ? match[1].toLowerCase() : null),
  };
}

export function isWordInDeck(item, cards) {
  const parsed = splitArticle(item?.lemma, item?.article);
  const wanted = normalizeListLemma(parsed.lemma);
  if (!wanted) return false;
  return (cards || []).some((card) => {
    const existing = splitArticle(card?.lemma, card?.article);
    if (normalizeListLemma(existing.lemma) !== wanted) return false;
    if ((card?.pos || 'noun') === 'noun' && parsed.article && existing.article) {
      return parsed.article === existing.article;
    }
    return true;
  });
}

function fromColumns(columns, order) {
  const cols = columns.map((value) => String(value || '').trim());
  if (!cols.some(Boolean)) return null;
  let first = cols[0] || '';
  let article = null;
  const leading = first.match(/^(der|die|das)\s+(.+)$/i);
  if (leading) {
    article = leading[1].toLowerCase();
    first = leading[2].trim();
  }
  if (!first) return null;

  // Plain text entries also accept "Haus - خانه" and tab/CSV columns.
  if (cols.length === 1) {
    const split = first.split(/\s+[–—-]\s+/, 2);
    if (split.length === 2) {
      first = split[0].trim();
      const meaning = split[1].trim();
      return { lemma: first, article, plural: null, meaningFa: meaning, meaningEn: null, example: null, order };
    }
  }

  const secondArticle = (cols[1] || '').toLowerCase();
  if (!article && ARTICLES.has(secondArticle)) article = secondArticle;
  const hasPosColumn = ['noun', 'verb', 'adj', 'adjective', 'adv', 'adverb', 'phrase', 'other'].includes(secondArticle);
  const start = ARTICLES.has(secondArticle) || hasPosColumn ? 2 : 1;
  return {
    lemma: first,
    article,
    plural: cols[start] || null,
    meaningFa: cols[start + 1] || null,
    meaningEn: cols[start + 2] || null,
    example: cols[start + 3] || null,
    level: cols[start + 4] || null,
    order,
  };
}

export function parseWordListText(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];

  if (raw.startsWith('{') || raw.startsWith('[')) {
    const json = JSON.parse(raw);
    const source = Array.isArray(json) ? json : (json.items || json.words || json.wordListItems || []);
    if (!Array.isArray(source)) throw new Error('JSON list must contain an items array.');
    return source.map((item, index) => normalizeImportedItem(item, index)).filter((x) => x.lemma);
  }

  const rawLines = raw.split(/\r?\n/).filter((line) => line.trim());
  if (rawLines.length > 2000) throw new Error('A list can contain at most 2000 lines.');
  const firstCells = parseCsvLine(rawLines[0]).map((cell) => cell.trim().toLowerCase());
  if (firstCells.includes('lemma')) {
    return parseCsvToCards(raw).map((card, index) => ({
      lemma: splitArticle(card.lemma, card.article).lemma,
      article: splitArticle(card.lemma, card.article).article,
      plural: card.plural || null,
      pos: card.pos || null,
      meaningFa: card.meaningFa || null,
      meaningEn: card.meaningEn || null,
      example: card.example || card.examples?.[0]?.de || null,
      level: card.level || null,
      order: index,
    }));
  }

  const out = [];
  rawLines.forEach((line, index) => {
    const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const fields = delimiter === ',' ? parseCsvLine(line) : line.split(delimiter);
    const item = fromColumns(fields, index);
    if (item) {
      const parsed = splitArticle(item.lemma, item.article);
      item.lemma = parsed.lemma;
      item.article = parsed.article;
      out.push(item);
    }
  });
  return out;
}

function normalizePos(value) {
  const pos = String(value || '').trim().toLowerCase();
  if (['noun', 'substantiv'].includes(pos)) return 'noun';
  if (pos === 'verb') return 'verb';
  if (['adj', 'adjektiv', 'adjective'].includes(pos)) return 'adj';
  if (['adv', 'adverb'].includes(pos)) return 'adv';
  return null;
}

function normalizeImportedItem(rawItem, index) {
  const item = typeof rawItem === 'string' ? { lemma: rawItem } : rawItem;
  const parsed = splitArticle(item?.lemma, item?.article);
  return {
    lemma: parsed.lemma,
    article: parsed.article,
    plural: item?.plural || null,
    pos: normalizePos(item?.pos),
    meaningFa: item?.meaningFa || null,
    meaningEn: item?.meaningEn || null,
    example: item?.example || item?.examples?.[0]?.de || null,
    topic: item?.topic || null,
    level: item?.level || null,
    notes: item?.notes || null,
    order: Number.isInteger(item?.order) ? item.order : index,
  };
}

export function parseWordListCsvOrJson(text) {
  return parseWordListText(text);
}
