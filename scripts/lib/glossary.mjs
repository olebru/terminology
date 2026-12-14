import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitOrNull, readObjects } from './default-branch.mjs';
import { regularPlural, termWords } from './words.mjs';

export const glossaryFolder = 'glossary';
export const generalWordsPath = 'glossary/general-words.txt';
export const contextsPath = 'glossary/contexts.yml';
export const glossaryCheckConfigurationPath = 'glossary/glossary-check.yml';
export const contextiveFilePath = 'contextive.glossary.yml';
export const codeOwnersFilePaths = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
export const migrationKeyNames = ['status', 'approved', 'kind-of', 'questions'];

export const alwaysExemptPaths = [
  'glossary/**',
  'contextive.glossary.yml',
  '.terminology/**',
  '.claude/worktrees/**',
  '**/vendor/**',
  '**/node_modules/**',
  '**/bin/**',
  '**/obj/**',
  '**/dist/**',
  '**/package-lock.json',
  '**/npm-shrinkwrap.json',
  '**/yarn.lock',
  '**/pnpm-lock.yaml',
  '**/bun.lockb',
  '**/packages.lock.json',
  '**/Package.resolved',
  '**/Podfile.lock',
  '**/Gemfile.lock',
  '**/poetry.lock',
  '**/uv.lock',
  '**/Pipfile.lock',
  '**/Cargo.lock',
  '**/composer.lock',
  '**/go.sum',
  '**/*.lock',
  '**/*.g.cs',
  '**/*.g.i.cs',
  '**/*.designer.cs',
  '**/*.Designer.cs',
  '**/*.generated.*',
  '**/*.min.js',
  '**/*.min.css',
  '**/*.map',
];

const globCache = new Map();

export function globToRegularExpression(glob) {
  let cached = globCache.get(glob);
  if (cached) {
    return cached;
  }
  let pattern = '';
  for (let index = 0; index < glob.length; index++) {
    const character = glob[index];
    if (character === '*' && glob[index + 1] === '*') {
      const followedBySlash = glob[index + 2] === '/';
      const atSegmentStart = index === 0 || glob[index - 1] === '/';
      if (atSegmentStart && followedBySlash) {
        pattern += '(?:.*/)?';
        index += 2;
      } else {
        pattern += '.*';
        index += 1;
      }
    } else if (character === '*') {
      pattern += '[^/]*';
    } else if (character === '?') {
      pattern += '[^/]';
    } else {
      pattern += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  if (glob.endsWith('/')) {
    pattern += '.*';
  }
  cached = new RegExp('^' + pattern + '$');
  globCache.set(glob, cached);
  return cached;
}

export function matchesAnyGlob(filePath, globs) {
  return globs.some(glob => globToRegularExpression(glob).test(filePath));
}

export function isExemptPath(filePath, configuration) {
  return matchesAnyGlob(filePath, alwaysExemptPaths) || matchesAnyGlob(filePath, configuration.exemptPaths);
}

export function hasMigrationKey(concept) {
  return concept !== null && typeof concept === 'object' && migrationKeyNames.some(key => key in concept);
}

async function yamlParse(text) {
  const { parse } = await import('../../vendor/yaml/dist/index.js');
  return parse(text);
}

export async function glossaryParseErrors(files) {
  const errors = [];
  for (const filePath of [...files.keys()].sort()) {
    if (!filePath.endsWith('.yml')) {
      continue;
    }
    try {
      await yamlParse(files.get(filePath) ?? '');
    } catch (error) {
      errors.push({ path: filePath, message: error.message.split('\n')[0] });
    }
  }
  return errors;
}

export async function parseGlossary(files, contentId = null) {
  const concepts = [];
  let contexts = [];
  let configurationSource = {};
  let generalWords = null;
  for (const [filePath, text] of [...files.entries()].sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0))) {
    if (filePath === generalWordsPath) {
      generalWords = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    } else if (filePath === contextsPath) {
      contexts = (await yamlParse(text))?.contexts ?? [];
    } else if (filePath === glossaryCheckConfigurationPath) {
      configurationSource = (await yamlParse(text)) ?? {};
    } else if (filePath.startsWith('glossary/concepts/') && filePath.endsWith('.yml')) {
      concepts.push(await yamlParse(text));
    }
  }
  return {
    contentId,
    contexts: contexts.map(context => ({
      id: context.id,
      description: context.description ?? '',
      paths: context.paths ?? [],
    })),
    concepts,
    generalWords,
    configuration: {
      exemptPaths: configurationSource['exempt-paths'] ?? [],
      programmingLanguages: configurationSource['programming-languages'] ?? {},
      qualifiedHumanArchitects: configurationSource['qualified-human-architects'] ?? [],
      advisoryMode: configurationSource['advisory-mode'] === true,
    },
  };
}

function glossaryEntriesFromRef(root, ref) {
  const output = gitOrNull(root, ['ls-tree', '-r', '-z', ref, '--', glossaryFolder + '/']);
  if (output === null) {
    return null;
  }
  return output
    .split('\0')
    .filter(entry => entry.length > 0)
    .map(entry => {
      const [meta, filePath] = entry.split('\t');
      const [, type, objectId] = meta.split(' ');
      return { filePath, type, objectId };
    })
    .filter(entry => entry.type === 'blob');
}

function glossaryEntriesFromIndex(root) {
  const output = gitOrNull(root, ['ls-files', '-s', '-z', '--', glossaryFolder + '/']) ?? '';
  return output
    .split('\0')
    .filter(entry => entry.length > 0)
    .map(entry => {
      const [meta, filePath] = entry.split('\t');
      const [, objectId] = meta.split(' ');
      return { filePath, objectId };
    });
}

