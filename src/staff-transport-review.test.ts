import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStaffTransportSelection,renderStaffTransportForm,renderStaffTransportFormPane,
  renderStaffTransportResultPane,transportQuoteFingerprint} from './staff-transport-review.ts';
import {handleWorkerRequest,type WorkerEnv,type StaffContext} from './cloudflare-worker.ts';
import type {StaffInvoiceSource} from './staff-invoice-draft.ts';
import type {StaffBookingDetail} from './staff-booking-detail.ts';
import type {RouteResult} from './transport-route.ts';
import {parseNotifiedPetrolRate} from './islamabad-petrol-rate.ts';
import {preparePinnedTransportDraft} from './transport-quote-from-pins.ts';

const origin='https://example.workers.dev';
const id='123e4567-e89b-42d3-a456-426614174001';
const booking:StaffInvoiceSource={
  bookingId:id,customerName:'Synthetic Customer',petNames:'Synthetic Dog',
  petCount:1,startDate:'2026-12-01',endDate:'2026-12-03',
  status:'requested',cameraCageRequested:false,transportRequested:true,synthetic:true,
  transportLocation:{latitude:33.70,longitude:73.08,service:'both',customerConfirmed:true}
};
const env:WorkerEnv={
  DATABASE_URL:'postgresql://synthetic.invalid/no-connection',
  STAFF_ACCESS_AUD:'test-audience',STAFF_ALLOWED_EMAILS:'staff@example.test',
  APEX_STAFF_DRAFTS_ENABLED:'true',GEOAPIFY_API_KEY:'synthetic-private-key'
};
const context:StaffContext={access:{
  aud:'test-audience',getIdentity:async()=>({email:'staff@example.test'})
}};
const route:RouteResult={ok:true,estimate:{
  status:'ROUTE_REVIEW_REQUIRED',provider:'Geoapify Routing',
  routeType:'kennel_access_customer_access_kennel',
  loopDistanceKm:19.45,plannedRoundTrips:2,totalDrivenKm:38.9,
  retrievedAt:'2026-11-05T12:00:00Z',
  kennelPin:{lat:33.2992325,lon:73.2534561},
  kennelAccessWaypoint:{lat:33.31392,lon:73.25810},
  customerPin:{lat:33.70,lon:73.08},needsStaffConfirmation:true
}};
const fuel=parseNotifiedPetrolRate({effectiveDate:'2026-11-05',
  products:[{product:'Motor Spirit (Petrol)',pricePkr:362,unit:'litre'}]},
  {now:new Date('2026-11-05T12:00:00Z'),sourceUrl:'https://oilprices.pk/api/latest'});
