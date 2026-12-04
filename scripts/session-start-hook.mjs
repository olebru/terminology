#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { defaultBranch, fetchDefaultBranchInBackground, repositoryRoot } from './lib/default-branch.mjs';

function main() {
  const hookInput = JSON.parse(readFileSync(0, 'utf8'));
  const root = repositoryRoot(hookInput.cwd ?? process.cwd());
  if (root === null) {
    return;
  }
  const branch = defaultBranch(root);
  if (branch === null) {
    return;
  }
  fetchDefaultBranchInBackground(root, branch);
}

if (import.meta.main) {
  try {
    main();
  } catch {
    process.exitCode = 0;
  }
}
