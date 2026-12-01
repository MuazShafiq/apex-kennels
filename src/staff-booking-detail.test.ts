import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkerRequest,type WorkerEnv,type StaffContext,type StaffDetailReader} from './cloudflare-worker.ts';
import {parseStaffBookingId,renderStaffBookingDetail,type StaffBookingDetail} from './staff-booking-detail.ts';
import type {SavedReview} from './staff-saved-review.ts';

const origin='https://example.workers.dev';
const id='123e4567-e89b-42d3-a456-426614174001';
const url=origin+'/staff/booking?id='+id;
const env:WorkerEnv={
  DATABASE_URL:'postgresql://synthetic.invalid/demo',
  STAFF_ACCESS_AUD:'test-audience',
  STAFF_ALLOWED_EMAILS:'staff@example.test'
};
const staff:StaffContext={access:{aud:'test-audience',getIdentity:async()=>({email:'STAFF@example.test'})}};
const detail:StaffBookingDetail={
  id,status:'requested',createdAt:'2026-11-06 10:00:00+00',startDate:'2026-12-01',endDate:'2026-12-03',
  customerName:'<img src=x onerror=alert(1)>',
  email:'tester@example.test',phone:'03000000000',
  accommodationType:null,pets:[{name:'Rover & <script>alert(2)</script>',breed:'Labrador'}],
  isSynthetic:false,hasFormDetails:true,
  ownerAddress:'Address <script>danger</script>',pickupDropoffRequested:true,cameraCageRequested:false,
  emergencyContactPhone:'03001111111',petGender:'Male',petAgeDescription:'2 years',
  vaccinationStatus:'Fully vaccinated and booster is up to date',distemperHistory:'Not Sure',
  veterinarianPhone:null,personalityTraits:{biteHistory:true,friendly:false},
  specialInstructions:'No visitors <script>alert(1)</script>',
  medicationFeedingInstructions:'Twice daily & food',
  termsAccepted:true
};
const one:StaffDetailReader=async(_url,bookingId)=>{
  assert.equal(bookingId,id);
  return detail;
};

test('private booking details show essential animal-care answers, escaped and no-store',async()=>{
  const response=await handleWorkerRequest(new Request(url),env,undefined,{context:staff,detail:one});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.match(response.headers.get('content-security-policy')??'',/default-src 'none'/);
  const html=await response.text();
  assert.match(html,/Booking details/);
  assert.match(html,/Vaccination status/);
  assert.match(html,/Emergency contact/);
  assert.match(html,/Medication and feeding/);
  assert.match(html,/Bite history/);
  assert.match(html,/Bite history: <strong>Yes<\/strong>/);
  assert.match(html,/Friendly: <strong>No<\/strong>/);
  assert.match(html,/Canine distemper history/);
  assert.match(html,/Review price estimate/);
  assert.match(html,/Rover &amp; &lt;script&gt;/);
  assert.match(html,/&lt;img/);
  assert.match(html,/Address &lt;script&gt;/);
  assert.doesNotMatch(html,/<script(?! defer src="\/site\/staff-nav\.js"><\/script>)|<img src=x/);
  assert.match(html,/class="ak-st-badge" aria-hidden="true"/);
  assert.doesNotMatch(html,/Send invoice|Mark paid|Approve booking/);
});

test('missing Form details are not invented',()=>{
  const html=renderStaffBookingDetail({...detail,hasFormDetails:false,
    medicationFeedingInstructions:null,personalityTraits:null});
  assert.match(html,/Full boarding details are missing/);
  assert.doesNotMatch(html,/Twice daily/);
});

