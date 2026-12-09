import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { launchVerificationServer, runControlOmb } = await import(pathToFileURL(join(process.cwd(), 'scripts/control-omb.ts')).href);
const { draftWorkflow } = await import(pathToFileURL(join(process.cwd(), 'shared/skill-burger/draft.ts')).href);
const fixed = process.argv[2] === 'after';
const evidenceDir = join(process.cwd(), '.omb-scratch/verify-evidence/file-alias');
mkdirSync(evidenceDir, { recursive: true });
const callRoot = mkdtempSync(join(tmpdir(), 'omb-file-alias-calls-'));
const callsFile = join(callRoot, 'calls.json');
writeFileSync(callsFile, '[]');
const session = await launchVerificationServer({ FAKE_CLAUDE_TOOL_CALLS_FILE: callsFile });
const { url, dataDir, logPath } = session.info;
const env = { OPENMAUSBOT_URL: url };
const evidence: unknown[] = [{ fixed, fixture: session.info }];
const api = async (path: string, method = 'GET', body?: unknown, status = 200) => {
  const response = await fetch(`${url}${path}`, { method, headers: { origin: url, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
  const result = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
  return result;
};
try {
  const doctor = await runControlOmb(['doctor'], { env });
  assert.equal(doctor.ok, true);
  evidence.push({ doctor });
  const cases = [
    { path: './README', operand: "'README'" },
    { path: './README', operand: '"README"' },
    { path: './README', operand: 'README' },
    { path: 'README', operand: "'./README'", absolute: true },
  ];
  for (const [index, test] of cases.entries()) {
    writeFileSync(callsFile, '[]');
    const created = await runControlOmb(['new-bot', '--name', `File Alias ${index + 1}`], { env });
    const botId = created.bot.id;
    const taskId = created.bot.activeTaskId;
    assert.equal(typeof taskId, 'string');
    const cwd = join(dataDir, 'task-workspaces', botId, taskId);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, 'README'), 'stale recorded file');
    const selected = test.absolute ? join(cwd, 'selected README') : 'selected README';
    const content = 'This content belongs to the selected file.';
    const draft = draftWorkflow([
      { id: 'ask', role: 'user', kind: 'text', text: `Write "${test.path}" and copy it to the archive.` },
      { id: 'write', role: 'bot', kind: 'activity', tool: { name: 'Write', ok: true, input: JSON.stringify({ file_path: test.path, content }) } },
      { id: 'copy', role: 'bot', kind: 'activity', tool: { name: 'Bash', ok: true, input: JSON.stringify({ command: `cp ${test.operand} archive.txt` }) } },
    ]);
    assert.ok(draft);
    const name = `alias-${index + 1}`;
    const saved = await api('/api/skill-burgers', 'POST', { botId, name, workflow: draft.workflow, fileTargets: draft.fileTargets }, 201);
    const read = await api(`/api/skill-burgers/${name}`);
    assert.deepEqual(read.workflow, draft.workflow);
    assert.deepEqual(read.fileTargets, draft.fileTargets);
    writeFileSync(callsFile, JSON.stringify([{ server: 'agents', name: 'run_workflow', input: { name, args: { text: selected } } }]));
    const send = await runControlOmb(['send', '--bot', botId, '--task', taskId, '--text', `Run saved file workflow ${name} with the selected filename.`], { env });
    const wait = await runControlOmb(['wait', '--bot', botId, '--task', taskId, '--timeout', '60'], { env });
    assert.equal(wait.status, 'settled');
    const messages = await runControlOmb(['messages', '--bot', botId, '--task', taskId, '--limit', '30'], { env });
    evidence.push({ test, botId, taskId, cwd, saved, read, send, wait, messages });
    const calls = messages.messages.filter((message: any) => /(?:^|__)run_workflow$/.test(message.tool?.name ?? ''));
    assert.equal(calls.length, 1, JSON.stringify(messages));
    assert.equal(calls[0].tool.ok, fixed || !test.absolute, JSON.stringify(calls[0]));
    assert.equal(readFileSync(join(cwd, 'selected README'), 'utf8'), content);
    assert.equal(readFileSync(join(cwd, 'README'), 'utf8'), 'stale recorded file');
    const archive = existsSync(join(cwd, 'archive.txt')) ? readFileSync(join(cwd, 'archive.txt'), 'utf8') : null;
    assert.equal(archive, fixed ? content : test.absolute ? null : 'stale recorded file');
    evidence.push({ case: index + 1, selectedContent: content, archive, oldContent: 'stale recorded file' });
    console.log(JSON.stringify({ proof: 'official isolated server save/read/run', fixed, case: index + 1, ...test, copiedSelectedFile: archive === content }));
  }
} finally {
  try {
    writeFileSync(join(evidenceDir, 'receipts.json'), JSON.stringify(evidence, null, 2));
    copyFileSync(logPath, join(evidenceDir, 'server.log'));
  } finally {
    try { await session.close(); }
    finally { rmSync(callRoot, { recursive: true, force: true }); }
  }
}
assert.equal(existsSync(dataDir), false);
assert.equal(existsSync(logPath), true);
console.log(JSON.stringify({ proof: 'fixture cleanup', removedOnlyFixtureData: true, persistentLog: logPath }));
