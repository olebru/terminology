const lowercaseOrDigitBeforeUppercase = /([\p{Ll}\p{N}])(\p{Lu})/gu;
const uppercaseRunBeforeCapitalizedWord = /(\p{Lu}+)(\p{Lu}\p{Ll})/gu;
const separators = /[_\-./\s]+/u;
const letterOrDigitRun = /[\p{L}\p{N}]+/gu;
const digitsOnly = /^\p{N}+$/u;

function splitCase(text) {
  return text
    .replace(lowercaseOrDigitBeforeUppercase, '$1 $2')
    .replace(uppercaseRunBeforeCapitalizedWord, '$1 $2');
}

export function splitIntoWords(declaredName) {
  const words = [];
  for (const part of declaredName.split(separators)) {
    for (const run of splitCase(part).match(letterOrDigitRun) ?? []) {
      const word = run.toLowerCase();
      if (digitsOnly.test(word) || word.length < 2) {
        continue;
      }
      words.push(word);
    }
  }
  return words;
}

export function regularPlural(word) {
  if (/(?:s|x|z|ch|sh)$/u.test(word)) {
    return word + 'es';
  }
  if (/[b-df-hj-np-tv-z]y$/u.test(word)) {
    return word.slice(0, -1) + 'ies';
  }
  return word + 's';
}

export function termWords(term) {
  return (splitCase(term).match(letterOrDigitRun) ?? []).map(word => word.toLowerCase());
}

export function textWords(text) {
  const words = [];
  for (const run of text.matchAll(letterOrDigitRun)) {
    const split = splitCase(run[0]);
    let offsetInRun = 0;
    for (const part of split.split(' ')) {
      words.push({ word: part.toLowerCase(), offset: run.index + offsetInRun });
      offsetInRun += part.length;
    }
  }
  return words;
}

export function lineStarts(text) {
  const starts = [0];
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    starts.push(index + 1);
  }
  return starts;
}

export function lineAt(starts, offset) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low + 1;
}
