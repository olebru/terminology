import { declaredNames, hideCommentsAndStringLiterals, programmingLanguageOf } from './declared-names.mjs';
import { conceptsByTerm, implementingConcepts, termAppliesToPath } from './glossary.mjs';
import { lineAt, lineStarts, splitIntoWords, termWords, textWords } from './words.mjs';

export const wordOutsideTheVocabulary = 'word outside the vocabulary';
export const rejectedWord = 'rejected word';
export const wordOutsideItsContexts = 'word outside its contexts';
export const ambiguousWord = 'ambiguous word';

function occursAsName(text, name) {
  const boundary = /[\p{L}\p{N}_$]/u;
  for (let index = text.indexOf(name); index !== -1; index = text.indexOf(name, index + 1)) {
    const before = index === 0 ? '' : text[index - 1];
    const after = text[index + name.length] ?? '';
    if (!boundary.test(before) && !boundary.test(after)) {
      return true;
    }
  }
  return false;
}

function vocabularyFindings(filePath, before, after, glossary) {
  const language = programmingLanguageOf(filePath, glossary.configuration);
  if (language === null) {
    return [];
  }
  const generalWords = new Set(glossary.generalWords);
  const conceptsByTermInGlossary = conceptsByTerm(glossary);
  const conceptsByTermInContexts = conceptsByTerm({
    ...glossary,
    concepts: glossary.concepts.map(concept => ({
      ...concept,
      terms: (concept.terms ?? []).filter(term => termAppliesToPath(glossary, concept, term, filePath)),
    })),
  });
  const starts = lineStarts(after);
  const fileNameIsNew = before === null;
  const findings = [];
  const reported = new Set();
  for (const declared of declaredNames(after, filePath, language)) {
    const isFileName = declared.offset === -1;
    const isNew = isFileName ? fileNameIsNew : !occursAsName(before ?? '', declared.name);
    if (!isNew) {
      continue;
    }
    const words = splitIntoWords(declared.name);
    for (let start = 0; start < words.length; ) {
      let end = words.length;
      while (end > start + 1 && !conceptsByTermInGlossary.has(words.slice(start, end).join(' '))) {
        end--;
      }
      const word = words.slice(start, end).join(' ');
      start = end;
      const key = declared.name + '\0' + word;
      if (reported.has(key)) {
        continue;
      }
      const finding = { path: filePath, line: isFileName ? 1 : lineAt(starts, declared.offset), word, name: declared.name };
      const concepts = conceptsByTermInGlossary.get(word);
      const conceptsInContexts = conceptsByTermInContexts.get(word) ?? [];
      if (concepts === undefined) {
        if (generalWords.has(word)) {
          continue;
        }
        finding.rule = wordOutsideTheVocabulary;
      } else if (conceptsInContexts.length === 0) {
        finding.rule = wordOutsideItsContexts;
        finding.concepts = concepts;
      } else if (conceptsInContexts.length > 1 && conceptsInContexts.filter(id => implementingConcepts(glossary, declared.name).includes(id)).length !== 1) {
        finding.rule = ambiguousWord;
        finding.concepts = conceptsInContexts;
      } else {
        continue;
      }
      reported.add(key);
      findings.push(finding);
    }
  }
  return findings;
}

function termsForPath(glossary, filePath) {
  const rejected = [];
  const preferredOrAdmitted = [];
  for (const concept of glossary.concepts) {
    for (const term of concept.terms ?? []) {
      if (!termAppliesToPath(glossary, concept, term, filePath)) {
        continue;
      }
      const words = termWords(String(term.term));
      if (words.length === 0) {
        continue;
      }
      const entry = { concept, term, words };
      if (term.status === 'rejected' || term.status === 'retired') {
        rejected.push(entry);
      } else if (!concept.retired && (term.status === 'preferred' || term.status === 'admitted')) {
        preferredOrAdmitted.push(entry);
      }
    }
  }
  return { rejected, preferredOrAdmitted };
}

function occurrences(words, entries) {
  const byFirstWord = new Map();
  for (const entry of entries) {
    const list = byFirstWord.get(entry.words[0]) ?? [];
    list.push(entry);
    byFirstWord.set(entry.words[0], list);
  }
  const found = [];
  for (let index = 0; index < words.length; index++) {
    for (const entry of byFirstWord.get(words[index].word) ?? []) {
      if (entry.words.every((word, position) => words[index + position]?.word === word)) {
        found.push({ entry, start: index, end: index + entry.words.length });
      }
    }
  }
  return found;
}

function skipEntries(rejected) {
  return rejected.flatMap(entry =>
    [].concat(entry.term.except ?? []).map(text => ({ ...entry, words: termWords(String(text)), rejectedEntry: entry })).filter(skip => skip.words.length > 0),
  );
}