const fields={
  id,package:'daily',visit:'both',latitude:'33.70',longitude:'73.08',
  customerConfirmed:'yes',kennelConfirmed:'yes',accessConfirmed:'yes',
  action:'quote',revision:'0'
};
const post=(data:Record<string,string>,from=origin)=>new Request(origin+'/staff/transport',{
  method:'POST',headers:{Origin:from,'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams(data).toString()
});
const deps={context,draft:async()=>booking,
  transportRoute:async()=>route,transportFuel:async()=>({ok:true as const,rate:fuel})};

test('transport form preloads future website choice and private pin',()=>{
  const html=renderStaffTransportForm(booking,'daily',0);
  assert.match(html,/value="33.7"/);
  assert.match(html,/value="73.08"/);
  assert.match(html,/type="radio" name="visit" value="both" checked required/);
  assert.match(html,/kennel entrance pin/);
  assert.match(html,/Open in Google Maps \(opens in a new tab\)/);
  assert.match(html,/Route &amp; charge <span class="chip">Not calculated/);
  assert.doesNotMatch(html,/Send invoice|Pay now/);
});

test('embedded transport panes retain validation fields when the presentation changes',async()=>{
  const action='/staff/booking?id='+id+'&tab=transport';
  const form=renderStaffTransportFormPane(booking,'daily',3,undefined,{formAction:action});
  assert.match(form,/^<div class="staff-transport">/);
  assert.doesNotMatch(form,/<!doctype html>|<main|<h1>|<style>/);
  assert.match(form,/action="\/staff\/booking\?id=[^&]+&amp;tab=transport" method="post"/);
  assert.match(form,/name="revision" value="3"/);
  assert.match(form,/name="action" value="quote"/);

  const selection=parseStaffTransportSelection(new URLSearchParams({...fields,revision:'3'}));
  const result=await preparePinnedTransportDraft({
    startDate:booking.startDate,endDate:booking.endDate,cage:'normal',petCount:1,
    fullMonthPackageSelected:false,transport:{requested:true},
  },{
    customerPin:selection.customerPin,customerPinConfirmed:true,kennelPinConfirmed:true,
    kennelAccessWaypointConfirmed:true,visit:'pickup_and_dropoff',
  },{
    route:deps.transportRoute,fetchFuel:deps.transportFuel,card:{
      version:3,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,packageDays:30,
      packageDiscount:10000,kmPerLitre:12,markupPct:20,freshnessHours:24,
      fuelMode:'published',fixedFuelPkr:null,fixedUntil:null,fixedReason:null,
    },
  });
  const reviewedQuote=transportQuoteFingerprint(result);
  assert.ok(reviewedQuote);
  const pane=renderStaffTransportResultPane(selection,result,false,true,{formAction:action,changeHref:action+'#transport'});
  assert.doesNotMatch(pane,/<!doctype html>|<main|<h1>|<style>/);
  assert.match(pane,/href="\/staff\/booking\?id=[^&]+&amp;tab=transport#transport"/);
  assert.match(pane,/action="\/staff\/booking\?id=[^&]+&amp;tab=transport"/);
  assert.match(pane,/role="alert">The estimate changed/);
  assert.match(pane,/name="action" value="save"/);
  assert.match(pane,/name="revision" value="3"/);
  assert.match(pane,/name="customerConfirmed" value="yes"/);
  assert.ok(pane.includes('name="reviewedQuote" value="'+reviewedQuote+'"'));
});
test('transport selections reject missing/duplicate identity, invalid pin and unsafe prices',()=>{
  assert.equal(parseStaffTransportSelection(new URLSearchParams(fields)).visit,'both');
  for(const bad of [
    {...fields,visit:'random'}, {...fields,latitude:'91'},
    {...fields,latitude:'NaN'}, {...fields,longitude:'74.4'},
    {...fields,package:'free'}, {...fields,revision:'-1'},
    {...fields,customerConfirmed:'fake'}
  ]) assert.throws(()=>parseStaffTransportSelection(new URLSearchParams(bad)));
  const dup=new URLSearchParams(fields);dup.append('visit','pickup');
  assert.throws(()=>parseStaffTransportSelection(dup));
  const unexpected=new URLSearchParams(fields);unexpected.set('pricePkr','1');
  assert.throws(()=>parseStaffTransportSelection(unexpected));
});
test('staff can confirm a different drop-off gate only for Both, and saved form preserves both',()=>{
  const withPin={...booking,transportLocation:{...booking.transportLocation!,
    dropoffLatitude:33.58,dropoffLongitude:73.02}};
  const html=renderStaffTransportForm(withPin,'daily',0);
  assert.match(html,/name="dropoffLatitude"/);
  assert.match(html,/value="33.58"/);
  assert.match(html,/value="73.02"/);
  assert.match(html,/<details data-dropoff-fields open>/);
  const parsed=parseStaffTransportSelection(new URLSearchParams({
    ...fields,dropoffLatitude:'33.58',dropoffLongitude:'73.02',dropoffConfirmed:'yes'
  }));
  assert.deepEqual(parsed.dropoffPin,{lat:33.58,lon:73.02});
  assert.equal(parsed.dropoffConfirmed,true);
  for(const bad of [
    {...fields,visit:'pickup',dropoffLatitude:'33.58',dropoffLongitude:'73.02'},
    {...fields,dropoffLatitude:'33.58'},
    {...fields,dropoffLatitude:'31.52',dropoffLongitude:'74.35'},
    {...fields,dropoffConfirmed:'yes'}
  ]) assert.throws(()=>parseStaffTransportSelection(new URLSearchParams(bad)));
});

test('GET requires verified staff access and only reads private booking details',async()=>{
  let reads=0;
  const url=origin+'/staff/transport?id='+id;
  const bad=await handleWorkerRequest(new Request(url),env,undefined,{
    draft:async()=>{reads++;return booking;}
  });
  assert.equal(bad.status,403);
  assert.equal(reads,0);
  const ok=await handleWorkerRequest(new Request(url),env,undefined,{
    context,draft:async()=>{reads++;return booking;},loadReview:async()=>null
  });
  assert.equal(ok.status,200);
  assert.match(await ok.text(),/Price pickup & drop-off/);
  assert.equal(ok.headers.get('cache-control'),'private, no-store');
  assert.equal(reads,1);
});
test('authenticated transport links ignore chat attribution but still reject invalid identity',async()=>{
  let reads=0;
  const options={context,draft:async()=>{reads++;return booking;},
    loadReview:async()=>null};
  const tracked=origin+'/staff/transport?id='+id+'&utm_source=chatgpt.com&utm_medium=chat';
  const ok=await handleWorkerRequest(new Request(tracked),env,undefined,options);
  assert.equal(ok.status,200);
  assert.match(await ok.text(),/Price pickup & drop-off/);
  assert.equal(reads,1);
  for(const suffix of [
    '?id='+id+'&id='+id,
    '?id='+id+'&unknown=unexpected',
    '?utm_source=chatgpt.com',
    '?id=not-an-id&utm_source=chatgpt.com'
  ]){
    const result=await handleWorkerRequest(
      new Request(origin+'/staff/transport'+suffix),env,undefined,options);
    assert.equal(result.status,400);
  }
  assert.equal(reads,1,'Invalid links must be rejected before any booking read');
});

test('POST denies forged origin and unauthenticated requests before routing',async()=>{
  let routes=0;
  const opts={...deps,transportRoute:async()=>{routes++;return route;}};
  assert.equal((await handleWorkerRequest(post(fields,'https://attacker.invalid'),
    env,undefined,opts)).status,403);
  assert.equal((await handleWorkerRequest(post(fields),env,undefined,{
    ...opts,context:undefined
  })).status,403);
  assert.equal(routes,0);
});
test('confirmed two-loop transport is priced with Fatima 20% markup and remains review only',async()=>{
  const response=await handleWorkerRequest(post(fields),env,undefined,deps);
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/Rs. 1,409/);
  assert.match(html,/Rs. 8,909/);
  assert.match(html,/38.9 km/);
  assert.match(html,/Loop 1 · Pickup<\/span><span class="nowrap">19.45 km/);
  assert.match(html,/Loop 2 · Drop-off<\/span><span class="nowrap">19.45 km/);
  assert.match(html,/Pakistan national notified petrol rate, excluding Islamabad pump freight/);
  assert.match(html,/Save review-only estimate/);
  assert.doesNotMatch(html,/Send invoice|Payment approved/);
});

