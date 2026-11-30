import assert from 'node:assert/strict';
import test from 'node:test';
import {handleWorkerRequest,type StaffOptions,type WorkerEnv} from './cloudflare-worker.ts';
import {prepareStaffDraftReview,staffInvoiceSourceFromDetail} from './staff-invoice-draft.ts';
import {makeReviewSnapshot,type SavedReview} from './staff-saved-review.ts';
import type {StaffBookingDetail} from './staff-booking-detail.ts';
import type {RateCard} from './rate-card.ts';

const origin='https://example.workers.dev';
const id='123e4567-e89b-42d3-a456-426614174001';
const url=origin+'/staff/booking?id='+id+'&tab=estimate';
const actor='fixture-staff@example.test';
const env:WorkerEnv={
  DATABASE_URL:'postgresql://unused.invalid/fixture',STAFF_ACCESS_AUD:'test-audience',
  STAFF_ALLOWED_EMAILS:actor,APEX_STAFF_DRAFTS_ENABLED:'true',APEX_RATE_CARDS_ENABLED:'true',
};
const booking:StaffBookingDetail={
  id,status:'approved',createdAt:'2026-11-06T10:00:00Z',startDate:'2026-12-01',endDate:'2026-12-30',
  customerName:'Fixture owner',email:null,phone:null,accommodationType:null,
  pets:[{name:'Rover',breed:null}],isSynthetic:false,hasFormDetails:true,
  ownerAddress:null,pickupDropoffRequested:false,cameraCageRequested:false,emergencyContactPhone:null,
  petGender:null,petAgeDescription:null,vaccinationStatus:null,distemperHistory:null,veterinarianPhone:null,
  personalityTraits:null,specialInstructions:null,medicationFeedingInstructions:null,termsAccepted:true,
};
const card:RateCard={
  version:4,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2700,cameraDaily:3000,
  packageDiscount:10000,packageDays:30,kmPerLitre:12,markupPct:20,freshnessHours:24,fuelMode:'published',
  fixedFuelPkr:null,fixedUntil:null,fixedReason:null,summary:'Fixture rate card',createdBy:actor,createdAt:'2026-11-01T00:00:00+05:00',
};
const snapshot=makeReviewSnapshot(prepareStaffDraftReview(staffInvoiceSourceFromDetail(booking),'monthly',
  {...card,version:3,stdDaily:2500}));
const saved:SavedReview={snapshot,revision:2,updatedBy:actor,updatedAt:'2026-11-23T00:00:00Z'};
const staff:StaffOptions={
  context:{access:{aud:'test-audience',getIdentity:async()=>({email:actor})}},
  detail:async()=>booking,readRateCard:async()=>card,loadReview:async()=>saved,
};

