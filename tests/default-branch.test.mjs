import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultBranch, fetchDefaultBranchAfterFetchInterval, lastFetchTime, readObjects } from '../scripts/lib/default-branch.mjs';
import { createProject, runGit } from './project.mjs';

test('defaultBranch reads refs/remotes/origin/HEAD', t => {
  const project = createProject();
  t.after(project.remove);
  assert.equal(defaultBranch(project.root), 'main');
});

test('defaultBranch falls back to git ls-remote --symref origin HEAD', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['symbolic-ref', '--delete', 'refs/remotes/origin/HEAD']);
  assert.equal(defaultBranch(project.root), 'main');
});

test('defaultBranch returns null without an origin', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['remote', 'remove', 'origin']);
  assert.equal(defaultBranch(project.root), null);
});

test('fetchDefaultBranchAfterFetchInterval fetches only after the fetch interval', t => {
  const project = createProject();
  t.after(project.remove);
  assert.equal(lastFetchTime(project.root), 0);
  assert.equal(fetchDefaultBranchAfterFetchInterval(project.root, 'main'), true);
  const fetchTime = lastFetchTime(project.root);
  assert.ok(fetchTime > 0);
  assert.equal(fetchDefaultBranchAfterFetchInterval(project.root, 'main', fetchTime + 1000), true);
  assert.equal(lastFetchTime(project.root), fetchTime);
});

test('readObjects reads blobs by object name and marks missing ones', t => {
  const project = createProject();
  t.after(project.remove);
  const texts = readObjects(project.root, ['HEAD:glossary/general-words.txt', 'HEAD:absent.txt']);
  assert.match(texts.get('HEAD:glossary/general-words.txt'), /^check\n/);
  assert.equal(texts.get('HEAD:absent.txt'), null);
});
