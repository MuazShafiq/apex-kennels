import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync('integrations/owner-email-alerts/Code.gs','utf8');
const feedUrl='https://apex-kennels-api.muaz-shafiq18.workers.dev/api/owner-email-feed';
type Item={id:string;reference:string;source:string;createdAt:string;startDate:string;endDate:string;
  dogs:number;transportRequested:boolean;cameraCage:boolean;synthetic:boolean};
const item=(n:number,over:Partial<Item>={}):Item=>({id:`a123e456-789b-4123-a456-${String(n).padStart(12,'0')}`,
  reference:'A123E45'+n,source:'website',createdAt:`2026-11-29 10:00:0${n}.5+00`,startDate:'2026-12-10',
  endDate:'2026-12-13',dogs:2,transportRequested:true,cameraCage:false,synthetic:false,...over});

function sandbox(props:Record<string,string>,pages:(()=>{status:number;body?:unknown})[],quota=100){
  const store={...props};const fetched:string[]=[];const sent:{to:string;cc?:string;subject:string;body:string}[]=[];
  let sendFails=false;
  const ctx:Record<string,unknown>={
    PropertiesService:{getScriptProperties:()=>({getProperty:(k:string)=>store[k]??null,
      setProperties:(o:Record<string,string>)=>Object.assign(store,o)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    UrlFetchApp:{fetch:(url:string,opts:{headers:{Authorization:string}})=>{
      assert.equal(opts.headers.Authorization,'Bearer '+props.APEX_FEED_SECRET);
      fetched.push(url);const next=pages.shift();assert.ok(next,'unexpected fetch');const r=next();
      return {getResponseCode:()=>r.status,getContentText:()=>JSON.stringify(r.body)};}},
    MailApp:{getRemainingDailyQuota:()=>quota,sendEmail:(m:{to:string;cc?:string;subject:string;body:string})=>{
      if(sendFails)throw new Error('mail failed');sent.push(m);}},
    ScriptApp:{getProjectTriggers:()=>[]},
    Logger:{log:()=>{}},
  };
  vm.createContext(ctx);vm.runInContext(source,ctx);
  return {ctx,store,fetched,sent,failSends:()=>{sendFails=true;},
    run:(fn:string)=>(ctx[fn] as ()=>unknown)()};
}
const props={APEX_EMAIL_ALERTS_ENABLED:'true',APEX_FEED_URL:feedUrl,APEX_FEED_SECRET:'k'.repeat(40),
  APEX_ALERT_RECIPIENT:'staff@example.com'};

test('paused or unconfigured poller does nothing',()=>{
  const s=sandbox({...props,APEX_EMAIL_ALERTS_ENABLED:'false'},[]);
  s.run('apexOwnerEmailPoll');assert.equal(s.fetched.length,0);
  const bad=sandbox({...props,APEX_FEED_SECRET:'short'},[]);
  assert.throws(()=>bad.run('apexOwnerEmailPoll'),/APEX_FEED_SECRET/);
  const badUrl=sandbox({...props,APEX_FEED_URL:'http://evil.example/x'},[]);
  assert.throws(()=>badUrl.run('apexOwnerEmailPoll'),/APEX_FEED_URL/);
});

test('first run only stores the newest cursor and sends nothing',()=>{
  const s=sandbox(props,[()=>({status:200,body:{items:[],cursor:{after:'2026-11-29 09:00:00+00',afterId:item(0).id},more:false}})]);
  s.run('apexOwnerEmailPoll');
  assert.deepEqual(s.fetched,[feedUrl]);assert.equal(s.sent.length,0);
  assert.equal(s.store.APEX_CURSOR_AT,'2026-11-29 09:00:00+00');assert.equal(s.store.APEX_CURSOR_ID,item(0).id);
});

test('new bookings are emailed in order and the cursor advances after each send',()=>{
  const s=sandbox({...props,APEX_CURSOR_AT:'2026-11-29 09:00:00+00',APEX_CURSOR_ID:item(0).id},
    [()=>({status:200,body:{items:[item(1),item(2,{source:'google_form',synthetic:true,transportRequested:false})],
      cursor:{after:item(2).createdAt,afterId:item(2).id},more:false}})]);
  s.run('apexOwnerEmailPoll');
  assert.equal(s.fetched[0],feedUrl+'?after='+encodeURIComponent('2026-11-29 09:00:00+00')+'&afterId='+item(0).id);
  assert.equal(s.sent.length,2);
  assert.match(s.sent[0].subject,/^New Apex booking request #A123E451 \(10 Dec 2026 to 13 Dec 2026\)$/);
  assert.match(s.sent[0].body,/staff\/booking\?id=a123e456-789b-4123-a456-000000000001/);
  assert.match(s.sent[0].body,/Transport requested: Yes/);
  assert.match(s.sent[1].subject,/^\[TEST\] /);assert.match(s.sent[1].body,/Google Form booking/);
  assert.equal(s.store.APEX_CURSOR_ID,item(2).id);assert.equal(s.store.APEX_CURSOR_AT,item(2).createdAt);
});

test('feed or mail failure keeps the cursor at the last successfully emailed booking',()=>{
  const down=sandbox({...props,APEX_CURSOR_AT:'c0',APEX_CURSOR_ID:item(0).id},[()=>({status:503,body:{}})]);
  assert.throws(()=>down.run('apexOwnerEmailPoll'),/HTTP 503/);
  assert.equal(down.store.APEX_CURSOR_AT,'c0');
  const mail=sandbox({...props,APEX_CURSOR_AT:'c0',APEX_CURSOR_ID:item(0).id},
    [()=>({status:200,body:{items:[item(1)],cursor:{after:item(1).createdAt,afterId:item(1).id},more:false}})]);
  mail.failSends();
  assert.throws(()=>mail.run('apexOwnerEmailPoll'),/mail failed/);
  assert.equal(mail.store.APEX_CURSOR_AT,'c0');assert.equal(mail.store.APEX_CURSOR_ID,item(0).id);
});

test('paging follows more within a bounded number of pages and stops on exhausted quota',()=>{
  const page=(n:number,more:boolean)=>()=>({status:200,body:{items:[item(n)],cursor:{after:item(n).createdAt,afterId:item(n).id},more}});
  const s=sandbox({...props,APEX_CURSOR_AT:'c0',APEX_CURSOR_ID:item(0).id},[page(1,true),page(2,true),page(3,true)]);
  s.run('apexOwnerEmailPoll');
  assert.equal(s.sent.length,3);assert.equal(s.fetched.length,3);
  assert.ok(s.fetched[1].includes(encodeURIComponent(item(1).createdAt)));
  const q=sandbox({...props,APEX_CURSOR_AT:'c0',APEX_CURSOR_ID:item(0).id},[page(1,false)],0);
  q.run('apexOwnerEmailPoll');
  assert.equal(q.sent.length,0);assert.equal(q.store.APEX_CURSOR_AT,'c0');
});

test('emails never contain names or contact details because the feed carries none',()=>{
  const s=sandbox(props,[]);
  const mail=(s.ctx.apexBuildAlertEmail as (i:Item)=>{subject:string;body:string})(item(1));
  assert.deepEqual(Object.keys(mail).sort(),['body','subject']);
  assert.match(mail.body,/No invoice or customer message has been sent/);
});

test('setup and booking alerts address the primary and copy the backup',()=>{
  const configured={...props,APEX_ALERT_BACKUP:'backup@example.com',APEX_CURSOR_AT:'c0',APEX_CURSOR_ID:item(0).id};
  const page=()=>({status:200,body:{items:[item(1)],more:false}});
  const s=sandbox(configured,[page,page],2);
  s.run('apexOwnerEmailSendTest');
  s.run('apexOwnerEmailPoll');
  assert.equal(s.sent.length,2);
  for(const message of s.sent){
    assert.equal(message.to,'staff@example.com');
    assert.equal(message.cc,'backup@example.com');
  }
  assert.equal(s.store.APEX_CURSOR_ID,item(1).id);

  const low=sandbox(configured,[page],1);
  low.run('apexOwnerEmailPoll');
  assert.equal(low.sent.length,0);
  assert.equal(low.store.APEX_CURSOR_ID,item(0).id);

  const duplicate=sandbox({...configured,APEX_ALERT_BACKUP:'STAFF@example.com'},[]);
  assert.throws(()=>duplicate.run('apexOwnerEmailPoll'),/APEX_ALERT_BACKUP/);
});
