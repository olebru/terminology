import { execFileSync } from 'node:child_process';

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
