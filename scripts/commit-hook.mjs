#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { contextiveFile } from './contextive-file.mjs';
import { checkStaged, loadGlossary } from './glossary-check.mjs';
import { readObjects, repositoryRoot } from './lib/default-branch.mjs';
import { formatFindings } from './lib/findings.mjs';
import { contextiveFilePath, glossaryAndOtherPaths, readGlossaryFromIndex } from './lib/glossary.mjs';

const fetchTimeoutMilliseconds = 30000;
const findingLimit = 25;
const commitOptionsWithValue = new Set(['-m', '-F', '-C', '-c', '-t', '--message', '--file', '--reuse-message', '--reedit-message', '--template', '--author', '--date', '--fixup', '--squash', '--trailer', '--cleanup', '--pathspec-from-file']);
const commitShortOptionsWithValue = new Set(['m', 'F', 'C', 'c', 't', 'S', 'u']);
const gitOptionsWithValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);

export function shellWords(command) {
  const commands = [];
  let words = [];
  let word = null;
  let index = 0;
  const endWord = () => {
    if (word !== null) {
      words.push(word);
      word = null;
    }
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) {
      commands.push(words);
    }
    words = [];
  };
  while (index < command.length) {
    const character = command[index];
    if (character === "'") {
      const end = command.indexOf("'", index + 1);
      const stop = end === -1 ? command.length : end;
      word = (word ?? '') + command.slice(index + 1, stop);
      index = stop + 1;
    } else if (character === '"') {
      let text = '';
      index++;
      while (index < command.length && command[index] !== '"') {
        if (command[index] === '\\' && index + 1 < command.length) {
          index++;
        }
        text += command[index];
        index++;
      }
      word = (word ?? '') + text;
      index++;
    } else if (character === '\\' && index + 1 < command.length) {
      word = (word ?? '') + command[index + 1];
      index += 2;
    } else if (';&|\n()'.includes(character)) {
      endCommand();
      index++;
    } else if (/\s/.test(character)) {
      endWord();
      index++;
    } else {
      word = (word ?? '') + character;
      index++;
    }
  }
  endCommand();
  return commands;
}

export function gitCommits(command, cwd) {
  const commits = [];
  let folder = cwd;
  for (const words of shellWords(command)) {
    let position = 0;
    while (position < words.length && /^[A-Za-z_]\w*=/.test(words[position])) {
      position++;
    }
    if (words[position] === 'cd' && words[position + 1] !== undefined) {
      folder = path.resolve(folder, words[position + 1]);
      continue;
    }
    if (words[position] !== 'git') {
      continue;
    }
    position++;
    let gitFolder = folder;
    while (position < words.length && words[position].startsWith('-')) {
      const option = words[position];
      if (option === '-C') {
        gitFolder = path.resolve(gitFolder, words[position + 1] ?? '.');
      }
      position += gitOptionsWithValue.has(option) ? 2 : 1;
    }
    if (words[position] === 'commit') {
      commits.push({ folder: gitFolder, args: words.slice(position + 1) });
    }
  }
  return commits;
}

export function commitsAll(args) {
  for (let position = 0; position < args.length; position++) {
    const arg = args[position];
    if (arg === '--') {
      return false;
    }
    if (arg === '--all') {
      return true;
    }
    if (commitOptionsWithValue.has(arg)) {
      position++;
      continue;
    }
    if (/^-[A-Za-z]+$/.test(arg)) {
      for (const letter of arg.slice(1)) {
        if (letter === 'a') {
          return true;
        }
        if (commitShortOptionsWithValue.has(letter)) {
          if (arg.endsWith(letter) && letter !== 'S' && letter !== 'u') {
            position++;
          }
          break;
        }
      }
    }
  }
  return false;
}

async function contextiveFileDiffers(root) {
  const staged = readObjects(root, [':' + contextiveFilePath]).get(':' + contextiveFilePath);
  const generated = contextiveFile(await readGlossaryFromIndex(root));
  return staged !== generated;
}

