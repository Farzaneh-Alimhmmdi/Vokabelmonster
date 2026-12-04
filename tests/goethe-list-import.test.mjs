import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGoetheList } from '../js/word-lists.js';

test('accepts generated Goethe A1 shape with a large words array', () => {
  const list = {
    name: 'Goethe A1 (Start Deutsch 1)',
    source: 'Goethe-Institut',
    level: 'A1',
    words: Array.from({ length: 500 }, (_, index) => ({
      lemma: `Wort${index + 1}`,
      article: index % 2 ? 'die' : 'der',
      plural: `Wörter${index + 1}`,
      pos: 'noun',
      example: `Das ist Wort${index + 1}.`,
      topic: 'Alltag',
    })),
  };
  assert.equal(validateGoetheList(list, 'A1').words.length, 500);
});

test('rejects a wrong Goethe JSON envelope with field-specific guidance', () => {
  assert.throws(
    () => validateGoetheList({ name: 'A1', source: 'Goethe-Institut', level: 'A1', items: [] }, 'A1'),
    /"words" must be an array/
  );
});

test('rejects malformed individual Goethe entries instead of allowing a render crash', () => {
  const list = { name: 'A1', source: 'Goethe-Institut', level: 'A1', words: [{ article: 'die' }] };
  assert.throws(() => validateGoetheList(list, 'A1'), /words\[0\]\.lemma must be a non-empty string/);
});
