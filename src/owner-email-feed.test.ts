import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkerRequest,type WorkerEnv} from './cloudflare-worker.ts';
import {emailFeedStore,parseEmailFeedCursor,toEmailFeedItem,EMAIL_FEED_PAGE_SIZE,
  type EmailFeedRow,type EmailFeedStore,type EmailFeedCursor,type EmailFeedDb} from './owner-email-feed.ts';

const base='https://example.workers.dev/api/owner-email-feed';
const secret='s'.repeat(48);
const env:WorkerEnv={DATABASE_URL:'postgres://synthetic.invalid/db',
  APEX_OWNER_EMAIL_FEED_ENABLED:'true',OWNER_EMAIL_FEED_SECRET:secret};
const auth={authorization:'Bearer '+secret};
const neverPersist=async()=>{throw new Error('must not persist');};
const id=(n:number)=>`a123e456-789b-4123-a456-${String(n).padStart(12,'0')}`;
function row(n:number,over:Partial<EmailFeedRow>={}):EmailFeedRow{
  return {id:id(n),source:'website',created_at:`2026-11-29 10:00:0${n%10}.123456+00`,
    start_date:'2026-12-10',end_date:'2026-12-13',dogs:'2',transport:true,camera:false,
    customer_name:'Private Owner Name',pet_names:['Bruno','Coco'],external_submission_id:id(n),...over};
}
function fakeStore(rows:EmailFeedRow[]=[],latest:EmailFeedCursor|null=null){
  const calls:{kind:string;cursor?:EmailFeedCursor;limit?:number}[]=[];
  const store:EmailFeedStore={
    latest:async()=>{calls.push({kind:'latest'});return latest;},
    after:async(_u,cursor,limit)=>{calls.push({kind:'after',cursor,limit});return rows.slice(0,limit);},
  };
  return {store,calls};
}
const call=(url:string,init:RequestInit,e:WorkerEnv,store:EmailFeedStore)=>
  handleWorkerRequest(new Request(url,init),e,neverPersist,{emailFeed:store});

test('feed is closed unless its own gate, secret and database are all configured',async()=>{
  const {store,calls}=fakeStore();
  for(const e of [{...env,APEX_OWNER_EMAIL_FEED_ENABLED:undefined},{...env,APEX_OWNER_EMAIL_FEED_ENABLED:'1'},
    {...env,OWNER_EMAIL_FEED_SECRET:undefined},{...env,OWNER_EMAIL_FEED_SECRET:'short'},{...env,DATABASE_URL:undefined}]){
    const r=await call(base,{headers:auth},e,store);
    assert.equal(r.status,503);
  }
  assert.equal(calls.length,0);
});

test('feed rejects wrong methods and missing or wrong bearer secrets without reading data',async()=>{
  const {store,calls}=fakeStore();
  assert.equal((await call(base,{method:'POST',headers:auth},env,store)).status,405);
  for(const h of [{} as Record<string,string>,{authorization:secret},{authorization:'Bearer '+'x'.repeat(48)},{authorization:'Bearer '+secret+'x'}])
    assert.equal((await call(base,{headers:h},env,store)).status,401);
  assert.equal(calls.length,0);
});

test('feed is independent of WhatsApp, invoice and public booking gates',async()=>{
  const {store}=fakeStore([],{after:'2026-11-29 10:00:00+00',afterId:id(1)});
  const r=await call(base,{headers:auth},{...env,WHATSAPP_ALERTS_ENABLED:undefined,
    APEX_PUBLIC_BOOKING_ENABLED:'false',APEX_INVOICE_ISSUANCE_ENABLED:undefined},store);
  assert.equal(r.status,200);
});

test('first call without cursor returns only the newest cursor, never a historical backlog',async()=>{
  const latest={after:'2026-11-29 10:00:00.5+00',afterId:id(9)};
  const {store,calls}=fakeStore([row(1)],latest);
  const r=await call(base,{headers:auth},env,store);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual(await r.json(),{items:[],cursor:latest,more:false});
  assert.deepEqual(calls.map(c=>c.kind),['latest']);
});

test('cursor parsing is strict',()=>{
  const u=(q:string)=>new URL(base+q);
  assert.equal(parseEmailFeedCursor(u('')),null);
  assert.deepEqual(parseEmailFeedCursor(u('?after='+encodeURIComponent('2026-11-29 10:00:01.123456+00')+'&afterId='+id(1).toUpperCase())),
    {after:'2026-11-29 10:00:01.123456+00',afterId:id(1)});
  for(const q of ['?after=2026-11-29','?afterId='+id(1),'?after=yesterday&afterId='+id(1),
    '?after=2026-11-29T10:00:00Z&afterId=not-a-uuid','?after=2026-11-29T10:00:00Z&afterId='+id(1)+'&x=1',
    '?after=2026-11-29T10:00:00Z&after=2026-11-29T10:00:00Z&afterId='+id(1),'?after=2026-13-45T99:00:00Z&afterId='+id(1)])
    assert.equal(parseEmailFeedCursor(u(q)),'invalid',q);
});

