import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { commitsAll, gitCommits } from '../scripts/commit-hook.mjs';
import { terminologistName } from '../scripts/edit-hook.mjs';
import { contextiveFile } from '../scripts/contextive-file.mjs';
import { readGlossaryFromFolder } from '../scripts/lib/glossary.mjs';
import { createProject, rejectedTerm, runGit, runScript, terminologyRoot, testGeneralWords, writeProjectFile } from './project.mjs';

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

test('hooks.json registers the edit hook and the commit hook on PreToolUse and the Contextive file hook on PostToolUse', () => {
  const { hooks } = JSON.parse(readFileSync(path.join(terminologyRoot, 'hooks/hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(hooks), ['PreToolUse', 'PostToolUse']);
  const [edit, commit] = hooks.PreToolUse;
  const [contextive] = hooks.PostToolUse;
  assert.equal(contextive.matcher, 'Edit|Write');
  assert.equal(contextive.hooks[0].timeout, 10);
  assert.equal(edit.matcher, 'Edit|Write');
  assert.equal(edit.hooks[0].timeout, 10);
  assert.equal(commit.matcher, 'Bash');
  assert.equal(commit.hooks[0].if, 'Bash(git *)');
  assert.equal(commit.hooks[0].timeout, 60);
  assert.equal(commit.hooks[0].onFailure, 'block');
  for (const handler of [edit.hooks[0], commit.hooks[0], contextive.hooks[0]]) {
    assert.equal(handler.command, 'node');
    const script = handler.args[0].replace('${CLAUDE_PLUGIN_ROOT}', terminologyRoot);
    assert.ok(existsSync(script), script);
  }
});

test('the edit hook denies a new declared name with a word outside the vocabulary', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const textFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /src\/check\.js:1: word outside the vocabulary "finding" in the declared name textFinding/);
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
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const textFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(result.output.hookSpecificOutput.permissionDecision, undefined);
  assert.equal(result.output.hookSpecificOutput.permissionDecisionReason, undefined);
  assert.match(result.output.hookSpecificOutput.additionalContext, /allowed this edit of src\/check\.js in advisory mode/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /src\/check\.js:1: word outside the vocabulary "finding" in the declared name textFinding/);
});

test('the edit hook allows an edit without findings', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const wordText = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output, null);
});

test('the edit hook skips every check when the general words are absent from the working tree', t => {
  const project = createProject({ generalWords: null });
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const textFinding = 1;\n'));
  assert.equal(result.output, null);
});

test('the edit hook reads the glossary from the working tree, with uncommitted changes and without a fetch', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['remote', 'remove', 'origin']);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  const result = runHook('edit-hook.mjs', project, editInput(project, 'src/check.js', 'const textFinding = 1;\n'));
  assert.equal(result.status, 0);
  assert.equal(result.output, null);
});

function glossaryEditInput(project, claudeCodeAgent) {
  const input = JSON.parse(editInput(project, 'glossary/general-words.txt', 'glossary\n'));
  return JSON.stringify(claudeCodeAgent === undefined ? input : { ...input, agent_id: 'a1', agent_type: claudeCodeAgent });
}

test('the edit hook denies an edit under glossary/ from an agent other than the terminologist', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, glossaryEditInput(project, 'Explore'));
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /only from the agent terminology:terminologist; this edit of glossary\/general-words\.txt comes from the agent Explore/);
});

test('the edit hook allows an edit under glossary/ from the terminologist and from a hook input without an agent type', t => {
  const project = createProject();
  t.after(project.remove);
  assert.equal(runHook('edit-hook.mjs', project, glossaryEditInput(project, terminologistName)).output, null);
  assert.equal(runHook('edit-hook.mjs', project, glossaryEditInput(project, undefined)).output, null);
});

test('the edit hook in advisory mode allows an edit under glossary/ from another agent and returns the reason as additional context', t => {
  const project = createProject({ advisoryMode: true });
  t.after(project.remove);
  const result = runHook('edit-hook.mjs', project, glossaryEditInput(project, 'Explore'));
  assert.equal(result.output.hookSpecificOutput.permissionDecision, undefined);
  assert.match(result.output.hookSpecificOutput.additionalContext, /comes from the agent Explore/);
});

