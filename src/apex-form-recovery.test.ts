import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const code=readFileSync(new URL('../integrations/google-form/Code.gs',import.meta.url),'utf8');
const activated='2026-11-04T20:30:37.411Z';
const cutoff=Date.parse(activated);
type Fixture={id:string;ms:number};
type FakeResponse={getId:()=>string;getTimestamp:()=>Date};

function harness(fixtures:Fixture[],live=true){
  const values=new Map<string,string>([
    ['APEX_INTAKE_ENABLED',String(live)],
    ['APEX_OWNER_APPROVED_LIVE','true'],
    ['APEX_API_URL','https://apex-kennels-api.muaz-shafiq18.workers.dev/api/ingest'],
    ['APEX_INTAKE_TOKEN','x'.repeat(48)],
    ['APEX_FIELD_MAP','{}'],
    ['APEX_LIVE_START_AFTER',activated],
    ['APEX_RECONCILE_AFTER',activated]
  ]);
  const properties={
    getProperty:(key:string)=>values.get(key)??null,
    setProperty:(key:string,value:string)=>{values.set(key,value);},
    deleteProperty:(key:string)=>{values.delete(key);},
    setProperties:(p:Record<string,string>)=>{
      for(const [key,value] of Object.entries(p))values.set(key,value);
    }
  };
  const delivered:string[]=[];
  const persisted=new Set<string>();
  const logs:string[]=[];
  const responses=fixtures.map((f):FakeResponse=>({
    getId:()=>f.id,
    getTimestamp:()=>new Date(f.ms)
  }));
  const triggers:{getHandlerFunction:()=>string;getEventType:()=>string;getTriggerSource:()=>string;getTriggerSourceId?:()=>string}[]=[];
  let accepting=true;
  let closedMessage='';
  let nativeLive=false;
  let legacyStatus=401;
  const form={
    getId:()=> 'fixture-form',
    getResponses:(after:Date)=>responses.filter(r=>r.getTimestamp().getTime()>after.getTime()).reverse(),
    setAcceptingResponses:(value:boolean)=>{accepting=value;},
    isAcceptingResponses:()=>accepting,
    setCustomClosedFormMessage:(value:string)=>{closedMessage=value;},
    getCustomClosedFormMessage:()=>closedMessage,
  };
  const sandbox:Record<string,unknown>={
    PropertiesService:{getScriptProperties:()=>properties},
    FormApp:{getActiveForm:()=>form},
    UrlFetchApp:{fetch:(url:string)=>{
      if(url==='https://apex-kennels-api.muaz-shafiq18.workers.dev/api/ingest')
        return {getResponseCode:()=>legacyStatus};
      assert.equal(url,'https://apexkennels.pages.dev/api/book/config');
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({enabled:nativeLive,siteKey:'fixture-key'})};
    }},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    Logger:{log:(message:string)=>{logs.push(message);}},
    ScriptApp:{
      EventType:{CLOCK:'CLOCK',ON_FORM_SUBMIT:'ON_FORM_SUBMIT'},
      TriggerSource:{CLOCK:'CLOCK',FORMS:'FORMS'},
      getProjectTriggers:()=>triggers,
      deleteTrigger:(trigger:typeof triggers[number])=>triggers.splice(triggers.indexOf(trigger),1),
      newTrigger:(handler:string)=>{
        let formTrigger=false;
        return {
          timeBased(){return this;},
          everyHours(hours:number){assert.equal(hours,1);return this;},
          forForm(target:typeof form){assert.equal(form,target);formTrigger=true;return this;},
          onFormSubmit(){return this;},
          create(){triggers.push({
            getHandlerFunction:()=>handler,
            getEventType:()=>formTrigger?'ON_FORM_SUBMIT':'CLOCK',
            getTriggerSource:()=>formTrigger?'FORMS':'CLOCK',
            getTriggerSourceId:form.getId,
          });}
        };
      },
    }
  };
  runInNewContext(code,sandbox,{filename:'Code.gs'});
  let rejected:string|null=null;
  sandbox.apexSubmit=(response:FakeResponse)=>{
    const id=response.getId();
    if(id===rejected)throw new Error('Synthetic delivery failure');
    delivered.push(id);
    if(persisted.has(id))return 200;
    persisted.add(id);
    return 201;
  };
  const call=(name:string)=>{const fn=sandbox[name] as (()=>void)|undefined;assert.ok(fn);fn();};
  return {
    call,delivered,logs,values,triggers,form,persisted,
    enableNative:()=>{nativeLive=true;},
    removeLegacyRoute:()=>{legacyStatus=404;},
    reject:(id:string|null)=>{rejected=id;}
  };
}

