#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { checkEdit, editedFile, loadGlossary } from './glossary-check.mjs';
import { formatFindings } from './lib/findings.mjs';

const fetchTimeoutMilliseconds = 5000;

function writeOutput(output) {
  process.stdout.write(JSON.stringify(output) + '\n');
}

const findingTextLines = [
  'A new declared name may contain only counted terms of the glossary, within their contexts, and the general words in glossary/general-words.txt, and an edit may not add a rejected word.',
  'Use the approved term from the glossary, or start the terminologist with these findings: it returns a term proposal as a question; ask the user every question of its report through the AskUserQuestion tool, and code uses the word only after a qualified human architect merges the glossary PR.',
];

export function findingReason(relativePath, findings, glossary) {
  return [`The edit hook of terminology denied this edit of ${relativePath}:`, formatFindings(findings, glossary), ...findingTextLines].join('\n');
}

export function advisoryModeReason(relativePath, findings, glossary) {
  return [
    `The edit hook of terminology allowed this edit of ${relativePath} in advisory mode, with these findings:`,
    formatFindings(findings, glossary),
    ...findingTextLines,
    'advisory-mode: true in glossary/glossary-check.yml on the default branch selects advisory mode; without it the edit hook denies an edit with findings.',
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
  const loaded = await loadGlossary(file.root, { fetch: 'interval', fetchTimeoutMilliseconds });
  if (!loaded.readable) {
    writeOutput({ systemMessage: `terminology edit hook: ${loaded.message} The edit went through without a glossary check.` });
    return;
  }
  if (loaded.glossary === null) {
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
