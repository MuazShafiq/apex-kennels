import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleWorkerRequest} from './cloudflare-worker.ts';

const base='https://example.workers.dev';
const endpoint=base+'/api/book/location';
const exact='https://www.google.com/maps?q=33.6%2C73.1';
const post=(value:unknown,origin=base)=>new Request(endpoint,{
  method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
  body:JSON.stringify(value)
});
const validPin={ok:true as const,pin:{lat:33.6,lon:73.1},
  verifiedBy:'explicit_coordinates' as const,
  customerConfirmationRequired:true as const,roadEntranceConfirmed:false as const};

test('shared Maps link resolves coordinates, not an address guess, without any API key',async()=>{
  const response=await handleWorkerRequest(post({link:exact}),{},undefined,{
    resolvePin:async(raw)=>{
      assert.equal(raw,exact);return validPin;
    }
  });
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{
    latitude:33.6,longitude:73.1,
    mapsUrl:'https://www.google.com/maps/search/?api=1&query=33.6%2C73.1'
  });
  assert.equal(response.headers.get('cache-control'),'no-store');
});

test('outside service area and invalid links do not produce a customer location',async()=>{
  const outside=await handleWorkerRequest(post({link:exact}),{},undefined,{
    resolvePin:async()=>({...validPin,pin:{lat:31.5,lon:74.4}})
  });
  assert.equal(outside.status,422);
  assert.equal((await outside.json() as {code:string}).code,'OUT_OF_SERVICE_AREA');
  const notExact=await handleWorkerRequest(post({link:exact}),{},undefined,{
    resolvePin:async()=>({ok:false,reason:'NOT_EXACT_PIN'})
  });
  assert.equal(notExact.status,422);
  const unclear=await notExact.json() as {code:string;error:string};
  assert.equal(unclear.code,'NOT_EXACT_PIN');
  assert.match(unclear.error,/latitude and longitude/);
  assert.match(unclear.error,/not expose an exact pin/);
  const missing=await handleWorkerRequest(post({link:exact}),{},undefined,{
    resolvePin:async()=>({ok:false,reason:'REDIRECT_UNAVAILABLE'})
  });
  assert.equal(missing.status,422);
  assert.match((await missing.json() as {error:string}).error,/latitude, longitude/);
  const unsupported=await handleWorkerRequest(post({link:exact}),{},undefined,{
    resolvePin:async()=>({ok:false,reason:'UNSUPPORTED_LINK'})
  });
  assert.equal(unsupported.status,422);
  assert.equal((await unsupported.json() as {code:string}).code,'UNSUPPORTED_LINK');
});

test('explicit coordinates remain a supported zero-key fallback for Maps short links without pins',async()=>{
  const response=await handleWorkerRequest(post({link:'33.700000, 73.080000'}),{});
  assert.equal(response.status,200);
  const location=await response.json() as {latitude:number;longitude:number;mapsUrl:string};
  assert.deepEqual(location,{latitude:33.7,longitude:73.08,
    mapsUrl:'https://www.google.com/maps/search/?api=1&query=33.7%2C73.08'});
});

test('customer links need explicit dropped-pin evidence beyond opaque map data markers',async()=>{
  for(const link of [
    'https://www.google.com/maps/search/?query=Public+Landmark&data=!3d33.6!4d73.1',
    'https://www.google.com/maps/@33.6,73.1,17z/data=!3d33.6!4d73.1',
  ]){
    const response=await handleWorkerRequest(post({link}),{});
    assert.equal(response.status,422);
    assert.equal((await response.json() as {code:string}).code,'NOT_EXACT_PIN');
  }
  assert.equal((await handleWorkerRequest(post({link:exact}),{})).status,200);
});

test('link endpoint refuses cross-origin and unrelated fields without resolving anything',async()=>{
  let calls=0;
  const opt={resolvePin:async()=>{calls++;return validPin;}};
  for(const req of [
    post({link:exact},'https://attacker.invalid'),
    post({link:exact,extra:'spoof'}),
    post({link:42}),
    post({link:'x'.repeat(2200)}),
    new Request(endpoint,{method:'GET'})
  ]){
    const response=await handleWorkerRequest(req,{},undefined,opt);
    assert.ok(response.status>=400);
  }
  assert.equal(calls,0);
});

test('book page lazily loads one pinned local map and keeps private credentials off the client',()=>{
  const html=readFileSync('public/book/index.html','utf8').replace(/\s+/g,' ');
  const js=readFileSync('public/book/app.js','utf8');
  assert.match(html,/Paste Maps link/);
  assert.match(html,/id="maps-link"/);
  assert.match(html,/Use my location/);
  assert.doesNotMatch(html,/<script[^>]+(?:unpkg|maplibre|openfreemap|TomTom)/);
  assert.match(js,/maplibre-gl-5\.6\.1\.js/);
  assert.match(js,/https:\/\/tiles\.openfreemap\.org\/styles\/liberty/);
  assert.match(html,/OpenFreeMap/);
  assert.equal((html.match(/id="map-canvas"/g)||[]).length,1);
  assert.doesNotMatch(html,/Geoapify|data-place-search/);
  assert.doesNotMatch(js,/BasicPlaceAutocompleteElement|maps\.googleapis\.com/);
  assert.doesNotMatch(js,/api\/book\/search/);
  assert.doesNotMatch(js,/GEOAPIFY_API_KEY|TOMTOM_API_KEY|google\.maps\.api|api\/book\/places/);
});

test('customer-facing booking retains service details, exact six terms and no redundant UI',()=>{
  const html=readFileSync('public/book/index.html','utf8').replace(/\s+/g,' ');
  const js=readFileSync('public/book/app.js','utf8');
  for(const benefit of ['Meals, play and weekly vet checks.','Plus 24/7 CCTV.']){
    assert.ok(html.includes(benefit),benefit);
  }
  assert.match(html,/data-booking-rate="no"/);
  assert.match(html,/data-booking-rate="yes"/);
  assert.match(html,/Current rates are unavailable\. You can still request a stay/);
  assert.doesNotMatch(html,/Rs [\d,]+ a day/);
  const terms=html.match(/<div class="terms"[\s\S]*?<\/div>/)?.[0]??'';
  assert.equal((terms.match(/<li>/g)||[]).length,6);
  assert.match(terms,/I hold Apex Kennels and staff completely harmless/);
  for(const id of ['transport-pickup','transport-dropoff','transport-none','same-dropoff']){
    assert.match(html,new RegExp('id="'+id+'"'));
  }
  assert.match(html,/Which trips do you need\?/);
  assert.match(html,/Drop off at the same place/);
  assert.doesNotMatch(html,/name="transportChoice" value="both"/);
  assert.match(js,/noTransport\.checked/);
  assert.doesNotMatch(html,/Camera cage requested\?|id="map"/);
  assert.match(html,/id="confirm-gate"/);
  assert.match(html,/id="choose-map"/);
  assert.match(html,/id="dropoff-choose-map"/);
  assert.doesNotMatch(js,/api\/book\/places/);
  assert.match(js,/customerConfirmed:true/);
});
test('retired search endpoints no longer expose providers or consume API credits',async()=>{
  for(const path of ['/api/book/places?q=Raya','/api/book/place?type=pois&id=abc']){
    const response=await handleWorkerRequest(new Request(base+path),{});
    assert.equal(response.status,404);
  }
});
