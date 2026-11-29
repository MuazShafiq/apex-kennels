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
