import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { contextiveFile } from '../scripts/contextive-file.mjs';
import { readGlossaryFromFolder } from '../scripts/lib/glossary.mjs';
import { createProject, rejectedTerm, runScript, terminologyRoot } from './project.mjs';

test('contextiveFile maps contexts and concepts to Contextive contexts and terms', async () => {
  const glossary = await readGlossaryFromFolder(terminologyRoot);
  const contextive = parse(contextiveFile(glossary));
  assert.equal(contextive.contexts.length, 1);
  const [context] = contextive.contexts;
  assert.equal(context.name, 'terminology');
  assert.equal(context.domainVisionStatement, 'The glossary and the Claude Code agents of the project.');
  assert.ok(context.paths.includes('glossary/**'));
  assert.equal(context.terms.length, glossary.concepts.length);
  const names = context.terms.map(term => term.name);
  assert.deepEqual(names, [...names].sort((first, second) => first.toLowerCase().localeCompare(second.toLowerCase())));
  const claudeCodeAgent = context.terms.find(term => term.meta['Concept:'] === 'claude-agent');
  assert.equal(claudeCodeAgent.name, 'Claude Code agent');
  assert.deepEqual(claudeCodeAgent.aliases, ['agent', rejectedTerm('claude-agent')]);
  assert.equal(claudeCodeAgent.meta['Status:'], 'approved');
  assert.equal(claudeCodeAgent.meta['Rejected:'], rejectedTerm('claude-agent'));
  assert.match(claudeCodeAgent.meta['Implemented by:'], /^files: \.claude\/agents, agents\/terminologist\.md$/);
  assert.equal(claudeCodeAgent.examples, undefined);
  const commitHook = context.terms.find(term => term.meta['Concept:'] === 'commit-hook');
  assert.equal(commitHook.meta['Kind of:'], 'claude-code-hook');
});

test('contextiveFile is the same byte for byte for the same glossary', async () => {
  const glossary = await readGlossaryFromFolder(terminologyRoot);
  const reordered = { ...glossary, concepts: [...glossary.concepts].reverse() };
  assert.equal(contextiveFile(glossary), contextiveFile(reordered));
});

test('contextive-file.mjs writes contextive.glossary.yml at the project root', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runScript('contextive-file.mjs', { cwd: path.join(project.root, 'glossary') });
  assert.equal(result.status, 0, result.stderr);
  const written = parse(readFileSync(path.join(project.root, 'contextive.glossary.yml'), 'utf8'));
  assert.equal(written.contexts[0].name, 'terminology');
  assert.equal(written.contexts[0].terms.find(term => term.meta['Concept:'] === 'glossary').meta['Status:'], 'proposed');
});
