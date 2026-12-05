#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { repositoryRoot } from './lib/default-branch.mjs';
import { codeOwnersFilePaths, contextiveFilePath, glossaryFolder, readGlossaryFromFolder } from './lib/glossary.mjs';

export function codeOwnersFilePath(root) {
  return codeOwnersFilePaths.find(filePath => existsSync(path.join(root, filePath))) ?? codeOwnersFilePaths[0];
}

export function glossaryEntryPaths(filePath) {
  return ['/' + glossaryFolder + '/', '/' + contextiveFilePath, '/' + filePath];
}

function linePattern(line) {
  return line.trim().split(/\s+/u)[0];
}

export function codeOwnersFile(text, filePath, qualifiedHumanArchitects) {
  const entryPaths = glossaryEntryPaths(filePath);
  const lines = text.split('\n').filter(line => !entryPaths.includes(linePattern(line)));
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  if (qualifiedHumanArchitects.length > 0) {
    const names = qualifiedHumanArchitects.map(login => (String(login).startsWith('@') ? '' : '@') + login).join(' ');
    lines.push(...entryPaths.map(entryPath => entryPath + ' ' + names));
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

export async function generatedCodeOwnersFile(root) {
  const filePath = codeOwnersFilePath(root);
  const absolutePath = path.join(root, filePath);
  const existing = existsSync(absolutePath);
  const previousText = existing ? readFileSync(absolutePath, 'utf8') : '';
  const glossary = await readGlossaryFromFolder(root);
  const generated = codeOwnersFile(previousText, filePath, glossary.configuration.qualifiedHumanArchitects);
  return { filePath, absolutePath, existing, previousText, generated };
}

async function main(args) {
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('code-owners-file.mjs runs inside a git repository.');
    return 2;
  }
  const file = await generatedCodeOwnersFile(root);
  if (args.includes('--check')) {
    if (file.generated === file.previousText) {
      console.log(`${file.filePath} lists the qualified human architects of glossary/glossary-check.yml`);
      return 0;
    }
    console.log(`::error file=${file.filePath}::The lines of ${file.filePath} for ${glossaryEntryPaths(file.filePath).join(', ')} differ from the ones generated from qualified-human-architects in glossary/glossary-check.yml. Run the code-owners-file.mjs script of terminology and commit the result.`);
    return 1;
  }
  if (!file.existing && file.generated === '') {
    console.log('qualified-human-architects in glossary/glossary-check.yml is empty, so no code owners file was written.');
    return 0;
  }
  mkdirSync(path.dirname(file.absolutePath), { recursive: true });
  writeFileSync(file.absolutePath, file.generated);
  console.log(`wrote ${file.filePath}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