test('recovery never imports a pre-activation response, even when present in Form history',()=>{
  const h=harness([{id:'old',ms:cutoff-1},{id:'fresh',ms:cutoff+1000}]);
  h.call('reconcileApexRecentResponses');
  assert.deepEqual(h.delivered,['fresh']);
  h.call('reconcileApexRecentResponses');
  assert.deepEqual(h.delivered,['fresh']);
  assert.equal(JSON.parse(h.values.get('APEX_RECONCILE_CURSOR')??'{}').responseId,'fresh');
});

test('legacy retirement requires live native bookings, closes before drain and restores the original cursor',()=>{
  const h=harness([{id:'historic',ms:cutoff-1},{id:'undelivered',ms:cutoff+1000}]);
  h.call('apexInstallHourlyRecovery');
  h.triggers.push({
    getHandlerFunction:()=> 'onApexFormSubmit',
    getEventType:()=> 'ON_FORM_SUBMIT',
    getTriggerSource:()=> 'FORMS',
    getTriggerSourceId:h.form.getId,
  },{getHandlerFunction:()=> 'unrelated',getEventType:()=> 'CLOCK',getTriggerSource:()=> 'CLOCK'});
  assert.throws(()=>h.call('apexCloseLegacyFormForCutover'),/Native booking must be live/);
  assert.equal(h.form.isAcceptingResponses(),true);
  h.enableNative();
  assert.throws(()=>h.call('apexDisableRetiredLegacyIntake'),/Close the original Form/);
  h.call('apexCloseLegacyFormForCutover');
  assert.equal(h.form.isAcceptingResponses(),false);
  assert.match(h.form.getCustomClosedFormMessage(),/https:\/\/apexkennels\.pages\.dev\/book/);
  assert.throws(()=>h.call('apexDisableRetiredLegacyIntake'),/verify the ledger and run again/);
  assert.deepEqual(h.delivered,['undelivered']);
  assert.equal(h.triggers.length,3);
  h.call('apexReconcileClosedLegacyForm');
  h.call('apexDisableRetiredLegacyIntake');
  h.call('apexDisableRetiredLegacyIntake');
  assert.deepEqual(h.triggers.map(t=>t.getHandlerFunction()),['unrelated']);
  const cursor=h.values.get('APEX_RECONCILE_CURSOR');
  assert.equal(h.values.get('APEX_INTAKE_ENABLED'),'false');
  h.call('apexRestoreRetiredLegacyIntake');
  assert.equal(h.form.isAcceptingResponses(),true);
  assert.equal(h.values.get('APEX_INTAKE_ENABLED'),'true');
  assert.equal(h.values.get('APEX_RECONCILE_CURSOR'),cursor);
  assert.equal(h.values.get('APEX_LIVE_START_AFTER'),activated);
  assert.equal(h.triggers.length,3);
});

test('legacy credential removal requires closed responses, disabled triggers and a retired route',()=>{
  const h=harness([]);
  h.enableNative();
  h.call('apexCloseLegacyFormForCutover');
  assert.throws(()=>h.call('apexRemoveRetiredLegacyIntakeCredential'),/Disable and verify/);
  h.call('apexDisableRetiredLegacyIntake');
  assert.throws(()=>h.call('apexRemoveRetiredLegacyIntakeCredential'),/route is still present/);
  assert.ok(h.values.has('APEX_INTAKE_TOKEN'));
  h.removeLegacyRoute();
  h.call('apexRemoveRetiredLegacyIntakeCredential');
  h.call('apexRemoveRetiredLegacyIntakeCredential');
  assert.equal(h.values.has('APEX_INTAKE_TOKEN'),false);
  assert.throws(()=>h.call('apexRestoreRetiredLegacyIntake'),/properties incomplete/);
  assert.equal(h.form.isAcceptingResponses(),false);
});

