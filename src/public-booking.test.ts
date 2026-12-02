import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {handleWorkerRequest,type WorkerEnv} from './cloudflare-worker.ts';
import {parsePublicBookingEnvelope,verifyBookingChallenge} from './public-booking.ts';
import {fingerprintIntake,parseIntake} from './intake.ts';
import {saveBooking,type QueryResult,type DbClient} from './booking-store.ts';

const base='https://example.workers.dev';
const env:WorkerEnv={
  DATABASE_URL:'postgres://synthetic.invalid/example',
  APEX_PUBLIC_BOOKING_ENABLED:'true',
  TURNSTILE_SITE_KEY:'synthetic-site-key',
  TURNSTILE_SECRET_KEY:'synthetic-secret-key'
};
const id='a123e456-789b-4123-a456-426614174001';
const booking={
  source:'website',externalResponseId:id,
  customerName:'Synthetic Owner',phone:'03000000000',petName:'Synthetic Dog',
  startDate:'2026-12-10',endDate:'2026-12-13',
  details:{
    ownerAddress:'Demo Street',pickupDropoffRequested:true,cameraCageRequested:false,
    emergencyContactPhone:'03000000001',breed:'Mixed breed',gender:'Female',age:'2 years',
    vaccinationStatus:'Fully vaccinated and booster is up to date',
    distemperHistory:'No',termsAccepted:true,whatsappServiceOptIn:true,personalityTraits:{friendly:true,fears:false,climber:false,foodSensitivities:false,
      barksExcessively:false,allergies:false,biteHistory:false,medicalConditions:false}
  },
  transportLocation:{latitude:33.7,longitude:73.1,service:'both',customerConfirmed:true}
};
const good={booking,turnstileToken:'synthetic-test-token'};
const request=(body:unknown=good,origin=base)=>new Request(base+'/api/book',{
  method:'POST',headers:{'content-type':'application/json',origin},
  body:JSON.stringify(body)
});

test('source restrictions keep Google Form intake unchanged, including fingerprint compatibility',()=>{
  const legacy=parseIntake({
    source:'google_form',externalResponseId:'stable-google-fixture',
    customerName:'Demo Owner',phone:'03000000000',petName:'Dog',
    startDate:'2026-12-01',endDate:'2026-12-03'
  });
  const digest=createHash('sha256').update(JSON.stringify({
    source:legacy.source,externalResponseId:legacy.externalResponseId,
    customerName:legacy.customerName,email:legacy.email??null,
    phone:legacy.phone??null,petName:legacy.petName,
    startDate:legacy.startDate,endDate:legacy.endDate,
    accommodationType:legacy.accommodationType??null,details:legacy.details??null
  })).digest('hex');
  assert.equal(fingerprintIntake(legacy),digest);
  assert.throws(()=>parseIntake(booking),/Unsupported booking source/);
});

test('public homepage and shared assets have a self-only policy and leave other paths private',async()=>{
  const forwarded:string[]=[];
  const assets={ASSETS:{fetch:async(request:Request)=>{
    forwarded.push(new URL(request.url).pathname);
    return new Response(null,{status:200});
  }}};
  for(const path of ['/','/site/v106/home.js','/site/inter-tight.woff2']){
    const response=await handleWorkerRequest(new Request(base+path),assets);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.match(response.headers.get('content-security-policy')??'', /script-src 'self';.*font-src 'self';.*frame-ancestors 'none'/);
  }
  assert.equal((await handleWorkerRequest(new Request(base+'/',{method:'POST'}),assets)).status,405);
  const staffEnv={...assets,DATABASE_URL:env.DATABASE_URL,STAFF_ACCESS_AUD:'test-audience',STAFF_ALLOWED_EMAILS:'staff@example.invalid'};
  assert.equal((await handleWorkerRequest(new Request(base+'/staff'),staffEnv)).status,403);
  assert.deepEqual(forwarded,['/','/site/v106/home.js','/site/inter-tight.woff2']);
});

