import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkBookingCutover} from './check-booking-cutover.mjs';

const base='https://apex.example';
const worker='https://apex-kennels-api.muaz-shafiq18.workers.dev';
const pages='https://apexkennels.pages.dev';
function fixture(overrides={}){
  const calls=[];
  return {calls,fetcher:async(url,options)=>{
    calls.push({url,options});
    assert.equal(options.redirect,'manual');
    const path=url.pathname;
    const onPages=url.origin===pages;
    if(path==='/api/health')return Response.json({status:'ok',service:'apex-intake'});
    if(path==='/api/book/config')
      return Response.json((onPages?overrides.pagesConfig:overrides.config)??{enabled:true,siteKey:'public-test-key'});
    if(path==='/api/book'){
      assert.equal(options.body,'{}');
      assert.equal(options.method,'POST');
      const sameOrigin=options.headers.Origin===url.origin;
      const status=onPages?(sameOrigin?overrides.pagesSameOriginStatus:overrides.pagesForeignStatus):overrides.postStatus;
      return new Response(null,{status:status??(sameOrigin?400:403)});
    }
    if(path==='/api/owner-email-feed'){
      assert.equal(options.method,undefined);
      assert.equal(options.headers,undefined);
      return new Response(null,{status:onPages?overrides.pagesEmailFeedStatus??404:overrides.emailFeedStatus??401});
    }
    if(onPages&&path.startsWith('/staff'))return new Response(null,{status:overrides.pagesStaffStatus??302,
      headers:{location:overrides.pagesLocation??'https://old-breeze-2e2d.cloudflareaccess.com/cdn-cgi/access/login/apexkennels.pages.dev?fixture'}});
    if(onPages)return new Response(null,{status:overrides.pagesPrivateStatus??404});
    if(path==='/api/ingest'){
      assert.equal(options.method,'POST');
      assert.equal(options.body,'{}');
      return new Response(null,{status:overrides.legacyStatus??404});
    }
    assert(path.startsWith('/staff'));
    return new Response(null,{status:overrides.staffStatus??302,headers:{location:overrides.location??'https://team.cloudflareaccess.com/cdn-cgi/access/login'}});
  }};
}
test('live monitor sends only empty invalid envelopes and no credentials',async()=>{
  const f=fixture();await checkBookingCutover(base,f.fetcher);
  assert.equal(f.calls.length,10);
  assert(f.calls.every(x=>!x.options.headers?.Authorization));
  assert(f.calls.filter(x=>x.options.method==='POST').every(x=>x.options.body==='{}'));
});
test('closed/malformed config stops before POST',async()=>{
  for(const config of [{enabled:false},{enabled:true},{enabled:true,siteKey:''}]){
    const f=fixture({config});await assert.rejects(checkBookingCutover(base,f.fetcher));
    assert.equal(f.calls.length,2);
  }
});
test('unexpected writes, data exposure or unsafe auth redirects fail',async()=>{
  for(const overrides of [{postStatus:201},{postStatus:503},{staffStatus:200},{location:'https://evil.example/'},{location:'http://team.cloudflareaccess.com/'}]){
    const f=fixture(overrides);await assert.rejects(checkBookingCutover(base,f.fetcher));
  }
});
test('live booking monitoring rejects an active or misconfigured legacy write route',async()=>{
  for(const status of [401,503,201]){
    const f=fixture({legacyStatus:status});
    await assert.rejects(checkBookingCutover(base,f.fetcher),/Retired legacy intake did not return 404/);
  }
});
test('live monitoring requires the Worker email feed to be configured and protected',async()=>{
  for(const status of [200,404,503]){
    const f=fixture({emailFeedStatus:status});
    await assert.rejects(checkBookingCutover(base,f.fetcher),/Worker booking email feed did not return 401/);
  }
});
test('non-origin or insecure targets fail before any request',async()=>{
  for(const origin of ['http://apex.example','https://user:password@apex.example','https://apex.example/path','https://apex.example/?query']){
    const f=fixture();await assert.rejects(checkBookingCutover(origin,f.fetcher));assert.equal(f.calls.length,0);
  }
});
test('canonical production monitor also checks the Pages gateway without writing bookings',async()=>{
  const f=fixture();await checkBookingCutover(worker,f.fetcher);
  const pagesCalls=f.calls.filter(x=>x.url.origin===pages);
  assert.deepEqual(pagesCalls.map(x=>x.url.pathname),[
    '/api/book/config','/api/book','/api/book','/staff','/staff/api/bookings','/staff/booking/action','/api/ingest','/api/owner-email-feed'
  ]);
  assert.deepEqual(pagesCalls.filter(x=>x.options.method==='POST').map(x=>x.options.headers.Origin),[
    pages,'https://invalid.example'
  ]);
  assert(f.calls.every(x=>!x.options.headers?.Authorization && !x.options.headers?.Cookie));
});
test('closed Pages, wrong rejection or exposed Pages routes fail with a healthy Worker',async()=>{
  for(const [overrides,message] of [
    [{pagesConfig:{enabled:false}},/not configured live on .*pages.dev/],
    [{pagesSameOriginStatus:503},/invalid-envelope\/origin rejection failed on .*pages.dev/],
    [{pagesForeignStatus:400},/invalid-envelope\/origin rejection failed on .*pages.dev/],
    [{pagesStaffStatus:200},/Pages staff Access redirect missing/],
    [{pagesStaffStatus:404},/Pages staff Access redirect missing/],
    [{pagesLocation:'https://other.cloudflareaccess.com/cdn-cgi/access/login/apexkennels.pages.dev?fixture'},/Pages staff Access redirect missing/],
    [{pagesPrivateStatus:200},/Pages intake API exposed/],
    [{pagesEmailFeedStatus:401},/Pages booking email feed exposed/]
  ]){
    const f=fixture(overrides);
    await assert.rejects(checkBookingCutover(worker,f.fetcher),message);
  }
});