test('booking detail route is denied before touching database if not staff',async()=>{
  let calls=0;
  const read:StaffDetailReader=async()=>{calls++;return detail;};
  const disabled=await handleWorkerRequest(new Request(url),{},undefined,{detail:read});
  assert.equal(disabled.status,503);
  const spoofed=await handleWorkerRequest(new Request(url,{
    headers:{'Cf-Access-Jwt-Assertion':'forged'}
  }),env,undefined,{detail:read});
  assert.equal(spoofed.status,403);
  const denied=await handleWorkerRequest(new Request(url),env,undefined,{
    context:{access:{aud:'test-audience',getIdentity:async()=>({email:'other@example.test'})}},
    detail:read
  });
  assert.equal(denied.status,403);
  const wrongAudience=await handleWorkerRequest(new Request(url),env,undefined,{
    context:{access:{aud:'wrong-audience',getIdentity:async()=>({email:'staff@example.test'})}},
    detail:read
  });
  assert.equal(wrongAudience.status,403);
  assert.equal(calls,0);
});

test('strict UUID validation before query, no writes, safe missing and failure responses',async()=>{
  let calls=0;
  const read:StaffDetailReader=async()=>{calls++;return null;};
  for(const suffix of ['', '?id=1%27OR1%3D1', '?id=not-a-uuid']){
    const response=await handleWorkerRequest(new Request(origin+'/staff/booking'+suffix),env,
      undefined,{context:staff,detail:read});
    assert.equal(response.status,400);
  }
  assert.equal(calls,0);
  assert.throws(()=>parseStaffBookingId(new URL(origin+'/staff/booking?id=hack')));
  const notFound=await handleWorkerRequest(new Request(url),env,undefined,{context:staff,detail:read});
  assert.equal(notFound.status,404);
  assert.equal(calls,1);
  const bad=await handleWorkerRequest(new Request(url),env,undefined,{
    context:staff,detail:async()=>{throw new Error('DATABASE_URL secret')}
  });
  assert.equal(bad.status,500);
  assert.deepEqual(await bad.json(),{error:'Internal server error'});
  const post=await handleWorkerRequest(new Request(url,{method:'POST'}),env,undefined,{context:staff,detail:read});
  assert.equal(post.status,405);
});

test('public demo never links to private booking records',async()=>{
  const demo=await handleWorkerRequest(new Request(origin+'/demo/staff'),{});
  const html=await demo.text();
  assert.equal(demo.status,200);
  assert.doesNotMatch(html,/\/staff\/booking\?id=/);
  assert.doesNotMatch(html,/03000000000/);
});

test('synthetic booking remains marked as fake, not contactable',()=>{
  const html=renderStaffBookingDetail({...detail,isSynthetic:true});
  assert.match(html,/TEST RECORD/);
  assert.match(html,/DO NOT CONTACT/);
});

test('customer-confirmed pickup pin appears only in staff booking details, not in the public demo',()=>{
  const withPin=renderStaffBookingDetail({...detail,transportLocation:{
    latitude:33.7123,longitude:73.1076,service:'both',customerConfirmed:true
  }});
  assert.match(withPin,/Pickup \/ drop-off location/);
  assert.match(withPin,/Pickup pin/);
  assert.match(withPin,/Same as pickup/);
  assert.doesNotMatch(withPin,/Confirmed by customer/);
  assert.match(withPin,/33\.712300, 73\.107600/);
  assert.match(withPin,/Open in Google Maps/);
  assert.match(withPin,/Check road access/);
  const different=renderStaffBookingDetail({...detail,transportLocation:{
    latitude:33.7123,longitude:73.1076,service:'both',customerConfirmed:true,
    dropoffLatitude:33.58,dropoffLongitude:73.02
  }});
  assert.match(different,/Different drop-off pin/);
  assert.match(different,/33\.580000, 73\.020000/);
  assert.doesNotMatch(different,/Same as pickup/);
  const noPin=renderStaffBookingDetail({...detail,transportLocation:null});
  assert.doesNotMatch(noPin,/Open in Google Maps/);
});

