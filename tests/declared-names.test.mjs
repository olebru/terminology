import assert from 'node:assert/strict';
import test from 'node:test';
import { declaredNames, hideCommentsAndStringLiterals, programmingLanguageOf } from '../scripts/lib/declared-names.mjs';

function names(text, filePath) {
  return declaredNames(text, filePath, programmingLanguageOf(filePath)).map(declared => declared.name);
}

test('programmingLanguageOf selects by extension and by configured globs', () => {
  assert.equal(programmingLanguageOf('src/Check.cs'), 'csharp');
  assert.equal(programmingLanguageOf('Pages/Index.razor'), 'razor');
  assert.equal(programmingLanguageOf('scripts/edit-hook.mjs'), 'javascript');
  assert.equal(programmingLanguageOf('README.md'), null);
  assert.equal(programmingLanguageOf('bin/check', { programmingLanguages: { shell: ['bin/*'] } }), 'shell');
});

test('hideCommentsAndStringLiterals keeps offsets and lines', () => {
  const text = 'const glossary = "concept"; // term\nconst word = /"x"/;\n';
  const hidden = hideCommentsAndStringLiterals(text, 'javascript');
  assert.equal(hidden.length, text.length);
  assert.equal(hidden.split('\n').length, text.split('\n').length);
  assert.ok(!hidden.includes('concept'));
  assert.ok(!hidden.includes('term'));
  assert.ok(hidden.includes('const word ='));
});

test('C# declaration sites', () => {
  const text = [
    'namespace Glossary.Check;',
    'public sealed record ConceptPlan(string ConceptId, int Count);',
    'public enum TermStatus { Preferred, Admitted = 2, Rejected }',
    'internal class GlossaryCache',
    '{',
    '    private readonly Dictionary<string, int> wordCounts = new();',
    '    public string ReadTerm(string termText, bool strict = false)',
    '    {',
    '        var hidden = termText;',
    '        string result = "// var notDeclared";',
    '        foreach (var word in hidden) { }',
    '        return result;',
    '    }',
    '}',
  ].join('\n');
  const found = names(text, 'src/GlossaryCache.cs');
  for (const name of ['Glossary.Check', 'ConceptPlan', 'ConceptId', 'Count', 'TermStatus', 'Preferred', 'Admitted', 'Rejected', 'GlossaryCache', 'wordCounts', 'ReadTerm', 'termText', 'strict', 'hidden', 'result', 'word']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('notDeclared'));
});

test('Razor declaration sites', () => {
  const text = [
    '@page "/glossary/{conceptId:int}"',
    '@inject GlossaryReader Reader',
    '@* @inject Hidden Comment *@',
    '<p>@Reader.Title</p>',
    '@code {',
    '    private string termText = "";',
    '}',
  ].join('\n');
  const found = names(text, 'Pages/ConceptPage.razor');
  for (const name of ['glossary', 'conceptId', 'Reader', 'termText', 'ConceptPage']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('Comment'));
});

test('Swift declaration sites', () => {
  const text = [
    'struct GlossaryCheck {',
    '    let vocabulary: [String]',
    '    func check(path filePath: String, _ text: String) -> Bool { true }',
    '}',
    'enum TermStatus { case preferred, admitted(String), rejected }',
    '/* class Hidden /* nested */ still hidden */',
  ].join('\n');
  const found = names(text, 'Sources/GlossaryCheck.swift');
  for (const name of ['GlossaryCheck', 'vocabulary', 'check', 'path', 'filePath', 'text', 'TermStatus', 'preferred', 'admitted', 'rejected']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('Hidden'));
});

test('TypeScript and JavaScript declaration sites', () => {
  const text = [
    'export interface ConceptFile { id: string }',
    'type TermStatus = "preferred";',
    'enum Rule { Vocabulary }',
    'function checkGlossary(text) { return text; }',
    'const { concepts, vocabulary: words } = glossary;',
    'let [firstWord] = words;',
    'class GlossaryCache {',
    '  readGlossary(root) {',
    '    return "const hiddenName = 1";',
    '  }',
    '}',
  ].join('\n');
  const found = names(text, 'src/glossary-cache.ts');
  for (const name of ['ConceptFile', 'TermStatus', 'Rule', 'checkGlossary', 'concepts', 'words', 'firstWord', 'GlossaryCache', 'readGlossary', 'glossary-cache']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('hiddenName'));
});

test('Python declaration sites', () => {
  const text = [
    'class GlossaryCheck:',
    '    def check_file(self, file_path, *words, strict=False):',
    '        result = check(',
    '            keyword=1,',
    '        )',
    '        return result',
    'VOCABULARY, CONCEPTS = [], []',
    '# hidden_name = 1',
  ].join('\n');
  const found = names(text, 'glossary_check.py');
  for (const name of ['GlossaryCheck', 'check_file', 'self', 'file_path', 'words', 'strict', 'result', 'VOCABULARY', 'CONCEPTS']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('keyword'));
  assert.ok(!found.includes('hidden_name'));
});

test('shell declaration sites', () => {
  const text = [
    'check_glossary() {',
    '  local term_text="$1"',
    '}',
    'function read_vocabulary {',
    '  export GLOSSARY_PATH=glossary',
    '}',
    'readonly CONCEPT=1',
    'cat <<EOF',
    'HIDDEN_NAME=1',
    'EOF',
    '# COMMENT_NAME=1',
  ].join('\n');
  const found = names(text, 'release-check.sh');
  for (const name of ['check_glossary', 'term_text', 'read_vocabulary', 'GLOSSARY_PATH', 'CONCEPT', 'release-check']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('HIDDEN_NAME'));
  assert.ok(!found.includes('COMMENT_NAME'));
});

test('CSS declaration sites', () => {
  const text = [
    ':root { --glossary-width: 10px; }',
    '.concept-card > #term-list:hover { color: #fff; }',
    '@media (min-width: 10.5em) { .word-chip { display: none; } }',
    '@keyframes glossary-fade { from { opacity: 0; } }',
    '/* .hidden-class { } */',
  ].join('\n');
  const found = names(text, 'styles/glossary.css');
  for (const name of ['--glossary-width', 'concept-card', 'term-list', 'word-chip', 'glossary-fade', 'glossary']) {
    assert.ok(found.includes(name), name);
  }
  assert.ok(!found.includes('fff'));
  assert.ok(!found.includes('hidden-class'));
});

test('a file in no programming language has no declared names', () => {
  assert.deepEqual(declaredNames('class Concept {}', 'README.md', null), []);
});
