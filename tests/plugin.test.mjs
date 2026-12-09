import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { terminologyRoot } from './project.mjs';

function readJson(filePath) {
  return JSON.parse(readFileSync(path.join(terminologyRoot, filePath), 'utf8'));
}

test('plugin.json names the plugin terminology with an all rights reserved licence', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  assert.equal(plugin.name, 'terminology');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.license, 'LicenseRef-AllRightsReserved');
  assert.equal(plugin.repository, 'https://github.com/olebru/terminology');
  assert.ok(plugin.author.name);
});

test('marketplace.json is the marketplace olebru with the plugin at the repository root', () => {
  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.equal(marketplace.name, 'olebru');
  assert.ok(marketplace.owner.name);
  assert.ok(marketplace.description);
  assert.deepEqual(marketplace.plugins.map(plugin => [plugin.name, plugin.source]), [['terminology', './']]);
});

test('vendor contains the yaml package with its ISC licence and no package.json is at the root', () => {
  const yamlPackage = readJson('vendor/yaml/package.json');
  assert.equal(yamlPackage.name, 'yaml');
  assert.equal(yamlPackage.license, 'ISC');
  assert.ok(existsSync(path.join(terminologyRoot, 'vendor/yaml/LICENSE')));
  assert.ok(!existsSync(path.join(terminologyRoot, 'package.json')));
});

test('the terminologist is a project-neutral Claude Code agent', () => {
  const text = readFileSync(path.join(terminologyRoot, 'agents/terminologist.md'), 'utf8');
  const [, frontMatter, body] = text.split(/^---$/m);
  const fields = parse(frontMatter);
  assert.equal(fields.name, 'terminologist');
  assert.match(fields.description, /^Writes the glossary of the project \(glossary\/\), the only Claude Code agent that edits it/);
  assert.equal(fields.tools, 'Read, Grep, Glob, Bash, Edit, Write');
  assert.match(body, /\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/contextive-file\.mjs/);
  assert.match(body, /Read it in the working tree of the branch of the task/);
  assert.doesNotMatch(body, /origin\/HEAD:glossary/);
  assert.doesNotMatch(text, /\b(Ole|Glimt|he|him|his|she|her)\b/);
});

test('the starting glossary contains the format README, empty contexts and the glossary check configuration, and no concepts', () => {
  const folder = path.join(terminologyRoot, 'starting-glossary');
  assert.deepEqual(readdirSync(folder).sort(), ['README.md', 'contexts.yml', 'glossary-check.yml']);
  assert.deepEqual(parse(readFileSync(path.join(folder, 'contexts.yml'), 'utf8')), { contexts: [] });
});

test('starting-concepts.json contains the definition of every concept in the test fixture glossary', () => {
  const startingConcepts = readJson('scripts/lib/starting-concepts.json');
  const folder = path.join(terminologyRoot, 'tests/fixture-glossary/concepts');
  for (const fileName of readdirSync(folder)) {
    const concept = parse(readFileSync(path.join(folder, fileName), 'utf8'));
    assert.ok(startingConcepts.definitions[concept.id]?.includes(String(concept.definition).replace(/\s+/g, ' ').trim()), fileName);
  }
  assert.deepEqual(startingConcepts.context, { id: 'terminology', paths: ['glossary/**', '.claude/**'] });
});
