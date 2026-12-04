import assert from 'node:assert/strict';
import test from 'node:test';
import { findingsForFile, formatFinding, rejectedWord, wordOutsideTheVocabulary } from '../scripts/lib/findings.mjs';
import { camelCase, rejectedTerm } from './project.mjs';

const conceptPlanRejectedTerm = rejectedTerm('concept-plan');

function glossaryWith(concepts) {
  return {
    treeId: null,
    contexts: [{ id: 'terminology', description: '', paths: ['.claude/**', 'docs/**', 'src/**'] }],
    concepts,
    vocabulary: ['glossary', 'check', 'concept', 'term', 'text'],
    configuration: { exemptPaths: [], programmingLanguages: {}, qualifiedHumanArchitects: [] },
  };
}

const conceptPlan = {
  id: 'concept-plan',
  status: 'approved',
  contexts: ['terminology'],
  terms: [
    { term: 'concept plan', status: 'preferred' },
    { term: conceptPlanRejectedTerm, status: 'rejected' },
  ],
};
const concept = {
  id: 'concept',
  status: 'approved',
  contexts: ['terminology'],
  terms: [
    { term: 'concept', status: 'preferred' },
    { term: 'plan', status: 'rejected' },
  ],
};

test('a new declared name with a word outside the vocabulary is a finding', () => {
  const findings = findingsForFile('src/glossary-check.js', '', 'const glossaryFinding = 1;\n', glossaryWith([]));
  assert.deepEqual(findings, [
    { path: 'src/glossary-check.js', line: 1, rule: wordOutsideTheVocabulary, word: 'finding', name: 'glossaryFinding' },
  ]);
});

test('a declared name that occurs in the base version is not new', () => {
  const before = 'const glossaryFinding = 1;\n';
  const after = 'const text = 2;\nconst glossaryFinding = 1;\n';
  assert.deepEqual(findingsForFile('src/glossary-check.js', before, after, glossaryWith([])), []);
});

test('a new file reports its file name', () => {
  const findings = findingsForFile('src/glossary-cache.js', null, 'const text = 1;\n', glossaryWith([]));
  assert.deepEqual(findings.map(finding => finding.word), ['cache']);
});

test('a new rejected word in a comment is a finding with its concept and replacement', () => {
  const text = 'const text = 1;\n// the ' + conceptPlanRejectedTerm + '\n';
  const findings = findingsForFile('src/check.js', 'const text = 1;\n', text, glossaryWith([conceptPlan]));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, rejectedWord);
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].concept, 'concept-plan');
  assert.equal(findings[0].replacement, 'concept plan');
  assert.match(formatFinding(findings[0]), /^src\/check\.js:2: rejected word ".+" of the concept concept-plan; use "concept plan"$/);
});

test('a rejected word already in the base version is not reported again', () => {
  const text = 'the ' + conceptPlanRejectedTerm + '\n';
  assert.deepEqual(findingsForFile('docs/glossary.md', text, text + 'more text\n', glossaryWith([conceptPlan])), []);
});

test('a rejected word is reported only within the paths of its contexts', () => {
  const text = 'the ' + conceptPlanRejectedTerm + '\n';
  assert.deepEqual(findingsForFile('other/glossary.md', '', text, glossaryWith([conceptPlan])), []);
});

test('a rejected word inside a preferred term of another concept is skipped', () => {
  const glossary = glossaryWith([conceptPlan, concept]);
  assert.deepEqual(findingsForFile('docs/glossary.md', '', 'the concept plan\n', glossary), []);
  const findings = findingsForFile('docs/glossary.md', '', 'the plan\n', glossary);
  assert.deepEqual(findings.map(finding => [finding.word, finding.concept]), [['plan', 'concept']]);
});

test('a rejected word in a camel case name is found', () => {
  const name = camelCase(conceptPlanRejectedTerm);
  const findings = findingsForFile('src/check.js', '', `const ${name} = 1;\n`, glossaryWith([conceptPlan]));
  assert.ok(findings.some(finding => finding.rule === rejectedWord && finding.concept === 'concept-plan'));
});

test('a retired term names the term that replaces it', () => {
  const retired = {
    id: 'glossary',
    status: 'approved',
    contexts: ['terminology'],
    terms: [
      { term: 'glossary', status: 'preferred' },
      { term: 'term list', status: 'retired', since: '2026-12-04', 'replaced-by': 'glossary' },
    ],
  };
  const findings = findingsForFile('docs/glossary.md', '', 'the term list\n', glossaryWith([retired]));
  assert.equal(findings[0].replacement, 'glossary');
});
