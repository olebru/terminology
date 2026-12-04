import path from 'node:path';
import { matchesAnyGlob } from './glossary.mjs';

export const builtInExtensionMap = {
  csharp: ['**/*.cs', '**/*.csx'],
  razor: ['**/*.razor', '**/*.cshtml'],
  swift: ['**/*.swift'],
  typescript: ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'],
  javascript: ['**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
  python: ['**/*.py', '**/*.pyi'],
  shell: ['**/*.sh', '**/*.bash', '**/*.zsh'],
  css: ['**/*.css'],
};

export function programmingLanguageOf(filePath, configuration = { programmingLanguages: {} }) {
  for (const [language, globs] of Object.entries(configuration.programmingLanguages ?? {})) {
    if (language in builtInExtensionMap && matchesAnyGlob(filePath, globs)) {
      return language;
    }
  }
  for (const [language, globs] of Object.entries(builtInExtensionMap)) {
    if (matchesAnyGlob(filePath, globs)) {
      return language;
    }
  }
  return null;
}

function blankRange(characters, start, end) {
  for (let index = start; index < end && index < characters.length; index++) {
    if (characters[index] !== '\n') {
      characters[index] = ' ';
    }
  }
}

function endOfQuoted(text, start, quote, backslashEscapes) {
  let index = start + quote.length;
  while (index < text.length) {
    if (backslashEscapes && text[index] === '\\') {
      index += 2;
      continue;
    }
    if (text.startsWith(quote, index)) {
      return index + quote.length;
    }
    if (quote.length === 1 && text[index] === '\n' && quote !== '`') {
      return index;
    }
    index++;
  }
  return text.length;
}

function endOfVerbatim(text, start) {
  let index = start + 2;
  while (index < text.length) {
    if (text[index] === '"') {
      if (text[index + 1] === '"') {
        index += 2;
        continue;
      }
      return index + 1;
    }
    index++;
  }
  return text.length;
}

function endOfBlockComment(text, start, open, close, nested) {
  let depth = 1;
  let index = start + open.length;
  while (index < text.length && depth > 0) {
    if (nested && text.startsWith(open, index)) {
      depth++;
      index += open.length;
    } else if (text.startsWith(close, index)) {
      depth--;
      index += close.length;
    } else {
      index++;
    }
  }
  return index;
}

const keywordsBeforeRegularExpression = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await',
]);

function startsRegularExpression(characters, index) {
  let previous = index - 1;
  while (previous >= 0 && /\s/.test(characters[previous])) {
    previous--;
  }
  if (previous < 0) {
    return true;
  }
  const character = characters[previous];
  if (/[\w$]/.test(character)) {
    let wordStart = previous;
    while (wordStart > 0 && /[\w$]/.test(characters[wordStart - 1])) {
      wordStart--;
    }
    return keywordsBeforeRegularExpression.has(characters.slice(wordStart, previous + 1).join(''));
  }
  return !/[)\]}]/.test(character);
}

function endOfRegularExpression(text, start) {
  let index = start + 1;
  let inClass = false;
  while (index < text.length && text[index] !== '\n') {
    const character = text[index];
    if (character === '\\') {
      index += 2;
      continue;
    }
    if (character === '[') {
      inClass = true;
    } else if (character === ']') {
      inClass = false;
    } else if (character === '/' && !inClass) {
      index++;
      while (index < text.length && /[a-z]/i.test(text[index])) {
        index++;
      }
      return index;
    }
    index++;
  }
  return index;
}

function hideCLike(text, language) {
  const characters = text.split('');
  const source = characters.join('');
  let index = 0;
  while (index < source.length) {
    if (language !== 'css' && source.startsWith('//', index)) {
      const end = source.indexOf('\n', index);
      const stop = end === -1 ? source.length : end;
      blankRange(characters, index, stop);
      index = stop;
    } else if (source.startsWith('/*', index)) {
      const end = endOfBlockComment(source, index, '/*', '*/', language === 'swift');
      blankRange(characters, index, end);
      index = end;
    } else if (source.startsWith('"""', index) && (language === 'csharp' || language === 'swift')) {
      const end = endOfQuoted(source, index, '"""', language === 'swift');
      blankRange(characters, index, end);
      index = end;
    } else if (language === 'csharp' && (source.startsWith('@"', index) || source.startsWith('$@"', index) || source.startsWith('@$"', index))) {
      const quoteStart = source.indexOf('"', index);
      const end = endOfVerbatim(source, quoteStart - 1);
      blankRange(characters, index, end);
      index = end;
    } else if (source[index] === '"' || (source[index] === "'" && language !== 'swift') || (source[index] === '`' && (language === 'javascript' || language === 'typescript'))) {
      const end = endOfQuoted(source, index, source[index], true);
      blankRange(characters, index, end);
      index = end;
    } else if (source[index] === '/' && (language === 'javascript' || language === 'typescript') && startsRegularExpression(characters, index)) {
      const end = endOfRegularExpression(source, index);
      blankRange(characters, index, end);
      index = end;
    } else {
      index++;
    }
  }
  return characters.join('');
}