test('protected booking detail separates dogs and flags missing vaccination evidence',async()=>{
  const mixed:StaffBookingDetail={...detail,vaccinationStatus:null,pets:[...detail.pets,{
    name:'Camera Dog <script>',breed:'Mixed',care_details:{
      cameraCageRequested:true,vaccinationStatus:'None',personalityTraits:{allergies:true},
      medicationFeedingInstructions:'Separate meal & medication'
    }
  }]};
  const response=await handleWorkerRequest(new Request(url),env,undefined,{context:staff,detail:async()=>mixed});
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/Rover &amp; &lt;script&gt;alert\(2\)&lt;\/script&gt; · Health &amp; emergency/);
  assert.match(html,/Camera Dog &lt;script&gt;<\/h2>.*Camera cage.*Separate meal &amp; medication.*Allergies: <strong>Yes/);
  assert.equal((html.match(/Staff vaccination review required/g)??[]).length,2);
  assert.doesNotMatch(html,/<script>/);
});

test('stay mutation requires signed staff, same origin, and explicit attestation',async()=>{
  const target=origin+'/staff/booking/action?id='+id;
  const post=(form:string,from=origin)=>new Request(target,{
    method:'POST',headers:{origin:from,'content-type':'application/x-www-form-urlencoded'},body:form
  });
  const body='action=approve&expectedStatus=reviewing&revision=1';
  let writes=0;
  const stayDecision=async(_database:string,bookingId:string,actor:string)=>{
    assert.equal(bookingId,id);
    assert.equal(actor,'staff@example.test');
    writes++;
  };
  assert.equal((await handleWorkerRequest(post(body),env,undefined,{stayDecision})).status,403);
  assert.equal((await handleWorkerRequest(post(body,'https://other.example'),env,undefined,{context:staff,stayDecision})).status,403);
  assert.equal((await handleWorkerRequest(post(body),env,undefined,{context:staff,stayDecision})).status,400);
  assert.equal(writes,0);
  const response=await handleWorkerRequest(post(body+'&vaccinationAttested=yes'),env,undefined,{context:staff,stayDecision});
  assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/staff/booking?id='+id);
  assert.equal(writes,1);
});

