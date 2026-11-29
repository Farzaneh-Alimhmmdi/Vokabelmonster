import test from 'node:test';
import assert from 'node:assert/strict';
import { isWordInDeck, normalizeListLemma, parseWordListText } from '../js/word-lists.js';

test('parses article-led plain lines and simple comma/tab entries in order', () => {
  const items = parseWordListText('das Haus - خانه\ngehen, verb, رفتن\nBuch\tdas\tBücher\tکتاب');
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    lemma: 'Haus', article: 'das', plural: null, meaningFa: 'خانه', meaningEn: null, example: null, order: 0,
  });
  assert.equal(items[1].lemma, 'gehen');
  assert.equal(items[2].article, 'das');
  assert.equal(items[2].plural, 'Bücher');
});

test('parses CSV header and shared-list JSON', () => {
  const csv = parseWordListText('lemma,article,plural,meaningFa\nHaus,das,Häuser,خانه');
  assert.equal(csv[0].lemma, 'Haus');
  assert.equal(csv[0].article, 'das');
  assert.equal(csv[0].meaningFa, 'خانه');
  const json = parseWordListText(JSON.stringify({ items: [{ lemma: 'die Straße', meaningEn: 'street' }] }));
  assert.equal(json[0].lemma, 'Straße');
  assert.equal(json[0].article, 'die');
  const level = parseWordListText(JSON.stringify({ level: 'A1', words: [{ lemma: 'ab|fahren', pos: 'verb', example: 'Wir fahren ab.' , topic: 'Reisen' }] }));
  assert.equal(level[0].pos, 'verb');
  assert.equal(level[0].topic, 'Reisen');
  assert.equal(level[0].example, 'Wir fahren ab.');
});

test('rejects more than 2000 lines', () => {
  assert.throws(() => parseWordListText(Array.from({ length: 2001 }, (_, i) => `word${i}`).join('\n')), /2000/);
});

test('duplicate match normalizes article prefixes, case, umlauts, and ß', () => {
  const deck = [
    { lemma: 'Haus', article: 'das', pos: 'noun' },
    { lemma: 'Mädchen', article: 'das', pos: 'noun' },
    { lemma: 'Straße', article: 'die', pos: 'noun' },
  ];
  assert.equal(isWordInDeck({ lemma: 'Haus' }, deck), true);
  assert.equal(isWordInDeck({ lemma: 'das Haus' }, deck), true);
  assert.equal(isWordInDeck({ lemma: 'haus' }, deck), true);
  assert.equal(isWordInDeck({ lemma: 'DAS MÄDCHEN', article: 'das' }, deck), true);
  assert.equal(isWordInDeck({ lemma: 'STRASSE', article: 'die' }, deck), true);
  assert.equal(normalizeListLemma('Straße'), normalizeListLemma('STRASSE'));
});

test('noun matching honors article when both entries provide it', () => {
  assert.equal(isWordInDeck({ lemma: 'See', article: 'die' }, [{ lemma: 'See', article: 'der', pos: 'noun' }]), false);
});