test('final retirement checks eligible responses before the normal cursor and resumes separately',()=>{
  const h=harness([
    {id:'before-live',ms:cutoff-1},
    {id:'already-saved',ms:cutoff},
    {id:'missing',ms:cutoff+1000},
    {id:'later',ms:cutoff+1000},
  ]);
  h.persisted.add('already-saved');
  h.persisted.add('later');
  const normalCursor=JSON.stringify({timestampMs:cutoff+2000,responseId:'normal-watermark'});
  h.values.set('APEX_RECONCILE_CURSOR',normalCursor);
  h.values.set('APEX_RECONCILE_AFTER',new Date(cutoff+2000).toISOString());
  h.enableNative();
  h.call('apexCloseLegacyFormForCutover');
  h.reject('missing');
  assert.throws(()=>h.call('apexDisableRetiredLegacyIntake'),/Synthetic delivery failure/);
  assert.equal(h.values.get('APEX_INTAKE_ENABLED'),'true');
  assert.deepEqual(h.delivered,['already-saved','later']);
  assert.equal(JSON.parse(h.values.get('APEX_LEGACY_FINAL_CURSOR')??'{}').responseId,'later');
  h.reject(null);
  h.call('apexCloseLegacyFormForCutover');
  h.call('apexReconcileClosedLegacyForm');
  h.call('apexDisableRetiredLegacyIntake');
  assert.deepEqual(h.delivered,['already-saved','later','missing']);
  assert.deepEqual([...h.persisted].sort(),['already-saved','later','missing']);
  assert.ok(h.logs.some(line=>line.includes('checked 1 response(s); created 1 missing booking(s)')));
  assert.ok(h.logs.some(line=>line.includes('checked 0 response(s); created 0 missing booking(s)')));
  assert.equal(h.values.get('APEX_RECONCILE_CURSOR'),normalCursor);
  assert.equal(h.values.get('APEX_INTAKE_ENABLED'),'false');
});

test('50-per-run recovery resumes at the exact cursor, including tied timestamps',()=>{
  const fixtures=Array.from({length:57},(_,i)=>({
    id:'response-'+String(i).padStart(3,'0'),ms:cutoff+2000
  }));
  const h=harness(fixtures);
  h.call('reconcileApexRecentResponses');
  assert.equal(h.delivered.length,50);
  assert.ok(h.logs.some(x=>x.includes('morePending=true')));
  h.call('reconcileApexRecentResponses');
  assert.equal(h.delivered.length,57);
  assert.equal(new Set(h.delivered).size,57);
  h.call('reconcileApexRecentResponses');
  assert.equal(h.delivered.length,57);
  assert.ok(h.logs.every(x=>!x.includes('response-')));
});

test('failed submission stops the run and is retried, without skipping later responses',()=>{
  const h=harness([1,2,3,4].map(i=>({id:'r'+i,ms:cutoff+i*1000})));
  h.reject('r3');
  assert.throws(()=>h.call('reconcileApexRecentResponses'),/Synthetic delivery failure/);
  assert.deepEqual(h.delivered,['r1','r2']);
  assert.equal(JSON.parse(h.values.get('APEX_RECONCILE_CURSOR')??'{}').responseId,'r2');
  h.reject(null);
  h.call('reconcileApexRecentResponses');
  assert.deepEqual(h.delivered,['r1','r2','r3','r4']);
});

test('recovery is fail-closed if its boundary is earlier than the live activation',()=>{
  const h=harness([{id:'old',ms:cutoff-1000}]);
  h.values.set('APEX_RECONCILE_AFTER',new Date(cutoff-3600000).toISOString());
  assert.throws(()=>h.call('reconcileApexRecentResponses'),/no earlier than the live activation/);
  assert.equal(h.delivered.length,0);
});

test('scheduled recovery is inert while paused; installation is explicit and idempotent',()=>{
  const h=harness([{id:'fresh',ms:cutoff+2000}],false);
  h.call('apexHourlyRecovery');
  assert.equal(h.delivered.length,0);
  assert.throws(()=>h.call('apexInstallHourlyRecovery'),/owner-approved shadow intake first/);
  h.values.set('APEX_INTAKE_ENABLED','true');
  h.call('apexInstallHourlyRecovery');
  h.call('apexInstallHourlyRecovery');
  assert.equal(h.triggers.length,1);
  assert.equal(h.triggers[0].getHandlerFunction(),'apexHourlyRecovery');
  h.call('apexHourlyRecovery');
  assert.deepEqual(h.delivered,['fresh']);
});
