import assert from 'node:assert/strict';
import test from 'node:test';
import { ambiguousWord, findingsForFile, formatFinding, rejectedWord, wordOutsideItsContexts, wordOutsideTheVocabulary } from '../scripts/lib/findings.mjs';
import { camelCase, rejectedTerm } from './project.mjs';

const conceptPlanRejectedTerm = rejectedTerm('concept-plan');

function glossaryWith(concepts) {
  return {
    contentId: null,
    contexts: [
      { id: 'terminology', description: '', paths: ['.claude/**', 'docs/**', 'src/**'] },
      { id: 'web', description: '', paths: ['web/**'] },
    ],
    concepts,
    generalWords: ['glossary', 'check', 'concept', 'term', 'text'],
    configuration: { exemptPaths: [], programmingLanguages: {}, qualifiedHumanArchitects: [] },
  };
}

const conceptPlan = {
  id: 'concept-plan',
  contexts: ['terminology'],
  terms: [
    { term: 'concept plan', status: 'preferred' },
    { term: conceptPlanRejectedTerm, status: 'rejected' },
  ],
};
const concept = {
  id: 'concept',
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

const textConcept = {
  id: 'reply',
  contexts: ['terminology'],
  terms: [
    { term: 'reply', status: 'preferred' },
    { term: 'response', status: 'rejected', except: ['response time'] },
  ],
};

test('a rejected word in a code file is found in new declared names, comments and string literals, not in references', () => {
  const glossary = glossaryWith([textConcept]);
  assert.deepEqual(findingsForFile('src/check.js', '', 'const text = await client.send(new HttpResponseMessage());\n', glossary).filter(finding => finding.rule === rejectedWord), []);
  const findings = findingsForFile('src/check.js', '', 'const response = 1;\n// the response\nlog("a response");\n', glossary).filter(finding => finding.rule === rejectedWord);
  assert.deepEqual(findings.map(finding => finding.line), [1, 2, 3]);
});

test('a rejected word in a file outside the programming languages is found in the whole text', () => {
  const findings = findingsForFile('docs/check.md', '', 'Send the HttpResponseMessage.\n', glossaryWith([textConcept]));
  assert.deepEqual(findings.map(finding => [finding.rule, finding.word]), [[rejectedWord, 'response']]);
});

test('a rejected word inside an except entry of its term is skipped', () => {
  const glossary = glossaryWith([textConcept]);
  assert.deepEqual(findingsForFile('docs/check.md', '', 'The response time.\n', glossary), []);
  assert.deepEqual(findingsForFile('docs/check.md', '', 'The response.\n', glossary).map(finding => finding.word), ['response']);
});

test('a retired term names the term that replaces it', () => {
  const retired = {
    id: 'glossary',
    contexts: ['terminology'],
    terms: [
      { term: 'glossary', status: 'preferred' },
      { term: 'term list', status: 'retired', since: '2026-12-04', 'replaced-by': 'glossary' },
    ],
  };
  const findings = findingsForFile('docs/glossary.md', '', 'the term list\n', glossaryWith([retired]));
  assert.equal(findings[0].replacement, 'glossary');
});

test('the longest counted term that starts at a word matches the whole term', () => {
  const glossaryConcept = { id: 'glossary', contexts: ['terminology'], terms: [{ term: 'glossary', status: 'preferred' }] };
  const conceptInItsContexts = { id: 'glossary-check', contexts: ['terminology'], terms: [{ term: 'glossary check', status: 'preferred' }] };
  const conceptOutsideItsContexts = { ...conceptInItsContexts, contexts: ['web'] };
  assert.deepEqual(findingsForFile('src/check.js', '', 'const glossaryCheck = 1;\n', { ...glossaryWith([glossaryConcept, conceptInItsContexts]), generalWords: ['text'] }), []);
  assert.deepEqual(findingsForFile('src/check.js', '', 'const glossaryCheck = 1;\n', { ...glossaryWith([glossaryConcept, conceptOutsideItsContexts]), generalWords: ['text'] }), [
    { path: 'src/check.js', line: 1, rule: wordOutsideItsContexts, word: 'glossary check', name: 'glossaryCheck', concepts: ['glossary-check'] },
  ]);
});

test('the regular plural of the last word of a counted term matches its concept', () => {
  const conceptInItsContexts = { id: 'glossary-finding', contexts: ['terminology'], terms: [{ term: 'finding', status: 'preferred' }] };
  const conceptOutsideItsContexts = { ...conceptInItsContexts, contexts: ['web'] };
  assert.deepEqual(findingsForFile('src/check.js', '', 'const textFindings = 1;\n', glossaryWith([conceptInItsContexts])), []);
  const findings = findingsForFile('src/check.js', '', 'const textFindings = 1;\n', glossaryWith([conceptOutsideItsContexts]));
  assert.deepEqual(findings.map(finding => [finding.word, finding.concepts]), [['findings', ['glossary-finding']]]);
});

test('a word outside the counted terms and the general words is a word outside the vocabulary', () => {
  const concept = { id: 'glossary-check', contexts: ['terminology'], terms: [{ term: 'glossary check', status: 'preferred' }] };
  assert.deepEqual(findingsForFile('src/check.js', '', 'const glossaryCheckCache = 1;\n', { ...glossaryWith([concept]), generalWords: ['text'] }), [
    { path: 'src/check.js', line: 1, rule: wordOutsideTheVocabulary, word: 'cache', name: 'glossaryCheckCache' },
  ]);
});

test('a rejected word of a retired concept without a preferred term names no replacement and prints the note of the term', () => {
  const retired = {
    id: 'pull-list',
    retired: '2026-12-08',
    contexts: ['terminology'],
    terms: [{ term: 'pull list', status: 'rejected', note: 'Nothing replaces it.' }],
  };
  const glossary = glossaryWith([retired]);
  const findings = findingsForFile('docs/glossary.md', '', 'the pull list\n', glossary);
  assert.equal(findings[0].replacement, null);
  assert.equal(formatFinding(findings[0], glossary), 'docs/glossary.md:1: rejected word "pull list" of the concept pull-list, which has no preferred term: Nothing replaces it.');
});

test('a preferred term of a retired concept is not counted', () => {
  const concepts = [
    { id: 'cache', retired: '2026-12-05', contexts: ['terminology'], terms: [{ term: 'cache', status: 'preferred' }] },
    { id: 'queue', contexts: ['terminology'], terms: [{ term: 'queue', status: 'preferred' }] },
  ];
  const findings = findingsForFile('src/check.js', '', 'const cacheQueue = 1;\n', glossaryWith(concepts));
  assert.deepEqual(findings.map(finding => [finding.rule, finding.word]), [
    [wordOutsideTheVocabulary, 'cache'],
  ]);
});

test('an admitted term with use docs is not counted', () => {
  const concept = {
    id: 'glossary-check',
    contexts: ['terminology'],
    terms: [
      { term: 'glossary check', status: 'preferred' },
      { term: 'check run', status: 'admitted', use: 'docs' },
    ],
  };
  const findings = findingsForFile('src/check.js', '', 'const checkRun = 1;\n', glossaryWith([concept]));
  assert.deepEqual(findings.map(finding => [finding.rule, finding.word]), [[wordOutsideTheVocabulary, 'run']]);
});

test('a counted term outside the paths of its contexts is a word outside its contexts', () => {
  const glossaryConcept = { id: 'glossary', contexts: ['web'], terms: [{ term: 'glossary', status: 'preferred' }] };
  const findings = findingsForFile('src/check.js', '', 'const textGlossary = 1;\n', glossaryWith([glossaryConcept]));
  assert.deepEqual(findings.map(finding => [finding.rule, finding.word, finding.concepts]), [[wordOutsideItsContexts, 'glossary', ['glossary']]]);
});

test('a counted term that names more than one concept in the paths is an ambiguous word unless implemented-by of exactly one lists the name', () => {
  const firstConcept = { id: 'list-entry', contexts: ['terminology'], terms: [{ term: 'entry', status: 'preferred' }] };
  const secondConcept = { ...firstConcept, id: 'log-entry' };
  assert.deepEqual(findingsForFile('src/check.js', '', 'const textEntry = 1;\n', glossaryWith([firstConcept, secondConcept])), [
    { path: 'src/check.js', line: 1, rule: ambiguousWord, word: 'entry', name: 'textEntry', concepts: ['list-entry', 'log-entry'] },
  ]);
  assert.deepEqual(findingsForFile('src/check.js', '', 'const textEntry = 1;\n', glossaryWith([firstConcept, { ...secondConcept, 'implemented-by': { code: ['Log.textEntry'] } }])), []);
  assert.deepEqual(findingsForFile('src/check.js', '', 'const textEntry = 1;\n', glossaryWith([firstConcept, { ...secondConcept, contexts: ['web'] }])), []);
});

test('a counted term listed in the general words still maps to its concept', () => {
  const glossaryConcept = { id: 'glossary', contexts: ['web'], terms: [{ term: 'glossary', status: 'preferred' }] };
  const findings = findingsForFile('src/check.js', '', 'const glossary = 1;\n', { ...glossaryWith([glossaryConcept]), generalWords: ['glossary'] });
  assert.deepEqual(findings.map(finding => [finding.rule, finding.word]), [[wordOutsideItsContexts, 'glossary']]);
});

test('the findings of counted terms list the concepts with their context ids', () => {
  const glossaryOutsideContexts = glossaryWith([{ id: 'glossary-check', contexts: ['web'], terms: [{ term: 'glossary check', status: 'preferred' }] }]);
  assert.equal(
    formatFinding(findingsForFile('src/check.js', '', 'const glossaryCheck = 1;\n', glossaryOutsideContexts)[0], glossaryOutsideContexts),
    'src/check.js:1: word outside its contexts "glossary check" in the declared name glossaryCheck; the word maps to glossary-check (web)',
  );
  const firstConcept = { id: 'list-entry', contexts: ['terminology'], terms: [{ term: 'entry', status: 'preferred' }] };
  const glossaryWithAmbiguousWord = glossaryWith([firstConcept, { ...firstConcept, id: 'log-entry', contexts: ['terminology', 'web'] }]);
  assert.equal(
    formatFinding(findingsForFile('src/check.js', '', 'const textEntry = 1;\n', glossaryWithAmbiguousWord)[0], glossaryWithAmbiguousWord),
    'src/check.js:1: ambiguous word "entry" in the declared name textEntry; the word maps to list-entry (terminology), log-entry (terminology, web); list textEntry in implemented-by of exactly one',
  );
});