test('public form page is only a preview without write configuration and does not leak secrets',async()=>{
  const asset='<html>private independent preview fixture</html>';
  const res=await handleWorkerRequest(new Request(base+'/book'),{
    ASSETS:{fetch:async()=>new Response(asset,{headers:{'content-type':'text/html'}})}
  });
  assert.equal(res.status,200);
  assert.equal(await res.text(),asset);
  assert.match(res.headers.get('content-security-policy')??'',/connect-src 'self' https:\/\/tiles\.openfreemap\.org;/);
  assert.match(res.headers.get('content-security-policy')??'',/font-src 'self';/);
  assert.equal(res.headers.get('x-robots-tag'),'noindex, nofollow');
  assert.match(res.headers.get('content-security-policy')??'',/challenges\.cloudflare\.com/);
  const config=await handleWorkerRequest(new Request(base+'/api/book/config'),{
    TURNSTILE_SITE_KEY:'visible-but-not-enabled'
  });
  assert.deepEqual(await config.json(),{enabled:false});
  const blocked=await handleWorkerRequest(request(),{},undefined,{verifyChallenge:async()=>true});
  assert.equal(blocked.status,503);
});

test('public site exposes only the Turnstile site key after explicit enablement',async()=>{
  const res=await handleWorkerRequest(new Request(base+'/api/book/config'),env);
  assert.deepEqual(await res.json(),{enabled:true,siteKey:'synthetic-site-key'});
  const invalid=await handleWorkerRequest(new Request(base+'/api/book/config',{method:'POST'}),env);
  assert.equal(invalid.status,405);
});

test('website booking needs correct origin and real challenge before any database write',async()=>{
  let saves=0,checks=0;
  const persist=async(_db:string,input:any)=>{
    saves++;assert.equal(input.source,'website');
    assert.equal(input.transportLocation.customerConfirmed,true);
    assert.equal(input.details.whatsappServiceOptIn,true);
    return {bookingId:id,created:true,status:'requested'};
  };
  const verified=async(_token:string,_secret:string,hostname:string)=>{
    checks++;assert.equal(hostname,'example.workers.dev');return true;
  };
  const forged=await handleWorkerRequest(request(good,'https://other.invalid'),env,persist,{verifyChallenge:verified});
  assert.equal(forged.status,403);assert.equal(saves,0);assert.equal(checks,0);
  const denied=await handleWorkerRequest(request(),env,persist,{verifyChallenge:async()=>false});
  assert.equal(denied.status,403);assert.equal(saves,0);
  const allowed=await handleWorkerRequest(request(),env,persist,{verifyChallenge:verified});
  assert.equal(allowed.status,201);
  assert.deepEqual(await allowed.json(),{ok:true,reference:id.slice(0,8)});
  assert.equal(saves,1);assert.equal(checks,1);
});

test('public website cannot omit phone or any owner-reported care safety answer',()=>{
  const original=booking;
  assert.doesNotThrow(()=>parseIntake(original,'website'));
  assert.throws(()=>parseIntake({...original,phone:undefined,email:'synthetic@example.test'},'website'),/Phone number is required/);
  const missingTraits={...original,details:{...original.details,personalityTraits:undefined}};
  assert.throws(()=>parseIntake(missingTraits,'website'),/Complete all care questions/);
  const {biteHistory:_removed,...withoutBite}=original.details.personalityTraits;
  const missingBite={...original,details:{...original.details,
    personalityTraits:withoutBite}};
  assert.throws(()=>parseIntake(missingBite,'website'),/Complete all care questions/);
  const incomplete={...original,details:{...original.details,
    personalityTraits:{friendly:false}}};
  assert.throws(()=>parseIntake(incomplete,'website'),/Complete all care questions/);
});

test('invalid website payload and unconfirmed gate blocked before verification',async()=>{
  let checks=0;
  const opts={verifyChallenge:async()=>{checks++;return true;}};
  for(const payload of [
    {...good,booking:{...booking,transportLocation:undefined}},
    {...good,booking:{...booking,transportLocation:{...booking.transportLocation,customerConfirmed:false}}},
    {...good,booking:{...booking,externalResponseId:'not-a-uuid'}},
    {...good,booking:{...booking,details:{...booking.details,whatsappServiceOptIn:false}}},
    {...good,booking:{...booking,source:'google_form'}},
    {...good,priceOverridePkr:500},
    {...good,turnstileToken:''}
  ]){
    const response=await handleWorkerRequest(request(payload),env,undefined,opts);
    assert.equal(response.status,400);
  }
  assert.equal(checks,0);
});

