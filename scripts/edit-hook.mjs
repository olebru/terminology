#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { checkEdit, editedFile, gitWorkingTree, loadGlossary } from './glossary-check.mjs';
import { formatFindings } from './lib/findings.mjs';
import { glossaryFolder } from './lib/glossary.mjs';

export const terminologistName = 'terminology:terminologist';

function writeOutput(output) {
  process.stdout.write(JSON.stringify(output) + '\n');
}

const findingTextLines = [
  'A new declared name may contain only counted terms of the glossary, within their contexts, and the general words in glossary/general-words.txt, and an edit may not add a rejected word.',
  'Use a term from the glossary of this branch, or start the terminologist with these findings: it adds the missing term or general word to glossary/ in this branch, or returns a question about it; ask the user every question of its report through the AskUserQuestion tool. A qualified human architect approves the glossary diff by merging the pull request.',
];

export function isGlossaryEditWithoutTerminologist(hookInput, relativePath) {
  return relativePath.startsWith(glossaryFolder + '/') && typeof hookInput.agent_type === 'string' && hookInput.agent_type !== terminologistName;
}

export function glossaryEditReason(relativePath, hookInput) {
  return [
    `The edit hook of terminology allows an edit under ${glossaryFolder}/ only from the agent ${terminologistName}; this edit of ${relativePath} comes from the agent ${hookInput.agent_type}.`,
    'Start the terminologist with the change to the glossary that the task needs.',
  ].join('\n');
}

export function findingReason(relativePath, findings, glossary) {
  return [`The edit hook of terminology denied this edit of ${relativePath}:`, formatFindings(findings, glossary), ...findingTextLines].join('\n');
}

export function glossaryEditOutput(relativePath, hookInput, glossary) {
  const reason = glossaryEditReason(relativePath, hookInput);
  if (glossary.configuration.advisoryMode) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: reason + '\nadvisory-mode: true in glossary/glossary-check.yml selects advisory mode, so the edit hook allowed this edit.' } };
  }
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
}

export function advisoryModeReason(relativePath, findings, glossary) {
  return [
    `The edit hook of terminology allowed this edit of ${relativePath} in advisory mode, with these findings:`,
    formatFindings(findings, glossary),
    ...findingTextLines,
    'advisory-mode: true in glossary/glossary-check.yml selects advisory mode; without it the edit hook denies an edit with findings.',
  ].join('\n');
}

export function findingOutput(relativePath, findings, glossary) {
  if (glossary.configuration.advisoryMode) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: advisoryModeReason(relativePath, findings, glossary) } };
  }
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: findingReason(relativePath, findings, glossary),
    },
  };
}

async function main() {
  const hookInput = JSON.parse(readFileSync(0, 'utf8'));
  const file = editedFile(hookInput);
  if (file === null) {
    return;
  }
  const loaded = await loadGlossary(file.root, gitWorkingTree);
  if (!loaded.readable) {
    writeOutput({ systemMessage: `terminology edit hook: ${loaded.message} The edit went through without a glossary check.` });
    return;
  }
  if (loaded.glossary === null) {
    return;
  }
  if (isGlossaryEditWithoutTerminologist(hookInput, file.relativePath)) {
    writeOutput(glossaryEditOutput(file.relativePath, hookInput, loaded.glossary));
    return;
  }
  const findings = checkEdit(hookInput, file, loaded.glossary);
  if (findings.length === 0) {
    return;
  }
  writeOutput(findingOutput(file.relativePath, findings, loaded.glossary));
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    writeOutput({ systemMessage: `terminology edit hook failed (${error.message}); the edit went through without a glossary check.` });
  }
}
