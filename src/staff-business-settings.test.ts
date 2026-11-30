import assert from 'node:assert/strict';
import test from 'node:test';
import {handleWorkerRequest, type StaffOptions, type WorkerEnv} from './cloudflare-worker.ts';
import {handleBusinessSettings} from './staff-business-settings.ts';
import type {RateCard} from './rate-card.ts';
import {FUEL_SOURCE} from './islamabad-petrol-rate.ts';

const origin='https://example.workers.dev';
const owner='fixture-owner@example.test';
const staff='fixture-staff@example.test';
const databaseUrl='postgresql://unused.invalid/fixture';
const current:RateCard={
  version:3,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
  packageDiscount:10000,packageDays:30,kmPerLitre:12,markupPct:20,freshnessHours:24,
  fuelMode:'published',fixedFuelPkr:null,fixedUntil:null,fixedReason:null,
  summary:'Current rates',createdBy:owner,createdAt:'2026-11-01T00:00:00+05:00',
};
const env:WorkerEnv={
  DATABASE_URL:databaseUrl,STAFF_ACCESS_AUD:'apex-staff-fixture-audience',
  STAFF_ALLOWED_EMAILS:owner+','+staff,APEX_BUSINESS_SETTINGS_OWNER_EMAIL:owner,
  APEX_INVOICE_OWNER_EMAIL:staff,APEX_RATE_CARDS_ENABLED:'true',
};
const read=async()=>({now:new Date('2026-11-28T09:00:00Z'),current,cards:[current],
  impact:{issued:3,saved:2,open:1},highestReservedNumber:413});
const context=(email:string):StaffOptions['context']=>({
  access:{aud:env.STAFF_ACCESS_AUD!,getIdentity:async()=>({email})},
});
const api=origin+'/staff/settings/rate-cards';

test('staff tools require the signed staff lane and have a separate feature gate',async()=>{
  for(const path of ['/staff/settings','/staff/settings/payment-verification','/staff/studio','/staff/studio/src/studio.js']){
    for(const [requestEnv,opts,expected] of [
      [env,{},403],[env,{context:context('unallowlisted@example.test')},403],
      [{...env,APEX_RATE_CARDS_ENABLED:'false'},{context:context(staff)},503],
    ] as const){
      const response=await handleWorkerRequest(new Request(origin+path),requestEnv,undefined,opts);
      assert.equal(response.status,expected);
    }
  }
  const options={context:context(staff),businessSettings:{read}};
  const page=await handleWorkerRequest(new Request(origin+'/staff/settings'),env,undefined,options);
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Only the owner can publish rate cards/);
  assert.match(html,/id="stdDaily"[^>]* disabled/);
  assert.doesNotMatch(html,/id="publish"/);
  assert.doesNotMatch(html,/Replace payment details/);
  assert.match(html,/aria-current="page">Business settings/);
  const staffMutation=await handleWorkerRequest(new Request(api,{method:'POST'}),env,undefined,options);
  assert.equal(staffMutation.status,403);
  const request=new Request(origin+'/staff/settings',{headers:{'Cf-Access-Jwt-Assertion':'fixture-session'}});
  const ownerPage=await handleWorkerRequest(request,env,undefined,{...options,context:context(owner)});
  assert.match(await ownerPage.text(),/id="publish"/);
  const studio=await handleWorkerRequest(new Request(origin+'/staff/studio'),env,undefined,{context:context(staff)});
  assert.equal(studio.status,200);
  assert.match(await studio.text(),/id="stay-log-studio"/);
});

test('payment re-verification is a recent-owner read with masked payment information',async()=>{
  const path=origin+'/staff/settings/payment-verification';
  const payment={bank:'HBL',accountTitle:'SYNTHETIC TEST PAYEE',accountNumber:'0000001234',iban:'PK00HABB0000000000000000'};
  const invoke=(request:Request,isOwner:boolean,recent:boolean)=>handleBusinessSettings(
    request,databaseUrl,isOwner?owner:staff,isOwner,recent,{bankDetailsJson:JSON.stringify(payment)},r=>r.json(),
  );
  const request=(method='GET',signed=true)=>new Request(path,{
    method,headers:signed?{'Cf-Access-Jwt-Assertion':'signed-session-stand-in'}:{},
  });
  assert.equal((await invoke(request(),false,true)).status,403);
  assert.equal((await invoke(request(),true,false)).status,403);
  assert.equal((await invoke(request('GET',false),true,true)).status,403);
  assert.equal((await invoke(request('POST'),true,true)).status,405);
  const response=await invoke(request(),true,true);
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control')!,/private, no-store/);
  const html=await response.text();
  assert.match(html,/HBL · •••• 1234/);
  for(const value of [payment.accountTitle,payment.accountNumber,payment.iban,'signed-session-stand-in'])
    assert(!html.includes(value));
  assert.doesNotMatch(html,/<form|<input/);
});

