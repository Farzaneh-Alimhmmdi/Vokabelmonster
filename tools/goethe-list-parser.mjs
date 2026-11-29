const ARTICLE_RE = /^(der|die|das)\s+/i;
const PAGE_RE = /^(?:\d+|seite(?:\s+\d+)?|goethe-zertifikat(?:\s+.*)?|start deutsch 1(?:\s+.*)?|wortliste\s+(?:a1|a2|b1))$/i;

export function extractAlphabeticalSection(text, level) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const heading = /alphabetische\s+wortliste|alphabetical\s+word\s+list/i;
  const start = lines.findIndex((line) => heading.test(line));
  if (start >= 0) return lines.slice(start + 1).join('\n');
  if (level === 'A1') throw new Error('Could not find the A1 alphabetical word list. Refusing to use the thematic Wortgruppenliste.');
  const generic = lines.findIndex((line) => /^\s*wortliste(?:\s+(?:a1|a2|b1))?\s*$/i.test(line));
  if (generic >= 0) return lines.slice(generic + 1).join('\n');
  throw new Error('Could not find the alphabetical Wortliste section in this PDF.');
}

function cleanPageLine(line) {
  return line
    .replace(/[\u00ad\u2010\u2011]/g, '-')
    .replace(/\s+\d+\s*$/, '')
    .trim();
}

function splitLayoutColumns(line) {
  // pdftotext -layout aligns columns using wide whitespace. Keep ordinary spaces
  // intact so multiword examples and separable verbs are not split.
  return line.split(/\s{3,}/).map((part) => part.trim()).filter(Boolean);
}

function dehyphenate(lines) {
  const joined = [];
  for (const original of lines) {
    const line = original.trim();
    if (!line) {
      joined.push('');
      continue;
    }
    const previous = joined.at(-1);
    if (previous && /-$/.test(previous) && /^[a-zäöüß]/.test(line)) {
      joined[joined.length - 1] = previous.slice(0, -1) + line;
    } else {
      joined.push(line);
    }
  }
  return joined;
}

function isExampleLine(line) {
  return line.split(/\s+/).length >= 4 && /[.!?][”’\"]?$/.test(line) && !ARTICLE_RE.test(line);
}

function isLikelyEntry(line) {
  if (!line || line.length < 2 || PAGE_RE.test(line)) return false;
  if (/^(?:alphabetische wortliste|wortgruppenliste|goethe-zertifikat|start deutsch|inhalt|impressum|kapitel|lektion)/i.test(line)) return false;
  if (/^\(?\d{1,3}\)?$/.test(line)) return false;
  return /^[A-ZÄÖÜẞa-zäöüß]/.test(line) || ARTICLE_RE.test(line);
}

export function parseGoetheEntry(rawLine) {
  let line = cleanPageLine(rawLine).replace(/^[-•*]\s*/, '');
  if (!isLikelyEntry(line)) return null;
  // Drop isolated page/section furniture, but retain punctuation and slash variants.
  line = line.replace(/\s+\(\d+\)$/, '').trim();
  const articleMatch = line.match(ARTICLE_RE);
  let article;
  if (articleMatch) {
    article = articleMatch[1].toLowerCase();
    line = line.slice(articleMatch[0].length).trim();
  }

  const fields = line.split(/\s*,\s*/);
  let lemma = fields.shift()?.trim() || '';
  if (!lemma || lemma.length > 100) return null;

  // The official short plural notation is deliberately not expanded when it
  // depends on an umlaut or an uncertain stem change. Preserve it for review.
  let plural;
  const rawPlural = fields.find((field) => /^[-–—]/.test(field));
  let notes;
  if (rawPlural) {
    if (/^-(?:e|en|n|s)$/i.test(rawPlural)) {
      const suffix = rawPlural.slice(1);
      plural = `${lemma}${suffix}`;
    } else {
      notes = `Plural notation in source: ${rawPlural}`;
    }
    fields.splice(fields.indexOf(rawPlural), 1);
  }

  const exampleText = fields.find((field) => /[.!?]/.test(field) && /\s/.test(field));
  const example = exampleText?.trim();
  if (exampleText) fields.splice(fields.indexOf(exampleText), 1);

  const explicitPos = fields.map((field) => field.toLowerCase()).find((field) => /^(noun|substantiv|verb|adjektiv|adjective|adverb)$/.test(field));
  let pos;
  if (explicitPos) {
    pos = /verb/.test(explicitPos) ? 'verb' : /adjektiv|adjective/.test(explicitPos) ? 'adj' : /adverb/.test(explicitPos) ? 'adv' : 'noun';
  } else if (article) {
    pos = 'noun';
  } else if (/[|]/.test(lemma)) {
    pos = 'verb';
  }
  // Inline entries containing multiple slash variants are kept verbatim rather
  // than guessed into separate vocabulary items.
  lemma = lemma.replace(/\s+/g, ' ').trim();
  if (!lemma) return null;
  return { lemma, ...(article ? { article } : {}), ...(plural ? { plural } : {}), ...(pos ? { pos } : {}), ...(example ? { example } : {}), ...(notes ? { notes } : {}) };
}

export function parseAlphabeticalList(text, level = 'A1') {
  const section = extractAlphabeticalSection(text, level);
  const logicalLines = dehyphenate(section.split('\n'));
  const words = [];
  const failed = [];
  let candidateLines = 0;
  for (const line of logicalLines) {
    if (!line.trim()) continue;
    const columns = splitLayoutColumns(line);
    for (const column of columns) {
      const cleaned = cleanPageLine(column);
      if (isExampleLine(cleaned)) {
        const previous = words.at(-1);
        if (previous && !previous.example) previous.example = cleaned;
        else { candidateLines++; failed.push(column.trim()); }
        continue;
      }
      if (!isLikelyEntry(cleaned)) continue;
      candidateLines++;
      const entry = parseGoetheEntry(column);
      if (entry) words.push(entry);
      else failed.push(column.trim());
    }
  }
  return { words, failed, candidateLines };
}

export function buildGoetheList(level, words) {
  const names = { A1: 'Goethe A1 (Start Deutsch 1)', A2: 'Goethe A2', B1: 'Goethe B1' };
  return { name: names[level], source: 'Goethe-Institut', level, words };
}
