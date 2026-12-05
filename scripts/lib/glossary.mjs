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

export function isGlossaryPath(filePath) {
  return filePath.startsWith(glossaryFolder + '/') || filePath === contextiveFilePath;
}

export function glossaryAndOtherPaths(paths) {
  const glossaryPaths = paths.filter(isGlossaryPath);
  const otherPaths = paths.filter(filePath => !isGlossaryPath(filePath) && !codeOwnersFilePaths.includes(filePath));
  return glossaryPaths.length > 0 && otherPaths.length > 0 ? { glossaryPaths, otherPaths } : null;
}

export function hasMigrationKey(concept) {
  return concept !== null && typeof concept === 'object' && migrationKeyNames.some(key => key in concept);
}

async function yamlParse(text) {
  const { parse } = await import('../../vendor/yaml/dist/index.js');
  return parse(text);
}

export async function parseGlossary(files, treeId = null) {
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
    treeId,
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

function glossaryTreeEntries(root, treeIsh) {
  const output = gitOrNull(root, ['ls-tree', '-r', '-z', treeIsh, '--', glossaryFolder + '/']);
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

function filesFromObjects(root, entries) {
  const texts = readObjects(root, entries.map(entry => entry.objectId));
  return new Map(entries.map(entry => [entry.filePath, texts.get(entry.objectId)]));
}

export function glossaryTreeId(root, ref) {
  const output = gitOrNull(root, ['ls-tree', ref, '--', glossaryFolder, generalWordsPath]);
  if (output === null) {
    return { readable: false };
  }
  const treeLine = output.split('\n').find(line => line.endsWith('\t' + glossaryFolder));
  return {
    readable: true,
    treeId: treeLine ? treeLine.split(' ')[2].split('\t')[0] : null,
    hasGeneralWords: output.split('\n').some(line => line.endsWith('\t' + generalWordsPath)),
  };
}

function glossaryCacheFile(dataFolder, treeId) {
  return path.join(dataFolder, 'glossary-cache', treeId + '.json');
}

function readGlossaryCache(dataFolder, treeId) {
  if (!dataFolder) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(glossaryCacheFile(dataFolder, treeId), 'utf8'));
  } catch {
    return null;
  }
}

function writeGlossaryCache(dataFolder, treeId, glossary) {
  if (!dataFolder) {
    return;
  }
  try {
    const cacheFile = glossaryCacheFile(dataFolder, treeId);
    mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporaryFile = cacheFile + '.' + process.pid + '.tmp';
    writeFileSync(temporaryFile, JSON.stringify(glossary));
    renameSync(temporaryFile, cacheFile);
  } catch {
    return;
  }
}

export async function readGlossaryFromRef(root, ref, dataFolder = process.env.CLAUDE_PLUGIN_DATA) {
  const tree = glossaryTreeId(root, ref);
  if (!tree.readable) {
    return { readable: false };
  }
  if (!tree.hasGeneralWords) {
    return { readable: true, glossary: null };
  }
  const cached = readGlossaryCache(dataFolder, tree.treeId);
  if (cached !== null) {
    return { readable: true, glossary: cached };
  }
  const entries = glossaryTreeEntries(root, ref);
  const glossary = await parseGlossary(filesFromObjects(root, entries), tree.treeId);
  writeGlossaryCache(dataFolder, tree.treeId, glossary);
  return { readable: true, glossary };
}

export async function readGlossaryFromIndex(root) {
  const output = gitOrNull(root, ['ls-files', '-s', '-z', '--', glossaryFolder + '/']) ?? '';
  const entries = output
    .split('\0')
    .filter(entry => entry.length > 0)
    .map(entry => {
      const [meta, filePath] = entry.split('\t');
      const [, objectId] = meta.split(' ');
      return { filePath, objectId };
    });
  return parseGlossary(filesFromObjects(root, entries));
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

export async function readGlossaryFromFolder(root) {
  const files = new Map(
    listFolder(path.join(root, glossaryFolder), glossaryFolder).map(filePath => [filePath, readFileSync(path.join(root, filePath), 'utf8')]),
  );
  return parseGlossary(files);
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
