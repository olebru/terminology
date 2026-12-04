import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { commitsAll, gitCommits } from '../scripts/commit-hook.mjs';
import { contextiveFile } from '../scripts/contextive-file.mjs';
import { readGlossaryFromFolder } from '../scripts/lib/glossary.mjs';
import { createProject, rejectedTerm, runGit, runScript, terminologyRoot, writeProjectFile } from './project.mjs';

function editInput(project, filePath, content) {
  return JSON.stringify({
    session_id: 'test',
    cwd: project.root,
    hook_event_name: 'PreToolUse',
    tool_name: 'Write',
    tool_input: { file_path: path.join(project.root, filePath), content },
  });
}

function bashInput(project, command) {
  return JSON.stringify({ session_id: 'test', cwd: project.root, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
}

function runHook(scriptName, project, input) {
  const result = runScript(scriptName, { cwd: project.root, input, env: { CLAUDE_PLUGIN_DATA: project.dataFolder, CLAUDE_PLUGIN_ROOT: terminologyRoot } });
  return { ...result, output: result.stdout.trim() === '' ? null : JSON.parse(result.stdout) };
}

test('hooks.json registers the session start hook, the edit hook and the commit hook', () => {
  const { hooks } = JSON.parse(readFileSync(path.join(terminologyRoot, 'hooks/hooks.json'), 'utf8'));
  const [sessionStart] = hooks.SessionStart;
  assert.equal(sessionStart.matcher, 'startup|resume');
  assert.equal(sessionStart.hooks[0].async, true);
  const [edit, commit] = hooks.PreToolUse;
  assert.equal(edit.matcher, 'Edit|Write');
  assert.equal(edit.hooks[0].timeout, 10);
  assert.equal(commit.matcher, 'Bash');
  assert.equal(commit.hooks[0].if, 'Bash(git *)');
  assert.equal(commit.hooks[0].timeout, 60);
  assert.equal(commit.hooks[0].onFailure, 'block');
  for (const handler of [sessionStart.hooks[0], edit.hooks[0], commit.hooks[0]]) {
    assert.equal(handler.command, 'node');
    const script = handler.args[0].replace('${CLAUDE_PLUGIN_ROOT}', terminologyRoot);
    assert.ok(existsSync(script), script);
  }
});

test('the edit hook denies a new declared name with a word outside the vocabulary', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const glossaryFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /src\/check\.js:1: word outside the vocabulary "finding" in the declared name glossaryFinding/);
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /terminologist/);
});

test('the edit hook denies a new rejected word and applies an Edit in memory', t => {
  const project = createProject({ files: { '.claude/agents/check.md': 'The glossary.\n' } });
  t.after(project.remove);
  const input = JSON.stringify({
    cwd: project.root,
    tool_name: 'Edit',
    tool_input: { file_path: path.join(project.root, '.claude/agents/check.md'), old_string: 'The glossary.', new_string: 'The ' + rejectedTerm('concept-plan') + '.' },
  });
  const result = runHook('edit-hook.mjs', project, input);
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /\.claude\/agents\/check\.md:1: rejected word ".+" of the concept concept-plan; use "concept plan"/);
});

test('the edit hook in advisory mode allows an edit with findings and returns them as additional context', t => {
  const project = createProject({ advisoryMode: true });
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const glossaryFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(result.output.hookSpecificOutput.permissionDecision, undefined);
  assert.equal(result.output.hookSpecificOutput.permissionDecisionReason, undefined);
  assert.match(result.output.hookSpecificOutput.additionalContext, /allowed this edit of src\/check\.js in advisory mode/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /src\/check\.js:1: word outside the vocabulary "finding" in the declared name glossaryFinding/);
});

test('the edit hook allows an edit without findings', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const glossaryText = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output, null);
});

test('the edit hook skips every check when the general words are absent on the default branch', t => {
  const project = createProject({ generalWords: null });
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const glossaryFinding = 1;\n'));
  assert.equal(result.output, null);
});

test('the edit hook allows the edit with a system message when the glossary cannot be read', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['remote', 'remove', 'origin']);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const glossaryFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput, undefined);
  assert.match(result.output.systemMessage, /cannot be resolved/);
});

test('the edit hook allows the edit when the script fails', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, 'not json');
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput, undefined);
  assert.match(result.output.systemMessage, /edit hook failed/);
});

test('the edit hook ignores a file outside a git repository', t => {
  const project = createProject();
  t.after(project.remove);
  const input = JSON.stringify({ cwd: project.folder, tool_name: 'Write', tool_input: { file_path: path.join(project.folder, 'outside.js'), content: 'const glossaryFinding = 1;\n' } });
  const result = runScript('edit-hook.mjs', { cwd: project.folder, input });
  assert.equal(result.stdout, '');
});

test('the edit hook with a warm glossary cache returns within one second', t => {
  const project = createProject({ files: { 'src/check.js': 'const glossaryText = 1;\n' } });
  t.after(project.remove);
  const input = editInput(project, 'src/check.js', 'const glossaryText = 1;\nconst glossaryFinding = 2;\n');
  runHook('edit-hook.mjs', project, input);
  const durations = [];
  for (let run = 0; run < 5; run++) {
    const start = performance.now();
    const result = runHook('edit-hook.mjs', project, input);
    durations.push(performance.now() - start);
    assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  }
  durations.sort((first, second) => first - second);
  const median = durations[2];
  t.diagnostic(`edit hook with a warm glossary cache: median ${median.toFixed(0)} ms, fastest ${durations[0].toFixed(0)} ms, slowest ${durations[4].toFixed(0)} ms`);
  assert.ok(median < 1000, `median ${median} ms`);
});