test('website booking requires explicit service consent and cannot substitute historical invoice consent',()=>{
  const {whatsappServiceOptIn:_checked,...withoutConsent}=booking.details;
  for(const details of [withoutConsent,
    {...withoutConsent,whatsappServiceOptIn:false},
    {...withoutConsent,whatsappInvoiceOptIn:true}]){
    assert.throws(()=>parsePublicBookingEnvelope({...good,booking:{...booking,details}}),
      /Agree to receive booking updates/);
  }
  assert.equal(parsePublicBookingEnvelope(good).booking.details?.whatsappServiceOptIn,true);
  assert.throws(()=>parsePublicBookingEnvelope({...good,booking:{...booking,
    details:{...withoutConsent,whatsappServiceOptIn:'true'}}}),/whatsappServiceOptIn/);
  assert.throws(()=>parsePublicBookingEnvelope({...good,booking:{...booking,phone:'not a number'}}),
    /Enter a valid phone number/);
});

test('siteverify requires matching hostname and action; fake or reused challenge rejected',async()=>{
  const mock=(body:unknown,status=200):typeof fetch=>async(_url,options)=>{
    assert.equal(options?.redirect,'manual');
    return new Response(JSON.stringify(body),{status});
  };
  assert.equal(await verifyBookingChallenge('sample','secret','example.workers.dev',mock({
    success:true,hostname:'example.workers.dev',action:'apex-booking'})),true);
  for(const result of [
    {success:true,hostname:'evil.invalid',action:'apex-booking'},
    {success:true,hostname:'example.workers.dev',action:'wrong'},
    {success:false,hostname:'example.workers.dev',action:'apex-booking'}
  ]){
    assert.equal(await verifyBookingChallenge('sample','secret','example.workers.dev',mock(result)),false);
  }
  assert.equal(await verifyBookingChallenge('sample','secret','example.workers.dev',mock({},500)),false);
});

test('browser script parses, uses Google Maps links and has no embedded secrets',()=>{
  const script=readFileSync('public/book/app.js','utf8');
  const syntax=spawnSync(process.execPath,['--check','public/book/app.js'],{encoding:'utf8'});
  assert.equal(syntax.status,0,syntax.stderr);
  assert.match(script,/api\/book\/location/);
  assert.doesNotMatch(script,/api\/book\/(?:places|search)/);
  assert.match(script,/customerConfirmed:true/);
  assert.match(script,/api\/book/);
  assert.doesNotMatch(script,/TURNSTILE_SECRET_KEY|DATABASE_URL|INTAKE_API_SECRET/);
});

test('website booking only accepts independently confirmed second gate when Both is selected',async()=>{
  const separate={...booking,transportDropoffLocation:{
    latitude:33.58,longitude:73.02,customerConfirmed:true
  }};
  let checks=0,saves=0;
  const verify=async()=>{checks++;return true;};
  const good=await handleWorkerRequest(request({booking:separate,turnstileToken:'token'}),env,
    async(_url,input)=>{
      saves++;
      assert.deepEqual(input.transportDropoffLocation,separate.transportDropoffLocation);
      return {bookingId:id,created:true,status:'requested'};
    },{verifyChallenge:verify});
  assert.equal(good.status,201);
  for(const bad of [
    {...separate,transportDropoffLocation:{...separate.transportDropoffLocation,customerConfirmed:false}},
    {...separate,transportDropoffLocation:{...separate.transportDropoffLocation,latitude:31.52}},
    {...separate,transportLocation:{...separate.transportLocation,service:'dropoff'}}
  ]) assert.equal((await handleWorkerRequest(
    request({booking:bad,turnstileToken:'token'}),env,undefined,{verifyChallenge:verify})
  ).status,400);
  assert.equal(saves,1);assert.equal(checks,1);
});

