#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contextiveFile } from './contextive-file.mjs';
import { editedFile } from './glossary-check.mjs';
import { contextiveFilePath, generalWordsPath, glossaryFolder, readGlossaryFromFolder } from './lib/glossary.mjs';

function writeOutput(output) {
  process.stdout.write(JSON.stringify(output) + '\n');
}

export async function writeContextiveFileAfterEdit(hookInput) {
  const file = editedFile(hookInput);
  if (file === null || !file.relativePath.startsWith(glossaryFolder + '/') || !existsSync(path.join(file.root, generalWordsPath))) {
    return false;
  }
  const absolutePath = path.join(file.root, contextiveFilePath);
  const generated = contextiveFile(await readGlossaryFromFolder(file.root));
  if (existsSync(absolutePath) && readFileSync(absolutePath, 'utf8') === generated) {
    return false;
  }
  writeFileSync(absolutePath, generated);
  return true;
}

async function main() {
  const hookInput = JSON.parse(readFileSync(0, 'utf8'));
  if (await writeContextiveFileAfterEdit(hookInput)) {
    writeOutput({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `The Contextive file hook of terminology wrote ${contextiveFilePath} from the glossary of the working tree.` } });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    writeOutput({
      systemMessage: `terminology Contextive file hook failed (${error.message}); ${contextiveFilePath} may differ from the glossary. Run the contextive-file.mjs script of terminology.`,
    });
  }
}
