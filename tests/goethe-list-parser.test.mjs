import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoetheList, parseAlphabeticalList, parseGoetheEntry } from '../tools/goethe-list-parser.mjs';

test('preserves uncertain umlaut plurals as raw notes and expands clear -en suffix', () => {
  assert.deepEqual(parseGoetheEntry('der Apfel, -¨e'), {
    lemma: 'Apfel', article: 'der', notes: 'Plural notation in source: -¨e', pos: 'noun',
  });
  assert.deepEqual(parseGoetheEntry('die Frau, -en'), {
    lemma: 'Frau', article: 'die', plural: 'Frauen', pos: 'noun',
  });
});

test('uses A1 alphabetical list, not thematic list; handles two columns and separable verbs', () => {
  const pdfText = [
    'Wortgruppenliste',
    'Freizeit und Familie',
    'Alphabetische Wortliste',
    'der Apfel, -¨e      die Frau, -en',
    'ab|fahren',
    'Seite 4',
  ].join('\n');
  const result = parseAlphabeticalList(pdfText, 'A1');
  assert.equal(result.words.length, 3);
  assert.equal(result.words[0].lemma, 'Apfel');
  assert.equal(result.words[1].lemma, 'Frau');
  assert.equal(result.words[2].lemma, 'ab|fahren');
  assert.equal(result.words[2].pos, 'verb');
  assert.equal(result.failed.length, 0);
});

test('refuses A1 input without an alphabetical section', () => {
  assert.throws(() => parseAlphabeticalList('Wortgruppenliste\nFamilie\nMutter\n', 'A1'), /Refusing to use/);
});

test('builds the app import JSON envelope without inventing fields', () => {
  assert.deepEqual(buildGoetheList('A1', [{ lemma: 'gehen' }]), {
    name: 'Goethe A1 (Start Deutsch 1)', source: 'Goethe-Institut', level: 'A1', words: [{ lemma: 'gehen' }],
  });
});