test('two confirmed customer gates are committed in one booking transaction',async()=>{
  const input=parseIntake({...booking,transportDropoffLocation:{
    latitude:33.58,longitude:73.02,customerConfirmed:true
  }},'website');
  const queries:Array<{sql:string;params?:unknown[]}>=[],ids=['event','owner','pet','booking'];
  const client:DbClient={
    async query<T>(sql:string,params?:unknown[]):Promise<QueryResult<T>>{
      queries.push({sql,params});
      const id=sql.includes('INSERT INTO public.form_ingestion_events')?ids[0]:
        sql.includes('INSERT INTO public.customers')?ids[1]:
        sql.includes('INSERT INTO public.pets')?ids[2]:
        sql.includes('INSERT INTO public.booking_requests')?ids[3]:null;
      return {rows:id?[{id}] as T[]:[],rowCount:id?1:0};
    },release(){}
  };
  const saved=await saveBooking({connect:async()=>client},input);
  assert.equal(saved.created,true);
  const row=queries.find(q=>q.sql.includes('INSERT INTO public.booking_transport_locations'));
  assert.deepEqual(row?.params,['booking',33.7,73.1,'both',true,33.58,73.02]);
  assert.equal(queries.filter(q=>q.sql==='COMMIT').length,1);
  assert.equal(queries.filter(q=>q.sql==='ROLLBACK').length,0);
});

test('booking and selected location are written in the same database transaction',async()=>{
  const input=parseIntake(booking,'website');
  const queries:Array<{sql:string;params:unknown[]|undefined}>=[];
  const answers=[
    {rows:[],rowCount:0},{rows:[{id:'event'}],rowCount:1},
    {rows:[{id:'owner'}],rowCount:1},{rows:[{id:'pet'}],rowCount:1},
    {rows:[{id:'booking'}],rowCount:1},
    {rows:[],rowCount:0},{rows:[],rowCount:0},{rows:[],rowCount:0},
    {rows:[],rowCount:0},{rows:[],rowCount:0},{rows:[],rowCount:0}
  ];
  const client:DbClient={
    async query<T>(sql:string,params?:unknown[]):Promise<QueryResult<T>>{
      queries.push({sql,params});
      const value=answers.shift();
      if(!value)throw Error('Unexpected SQL');
      return value as QueryResult<T>;
    },
    release(){}
  };
  const saved=await saveBooking({connect:async()=>client},input);
  assert.equal(saved.bookingId,'booking');
  assert.equal(queries.at(-1)?.sql,'COMMIT');
  const location=queries.find(x=>x.sql.includes('booking_transport_locations'));
  assert.ok(location,'Must save coordinates with the parent booking');
  assert.deepEqual(location.params,['booking',33.7,73.1,'both',true,null,null]);
  assert.equal(queries.filter(x=>x.sql==='BEGIN').length,1);
  assert.equal(queries.filter(x=>x.sql==='COMMIT').length,1);
});

test('website additional dogs have separate care, cage choice and immutable intake identity',async()=>{
  const {ownerAddress,pickupDropoffRequested,emergencyContactPhone,termsAccepted,whatsappServiceOptIn,...care}=booking.details;
  const second={petName:'APEX SYNTHETIC CANARY SECOND DOG',details:{...care,cameraCageRequested:true}};
  const parse=(additionalDogs:unknown)=>parsePublicBookingEnvelope({...good,booking:{...booking,additionalDogs}}).booking;
  const input=parse([second]);
  assert.deepEqual(input.additionalDogs,[second]);
  assert.equal(fingerprintIntake(parse([])),fingerprintIntake(parse(undefined)));
  assert.notEqual(fingerprintIntake(input),fingerprintIntake(parse([])));
  assert.notEqual(fingerprintIntake(input),fingerprintIntake(parse([{...second,details:care}])));
  assert.throws(()=>parse([{...second,details:{...second.details,termsAccepted}}]),/Unexpected details field/);
  assert.throws(()=>parse([{...second,details:{...second.details,personalityTraits:{}}}]),/each dog/);
  assert.throws(()=>parse(Array(4).fill(second)),/up to three/);
  const calls:{sql:string;params?:unknown[]}[]=[];
  const client:DbClient={
    async query<T>(sql:string,params?:unknown[]):Promise<QueryResult<T>>{
      calls.push({sql,params});
      return {rows:[{id:String(calls.length)} as T],rowCount:1};
    },
    release(){}
  };
  await saveBooking({connect:async()=>client},input);
  const links=calls.filter(({sql})=>sql.startsWith('INSERT INTO public.booking_pets'));
  assert.equal(links.length,2);
  assert.equal(links[0].params?.[0],links[1].params?.[0]);
  assert.notEqual(links[0].params?.[1],links[1].params?.[1]);
  assert.deepEqual(JSON.parse(String(links[1].params?.[2])),second.details);
  assert.equal(calls.at(-1)?.sql,'COMMIT');
});