function filesFromObjects(root, entries) {
  const texts = readObjects(root, entries.map(entry => entry.objectId));
  return new Map(entries.map(entry => [entry.filePath, texts.get(entry.objectId)]));
}

function listFolder(folder, prefix) {
  const files = [];
  if (!existsSync(folder)) {
    return files;
  }
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const entryPath = prefix + '/' + entry.name;
    if (entry.isDirectory()) {
      files.push(...listFolder(path.join(folder, entry.name), entryPath));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files;
}

export function glossaryFilesFromRef(root, ref) {
  if (gitOrNull(root, ['rev-parse', '--verify', '--quiet', ref + '^{tree}']) === null) {
    return null;
  }
  return filesFromObjects(root, glossaryEntriesFromRef(root, ref) ?? []);
}

export function glossaryFilesFromIndex(root) {
  return filesFromObjects(root, glossaryEntriesFromIndex(root));
}

export function glossaryFilesFromFolder(root) {
  return new Map(
    listFolder(path.join(root, glossaryFolder), glossaryFolder).map(filePath => [filePath, readFileSync(path.join(root, filePath), 'utf8')]),
  );
}

export function glossaryContentId(files) {
  const hash = createHash('sha256');
  for (const filePath of [...files.keys()].sort()) {
    hash.update(filePath).update('\0').update(files.get(filePath) ?? '').update('\0');
  }
  return hash.digest('hex');
}

function glossaryCacheFile(dataFolder, contentId) {
  return path.join(dataFolder, 'glossary-cache', contentId + '.json');
}

function readGlossaryCache(dataFolder, contentId) {
  if (!dataFolder) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(glossaryCacheFile(dataFolder, contentId), 'utf8'));
  } catch {
    return null;
  }
}

function writeGlossaryCache(dataFolder, contentId, glossary) {
  if (!dataFolder) {
    return;
  }
  try {
    const cacheFile = glossaryCacheFile(dataFolder, contentId);
    mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporaryFile = cacheFile + '.' + process.pid + '.tmp';
    writeFileSync(temporaryFile, JSON.stringify(glossary));
    renameSync(temporaryFile, cacheFile);
  } catch {
    return;
  }
}

export async function readCachedGlossary(files, dataFolder = process.env.CLAUDE_PLUGIN_DATA) {
  if (!files.has(generalWordsPath)) {
    return null;
  }
  const contentId = glossaryContentId(files);
  const cached = readGlossaryCache(dataFolder, contentId);
  if (cached !== null) {
    return cached;
  }
  const glossary = await parseGlossary(files, contentId);
  writeGlossaryCache(dataFolder, contentId, glossary);
  return glossary;
}

export async function readGlossaryFromRef(root, ref, dataFolder = process.env.CLAUDE_PLUGIN_DATA) {
  const files = glossaryFilesFromRef(root, ref);
  if (files === null) {
    return { readable: false };
  }
  return { readable: true, glossary: await readCachedGlossary(files, dataFolder) };
}

export async function readGlossaryFromIndex(root) {
  return parseGlossary(glossaryFilesFromIndex(root));
}

export async function readGlossaryFromFolder(root) {
  return parseGlossary(glossaryFilesFromFolder(root));
}

export function preferredTerm(concept) {
  return (concept.terms ?? []).find(term => term.status === 'preferred')?.term ?? concept.id;
}

export function contextsCoveringPath(glossary, filePath) {
  return glossary.contexts.filter(context => matchesAnyGlob(filePath, context.paths)).map(context => context.id);
}

export function termAppliesToPath(glossary, concept, term, filePath) {
  const contextIds = contextsCoveringPath(glossary, filePath);
  return (term.contexts ?? concept.contexts ?? []).some(contextId => contextIds.includes(contextId));
}

export function implementingConcepts(glossary, declaredName) {
  return glossary.concepts
    .filter(concept =>
      Object.entries(concept['implemented-by'] ?? {}).some(([kind, value]) =>
        (value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.values(value) : [value])
          .flat()
          .some(entry => {
            const text = String(entry);
            if (kind === 'code') {
              return text === declaredName || (/^[^.]+\.[^.]+$/u.test(text) && text.split('.').includes(declaredName));
            }
            if (kind === 'files') {
              const fileName = path.posix.basename(text);
              const extensionStart = fileName.lastIndexOf('.');
              return (extensionStart > 0 ? fileName.slice(0, extensionStart) : fileName) === declaredName;
            }
            return text === declaredName;
          }),
      ),
    )
    .map(concept => concept.id);
}

export function countedTerms(glossary) {
  return glossary.concepts
    .filter(concept => !concept.retired)
    .flatMap(concept =>
      (concept.terms ?? [])
        .filter(term => term.status === 'preferred' || (term.status === 'admitted' && (term.use === undefined || term.use === 'code')))
        .map(term => ({ concept, term, words: termWords(String(term.term)) })),
    )
    .filter(entry => entry.words.length > 0);
}

export function conceptsByTerm(glossary) {
  const terms = new Map();
  for (const entry of countedTerms(glossary)) {
    const plural = [...entry.words.slice(0, -1), regularPlural(entry.words[entry.words.length - 1])];
    for (const key of [entry.words.join(' '), plural.join(' ')]) {
      const ids = terms.get(key) ?? [];
      if (!ids.includes(entry.concept.id)) {
        ids.push(entry.concept.id);
      }
      terms.set(key, ids);
    }
  }
  return terms;
}
