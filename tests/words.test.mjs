import assert from 'node:assert/strict';
import test from 'node:test';
import { lineAt, lineStarts, regularPlural, splitIntoWords, termWords, textWords } from '../scripts/lib/words.mjs';

test('splitIntoWords splits at case changes and separators and lowercases', () => {
  assert.deepEqual(splitIntoWords('GlossaryCheckWorkflow'), ['glossary', 'check', 'workflow']);
  assert.deepEqual(splitIntoWords('glossary_check-workflow.file/path name'), ['glossary', 'check', 'workflow', 'file', 'path', 'name']);
  assert.deepEqual(splitIntoWords('HTTPServer'), ['http', 'server']);
  assert.deepEqual(splitIntoWords('parseV2Glossary'), ['parse', 'v2', 'glossary']);
});

test('splitIntoWords drops numbers and single letters', () => {
  assert.deepEqual(splitIntoWords('x'), []);
  assert.deepEqual(splitIntoWords('glossary_42_x'), ['glossary']);
  assert.deepEqual(splitIntoWords('--glossary-check'), ['glossary', 'check']);
});

test('termWords returns every word of a term', () => {
  assert.deepEqual(termWords('Claude Code agent'), ['claude', 'code', 'agent']);
  assert.deepEqual(termWords('finalize check'), ['finalize', 'check']);
});

test('textWords returns each word with its offset', () => {
  assert.deepEqual(textWords('a conceptPlan.'), [
    { word: 'a', offset: 0 },
    { word: 'concept', offset: 2 },
    { word: 'plan', offset: 9 },
  ]);
});

test('lineAt maps an offset to its line', () => {
  const starts = lineStarts('one\ntwo\nthree');
  assert.equal(lineAt(starts, 0), 1);
  assert.equal(lineAt(starts, 4), 2);
  assert.equal(lineAt(starts, 12), 3);
});

test('regularPlural adds es after s, x, z, ch or sh, ies in place of a y after a consonant, and s otherwise', () => {
  assert.deepEqual(
    ['alias', 'box', 'quiz', 'branch', 'hash', 'entry', 'key', 'finding'].map(regularPlural),
    ['aliases', 'boxes', 'quizes', 'branches', 'hashes', 'entries', 'keys', 'findings'],
  );
});