function hidePython(text) {
  const characters = text.split('');
  const source = characters.join('');
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === '#') {
      const end = source.indexOf('\n', index);
      const stop = end === -1 ? source.length : end;
      blankRange(characters, index, stop);
      index = stop;
    } else if (source.startsWith('"""', index) || source.startsWith("'''", index)) {
      const end = endOfQuoted(source, index, source.slice(index, index + 3), true);
      blankRange(characters, index, end);
      index = end;
    } else if (character === '"' || character === "'") {
      const end = endOfQuoted(source, index, character, true);
      blankRange(characters, index, end);
      index = end;
    } else {
      index++;
    }
  }
  return characters.join('');
}

function hideShell(text) {
  const characters = text.split('');
  const source = characters.join('');
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    const previous = index === 0 ? '\n' : source[index - 1];
    const hereDocument = source.slice(index).match(/^<<-?[ \t]*(['"]?)([\w-]+)\1/);
    if (character === '#' && /[\s;|&(]/.test(previous)) {
      const end = source.indexOf('\n', index);
      const stop = end === -1 ? source.length : end;
      blankRange(characters, index, stop);
      index = stop;
    } else if (hereDocument) {
      const bodyStart = source.indexOf('\n', index);
      if (bodyStart === -1) {
        break;
      }
      const terminator = new RegExp('^[\\t]*' + hereDocument[2] + '$', 'm');
      const rest = source.slice(bodyStart + 1);
      const match = rest.match(terminator);
      const end = match ? bodyStart + 1 + match.index : source.length;
      blankRange(characters, bodyStart + 1, end);
      index = end + (match ? match[0].length : 0);
    } else if (character === "'") {
      const end = source.indexOf("'", index + 1);
      const stop = end === -1 ? source.length : end + 1;
      blankRange(characters, index, stop);
      index = stop;
    } else if (character === '"') {
      const end = endOfQuoted(source, index, '"', true);
      blankRange(characters, index, end);
      index = end;
    } else if (character === '\\') {
      index += 2;
    } else {
      index++;
    }
  }
  return characters.join('');
}

function hideRazorComments(text) {
  const characters = text.split('');
  const source = characters.join('');
  for (const [open, close] of [['@*', '*@'], ['<!--', '-->']]) {
    let start = source.indexOf(open);
    while (start !== -1) {
      const end = endOfBlockComment(source, start, open, close, false);
      blankRange(characters, start, end);
      start = source.indexOf(open, end);
    }
  }
  return characters.join('');
}

export function hideCommentsAndStringLiterals(text, language) {
  switch (language) {
    case 'csharp':
    case 'swift':
    case 'typescript':
    case 'javascript':
    case 'css':
      return hideCLike(text, language);
    case 'python':
      return hidePython(text);
    case 'shell':
      return hideShell(text);
    case 'razor':
      return hideRazorComments(text);
    default:
      return text;
  }
}

function matchingClose(text, openIndex, open, close) {
  let depth = 0;
  for (let index = openIndex; index < text.length; index++) {
    if (text[index] === open) {
      depth++;
    } else if (text[index] === close) {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return text.length;
}

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let partStart = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if ('([{<'.includes(character)) {
      depth++;
    } else if (')]}>'.includes(character) && depth > 0) {
      depth--;
    } else if (character === separator && depth === 0) {
      parts.push({ text: text.slice(partStart, index), offset: partStart });
      partStart = index + 1;
    }
  }
  parts.push({ text: text.slice(partStart), offset: partStart });
  return parts;
}

function parameterList(hidden, openIndex) {
  const closeIndex = matchingClose(hidden, openIndex, '(', ')');
  return splitTopLevel(hidden.slice(openIndex + 1, closeIndex), ',').map(part => ({
    text: part.text,
    offset: openIndex + 1 + part.offset,
  }));
}

function nextNonSpace(text, index) {
  while (index < text.length && /\s/.test(text[index])) {
    index++;
  }
  return index;
}

function skipGenericArguments(text, index) {
  const start = nextNonSpace(text, index);
  if (text[start] !== '<') {
    return start;
  }
  return nextNonSpace(text, matchingClose(text, start, '<', '>') + 1);
}

const csharpKeywords = new Set([
  'abstract', 'as', 'async', 'await', 'base', 'bool', 'break', 'case', 'catch', 'char', 'class', 'const', 'continue',
  'default', 'delegate', 'do', 'else', 'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'for',
  'foreach', 'get', 'goto', 'if', 'implicit', 'in', 'init', 'interface', 'internal', 'is', 'lock', 'namespace', 'new',
  'not', 'null', 'operator', 'or', 'and', 'out', 'override', 'params', 'partial', 'private', 'protected', 'public',
  'readonly', 'record', 'ref', 'required', 'return', 'sealed', 'set', 'sizeof', 'static', 'struct', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'unsafe', 'using', 'var', 'virtual', 'void', 'volatile', 'when', 'where', 'while',
  'with', 'yield', 'nameof', 'scoped', 'file', 'global',
]);

const csharpType = String.raw`[\w.]+(?:\s*<[^;{}()=]*?>)?\??(?:\[[,\s]*\])*\??`;
const csharpModifiers = 'public|private|protected|internal|static|readonly|virtual|override|abstract|async|sealed|const|new|partial|extern|unsafe|volatile|required|implicit|explicit|event|fixed|ref|delegate|file';

function csharpParameterNames(hidden, openIndex, names) {
  for (const parameter of parameterList(hidden, openIndex)) {
    const withoutDefault = parameter.text.split('=')[0].replace(/\[[^\]]*\]/g, ' ');
    const match = withoutDefault.match(/([A-Za-z_]\w*)\s*$/);
    if (match && !csharpKeywords.has(match[1]) && /\S\s+[A-Za-z_]\w*\s*$/.test(withoutDefault)) {
      names.push({ name: match[1], offset: parameter.offset + withoutDefault.lastIndexOf(match[1]) });
    }
  }
}

function csharpDeclaredNames(hidden) {
  const names = [];
  for (const match of hidden.matchAll(/\bnamespace\s+([\w.]+)/g)) {
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
  }
  for (const match of hidden.matchAll(/\b(?:class|struct|interface|enum|record(?:\s+(?:class|struct))?)\s+([A-Za-z_]\w*)/g)) {
    if (csharpKeywords.has(match[1])) {
      continue;
    }
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
    const afterName = skipGenericArguments(hidden, match.index + match[0].length);
    if (hidden[afterName] === '(') {
      csharpParameterNames(hidden, afterName, names);
    }
  }
  for (const match of hidden.matchAll(/\benum\s+\w+(?:\s*:\s*[\w.]+)?\s*\{/g)) {
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = matchingClose(hidden, openIndex, '{', '}');
    for (const member of splitTopLevel(hidden.slice(openIndex + 1, closeIndex), ',')) {
      const memberText = member.text.replace(/\[[^\]]*\]/g, m => ' '.repeat(m.length));
      const memberMatch = memberText.match(/^\s*([A-Za-z_]\w*)/);
      if (memberMatch) {
        names.push({ name: memberMatch[1], offset: openIndex + 1 + member.offset + memberText.indexOf(memberMatch[1]) });
      }
    }
  }
  const memberPattern = new RegExp(
    String.raw`\b(?:public|private|protected|internal)\b(?:\s+(?:${csharpModifiers}))*\s+(?:(?:${csharpType})\s+)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*(?=[(<{=;]|=>)`,
    'g',
  );
  for (const match of hidden.matchAll(memberPattern)) {
    if (csharpKeywords.has(match[1])) {
      continue;
    }
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
    const afterName = skipGenericArguments(hidden, match.index + match[0].length);
    if (hidden[afterName] === '(') {
      csharpParameterNames(hidden, afterName, names);
    }
  }
  const methodPattern = new RegExp(String.raw`(?:^|[;{}\]])\s*(?:(?:${csharpModifiers})\s+)*(?:${csharpType})\s+([A-Za-z_]\w*)\s*(?:<[^;{}()=]*?>)?\s*\(`, 'gm');
  for (const match of hidden.matchAll(methodPattern)) {
    if (csharpKeywords.has(match[1])) {
      continue;
    }
    const typeText = match[0].slice(0, match[0].lastIndexOf(match[1])).trim().replace(/^[;{}\]]/, '').trim().split(/\s+/).pop();
    if (csharpKeywords.has(typeText) && typeText !== 'void' && typeText !== 'bool' && typeText !== 'char') {
      continue;
    }
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
    csharpParameterNames(hidden, match.index + match[0].length - 1, names);
  }
  for (const match of hidden.matchAll(/\bvar\s+([A-Za-z_]\w*)/g)) {
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
  }
  const localPattern = new RegExp(String.raw`(?:^|[;{}(])\s*(?:(?:const|ref|readonly|using|scoped)\s+)*(${csharpType})\s+([A-Za-z_]\w*)\s*(?=[=;,)]|\bin\b)`, 'gm');
  for (const match of hidden.matchAll(localPattern)) {
    const typeName = match[1].trim();
    if (csharpKeywords.has(typeName) && typeName !== 'bool' && typeName !== 'char') {
      continue;
    }
    if (csharpKeywords.has(match[2])) {
      continue;
    }
    names.push({ name: match[2], offset: match.index + match[0].lastIndexOf(match[2]) });
  }
  return names;
}

const swiftKeywords = new Set([
  'class', 'struct', 'enum', 'protocol', 'actor', 'typealias', 'func', 'var', 'let', 'case', 'static', 'final', 'private',
  'public', 'internal', 'fileprivate', 'open', 'override', 'mutating', 'init', 'deinit', 'subscript', 'extension',
  'indirect', 'lazy', 'weak', 'unowned', 'some', 'any', 'inout', 'throws', 'async', 'await', 'where', 'in', 'return',
  'self', 'Self', 'true', 'false', 'nil', 'if', 'guard', 'else', 'switch', 'default', 'for', 'while', 'repeat', 'do',
  'catch', 'try', 'throw', 'import', 'operator', 'nonisolated', 'isolated', 'consuming', 'borrowing', 'convenience',
  'required', 'dynamic', 'optional', 'is', 'as',
]);

function swiftParameterNames(hidden, openIndex, names) {
  for (const parameter of parameterList(hidden, openIndex)) {
    const match = parameter.text.match(/^\s*([A-Za-z_]\w*)(?:\s+([A-Za-z_]\w*))?\s*:/);
    if (!match) {
      continue;
    }
    for (const name of [match[1], match[2]]) {
      if (name && name !== '_' && !swiftKeywords.has(name)) {
        names.push({ name, offset: parameter.offset + parameter.text.indexOf(name) });
      }
    }
  }
}

function swiftDeclaredNames(hidden) {
  const names = [];
  for (const match of hidden.matchAll(/\b(class|struct|enum|protocol|actor|typealias|func|var|let)\s+([A-Za-z_]\w*)/g)) {
    if (swiftKeywords.has(match[2])) {
      continue;
    }
    names.push({ name: match[2], offset: match.index + match[0].lastIndexOf(match[2]) });
    if (match[1] === 'func') {
      const afterName = skipGenericArguments(hidden, match.index + match[0].length);
      if (hidden[afterName] === '(') {
        swiftParameterNames(hidden, afterName, names);
      }
    }
  }
  for (const match of hidden.matchAll(/\b(?:init[?!]?|subscript)\s*(?:<[^>]*>)?\s*\(/g)) {
    swiftParameterNames(hidden, match.index + match[0].length - 1, names);
  }
  const withoutAssociatedValues = hidden.replace(/\([^()\n]*\)/g, m => ' '.repeat(m.length));
  for (const match of withoutAssociatedValues.matchAll(/(?:^|[{;])[ \t]*(?:indirect\s+)?case\s+([^:\n{}]+?)[ \t]*(?=$|\}|;)/gm)) {
    const listStart = match.index + match[0].lastIndexOf(match[1]);
    for (const member of splitTopLevel(match[1], ',')) {
      const memberMatch = member.text.match(/^\s*([A-Za-z_]\w*)\s*(?:=.*)?$/);
      if (memberMatch && !swiftKeywords.has(memberMatch[1])) {
        names.push({ name: memberMatch[1], offset: listStart + member.offset + member.text.indexOf(memberMatch[1]) });
      }
    }
  }
  return names;
}

const scriptKeywords = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with', 'else', 'do', 'try', 'new', 'typeof', 'await',
  'yield', 'in', 'of', 'const', 'let', 'var', 'class', 'import', 'export', 'from', 'default', 'case', 'throw',
]);