test('invalid cursor returns 400 without querying',async()=>{
  const {store,calls}=fakeStore();
  assert.equal((await call(base+'?after=bad&afterId=bad',{headers:auth},env,store)).status,400);
  assert.equal(calls.length,0);
});

test('items expose no customer, contact, care or location fields and advance the cursor',async()=>{
  const {store,calls}=fakeStore([row(1),row(2,{source:'google_form',transport:false,camera:true,dogs:1,pet_names:['Max']})]);
  const cursor='?after='+encodeURIComponent('2026-11-29 09:00:00+00')+'&afterId='+id(0);
  const r=await call(base+cursor,{headers:auth},env,store);
  assert.equal(r.status,200);
  const text=await r.text();
  for(const secretish of ['Private Owner Name','Bruno','Coco','Max','phone','address','latitude'])assert.equal(text.includes(secretish),false,secretish);
  const body=JSON.parse(text);
  assert.equal(calls[0].limit,EMAIL_FEED_PAGE_SIZE+1);
  assert.deepEqual(calls[0].cursor,{after:'2026-11-29 09:00:00+00',afterId:id(0)});
  assert.deepEqual(Object.keys(body.items[0]).sort(),['cameraCage','createdAt','dogs','endDate','id','reference',
    'source','startDate','synthetic','transportRequested'].sort());
  assert.equal(body.items[0].reference,id(1).slice(0,8).toUpperCase());
  assert.equal(body.items[0].dogs,2);
  assert.equal(body.items[1].source,'google_form');
  assert.equal(body.items[1].cameraCage,true);
  assert.equal(body.items[1].transportRequested,false);
  assert.deepEqual(body.cursor,{after:row(2).created_at,afterId:id(2)});
  assert.equal(body.more,false);
});

test('paging reports more and keeps the cursor when no new items exist',async()=>{
  const many=Array.from({length:EMAIL_FEED_PAGE_SIZE+3},(_,i)=>row(i+1,{created_at:`2026-11-29 10:00:${String(i).padStart(2,'0')}+00`}));
  const cursor='?after='+encodeURIComponent('2026-11-29 09:00:00+00')+'&afterId='+id(0);
  let body=await (await call(base+cursor,{headers:auth},env,fakeStore(many).store)).json();
  assert.equal(body.items.length,EMAIL_FEED_PAGE_SIZE);assert.equal(body.more,true);
  assert.equal(body.cursor.afterId,many[EMAIL_FEED_PAGE_SIZE-1].id);
  body=await (await call(base+cursor,{headers:auth},env,fakeStore([]).store)).json();
  assert.deepEqual(body,{items:[],cursor:{after:'2026-11-29 09:00:00+00',afterId:id(0)},more:false});
});

test('synthetic canary and test bookings are labelled so emails can mark them',()=>{
  assert.equal(toEmailFeedItem(row(1)).synthetic,false);
  assert.equal(toEmailFeedItem(row(1,{customer_name:'TEST ONLY Form Continuity'})).synthetic,true);
  assert.equal(toEmailFeedItem(row(1,{customer_name:'APEX CANARY phone'})).synthetic,true);
  assert.equal(toEmailFeedItem(row(1,{pet_names:['Bruno','APEX SYNTHETIC CANARY 2']})).synthetic,true);
});

test('store failures return 503 without leaking details',async()=>{
  const store:EmailFeedStore={latest:async()=>{throw new Error('password=leak');},after:async()=>{throw new Error('leak');}};
  const r=await call(base,{headers:auth},env,store);
  assert.equal(r.status,503);
  assert.equal((await r.text()).includes('leak'),false);
});

test('store uses parameterized keyset SQL and always closes the connection',async()=>{
  const seen:{sql:string;params?:unknown[]}[]=[];let ended=0;
  const db:EmailFeedDb={connect:async()=>{},end:async()=>{ended++;},
    query:(async(sql:string,params?:unknown[])=>{seen.push({sql,params});return {rows:[]};}) as unknown as EmailFeedDb['query']};
  const store=emailFeedStore(()=>db);
  assert.deepEqual(await store.after('u',{after:'2026-11-29 09:00:00+00',afterId:id(0)},21),[]);
  assert.equal(await store.latest('u'),null);
  assert.match(seen[0].sql,/\(b\.created_at,b\.id\)>\(\$1::timestamptz,\$2::uuid\)/);
  assert.match(seen[0].sql,/ORDER BY b\.created_at,b\.id LIMIT \$3/);
  assert.deepEqual(seen[0].params,['2026-11-29 09:00:00+00',id(0),21]);
  assert.equal(ended,2);
});