test('additional operational owners retain the original settings owner and require an allowlisted recent identity',async()=>{
  const outside='not-allowlisted@example.test';
  const added={...env,APEX_STAFF_OPERATIONAL_OWNER_EMAILS:` ${staff.toUpperCase()},${outside} `};
  for(const email of [owner,staff,outside]){
    const options={context:context(email),businessSettings:{read}};
    const page=await handleWorkerRequest(new Request(origin+'/staff/settings',{
      headers:{'Cf-Access-Jwt-Assertion':'fixture-session'},
    }),added,undefined,options);
    assert.equal(page.status,email===outside?403:200);
    if(email!==outside)assert.match(await page.text(),/id="publish"/);
    const mutation=await handleWorkerRequest(new Request(api,{method:'POST'}),added,undefined,options);
    assert.equal(mutation.status,403);
  }
});

test('settings exposes a protected verified national fuel baseline and no fallback price',async()=>{
  const path=origin+'/staff/settings/fuel-baseline';
  let calls=0;
  const fuel={pricePkrPerLitre:299.7,effectiveDate:'2026-11-16',retrievedAt:'2026-11-28T09:00:00Z'};
  const options:StaffOptions={context:context(staff),businessSettings:{fetchFuelBaseline:async()=>{
    calls++;
    return {ok:true,rate:{...fuel,product:'Motor Spirit (Petrol)',currency:'PKR',unit:'litre',publisher:'OilPrices.pk',
      notificationAuthority:'OGRA',sourceUrl:FUEL_SOURCE.primary,geographicBasis:'Pakistan national notified price; Islamabad pump freight excluded',
      daysSinceEffective:12,requiresStaffReview:true}};
  }}};
  assert.equal((await handleWorkerRequest(new Request(path),env,undefined,{...options,context:undefined})).status,403);
  assert.equal((await handleWorkerRequest(new Request(path,{method:'POST'}),env,undefined,options)).status,405);
  assert.equal(calls,0);
  const response=await handleWorkerRequest(new Request(path),env,undefined,options);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{...fuel,attribution:FUEL_SOURCE.attribution});
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  const unavailable=await handleWorkerRequest(new Request(path),env,undefined,{...options,businessSettings:{
    fetchFuelBaseline:async()=>({ok:false,reason:'UNAVAILABLE_OR_UNVERIFIED',detail:'fixture unavailable'}),
  }});
  assert.equal(unavailable.status,503);
  assert.deepEqual(await unavailable.json(),{error:'Published petrol rate unavailable'});
});

test('settings publish requires recent owner authentication, same origin and a session-scoped CSRF token',async()=>{
  const jwt='signed-session-stand-in';
  let called=0;
  const publish=async()=>{ called++;return {version:4,effectiveFrom:current.effectiveFrom,summary:'fixture',withdrew:null}; };
  const invoke=(request:Request,recent:boolean)=>handleBusinessSettings(
    request,databaseUrl,owner,true,recent,{},r=>r.json(),{read,publish},
  );
  const create=(csrf:string,site=origin,assertion=jwt)=>new Request(api,{
    method:'POST',headers:{
      'Cf-Access-Jwt-Assertion':assertion,'Origin':site,'Content-Type':'application/json','X-Apex-Settings-CSRF':csrf,
    },body:'{}',
  });
  const page=await invoke(new Request(origin+'/staff/settings',{headers:{'Cf-Access-Jwt-Assertion':jwt}}),false);
  const html=await page.text();
  const csrf=html.match(/data-csrf="([0-9a-f]{64})"/)?.[1]??'';
  assert.equal(csrf.length,64);
  assert.doesNotMatch(html,new RegExp(jwt));
  assert.equal((await invoke(create(csrf),false)).status,403);
  assert.equal((await invoke(create(csrf,'https://other.example.test'),true)).status,403);
  assert.equal((await invoke(create(csrf,origin,'other-session'),true)).status,403);
  assert.equal((await invoke(create('invalid'),true)).status,403);
  assert.equal(called,0);
  assert.equal((await invoke(create(csrf),true)).status,200);
  assert.equal(called,1);
});
