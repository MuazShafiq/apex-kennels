import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkerRequest, type SaveIntake, type WorkerEnv} from './cloudflare-worker.ts';

test('health works without credentials and reports no database data',async()=>{
  const response=await handleWorkerRequest(new Request('https://example.workers.dev/api/health'),{});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:'ok',service:'apex-intake'});
  assert.equal(response.headers.get('cache-control'),'no-store');
});

test('unrecognized routes return 404',async()=>{
  const response=await handleWorkerRequest(new Request('https://example.workers.dev/not-found'),{});
  assert.equal(response.status,404);
});

test('the retired legacy endpoint returns 404 even with old credentials and never accesses storage',async()=>{
  const secret='synthetic-form-credential-that-is-not-real';
  const env:WorkerEnv & {INTAKE_API_SECRET:string}={
    DATABASE_URL:'postgresql://fake.invalid/demodb',
    INTAKE_API_SECRET:secret,
    APEX_PUBLIC_BOOKING_ENABLED:'true',
    TURNSTILE_SITE_KEY:'synthetic-site-key',
    TURNSTILE_SECRET_KEY:'synthetic-secret',
  };
  const endpoint='https://example.workers.dev/api/ingest';
  let writes=0;
  const persist:SaveIntake=async()=>{
    writes++;
    return {bookingId:'synthetic',created:true,status:'requested'};
  };
  const payload={
    source:'google_form',externalResponseId:'retired-fixture',
    customerName:'Fixture Owner',phone:'03000000000',petName:'Fixture Pet',
    startDate:'2026-12-01',endDate:'2026-12-03',
  };
  for(const request of [
    new Request(endpoint),
    new Request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),
    new Request(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify(payload)}),
  ]){
    const response=await handleWorkerRequest(request,env,persist);
    assert.equal(response.status,404);
    assert.deepEqual(await response.json(),{error:'Not found'});
  }
  assert.equal(writes,0);
});

test('public rate card exposes only boarding rates and revalidates on a change',async()=>{
  const url='https://example.workers.dev/api/rate-card/current';
  const rateEnv:WorkerEnv={DATABASE_URL:'postgresql://fake.invalid/demodb'};
  const current={...rateEnv,APEX_RATE_CARDS_ENABLED:'true'};
  let version=3;
  const times:(string|null)[]=[];
  const deps:Parameters<typeof handleWorkerRequest>[3]={readRateCard:async(_db,at=null)=>{
    times.push(at);
    return {version,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
      packageDiscount:10000,packageDays:30,fuelMode:'fixed',fixedFuelPkr:350,fixedUntil:'2026-11-30',
      fixedReason:'Internal fuel reason',kmPerLitre:12,markupPct:20,freshnessHours:24,
      createdBy:'owner@example.test',createdAt:'2026-11-01T00:00:00+05:00',summary:'Internal summary'};
  }};
  const disabled=await handleWorkerRequest(new Request(url),rateEnv,undefined,deps);
  assert.equal(disabled.status,503);
  for(const query of ['?bad=1','?at=','?at=2026-02-30T00:00:00Z','?at=2026-11-28T24:00:00Z','?at=a&at=a']){
    const invalid=await handleWorkerRequest(new Request(url+query),current,undefined,deps);
    assert.equal(invalid.status,400);
  }
  assert.deepEqual(times,[]);
  const request=new Request(url+'?at=2026-11-28T12:00:00%2B05:00');
  const response=await handleWorkerRequest(request,current,undefined,deps);
  assert.deepEqual(times,['2026-11-28T07:00:00.000Z']);
  assert.deepEqual(await response.json(),{version:3,effectiveFrom:'2026-10-31T19:00:00.000Z',
    stdDaily:2500,cameraDaily:3000,packageDays:30,packageDiscount:10000});
  assert.equal(response.headers.get('Cache-Control'),'private, no-cache');
  const revalidate=()=>handleWorkerRequest(new Request(url,{headers:{'If-None-Match':response.headers.get('ETag')!}}),current,undefined,deps);
  assert.equal((await revalidate()).status,304);
  version=4;
  assert.equal((await revalidate()).status,200);
  assert.deepEqual(times,['2026-11-28T07:00:00.000Z',null,null]);
});
