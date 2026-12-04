#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { checkEdit, editedFile, loadGlossary } from './glossary-check.mjs';
import { formatFindings } from './lib/findings.mjs';

const fetchTimeoutMilliseconds = 5000;

function writeOutput(output) {
  process.stdout.write(JSON.stringify(output) + '\n');
}

export function findingReason(relativePath, findings, glossary) {
  return [
    `The edit hook of terminology denied this edit of ${relativePath}:`,
    formatFindings(findings, glossary),
    'A new declared name may contain only counted terms of the glossary, within their contexts, and the general words in glossary/general-words.txt, and an edit may not add a rejected word.',
    'Use the approved term from the glossary, or start the terminologist with these findings: it writes a term proposal, and a qualified human architect approves it before code uses the word.',
  ].join('\n');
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
  writeOutput({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: findingReason(file.relativePath, findings, loaded.glossary),
    },
  });
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    writeOutput({ systemMessage: `terminology edit hook failed (${error.message}); the edit went through without a glossary check.` });
  }
}
