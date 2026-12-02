import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkerRequest} from './cloudflare-worker.ts';

const asset={ASSETS:{fetch:async()=>new Response('<html></html>',{headers:{'Content-Type':'text/html'}})}};
const KEY='AIzaSyntheticBrowserKey-0123456789abcd';

test('address search stays off without both the switch and a browser key',async()=>{
  for(const env of [{GOOGLE_MAPS_BROWSER_KEY:KEY},{APEX_PLACES_SEARCH_ENABLED:'true'},{APEX_PLACES_SEARCH_ENABLED:'false',GOOGLE_MAPS_BROWSER_KEY:KEY},
    {APEX_PLACES_SEARCH_ENABLED:'true',GOOGLE_MAPS_BROWSER_KEY:'bad key with spaces'}]){
    const config=await handleWorkerRequest(new Request('https://apex.invalid/api/book/config'),env);
    assert.deepEqual(await config.json(),{enabled:false});
    const page=await handleWorkerRequest(new Request('https://apex.invalid/book'),{...asset,...env});
    const policy=page.headers.get('Content-Security-Policy')!;
    assert.doesNotMatch(policy,/googleapis|unsafe-eval/);
  }
});

test('address search exposes only the browser key and leaves the booking gate closed',async()=>{
  const env={APEX_PLACES_SEARCH_ENABLED:'true',GOOGLE_MAPS_BROWSER_KEY:KEY,TURNSTILE_SITE_KEY:'visible-but-not-enabled'};
  const config=await handleWorkerRequest(new Request('https://apex.invalid/api/book/config'),env);
  const body=await config.json();
  assert.deepEqual(body,{enabled:false,places:{key:KEY}});
  assert.equal(Object.hasOwn(body,'siteKey'),false);
  const blocked=await handleWorkerRequest(new Request('https://apex.invalid/api/book',{method:'POST',
    headers:{Origin:'https://apex.invalid','Content-Type':'application/json'},body:'{}'}),env);
  assert.equal(blocked.status,503);
});

test('booking CSP adds Google’s Maps allowlist only while search is on',async()=>{
  const page=await handleWorkerRequest(new Request('https://apex.invalid/book'),{...asset,APEX_PLACES_SEARCH_ENABLED:'true',GOOGLE_MAPS_BROWSER_KEY:KEY});
  const policy=page.headers.get('Content-Security-Policy')!;
  assert.match(policy,/script-src 'self' https:\/\/challenges\.cloudflare\.com 'unsafe-eval' https:\/\/\*\.googleapis\.com https:\/\/\*\.gstatic\.com/);
  assert.match(policy,/connect-src 'self' https:\/\/tiles\.openfreemap\.org https:\/\/\*\.googleapis\.com/);
  assert.match(policy,/font-src 'self' https:\/\/fonts\.gstatic\.com;/);
  assert.match(policy,/frame-ancestors 'none'/);
  assert.match(policy,/form-action 'self'/);
  assert.doesNotMatch(policy,/script-src[^;]*'unsafe-inline'/);
});