test('gitCommits matches git [options] commit in compound commands and follows cd and -C', () => {
  assert.deepEqual(gitCommits('git status', '/project'), []);
  assert.deepEqual(gitCommits('git log --grep commit', '/project'), []);
  assert.deepEqual(gitCommits('git add x && git commit -m "a commit"', '/project'), [{ folder: '/project', args: ['-m', 'a commit'] }]);
  assert.deepEqual(gitCommits('cd sub && GIT_EDITOR=true git -C inner -c core.editor=true commit', '/project'), [{ folder: '/project/sub/inner', args: [] }]);
  assert.deepEqual(gitCommits("echo 'git commit'", '/project'), []);
});

test('commitsAll matches -a and --all but not option values', () => {
  assert.equal(commitsAll(['-a']), true);
  assert.equal(commitsAll(['-am', 'text']), true);
  assert.equal(commitsAll(['--all']), true);
  assert.equal(commitsAll(['-m', '-a']), false);
  assert.equal(commitsAll(['-ma']), false);
  assert.equal(commitsAll(['--message', '--all']), false);
  assert.equal(commitsAll(['-v', '-m', 'text']), false);
});

test('the commit hook ignores a command that is not git commit', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git status'));
  assert.equal(result.status, 0);
  assert.equal(result.output, null);
});

test('the commit hook denies staged findings and lists them', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'src/check.js', 'const glossaryFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the check"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /src\/check\.js:1: word outside the vocabulary "finding"/);
});

test('the commit hook lists at most 25 findings', t => {
  const project = createProject();
  t.after(project.remove);
  const lines = Array.from({ length: 30 }, (_, index) => `const glossary${'Finding'.repeat(index + 1)} = 1;`);
  writeProjectFile(project.root, 'src/check.js', lines.join('\n') + '\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the check"'));
  const reason = result.output.hookSpecificOutput.permissionDecisionReason;
  assert.equal(reason.match(/word outside the vocabulary/g).length, 25);
  assert.match(reason, /and 5 more/);
});

test('the commit hook denies -a and --all', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -am "Change"'));
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /git commit -a and --all/);
});

test('the commit hook in advisory mode allows staged findings and -a and returns them as additional context', t => {
  const project = createProject({ advisoryMode: true });
  t.after(project.remove);
  writeProjectFile(project.root, 'src/check.js', 'const glossaryFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -am "Add the check"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.hookSpecificOutput.permissionDecision, undefined);
  assert.match(result.output.hookSpecificOutput.additionalContext, /allowed these findings in advisory mode/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /git commit -a and --all/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /src\/check\.js:1: word outside the vocabulary "finding"/);
});

test('the commit hook in advisory mode denies a commit that mixes glossary/ with other files and lists the advisory findings in the reason', t => {
  const project = createProject({ advisoryMode: true });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\ntext\n');
  writeProjectFile(project.root, 'src/check.js', 'const glossaryFinding = 1;\n');
  runGit(project.root, ['add', '--all']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Change"'));
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /also changes: src\/check\.js/);
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /allowed these findings in advisory mode/);
  assert.equal(result.output.hookSpecificOutput.additionalContext, undefined);
});

test('the commit hook denies a commit that mixes glossary/ with other files', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\ntext\n');
  writeProjectFile(project.root, 'src/check.js', 'const glossaryText = 1;\n');
  runGit(project.root, ['add', '--all']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Change"'));
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /also changes: src\/check\.js/);
});

test('the commit hook denies a staged Contextive file that differs from the generated one and allows a matching one', async t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'contextive.glossary.yml', 'contexts: []\n');
  runGit(project.root, ['add', 'contextive.glossary.yml']);
  const differing = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the Contextive file"'));
  assert.match(differing.output.hookSpecificOutput.permissionDecisionReason, /staged contextive\.glossary\.yml differs/);
  writeProjectFile(project.root, 'contextive.glossary.yml', contextiveFile(await readGlossaryFromFolder(project.root)));
  runGit(project.root, ['add', 'contextive.glossary.yml']);
  const matching = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the Contextive file"'));
  assert.equal(matching.output, null);
});

test('the commit hook reads the last fetched default branch and returns a system message when the fetch fails', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['remote', 'set-url', 'origin', path.join(project.folder, 'absent.git')]);
  writeProjectFile(project.root, 'src/check.js', 'const glossaryFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the check"'));
  assert.match(result.output.systemMessage, /fetch of origin\/main failed/);
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
});

test('the commit hook exits 1 when the script fails, so that onFailure blocks the commit', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('commit-hook.mjs', project, 'not json');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /commit hook failed/);
});

test('the session start hook starts a fetch of the default branch and returns at once', async t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('session-start-hook.mjs', project, JSON.stringify({ cwd: project.root, hook_event_name: 'SessionStart', source: 'startup' }));
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  const fetchHead = path.join(project.root, '.git', 'FETCH_HEAD');
  for (let attempt = 0; attempt < 50 && !(existsSync(fetchHead) && statSync(fetchHead).size > 0); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(statSync(fetchHead).size > 0);
});
