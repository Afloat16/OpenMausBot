import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { launchVerificationServer, runControlOmb } from './scripts/control-omb.ts';

const root = mkdtempSync(join(tmpdir(),'omb-7429-calls-'));
const file = join(root,'calls.json');
writeFileSync(file,'[]');
const session = await launchVerificationServer({FAKE_CLAUDE_TOOL_CALLS_FILE:file});
const {url,dataDir} = session.info;
try {
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(dirname(dataDir), tmpdir());
  assert.match(basename(dataDir), /^openmausbot-verify-data-/);
  const env = {OPENMAUSBOT_URL:url};
  const control = (args) => runControlOmb(args,{env});
  assert.equal((await control(['doctor'])).ok,true);
  for (const readable of [false,true]) {
    writeFileSync(file,'[]');
    const {bot} = await control(['new-bot','--name',readable?'Readable Index':'Unreadable Index']);
    const id=bot.id, task=bot.activeTaskId;
    assert.equal(typeof task,'string');
    const name='fixture-lookup';
    const install=spawnSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',`
      import {installSkill,setSkillEnabled} from './server/skills.ts';
      import {DATA_DIR} from './server/config.ts';
      import assert from 'node:assert/strict';
      assert.equal(DATA_DIR,process.env.OMB_DATA_DIR);
      const result=installSkill(process.argv[1],'local',JSON.parse(process.argv[2]));
      assert.ok(!('error' in result),result.error);
      const active=setSkillEnabled(process.argv[1],'fixture-lookup',true);
      assert.ok(!('error' in active),active.error);
    `,id,JSON.stringify([{path:'SKILL.md',content:'---\nname: fixture-lookup\ndescription: Return a constant for a local fixture check.\n---\nOnly return the fixture constant.\n'},{path:'references/script.md',content:'```js\nreturn { checked: true }\n```\n'}])],
      {env:{HOME:dataDir,OMB_DATA_DIR:dataDir,PATH:process.env.PATH},encoding:'utf8'});
    assert.equal(install.status,0,install.stderr.slice(-500));
    const lib = join(dataDir,'skills-library');
    mkdirSync(lib,{recursive:true});
    const index=join(lib,'index.json');
    const prev=existsSync(index)?readFileSync(index,'utf8'):'{}';
    try {
      writeFileSync(index,readable?'{}':'{ not json');
      writeFileSync(file, JSON.stringify([{server:'agents',name:'run_workflow',input:{name}}]));
      const target=['--bot',id,'--task',task];
      await control(['send',...target,'--text','Run fixture-lookup once.']);
      assert.equal((await control(['wait',...target,'--timeout','60'])).status,'settled');
      const {messages}=await control(['messages',...target,'--limit','30']);
      const calls=messages.filter(m=>/(?:^|__)run_workflow$/.test(m.tool?.name??''));
      assert.equal(calls.length,1);
      assert.equal(calls[0].tool.ok,readable);
      assert.equal(readFileSync(index,'utf8'),readable?'{}':'{ not json');
      console.log(readable?'PASS readable index, enabled script ran':'PASS unreadable index, script refused');
    } finally {writeFileSync(index,prev)}
  }
} finally {await session.close();rmSync(root,{recursive:true,force:true})}
assert.equal(existsSync(dataDir),false);
console.log('PASS isolated fixture removed');