test('the edit hook allows an edit under glossary/ from another agent when the general words are absent', t => {
  const project = createProject({ generalWords: null });
  t.after(project.remove);
  assert.equal(runHook('edit-hook.mjs', project, glossaryEditInput(project, 'Explore')).output, null);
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
  const input = JSON.stringify({ cwd: project.folder, tool_name: 'Write', tool_input: { file_path: path.join(project.folder, 'outside.js'), content: 'const textFinding = 1;\n' } });
  const result = runScript('edit-hook.mjs', { cwd: project.folder, input });
  assert.equal(result.stdout, '');
});

test('the edit hook with a warm glossary cache returns within one second', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const input = editInput(project, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\n');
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
  writeProjectFile(project.root, 'src/check.js', 'const textFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the check"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /src\/check\.js:1: word outside the vocabulary "finding"/);
});

test('the commit hook lists at most 25 findings', t => {
  const project = createProject();
  t.after(project.remove);
  const lines = Array.from({ length: 30 }, (_, index) => `const text${'Finding'.repeat(index + 1)} = 1;`);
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
  writeProjectFile(project.root, 'src/check.js', 'const textFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -am "Add the check"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.hookSpecificOutput.permissionDecision, undefined);
  assert.match(result.output.hookSpecificOutput.additionalContext, /allowed these findings in advisory mode/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /git commit -a and --all/);
  assert.match(result.output.hookSpecificOutput.additionalContext, /src\/check\.js:1: word outside the vocabulary "finding"/);
});

test('the commit hook allows a commit that changes glossary/ together with other files and checks them against the staged glossary', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const textFinding = 1;\n');
  runGit(project.root, ['add', '--all']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Change"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, null);
});

test('the commit hook reads the glossary from the index, not from the working tree or the remote', t => {
  const project = createProject();
  t.after(project.remove);
  runGit(project.root, ['remote', 'remove', 'origin']);
  writeProjectFile(project.root, 'src/check.js', 'const textFinding = 1;\n');
  runGit(project.root, ['add', 'src/check.js']);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the check"'));
  assert.equal(result.output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /word outside the vocabulary "finding"/);
  assert.equal(result.output.systemMessage, undefined);
});

test('the commit hook allows a staged Contextive file that differs from the generated one', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'contextive.glossary.yml', 'contexts: []\n');
  runGit(project.root, ['add', 'contextive.glossary.yml']);
  const result = runHook('commit-hook.mjs', project, bashInput(project, 'git commit -m "Add the Contextive file"'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, null);
});

function postEditInput(project, filePath) {
  return JSON.stringify({ cwd: project.root, hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(project.root, filePath) }, tool_response: {} });
}

test('the Contextive file hook writes the Contextive file after an edit under glossary/ and returns additional context', async t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\nterm\n');
  const result = runHook('contextive-file-hook.mjs', project, postEditInput(project, 'glossary/general-words.txt'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(result.output.hookSpecificOutput.additionalContext, /wrote contextive\.glossary\.yml/);
  assert.equal(readFileSync(path.join(project.root, 'contextive.glossary.yml'), 'utf8'), contextiveFile(await readGlossaryFromFolder(project.root)));
  const again = runHook('contextive-file-hook.mjs', project, postEditInput(project, 'glossary/general-words.txt'));
  assert.equal(again.output, null);
});

test('the Contextive file hook writes nothing after an edit outside glossary/ or without the general words', t => {
  const project = createProject();
  t.after(project.remove);
  const outside = runHook('contextive-file-hook.mjs', project, postEditInput(project, 'src/check.js'));
  assert.equal(outside.output, null);
  assert.equal(existsSync(path.join(project.root, 'contextive.glossary.yml')), false);
  const withoutGeneralWords = createProject({ generalWords: null });
  t.after(withoutGeneralWords.remove);
  const result = runHook('contextive-file-hook.mjs', withoutGeneralWords, postEditInput(withoutGeneralWords, 'glossary/contexts.yml'));
  assert.equal(result.output, null);
  assert.equal(existsSync(path.join(withoutGeneralWords.root, 'contextive.glossary.yml')), false);
});

test('the Contextive file hook returns a system message when the glossary does not parse', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/concepts/term.yml', 'id: term\nterms: [\n');
  const result = runHook('contextive-file-hook.mjs', project, postEditInput(project, 'glossary/concepts/term.yml'));
  assert.equal(result.status, 0);
  assert.match(result.output.systemMessage, /Contextive file hook failed/);
});

test('the commit hook exits 1 when the script fails, so that onFailure blocks the commit', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runHook('commit-hook.mjs', project, 'not json');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /commit hook failed/);
});
