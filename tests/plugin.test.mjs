import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { rejectedTerm, terminologyRoot } from './project.mjs';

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
  assert.match(fields.description, /^Keeps the glossary of the project \(glossary\/\)/);
  assert.equal(fields.tools, 'Read, Grep, Glob, Bash, Edit, Write');
  assert.match(body, /\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/contextive-file\.mjs/);
  assert.match(body, /git show origin\/HEAD:glossary\/concepts\/<id>\.yml/);
  assert.doesNotMatch(text, /\b(Ole|Glimt|he|him|his|she|her)\b/);
});

test('the starting glossary contains concepts in the format of terminology 2.0', () => {
  const folder = path.join(terminologyRoot, 'starting-glossary/concepts');
  for (const fileName of readdirSync(folder)) {
    const concept = parse(readFileSync(path.join(folder, fileName), 'utf8'));
    assert.equal(concept.id + '.yml', fileName);
    assert.equal(concept.status, undefined, fileName);
    assert.equal(concept.approved, undefined, fileName);
    assert.equal(concept['kind-of'], undefined, fileName);
    assert.equal(concept.retired, undefined, fileName);
  }
});

test('the one-word terms of the starting glossary are CODEOWNERS, glossary, terminologist, terminology, vocabulary and the rejected term of claude-agent', () => {
  const folder = path.join(terminologyRoot, 'starting-glossary/concepts');
  const oneWordTerms = readdirSync(folder)
    .flatMap(fileName => parse(readFileSync(path.join(folder, fileName), 'utf8')).terms)
    .map(term => term.term)
    .filter(term => !term.includes(' '))
    .sort();
  assert.deepEqual(oneWordTerms, ['CODEOWNERS', 'glossary', rejectedTerm('claude-agent'), 'terminologist', 'terminology', 'vocabulary'].sort());
});
