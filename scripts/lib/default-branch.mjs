import { execFileSync, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';

export const fetchIntervalMilliseconds = 5 * 60 * 1000;

export function git(root, args, input, timeout) {
  return execFileSync('git', args, {
    cwd: root,
    input,
    timeout,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export function gitOrNull(root, args, input, timeout) {
  try {
    return git(root, args, input, timeout);
  } catch {
    return null;
  }
}

export function repositoryRoot(folder) {
  const output = gitOrNull(folder, ['rev-parse', '--show-toplevel']);
  return output === null ? null : output.trim();
}

export function readObjects(root, objectNames) {
  const texts = new Map();
  if (objectNames.length === 0) {
    return texts;
  }
  const output = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: objectNames.join('\n') + '\n',
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let position = 0;
  for (const objectName of objectNames) {
    const headerEnd = output.indexOf(0x0a, position);
    const header = output.subarray(position, headerEnd).toString('utf8');
    position = headerEnd + 1;
    if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
      texts.set(objectName, null);
      continue;
    }
    const size = Number(header.split(' ')[2]);
    texts.set(objectName, output.subarray(position, position + size).toString('utf8'));
    position += size + 1;
  }
  return texts;
}

export function defaultBranch(root) {
  const symbolicRef = gitOrNull(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  if (symbolicRef !== null && symbolicRef.trim().startsWith('refs/remotes/origin/')) {
    return symbolicRef.trim().slice('refs/remotes/origin/'.length);
  }
  const remoteHead = gitOrNull(root, ['ls-remote', '--symref', 'origin', 'HEAD'], undefined, 5000);
  const match = remoteHead?.match(/^ref: refs\/heads\/(\S+)\tHEAD$/m);
  return match ? match[1] : null;
}

export function fetchDefaultBranch(root, branch, timeoutMilliseconds) {
  return gitOrNull(root, ['fetch', '--quiet', '--no-tags', 'origin', branch], undefined, timeoutMilliseconds) !== null;
}

export function fetchDefaultBranchInBackground(root, branch) {
  const args = branch ? ['fetch', '--quiet', '--no-tags', 'origin', branch] : ['fetch', '--quiet', '--no-tags', 'origin'];
  const child = spawn('git', args, { cwd: root, detached: true, stdio: 'ignore' });
  child.unref();
}

export function lastFetchTime(root) {
  const fetchHead = gitOrNull(root, ['rev-parse', '--git-path', 'FETCH_HEAD']);
  if (fetchHead === null) {
    return 0;
  }
  try {
    return statSync(path.resolve(root, fetchHead.trim())).mtimeMs;
  } catch {
    return 0;
  }
}

export function fetchDefaultBranchAfterFetchInterval(root, branch, now = Date.now(), timeoutMilliseconds) {
  if (now - lastFetchTime(root) < fetchIntervalMilliseconds) {
    return true;
  }
  return fetchDefaultBranch(root, branch, timeoutMilliseconds);
}