function rejectedOccurrences(text, rejected, preferredOrAdmitted) {
  const words = textWords(text);
  const preferredOrAdmittedSpans = occurrences(words, preferredOrAdmitted);
  const skipSpans = occurrences(words, skipEntries(rejected));
  return occurrences(words, rejected)
    .filter(found => !preferredOrAdmittedSpans.some(allowed => allowed.entry.concept.id !== found.entry.concept.id && allowed.start <= found.start && allowed.end >= found.end))
    .filter(found => !skipSpans.some(skip => skip.entry.rejectedEntry === found.entry && skip.start <= found.start && skip.end >= found.end))
    .map(found => ({ ...found, offset: words[found.start].offset }));
}

export function declaredNameText(text, filePath, glossary) {
  const language = programmingLanguageOf(filePath, glossary.configuration);
  if (text === null || language === null || language === 'razor') {
    return text;
  }
  const hidden = hideCommentsAndStringLiterals(text, language);
  const characters = text.split('');
  for (let index = 0; index < characters.length; index++) {
    if (hidden[index] === text[index] && text[index] !== '\n') {
      characters[index] = ' ';
    }
  }
  for (const declared of declaredNames(text, filePath, language)) {
    for (let index = declared.offset; declared.offset >= 0 && index < declared.offset + declared.name.length; index++) {
      characters[index] = text[index];
    }
  }
  return characters.join('');
}

function replacementTerm(concept, term) {
  if (term.status === 'retired' && term['replaced-by']) {
    return term['replaced-by'];
  }
  return (concept.terms ?? []).find(candidate => candidate.status === 'preferred')?.term ?? null;
}

function rejectedWordFindings(filePath, before, after, glossary) {
  const { rejected, preferredOrAdmitted } = termsForPath(glossary, filePath);
  if (rejected.length === 0) {
    return [];
  }
  const afterOccurrences = rejectedOccurrences(declaredNameText(after, filePath, glossary), rejected, preferredOrAdmitted);
  if (afterOccurrences.length === 0) {
    return [];
  }
  const baseLines = new Set((before ?? '').split('\n').map(line => line.trim()));
  const baseCount = before === null ? 0 : rejectedOccurrences(declaredNameText(before, filePath, glossary), rejected, preferredOrAdmitted).length;
  if (afterOccurrences.length <= baseCount) {
    return [];
  }
  const starts = lineStarts(after);
  const afterLines = after.split('\n');
  return afterOccurrences
    .map(found => ({ found, line: lineAt(starts, found.offset) }))
    .filter(({ line }) => !baseLines.has(afterLines[line - 1].trim()))
    .map(({ found, line }) => ({
      path: filePath,
      line,
      rule: rejectedWord,
      word: String(found.entry.term.term),
      concept: found.entry.concept.id,
      replacement: replacementTerm(found.entry.concept, found.entry.term),
      note: found.entry.term.note ?? null,
    }));
}

export function findingsForFile(filePath, before, after, glossary) {
  if (after.includes('\0')) {
    return [];
  }
  return [...vocabularyFindings(filePath, before, after, glossary), ...rejectedWordFindings(filePath, before, after, glossary)].sort(
    (first, second) => first.line - second.line,
  );
}

export function formatFinding(finding, glossary) {
  const location = finding.path + ':' + finding.line;
  if (finding.rule === rejectedWord) {
    if (finding.replacement === null) {
      return `${location}: ${finding.rule} "${finding.word}" of the concept ${finding.concept}, which has no preferred term` + (finding.note ? `: ${finding.note}` : '');
    }
    return `${location}: ${finding.rule} "${finding.word}" of the concept ${finding.concept}; use "${finding.replacement}"`;
  }
  const text = `${location}: ${finding.rule} "${finding.word}" in the declared name ${finding.name}`;
  if (finding.concepts === undefined) {
    return text;
  }
  const concepts = finding.concepts
    .map(id => `${id} (${(glossary.concepts.find(concept => concept.id === id)?.contexts ?? []).join(', ')})`)
    .join(', ');
  if (finding.rule === ambiguousWord) {
    return `${text}; the word maps to ${concepts}; list ${finding.name} in implemented-by of exactly one`;
  }
  return `${text}; the word maps to ${concepts}`;
}

export function formatFindings(findings, glossary, limit = Infinity) {
  const lines = findings.slice(0, limit).map(finding => formatFinding(finding, glossary));
  if (findings.length > limit) {
    lines.push(`and ${findings.length - limit} more`);
  }
  return lines.join('\n');
}