test('distinct gates display independent route distances and the snapshotted fixed fuel explanation',async()=>{
  const separate={...fields,dropoffLatitude:'33.58',dropoffLongitude:'73.02',dropoffConfirmed:'yes'};
  const response=await handleWorkerRequest(post(separate),{...env,APEX_RATE_CARDS_ENABLED:'true'},undefined,{
    ...deps,
    readRateCard:async()=>({
      version:3,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
      packageDays:30,packageDiscount:10000,kmPerLitre:12,markupPct:20,freshnessHours:24,
      fuelMode:'fixed',fixedFuelPkr:330,fixedUntil:'9999-12-31',fixedReason:'Fixture <approved>',
      summary:'Synthetic',createdBy:'fixture',createdAt:'2026-11-01T00:00:00+05:00',
    }),
    transportRoute:async()=>({ok:true,estimate:{
      ...route.estimate,dropoffPin:{lat:33.58,lon:73.02},dropoffLoopDistanceKm:21.75,totalDrivenKm:41.2,
    }}),
    transportFuel:async()=>{throw new Error('Fixed pricing must not fetch the published rate');},
  });
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/Loop 1 · Pickup<\/span><span class="nowrap">19.45 km/);
  assert.match(html,/Loop 2 · Drop-off<\/span><span class="nowrap">21.75 km/);
  assert.match(html,/Total driven<\/dt><dd>41.2 km/);
  assert.match(html,/Fuel used at 12 km\/L<\/dt><dd>3.433 L/);
  assert.match(html,/Fuel cost<\/dt><dd>Rs. 1,133.00/);
  assert.match(html,/With 20% markup on fuel<\/dt><dd>Rs. 1,359.60/);
  assert.match(html,/Transport \(rounded up\)<\/dt><dd>Rs. 1,360/);
  assert.match(html,/Fixed by owner until 9999-12-31: Fixture &lt;approved&gt; · Effective/);
  assert.match(html,/Save review-only estimate/);
});
test('save recomputes route and fuel then freezes reviewed transport metadata',async()=>{
  let saves=0;
  const response=await handleWorkerRequest(post({...fields,action:'save'}),env,undefined,{
    ...deps,saveReview:async(_db,snapshot,revision,email)=>{
      saves++;
      assert.equal(revision,0);assert.equal(email,'staff@example.test');
      assert.equal(snapshot.quote.totalPkr,8909);
      assert.equal(snapshot.quote.lines.find(l=>l.label==='Pet transport')?.totalPkr,1409);
      assert.equal(snapshot.transport?.route.plannedRoundTrips,2);
      assert.equal(snapshot.transport?.fuelRate?.pricePkrPerLitre,362);
      return {revision:1};
    }
  });
  assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/staff/draft/saved?id='+id);
  assert.equal(saves,1);
});
test('versioned transport saves require review after a rate activation or a changed fuel price',async()=>{
  const config={...env,APEX_RATE_CARDS_ENABLED:'true'};
  let version=3, pricePkrPerLitre=fuel.pricePkrPerLitre, lookups=0, saves=0;
  const opts={
    ...deps,
    readRateCard:async()=>({
      version,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
      packageDays:30 as const,packageDiscount:10000,kmPerLitre:12,markupPct:20,freshnessHours:24,
      fuelMode:'published' as const,fixedFuelPkr:null,fixedUntil:null,fixedReason:null,
      summary:'Synthetic',createdBy:'fixture',createdAt:'2026-11-01T00:00:00+05:00',
    }),
    transportFuel:async()=>({
      ok:true as const,rate:{...fuel,pricePkrPerLitre,retrievedAt:new Date(1793880000000+1000*++lookups).toISOString()},
    }),
    saveReview:async()=>{saves++;return {revision:1};},
  };
  const preview=async(response:Response)=>{
    const result=await response.text();
    const reviewed=result.match(/name="reviewedQuote" value="([^"]+)"/)?.[1];
    assert.ok(reviewed);
    return {result,reviewed};
  };
  const initial=await preview(await handleWorkerRequest(post(fields),config,undefined,opts));
  assert.match(initial.reviewed,/^3\./);
  version=4;
  for(const reviewedQuote of [initial.reviewed,undefined]){
    const save={...fields,action:'save',...(reviewedQuote?{reviewedQuote}:{})};
    assert.equal((await handleWorkerRequest(post(save),config,undefined,opts)).status,409);
  }
  assert.equal(lookups,1,'A stale or missing review should not call the providers');
  assert.equal(saves,0);

  const current=await preview(await handleWorkerRequest(post(fields),config,undefined,opts));
  pricePkrPerLitre=400;
  const drift=await handleWorkerRequest(post({...fields,action:'save',reviewedQuote:current.reviewed}),config,undefined,opts);
  assert.equal(drift.status,409);
  assert.equal(saves,0);
  const next=await preview(drift);
  assert.match(next.result,/The estimate changed/);
  assert.notEqual(next.reviewed,current.reviewed);
  assert.equal((await handleWorkerRequest(post({...fields,action:'save',reviewedQuote:next.reviewed}),config,undefined,opts)).status,303);
  assert.equal(saves,1,'The fresh check timestamp alone does not invalidate reviewed prices');
});