function bindingNames(pattern, offset, names) {
  const cleaned = pattern.replace(/=[^,}\]]*/g, m => ' '.repeat(m.length));
  for (const match of cleaned.matchAll(/(?:^|[{[,]|\.\.\.)\s*([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?(?=\s*(?:[,}\]]|$))/g)) {
    const name = match[2] ?? match[1];
    names.push({ name, offset: offset + match.index + match[0].lastIndexOf(name) });
  }
}

function scriptDeclaredNames(hidden) {
  const names = [];
  for (const match of hidden.matchAll(/\b(class|interface|type|enum|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*|\{|\[)/g)) {
    if (match[2] === '{' || match[2] === '[') {
      if (!['const', 'let', 'var'].includes(match[1])) {
        continue;
      }
      const openIndex = match.index + match[0].length - 1;
      const closeIndex = matchingClose(hidden, openIndex, match[2], match[2] === '{' ? '}' : ']');
      bindingNames(hidden.slice(openIndex, closeIndex + 1), openIndex, names);
      continue;
    }
    if (scriptKeywords.has(match[2])) {
      continue;
    }
    names.push({ name: match[2], offset: match.index + match[0].lastIndexOf(match[2]) });
  }
  const methodHead = /^[ \t]*(?:(?:public|private|protected|static|async|get|set|readonly|override|abstract|declare|accessor)\s+)*\*?\s*(#?[A-Za-z_$][\w$]*)\s*(?:<[^>\n]*>)?\s*\([^)]*\)\s*(?::\s*[^{=;\n]+)?\{/gm;
  for (const match of hidden.matchAll(methodHead)) {
    const name = match[1].replace(/^#/, '');
    if (scriptKeywords.has(name)) {
      continue;
    }
    names.push({ name, offset: match.index + match[0].indexOf(match[1]) + (match[1].startsWith('#') ? 1 : 0) });
  }
  return names;
}

function bracketDepthAtLineStarts(hidden) {
  const depths = new Map([[0, 0]]);
  let depth = 0;
  for (let index = 0; index < hidden.length; index++) {
    const character = hidden[index];
    if ('([{'.includes(character)) {
      depth++;
    } else if (')]}'.includes(character) && depth > 0) {
      depth--;
    } else if (character === '\n') {
      depths.set(index + 1, depth);
    }
  }
  return depths;
}

function pythonDeclaredNames(hidden) {
  const names = [];
  for (const match of hidden.matchAll(/\bdef\s+([A-Za-z_]\w*)\s*\(/g)) {
    names.push({ name: match[1], offset: match.index + match[0].indexOf(match[1], 3) });
    for (const parameter of parameterList(hidden, match.index + match[0].length - 1)) {
      const parameterMatch = parameter.text.match(/^\s*\**\s*([A-Za-z_]\w*)/);
      if (parameterMatch) {
        names.push({ name: parameterMatch[1], offset: parameter.offset + parameter.text.indexOf(parameterMatch[1]) });
      }
    }
  }
  for (const match of hidden.matchAll(/\bclass\s+([A-Za-z_]\w*)/g)) {
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
  }
  const depths = bracketDepthAtLineStarts(hidden);
  for (const match of hidden.matchAll(/^([ \t]*)([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?::[^=\n]*)?=(?!=)/gm)) {
    if (depths.get(match.index) !== 0) {
      continue;
    }
    let targetOffset = match.index + match[1].length;
    for (const target of match[2].split(',')) {
      const name = target.trim();
      names.push({ name, offset: targetOffset + target.indexOf(name) });
      targetOffset += target.length + 1;
    }
  }
  return names;
}

function shellDeclaredNames(hidden) {
  const names = [];
  for (const match of hidden.matchAll(/^[ \t]*(?:function\s+([\w-]+)|([\w-]+)\s*\(\s*\))/gm)) {
    const name = match[1] ?? match[2];
    names.push({ name, offset: match.index + match[0].indexOf(name) });
  }
  for (const match of hidden.matchAll(/(?:^|[;&|(]|\b(?:then|do|else)\b)[ \t]*(?:(?:export|local|readonly)(?:[ \t]+-\w+)*[ \t]+)?([A-Za-z_]\w*)(?:\[[^\]\n]*\])?\+?=/gm)) {
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
  }
  return names;
}

function cssDeclaredNames(hidden) {
  const names = [];
  let preludeStart = 0;
  for (let index = 0; index < hidden.length; index++) {
    const character = hidden[index];
    if (character === ';' || character === '}') {
      preludeStart = index + 1;
    } else if (character === '{') {
      const prelude = hidden.slice(preludeStart, index);
      const keyframes = prelude.match(/@(?:-\w+-)?keyframes\s+([\w-]+)/);
      if (keyframes) {
        names.push({ name: keyframes[1], offset: preludeStart + prelude.indexOf(keyframes[1], keyframes.index) });
      } else if (!prelude.trim().startsWith('@')) {
        for (const match of prelude.matchAll(/[.#](-?[_a-zA-Z][\w-]*)/g)) {
          names.push({ name: match[1], offset: preludeStart + match.index + 1 });
        }
      }
      preludeStart = index + 1;
    }
  }
  for (const match of hidden.matchAll(/(--[\w-]+)\s*:/g)) {
    names.push({ name: match[1], offset: match.index });
  }
  return names;
}

function razorDeclaredNames(text, hidden) {
  const names = [];
  for (const match of hidden.matchAll(/^[ \t]*@inject[ \t]+.+?[ \t]+([A-Za-z_]\w*)[ \t]*$/gm)) {
    names.push({ name: match[1], offset: match.index + match[0].lastIndexOf(match[1]) });
  }
  for (const match of hidden.matchAll(/^[ \t]*@page[ \t]+"([^"\n]*)"/gm)) {
    const routeOffset = match.index + match[0].indexOf('"') + 1;
    let segmentOffset = 0;
    for (const segment of match[1].split('/')) {
      const parameter = segment.match(/^\{\**([A-Za-z_]\w*)/);
      const name = parameter ? parameter[1] : segment;
      if (name.length > 0) {
        names.push({ name, offset: routeOffset + segmentOffset + segment.indexOf(name) });
      }
      segmentOffset += segment.length + 1;
    }
  }
  for (const match of hidden.matchAll(/@code\s*\{/g)) {
    const openIndex = match.index + match[0].length - 1;
    const block = hideCLike(text.slice(openIndex), 'csharp');
    const closeIndex = matchingClose(block, 0, '{', '}');
    for (const declared of csharpDeclaredNames(block.slice(0, closeIndex + 1))) {
      names.push({ name: declared.name, offset: openIndex + declared.offset });
    }
  }
  return names;
}

export function declaredNames(text, filePath, language) {
  const hidden = hideCommentsAndStringLiterals(text, language);
  let names;
  switch (language) {
    case 'csharp':
      names = csharpDeclaredNames(hidden);
      break;
    case 'razor':
      names = razorDeclaredNames(text, hidden);
      break;
    case 'swift':
      names = swiftDeclaredNames(hidden);
      break;
    case 'typescript':
    case 'javascript':
      names = scriptDeclaredNames(hidden);
      break;
    case 'python':
      names = pythonDeclaredNames(hidden);
      break;
    case 'shell':
      names = shellDeclaredNames(hidden);
      break;
    case 'css':
      names = cssDeclaredNames(hidden);
      break;
    default:
      return [];
  }
  const fileName = path.posix.basename(filePath);
  const extensionStart = fileName.lastIndexOf('.');
  names.push({ name: extensionStart > 0 ? fileName.slice(0, extensionStart) : fileName, offset: -1 });
  const seen = new Set();
  return names
    .filter(declared => declared.name.length > 0)
    .filter(declared => {
      const key = declared.name + '\0' + declared.offset;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort((first, second) => first.offset - second.offset);
}
