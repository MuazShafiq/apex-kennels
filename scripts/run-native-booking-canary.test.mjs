import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {verifyCanaryBindings} from './run-native-booking-canary.mjs';

const booking='APEX_PUBLIC_BOOKING_ENABLED';
const fixture=enabled=>[
  {name:'ASSETS',type:'assets'},
  ...['DATABASE_URL','TURNSTILE_SITE_KEY','TURNSTILE_SECRET_KEY','APEX_OWNER_EMAIL_FEED_ENABLED',
    'OWNER_EMAIL_FEED_SECRET'].map(name=>({name,type:'secret_text'})),
  {name:booking,type:'plain_text',text:enabled?'true':'false'},
  {name:'APEX_STAFF_DRAFTS_ENABLED',type:'plain_text',text:'true'},
  {name:'LOCATION_SEARCH_BUDGET',type:'durable_object_namespace',namespace_id:'fixture'},
];

test('allows only the reviewed booking change across the two Worker inventories',()=>{
  assert.doesNotThrow(()=>verifyCanaryBindings(fixture(false),fixture(true).reverse()));
  const changed=fixture(true);
  changed.find(item=>item.name==='APEX_STAFF_DRAFTS_ENABLED').text='false';
  assert.throws(()=>verifyCanaryBindings(fixture(false),changed),/other Worker bindings/);
  assert.throws(()=>verifyCanaryBindings(fixture(false),fixture(true).filter(item=>item.name!=='OWNER_EMAIL_FEED_SECRET')),
    /required Worker binding/);
});

test('refuses closed-state drift, unreadable activation flags and duplicate bindings',()=>{
  assert.throws(()=>verifyCanaryBindings(fixture(true),fixture(true)),/Unexpected booking gate/);
  const baseline=fixture(false);
  const exposed=[...fixture(true),{name:'WHATSAPP_ALERTS_ENABLED',type:'plain_text',text:'true'}];
  assert.throws(()=>verifyCanaryBindings(baseline,exposed),/activation boundary/);
  const unreadable=[...fixture(true),{name:'APEX_INVOICE_ISSUANCE_ENABLED',type:'secret_text'}];
  assert.throws(()=>verifyCanaryBindings(baseline,unreadable),/activation boundary/);
  assert.throws(()=>verifyCanaryBindings(baseline,[...fixture(true),{name:booking,type:'plain_text',text:'true'}]),
    /Unexpected Worker binding inventory/);
});

const baseline='10000000-0000-4000-8000-000000000001';
const candidate='10000000-0000-4000-8000-000000000002';
const unrelated='10000000-0000-4000-8000-000000000003';
const exec=promisify(execFile);

async function watchdogFixture(t,serving){
  const parent=await realpath(tmpdir());
  const root=await mkdtemp(join(parent,'apex-watchdog-test-'));
  t.after(async()=>{
    const target=await realpath(root);
    assert.equal(dirname(target),parent);
    assert.ok(basename(target).startsWith('apex-watchdog-test-'));
    await rm(target,{recursive:true,force:true});
  });
  const scripts=join(root,'scripts');
  const bin=join(root,'node_modules','wrangler','bin');
  const watchdog=join(scripts,'run-native-booking-canary.mjs');
  const active=join(root,'active.txt');
  const calls=join(root,'calls.txt');
  const status=join(root,'status.txt');
  const preload=join(root,'fetch.mjs');
  await mkdir(scripts);
  await mkdir(bin,{recursive:true});
  await Promise.all([
    copyFile(new URL('./run-native-booking-canary.mjs',import.meta.url),watchdog),
    writeFile(active,serving),writeFile(calls,''),
    writeFile(join(bin,'wrangler.js'),`
      const {readFileSync,writeFileSync,appendFileSync}=require('node:fs');
      const [command,id]=process.argv.slice(2);
      const {APEX_TEST_ACTIVE:active,APEX_TEST_CALLS:calls}=process.env;
      if(command==='deployments'){
        console.log(JSON.stringify([{created_on:'2026-01-01T00:00:00Z',
          versions:[{version_id:readFileSync(active,'utf8'),percentage:100}]}]));
      }else if(command==='rollback'){
        appendFileSync(calls,id+'\\n');
        writeFileSync(active,id);
      }else throw Error('Unexpected fixture command');
    `),
    writeFile(preload,`
      import {readFileSync} from 'node:fs';
      globalThis.fetch=async(input,options={})=>{
        const url=new URL(input);
        if(!['apexkennels.pages.dev','apex-kennels-api.muaz-shafiq18.workers.dev'].includes(url.host))
          throw Error('Unexpected fixture origin');
        if(readFileSync(process.env.APEX_TEST_ACTIVE,'utf8')!==${JSON.stringify(baseline)})
          throw Error('Expected rollback before closure probes');
        if(url.pathname==='/api/book/config')return Response.json({enabled:false});
        if(url.pathname==='/api/book'&&options.method==='POST'&&options.body==='{}')
          return new Response(null,{status:503});
        throw Error('Unexpected fixture request');
      };
    `),
  ]);
  const env={...process.env,APEX_TEST_ACTIVE:active,APEX_TEST_CALLS:calls,
    NODE_OPTIONS:'--import='+pathToFileURL(preload).href};
  const args=[watchdog,'watch',baseline,candidate,root,String(Date.now()+2000)];
  return {env,args,active,calls,status};
}

async function waitForProgress(path){
  const limit=Date.now()+10_000;
  while(Date.now()<limit){
    const value=await readFile(path,'utf8').catch(()=>null);
    if(value&&value!=='armed')return value;
    await sleep(50);
  }
  throw Error('Fixture watchdog did not finish');
}

test('a detached watchdog restores the exact baseline after its launcher exits',async t=>{
  const f=await watchdogFixture(t,candidate);
  await exec(process.execPath,['--input-type=module','--eval',`
    import {spawn} from 'node:child_process';
    const child=spawn(process.execPath,process.argv.slice(2),{
      detached:true,windowsHide:true,stdio:'ignore'
    });
    child.unref();
  `,'--','fixture',...f.args],{env:f.env,timeout:5000,windowsHide:true});
  assert.equal(await readFile(f.active,'utf8'),candidate,'Launcher must exit before rollback');
  assert.equal(await readFile(f.calls,'utf8'),'');
  assert.equal(await waitForProgress(f.status),'closed');
  assert.equal(await readFile(f.active,'utf8'),baseline);
  assert.equal((await readFile(f.calls,'utf8')).trim(),baseline);
});

test('the watchdog leaves a newer unrelated deployment in service',async t=>{
  const f=await watchdogFixture(t,unrelated);
  await assert.rejects(exec(process.execPath,f.args,{env:f.env,timeout:10_000,windowsHide:true}),
    error=>error.code===1);
  assert.equal(await readFile(f.status,'utf8'),'needs-recovery');
  assert.equal(await readFile(f.active,'utf8'),unrelated);
  assert.equal(await readFile(f.calls,'utf8'),'');
});