export async function commitFindings(root, args, glossary) {
  const glossaryPrFindings = [];
  const checkFindings = [];
  if (commitsAll(args)) {
    checkFindings.push('git commit -a and --all commit changes that the commit hook cannot check. Stage the files with git add and commit without -a or --all.');
  }
  const { paths, findings: stagedFindings } = checkStaged(root, glossary);
  const mixed = glossaryAndOtherPaths(paths);
  if (mixed !== null) {
    glossaryPrFindings.push(
      'A commit that changes glossary/ changes only files under glossary/, contextive.glossary.yml and the code owners file, so that the glossary PR contains glossary files only. This commit also changes: ' +
        mixed.otherPaths.join(', '),
    );
  }
  if (paths.includes(contextiveFilePath) && (await contextiveFileDiffers(root))) {
    const script = path.join(process.env.CLAUDE_PLUGIN_ROOT ?? '<terminology>', 'scripts', 'contextive-file.mjs');
    glossaryPrFindings.push(`The staged ${contextiveFilePath} differs from the one generated from the staged glossary. Run node ${script}, stage ${contextiveFilePath} and commit again.`);
  }
  if (stagedFindings.length > 0) {
    checkFindings.push(
      'The glossary check reports these findings in the staged files:\n' +
        formatFindings(stagedFindings, glossary, findingLimit) +
        '\nUse the approved terms from the glossary, or start the terminologist with these findings: it returns a term proposal as a question; ask the user every question of its report through the AskUserQuestion tool, and code uses the word only after a qualified human architect merges the glossary PR.',
    );
  }
  return { glossaryPrFindings, checkFindings };
}

export function hookOutput(messages, findings, advisoryModeFindings) {
  const output = {};
  if (messages.length > 0) {
    output.systemMessage = messages.join('\n');
  }
  const advisoryModeText =
    advisoryModeFindings.length > 0
      ? 'The commit hook of terminology allowed these findings in advisory mode; without advisory-mode: true in glossary/glossary-check.yml it denies them:\n' +
        advisoryModeFindings.join('\n')
      : null;
  if (findings.length > 0) {
    output.hookSpecificOutput = {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: ['The commit hook of terminology denied this commit.', ...findings, ...(advisoryModeText === null ? [] : [advisoryModeText])].join('\n'),
    };
  } else if (advisoryModeText !== null) {
    output.hookSpecificOutput = { hookEventName: 'PreToolUse', additionalContext: advisoryModeText };
  }
  return output;
}

function writeOutput(output) {
  process.stdout.write(JSON.stringify(output) + '\n');
}

async function main() {
  const hookInput = JSON.parse(readFileSync(0, 'utf8'));
  const command = hookInput.tool_input?.command;
  if (typeof command !== 'string') {
    return;
  }
  const findings = [];
  const advisoryModeFindings = [];
  const messages = [];
  for (const commit of gitCommits(command, hookInput.cwd ?? process.cwd())) {
    const root = repositoryRoot(commit.folder);
    if (root === null) {
      continue;
    }
    const loaded = await loadGlossary(root, { fetch: 'always', fetchTimeoutMilliseconds });
    if (!loaded.readable) {
      messages.push(`terminology commit hook: ${loaded.message} The commit went through without a glossary check.`);
      continue;
    }
    if (loaded.message) {
      messages.push('terminology commit hook: ' + loaded.message);
    }
    if (loaded.glossary === null) {
      continue;
    }
    const { glossaryPrFindings, checkFindings } = await commitFindings(root, commit.args, loaded.glossary);
    findings.push(...glossaryPrFindings);
    (loaded.glossary.configuration.advisoryMode ? advisoryModeFindings : findings).push(...checkFindings);
  }
  const output = hookOutput(messages, findings, advisoryModeFindings);
  if (Object.keys(output).length > 0) {
    writeOutput(output);
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`terminology commit hook failed: ${error.stack ?? error.message}\n`);
    process.exitCode = 1;
  }
}