test('canonical Transport tab uses the same protected versioned quote and save flow',async()=>{
  const config={...env,APEX_RATE_CARDS_ENABLED:'true'};
  const path='/staff/booking?id='+id+'&tab=transport&from=run&status=requested&q=Synthetic';
  const detail:StaffBookingDetail={
    id,status:'requested',createdAt:'2026-11-06T10:00:00Z',startDate:booking.startDate,endDate:booking.endDate,
    customerName:booking.customerName,email:null,phone:null,accommodationType:null,
    pets:[{name:booking.petNames,breed:null}],isSynthetic:true,hasFormDetails:true,
    ownerAddress:null,pickupDropoffRequested:true,cameraCageRequested:false,emergencyContactPhone:null,
    petGender:null,petAgeDescription:null,vaccinationStatus:null,distemperHistory:null,veterinarianPhone:null,
    personalityTraits:null,specialInstructions:null,medicationFeedingInstructions:null,termsAccepted:true,
    transportLocation:booking.transportLocation,
  };
  let cost=fuel.pricePkrPerLitre,saves=0;
  const opts={
    ...deps,detail:async()=>detail,list:async()=>[],loadReview:async()=>null,
    readRateCard:async()=>(
      {version:3,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
        packageDays:30 as const,packageDiscount:10000,kmPerLitre:12,markupPct:20,freshnessHours:24,
        fuelMode:'published' as const,fixedFuelPkr:null,fixedUntil:null,fixedReason:null,
        summary:'Synthetic',createdBy:'fixture',createdAt:'2026-11-01T00:00:00+05:00'}),
    transportFuel:async()=>({ok:true as const,rate:{...fuel,pricePkrPerLitre:cost}}),
    saveReview:async()=>{saves++;return {revision:1};},
  };
  const preview=await handleWorkerRequest(new Request(origin+path),config,undefined,opts);
  assert.equal(preview.status,200);
  assert.match(await preview.text(),/action="\/staff\/booking\?id=[^&]+&amp;tab=transport&amp;from=run&amp;status=requested&amp;q=Synthetic"/);
  const legacy=await handleWorkerRequest(new Request(origin+'/staff/transport?id='+id+'&utm_source=chat'),config,undefined,opts);
  assert.equal(legacy.status,302);
  assert.equal(legacy.headers.get('location'),'/staff/booking?id='+id+'&tab=transport');

  const submit=(data:Record<string,string>,requestOrigin=origin,extra='')=>new Request(origin+path+extra,{
    method:'POST',headers:{Origin:requestOrigin},body:new URLSearchParams(data),
  });
  assert.equal((await handleWorkerRequest(submit(fields,'https://outside.test'),config,undefined,opts)).status,403);
  assert.equal((await handleWorkerRequest(submit(fields,origin,'&id='+id),config,undefined,opts)).status,400);
  const quoted=await handleWorkerRequest(submit(fields),config,undefined,opts);
  assert.equal(quoted.status,200);
  const html=await quoted.text();
  assert.match(html,/id="transport"/);
  assert.match(html,/name="reviewedQuote" value="3\./);
  const accepted=html.match(/name="reviewedQuote" value="([^"]+)"/)?.[1];
  assert.ok(accepted);
  cost+=1;
  const changed=await handleWorkerRequest(submit({...fields,action:'save',reviewedQuote:accepted}),config,undefined,opts);
  assert.equal(changed.status,409);
  const next=await changed.text();
  assert.match(next,/role="alert">The estimate changed/);
  const adjusted=next.match(/name="reviewedQuote" value="([^"]+)"/)?.[1];
  assert.ok(adjusted&&adjusted!==accepted);
  assert.equal(saves,0);
  const saved=await handleWorkerRequest(submit({...fields,action:'save',reviewedQuote:adjusted}),config,undefined,opts);
  assert.equal(saved.status,303);
  assert.equal(saved.headers.get('location'),'/staff/booking?id='+id+'&tab=estimate&from=run&status=requested&q=Synthetic#estimate');
  assert.equal(saves,1);
});