test('detail navigation stays within the filtered lane',async()=>{
  const nextId='123e4567-e89b-42d3-a456-426614174002';
  const upcomingId='123e4567-e89b-42d3-a456-426614174003';
  const target=url+'&from=run&status=all&q=Rover';
  const list=async(_database:string,filter:{query:string})=>{
    assert.equal(filter.query,'Rover');
    const row={id,status:'requested' as const,customerName:'Fixture',petNames:'Rover',email:null,phone:null,
      startDate:detail.startDate,endDate:detail.endDate,accommodationType:null,createdAt:detail.createdAt};
    return [row,{...row,id:nextId,status:'reviewing' as const,petNames:'Rover Two'},
      {...row,id:upcomingId,status:'approved' as const,petNames:'Rover Three'}];
  };
  const response=await handleWorkerRequest(new Request(target),env,undefined,{
    context:staff,detail:async()=>({...detail,stayHistory:[]}),list
  });
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/To review · 1 of 2/);
  assert.match(html,/Next: Rover Two/);
  assert.doesNotMatch(html,/Rover Three|Previous:/);
  assert.match(html,/staff\/booking\/action\?id=[^"]+&amp;from=run&amp;status=all&amp;q=Rover/);
});

test('detail highlights the saved estimate and keeps unresolved exact gates in transport review',()=>{
  const booking:StaffBookingDetail={...detail,status:'reviewing',stayHistory:[],
    transportLocation:{latitude:33.71,longitude:73.1076,service:'both',customerConfirmed:true,
      dropoffLatitude:33.58,dropoffLongitude:73.02}};
  const saved:SavedReview={
    revision:2,updatedBy:'owner@example.test',updatedAt:detail.createdAt,
    snapshot:{version:1,booking:{id,customerName:'Fixture',petNames:'Fixture Dog',
      startDate:detail.startDate,endDate:detail.endDate,synthetic:true},packageChoice:'daily',
      rateVersion:'fixture',transportService:'both',quote:{
        startDate:detail.startDate,endDate:detail.endDate,billedDays:3,
        currency:'PKR',subtotalPkr:8234,totalPkr:8234,discounts:[],lines:[
          {label:'Boarding <fixture>',quantity:3,unitPricePkr:2500,totalPkr:7500},
          {label:'Grooming',quantity:1,unitPricePkr:0,totalPkr:0},
          {label:'Pet transport',quantity:1,unitPricePkr:734,totalPkr:734},
        ],
      },transport:{route:{status:'ROUTE_REVIEW_REQUIRED',provider:'Geoapify Routing',
        routeType:'kennel_access_customer_access_kennel',loopDistanceKm:10,plannedRoundTrips:2,totalDrivenKm:22,
        retrievedAt:detail.createdAt,kennelPin:{lat:33.31,lon:73.25},kennelAccessWaypoint:{lat:33.33,lon:73.23},
        customerPin:{lat:33.71,lon:73.1076},dropoffPin:{lat:33.58,lon:73.02},
        needsStaffConfirmation:true}}},
  };
  const render=(value:StaffBookingDetail,estimate:SavedReview|null)=>renderStaffBookingDetail(value,undefined,{
    email:'staff@example.test',showTools:true,savedEstimate:estimate,currentRateVersion:4,
  });
  const html=render(booking,saved);
  assert.match(html,/physical-nameplate" style="--name-scale:0\.\d{3}"><h1 tabindex="-1">Rover &amp; &lt;script&gt;/);
  assert.match(html,/class="estimate-total">PKR 8,234/);
  assert.match(html,/Boarding &lt;fixture&gt;<\/dt><dd>7,500/);
  assert.match(html,/<dt>Grooming<\/dt><dd>Free/);
  assert.match(html,/Saved revision 2/);
  assert.match(html,/Re-saving uses version 4 and creates a new revision/);
  assert.match(html,/<strong>3 billed days<\/strong>/);
  assert.match(html,/<time datetime="2026-12-01">1 Dec<\/time>/);
  assert.match(html,/Loop 2 · Drop-off on collection · separate gate <span class="chip">Estimate saved for review/);
  assert.match(html,/aria-current="step"><span class="status-dot" aria-hidden="true"><\/span><b>In review/);
  assert.match(html,/class="mobile-action">.*href="#stay-decisions">Approve stay/);

  const changed=render({...booking,transportLocation:{...booking.transportLocation!,dropoffLongitude:73.11}},saved);
  assert.match(changed,/Loop 2 · Drop-off on collection · separate gate <span class="chip">Needs transport review/);
  assert.match(changed,/class="mobile-action">.*href="#transport">Go to transport/);
  const unsaved=render(booking,null);
  assert.match(unsaved,/class="estimate-total">Not saved/);
  assert.doesNotMatch(unsaved,/PKR 8,234|Open saved estimate PDF/);
});

test('booking detail can mount a supplied Transport pane without replacing other tabs',()=>{
  const chrome={email:'staff@example.test',showTools:true};
  const fragment='<div class="staff-transport"><p>Prepared transport pane</p></div>';
  const embedded=renderStaffBookingDetail(detail,undefined,{...chrome,transportPane:fragment});
  assert.ok(embedded.includes('<div class="transport-panels" id="transport">'+fragment+'</div>'));
  assert.match(embedded,/\.staff-transport \.transport-grid/);
  assert.match(embedded,/Review price estimate/);
  assert.doesNotMatch(embedded,/Price pickup \/ drop-off/);

  const fallback=renderStaffBookingDetail(detail,undefined,chrome);
  assert.match(fallback,/Price pickup \/ drop-off/);
  assert.doesNotMatch(fallback,/\.staff-transport \.transport-grid/);
});
