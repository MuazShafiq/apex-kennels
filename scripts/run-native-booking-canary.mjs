/** Production canary operator. Rehearsal only reads deployment state and sends empty probes. */
import {execFile,spawn} from 'node:child_process';
import {mkdtemp,readFile,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

const file=fileURLToPath(import.meta.url);
const root=fileURLToPath(new URL('../',import.meta.url));
const wrangler=resolve(root,'node_modules/wrangler/bin/wrangler.js');
const pages='https://apexkennels.pages.dev';
const worker='https://apex-kennels-api.muaz-shafiq18.workers.dev';
const booking='APEX_PUBLIC_BOOKING_ENABLED';
const otherGates=['APEX_INVOICE_APPROVAL_ENABLED','APEX_INVOICE_ISSUANCE_ENABLED','APEX_INVOICE_WHATSAPP_ENABLED','WHATSAPP_ALERTS_ENABLED'];
const versionId=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const canaryMs=300_000;
const run=promisify(execFile);

async function cf(...args){
  const {stdout}=await run(process.execPath,[wrangler,...args,'--config','wrangler.jsonc'],{
    cwd:root,windowsHide:true,timeout:22_000
  });
  return stdout;
}

function requireVersions(baseline,candidate){
  if(!versionId.test(baseline??'')||!versionId.test(candidate??'')||baseline===candidate)
    throw Error('Supply two distinct Worker version IDs');
}

export function verifyCanaryBindings(baseline,candidate){
  for(const [bindings,expected] of [[baseline,'false'],[candidate,'true']]){
    if(!Array.isArray(bindings)||new Set(bindings.map(binding=>binding.name)).size!==bindings.length)
      throw Error('Unexpected Worker binding inventory');
    const feature=bindings.find(binding=>binding.name===booking);
    if(feature?.type!=='plain_text'||feature.text!==expected)
      throw Error('Unexpected booking gate on the requested Worker version');
    for(const gate of otherGates){
      const flag=bindings.find(binding=>binding.name===gate);
      if(flag&&(flag.type!=='plain_text'||flag.text!=='false'))
        throw Error('Invoice or WhatsApp activation boundary is unverified');
    }
    for(const name of ['ASSETS','DATABASE_URL','TURNSTILE_SITE_KEY','TURNSTILE_SECRET_KEY',
      'APEX_OWNER_EMAIL_FEED_ENABLED','OWNER_EMAIL_FEED_SECRET']){
      if(!bindings.some(binding=>binding.name===name))throw Error('A required Worker binding is absent');
    }
  }
  const inventory=bindings=>JSON.stringify(bindings.filter(binding=>binding.name!==booking)
    .sort((a,b)=>a.name.localeCompare(b.name))
    .map(binding=>Object.fromEntries(Object.entries(binding).sort(([a],[b])=>a.localeCompare(b)))));
  if(inventory(baseline)!==inventory(candidate))throw Error('Canary changes other Worker bindings');
}

async function serving(){
  const deployments=JSON.parse(await cf('deployments','list','--json'));
  const versions=deployments.sort((a,b)=>a.created_on.localeCompare(b.created_on)).at(-1)?.versions;
  if(versions?.length!==1||versions[0].percentage!==100||!versionId.test(versions[0].version_id))
    throw Error('Expected one Worker version at 100 percent');
  return versions[0].version_id;
}

const request=(host,path,options={})=>fetch(host+path,{
  redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(5000),...options
});

async function verifyPublicState(enabled){
  await Promise.all([worker,pages].map(async host=>{
    const config=await request(host,'/api/book/config');
    if(config.status!==200)throw Error('Booking config request failed on '+host);
    const data=await config.json();
    if(data.enabled!==enabled||(enabled?typeof data.siteKey!=='string'||!data.siteKey.trim():Object.hasOwn(data,'siteKey')))
      throw Error('Unexpected public booking config on '+host);
    const blocked=await request(host,'/api/book',{
      method:'POST',headers:{Origin:host,'Content-Type':'application/json'},body:'{}'
    });
    if(blocked.status!==(enabled?400:503))
      throw Error('Unexpected empty booking POST status on '+host);
  }));
}

async function preflight(baseline,candidate){
  if(await serving()!==baseline)throw Error('The requested closed baseline is not serving');
  const bindings=await Promise.all([baseline,candidate].map(async version=>{
    const details=JSON.parse(await cf('versions','view',version,'--json'));
    if(details.id!==version)throw Error('Worker version response did not match the requested ID');
    return details.resources?.bindings;
  }));
  verifyCanaryBindings(...bindings);
  await verifyPublicState(false);
}

async function restore(baseline,candidate){
  for(let attempt=0;attempt<5;attempt++){
    let current;
    try{
      current=await serving();
      if(current!==candidate&&current!==baseline)break;
      if(current===candidate)
        await cf('rollback',baseline,'--yes','--message','Reclose booking after Stage 1 canary');
      if(await serving()!==baseline)throw Error('Closed baseline is not serving yet');
      await verifyPublicState(false);
      return;
    }catch(error){
      if(attempt===4)throw error;
      await sleep(1200);
    }
  }
  throw Error('Unexpected serving version. Coordinate with the current production operator.');
}

const statusPath=directory=>join(directory,'status.txt');
const stopPath=directory=>join(directory,'close');
const read=path=>readFile(path,'utf8').then(value=>value.trim(),()=>null);

async function finishWatch(status,result){
  const next=status+'.next';
  await writeFile(next,result);
  await rename(next,status);
}

async function watch(baseline,candidate,directory,deadline){
  if(!Number.isSafeInteger(deadline)||deadline>Date.now()+canaryMs)
    throw Error('Invalid watchdog deadline');
  const status=statusPath(directory);
  await writeFile(status,'armed',{flag:'wx'});
  while(Date.now()<deadline&&await read(stopPath(directory))!=='close')await sleep(250);
  try{
    await restore(baseline,candidate);
    await finishWatch(status,'closed');
  }catch{
    await finishWatch(status,'needs-recovery');
    process.exitCode=1;
  }
}

async function open(baseline,candidate){
  await preflight(baseline,candidate);
  const directory=await mkdtemp(join(tmpdir(),'apex-native-canary-'));
  const deadline=Date.now()+canaryMs;
  const watchdog=spawn(process.execPath,[file,'watch',baseline,candidate,directory,String(deadline)],{
    cwd:root,detached:true,windowsHide:true,stdio:'ignore'
  });
  await new Promise((resolve,reject)=>{watchdog.once('spawn',resolve);watchdog.once('error',reject);});
  watchdog.unref();
  const status=statusPath(directory);
  for(let attempt=0;attempt<30&&await read(status)!=='armed';attempt++)await sleep(100);
  if(await read(status)!=='armed'||watchdog.exitCode!==null)throw Error('Independent watchdog failed to arm');
  process.kill(watchdog.pid,0);
  console.log('Watchdog PID '+watchdog.pid+'. Request early closure by writing close to '+stopPath(directory));
  let candidateObserved=false;
  try{
    await cf('versions','deploy',candidate+'@100%','--yes','--message','Bounded Stage 1 native booking and email canary');
    if(await serving()!==candidate)throw Error('Canary version is not serving');
    candidateObserved=true;
    await verifyPublicState(true);
    console.log('READY. Submit one synthetic request on Pages. Closing deadline '+new Date(deadline).toISOString());
    while(Date.now()<deadline&&await read(status)==='armed'&&await read(stopPath(directory))!=='close')
      await sleep(250);
  }finally{
    // A timed-out deploy can still reach Cloudflare. Keep the watchdog armed
    // until the deadline when management readback has not seen the candidate.
    if(candidateObserved)await writeFile(stopPath(directory),'close');
    const verificationDeadline=Math.max(candidateObserved?0:deadline,Date.now())+150_000;
    let state=await read(status);
    while(state==='armed'&&watchdog.exitCode===null&&Date.now()<verificationDeadline){
      await sleep(300);
      state=await read(status);
    }
    if(state!=='closed')throw Error('Watchdog closure unverified. Inspect '+status+' and use recover only after the watchdog stops.');
    console.log('Closed baseline verified at 100 percent. Both public hosts reject booking.');
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [mode,baseline,candidate,argument,deadline]=process.argv.slice(2);
    requireVersions(baseline,candidate);
    if(mode==='rehearse'&&!argument){
      await preflight(baseline,candidate);
      console.log('PASS rehearsal: closed baseline serving, candidate bindings verified and both public hosts closed');
    }else if(mode==='open'&&argument==='--operator-ready'&&!deadline){
      await open(baseline,candidate);
    }else if(mode==='watch'&&argument&&deadline){
      await watch(baseline,candidate,argument,Number(deadline));
    }else if(mode==='recover'&&!argument){
      await restore(baseline,candidate);
      console.log('Closed baseline verified on both hosts');
    }else throw Error('Use rehearse or recover with baseline and candidate IDs, or open with both IDs and --operator-ready');
  }catch(error){
    console.error(error.killed||error.cmd?'Wrangler operation failed. Inspect the active Worker deployment.':error.message);
    process.exitCode=1;
  }
}