test('unverified route cannot save, and unavailable fuel never gets a fallback charge',async()=>{
  let saves=0,fetches=0;
  const opts={...deps,
    transportRoute:async():Promise<RouteResult>=>({
      ok:false,reason:'PINS_NOT_VERIFIED',detail:'Confirm the drivable gate'
    }),
    transportFuel:async()=>{fetches++;return {ok:true as const,rate:fuel}},
    saveReview:async()=>{saves++;return {revision:1}}
  };
  const missing=await handleWorkerRequest(post({...fields,action:'save',customerConfirmed:''}),
    env,undefined,opts);
  assert.equal(missing.status,400);
  const denied=await handleWorkerRequest(post({...fields,action:'save'}),env,undefined,opts);
  assert.equal(denied.status,409);
  assert.equal(saves,0);
  assert.equal(fetches,0);
  const fuelDown=await handleWorkerRequest(post({...fields,action:'save'}),env,undefined,{
    ...deps,saveReview:async()=>{saves++;return {revision:1}},
    transportFuel:async()=>({ok:false as const,
      reason:'UNAVAILABLE_OR_UNVERIFIED' as const,detail:'rate unavailable'})
  });
  assert.equal(fuelDown.status,409);assert.equal(saves,0);
});

test('verified fixed reference waives only fixed checks and is rechecked on save',async()=>{
  const proof={kennel:route.estimate.kennelPin,bawli:route.estimate.kennelAccessWaypoint,
    verifiedOn:'2026-11-05',reference:'synthetic-route-audit'};
  const configured={...env,APEX_FIXED_ROUTE_VERIFICATION:JSON.stringify(proof)};
  const url=origin+'/staff/transport?id='+id;
  const html=await (await handleWorkerRequest(new Request(url),configured,undefined,{...deps,loadReview:async()=>null})).text();
  assert.match(html,/synthetic-route-audit/);
  assert.doesNotMatch(html,/name="kennelConfirmed"|name="accessConfirmed"/);
  assert.match(html,/name="customerConfirmed"/);
  const {kennelConfirmed,accessConfirmed,...bookingFields}=fields;
  const quote=await (await handleWorkerRequest(post(bookingFields),configured,undefined,deps)).text();
  assert.match(quote,/Save review-only estimate/);
  assert.doesNotMatch(quote,/name="kennelConfirmed"|name="accessConfirmed"/);
  const save=post({...bookingFields,action:'save'});
  const changed={...configured,APEX_FIXED_ROUTE_VERIFICATION:JSON.stringify({...proof,kennel:{lat:1,lon:1}})};
  assert.equal((await handleWorkerRequest(save,changed,undefined,deps)).status,409);
  const {customerConfirmed,...missingCustomer}=bookingFields;
  assert.equal((await handleWorkerRequest(post({...missingCustomer,action:'save'}),configured,undefined,deps)).status,409);
});