test('shows saved snapshot until staff explicitly calculate with current rates',async()=>{
  const view=await handleWorkerRequest(new Request(url),env,undefined,staff);
  assert.equal(view.status,200);
  assert.equal(view.headers.get('cache-control'),'private, no-store');
  const body=await view.text();
  assert.match(body,/name="package" value="monthly"[^>]* checked/);
  assert.match(body,/Saved on rate card 3\. Updating uses rate card 4/);
  assert.match(body,/Review total<\/th><td class="number">PKR 65,000/);
  assert.match(body,/\/staff\/draft\/saved\.pdf\?id=[^"]+&amp;download=1/);
  assert.match(body,/Invoice approval is disabled/);
  assert.doesNotMatch(body,/action="\/staff\/draft\/save/);

  const reprice=await handleWorkerRequest(new Request(url+'&package=monthly'),env,undefined,staff);
  const next=await reprice.text();
  assert.match(next,/Review total<\/th><td class="number">PKR 71,000/);
  assert.match(next,/action="\/staff\/draft\/save\?return=estimate"/);
  assert.match(next,/name="rateCard" value="4"/);
  assert.match(next,/name="revision" value="2"/);
  assert.match(next,/&amp;format=print/);
});

test('unauthenticated requests and unavailable inputs remain closed',async()=>{
  const rejected=await handleWorkerRequest(new Request(url),env,undefined,{
    detail:async()=>{assert.fail('Unauthorized estimate reached booking read');},
  });
  assert.equal(rejected.status,403);

  const broken=await handleWorkerRequest(new Request(url),env,undefined,{
    ...staff,loadReview:async()=>{throw new Error('fixture read unavailable');},
  });
  const brokenBody=await broken.text();
  assert.match(brokenBody,/Saved status unavailable/);
  assert.doesNotMatch(brokenBody,/action="\/staff\/draft\/save/);

  const frozen=await handleWorkerRequest(new Request(url),env,undefined,{
    ...staff,readRateCard:async()=>{throw new Error('fixture rates unavailable');},
  });
  const frozenBody=await frozen.text();
  assert.match(frozenBody,/Current rate card unavailable/);
  assert.match(frozenBody,/Review total<\/th><td class="number">PKR 65,000/);
  assert.doesNotMatch(frozenBody,/action="\/staff\/draft\/save/);

  const transport=await handleWorkerRequest(new Request(url),env,undefined,{
    ...staff,detail:async()=>({...booking,pickupDropoffRequested:true,endDate:'2026-12-03'}),loadReview:async()=>null,
  });
  const transportBody=await transport.text();
  assert.match(transportBody,/name="package" value="monthly"[^>]* disabled/);
  assert.match(transportBody,/Review total · boarding only/);
  assert.match(transportBody,/Review transport before saving/);
  assert.doesNotMatch(transportBody,/action="\/staff\/draft\/save|format=print/);
});

test('the embedded save uses the existing draft route, rate version and optimistic revision',async()=>{
  let writes=0;
  const options:StaffOptions={
    ...staff,draft:async()=>staffInvoiceSourceFromDetail(booking),
    saveReview:async(_db,review,revision,email)=>{
      writes++;
      assert.equal(revision,2);
      assert.equal(email,actor);
      assert.equal(review.quote.totalPkr,71000);
      return {revision:3};
    },
  };
  const request=(query:string,version:string,requestOrigin=origin)=>new Request(origin+'/staff/draft/save'+query,{
    method:'POST',headers:{Origin:requestOrigin},body:new URLSearchParams({id,package:'monthly',revision:'2',rateCard:version}),
  });
  const embedded='?return=estimate&from=run&status=approved&q=Rover';
  assert.equal((await handleWorkerRequest(request(embedded,'3'),env,undefined,options)).status,409);
  assert.equal((await handleWorkerRequest(request(embedded,'4','https://other.test'),env,undefined,options)).status,403);
  assert.equal(writes,0);
  const response=await handleWorkerRequest(request(embedded,'4'),env,undefined,options);
  assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/staff/booking?id='+id+'&tab=estimate&from=run&status=approved&q=Rover#estimate');
  const legacy=await handleWorkerRequest(request('','4'),env,undefined,options);
  assert.equal(legacy.headers.get('location'),'/staff/draft/saved?id='+id);
  assert.equal(writes,2);
});

test('existing draft bookmarks land in the protected Estimate tab with their package selection',async()=>{
  const legacy=origin+'/staff/draft?id='+id+'&package=monthly';
  const options={...staff,draft:async()=>staffInvoiceSourceFromDetail(booking)};
  assert.equal((await handleWorkerRequest(new Request(legacy),env,undefined,{...options,context:undefined})).status,403);
  const alias=await handleWorkerRequest(new Request(legacy),env,undefined,options);
  assert.equal(alias.status,302);
  assert.equal(alias.headers.get('location'),'/staff/booking?id='+id+'&tab=estimate&package=monthly');
  const standalone=await handleWorkerRequest(new Request(legacy+'&view=standalone'),env,undefined,options);
  assert.equal(standalone.status,200);
  assert.match(await standalone.text(),/<h1>Boarding price estimate<\/h1>/);
});
