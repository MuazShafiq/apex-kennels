import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGooglePlacePin,resolveSharedGoogleMapsPin} from './shared-map-pin.ts';

const exactKennel='https://www.google.com/maps/place/33%C2%B017%2757.2%22N+73%C2%B015%2712.4%22E/@33.2992325,73.2508812,17z/data=!3m1!4b1!4m4!3m3!8m2!3d33.2992325!4d73.2534561?hl=en';
const kennel={lat:33.2992325,lon:73.2534561};
const short='https://maps.app.goo.gl/x7KMJZuXFG74HqQg8';

test('extracts actual Google place pin, not the incorrect URL viewport centre',async()=>{
  assert.deepEqual(parseGooglePlacePin(exactKennel),kennel);
  const result=await resolveSharedGoogleMapsPin(exactKennel,{
    fetcher:async()=>{throw new Error('Already exact, no HTTP allowed')}
  });
  assert.equal(result.ok,true);
  if(result.ok){
    assert.deepEqual(result.pin,kennel);
    assert.equal(result.roadEntranceConfirmed,false);
    assert.equal(result.customerConfirmationRequired,true);
    assert.equal(result.verifiedBy,'google_maps_place');
  }
});

test('extracts explicit pin coordinates from alternate Google Maps place URL formats',()=>{
  for(const uri of [
    'https://www.google.com/maps/place/33.2992325,73.2534561',
    'https://www.google.com/maps/place/33.2992325%2C73.2534561/',
    'https://www.google.com/maps/place/Apex+Test/?data=!4m3!1m2!3d33.2992325!4d73.2534561'
  ]) assert.deepEqual(parseGooglePlacePin(uri),kennel,uri);
  // A centred viewport and place identity without exact markers are not
  // sufficient to pick up a dog at a specific vehicle-access gate.
  for(const uri of [
    'https://www.google.com/maps/place/Some+Kennel/@33.2992325,73.2534561,15z',
    'https://www.google.com/maps/place//data=!4m2!3m1!1s0x123:0x456',
    'https://www.google.com/maps/dir/?data=!3d33.2992325!4d73.2534561'
  ]) assert.equal(parseGooglePlacePin(uri),null,uri);
});

test('plain coordinates and ?q lat,lon work without any HTTP requests',async()=>{
  for(const value of [
    '33.2992325,73.2534561',
    'https://maps.google.com/?q=33.2992325%2C73.2534561',
    'https://www.google.com/maps?query=33.2992325%2C73.2534561'
  ]){
    const resolved=await resolveSharedGoogleMapsPin(value,{
      fetcher:async()=>{throw new Error('Unexpected HTTP fetch')}
    });
    assert.equal(resolved.ok,true);
    if(resolved.ok)assert.deepEqual(resolved.pin,kennel);
  }
});

test('rejects map viewport location, vague text address and directions as billable pins',async()=>{
  for(const value of [
    'Street 15, Islamabad, Pakistan',
    'https://www.google.com/maps/@33.2992325,73.2508812,17z',
    'https://www.google.com/maps/dir/33.2992325,73.2534561/33.41,73.13/data=!3d33.41!4d73.13',
    'https://www.google.com/maps/place/Bawli+Restaurant',
  ]){
    const resolved=await resolveSharedGoogleMapsPin(value,{
      fetcher:async()=>{throw new Error('Should reject without HTTP')}
    });
    assert.equal(resolved.ok,false,value);
  }
});

test('follows only allowlisted HTTPS short-link redirects, never scrapes map HTML',async()=>{
  const calls:string[]=[];
  const result=await resolveSharedGoogleMapsPin(short,{fetcher:async(input,init)=>{
    calls.push(String(input));
    assert.equal(init?.redirect,'manual');
    return new Response(null,{
      status:302,headers:{location:exactKennel}
    });
  }});
  assert.equal(result.ok,true);
  if(result.ok){
    assert.deepEqual(result.pin,kennel);
    assert.equal(result.roadEntranceConfirmed,false);
  }
  assert.deepEqual(calls,[short]);
});

test('safe two-hop Maps short redirect still stops at exact marker',async()=>{
  const urls:string[]=[];
  const result=await resolveSharedGoogleMapsPin(short,{
    fetcher:async(input)=>{
      const url=String(input);urls.push(url);
      return new Response(null,{status:302,headers:{
        location:urls.length===1?'https://maps.app.goo.gl/next123':exactKennel
      }});
    }
  });
  assert.equal(result.ok,true);
  assert.equal(urls.length,2);
});

test('Android-format share links distinguish coordinate pins from opaque named places',async()=>{
  const androidLink=short+'?g_st=ac';
  const dropped='https://www.google.com/maps/place/33%C2%B041%2750.6%22N+73%C2%B001%2754.0%22E/@33.697381,73.0290981,17z/data=!3m1!4b1!4m4!3m3!8m2!3d33.697381!4d73.031673!18m1!1e1?entry=tts&g_st=ac';
  const named='https://www.google.com/maps/place/Public+Landmark/data=!4m2!3m1!1s0x123:0x456!18m1!1e1?entry=gps&g_st=ac';
  let calls=0;
  const resolve=(location:string)=>resolveSharedGoogleMapsPin(androidLink,{fetcher:async request=>{
    calls++;
    assert.equal(String(request),androidLink);
    return new Response(null,{status:302,headers:{location}});
  }});
  const exact=await resolve(dropped);
  assert.ok(exact.ok);
  assert.deepEqual(exact.pin,{lat:33.697381,lon:73.031673});
  assert.equal(exact.customerConfirmationRequired,true);
  assert.deepEqual(await resolve(named),{ok:false,reason:'NOT_EXACT_PIN'});
  assert.equal(calls,2,'A final Maps place ID must not trigger a follow-up page fetch');
});

test('native Android dropped-pin titles can round the precise selected marker',async()=>{
  const android='https://maps.app.goo.gl/ExbRYDt75Y7w1Bqd8';
  const data='/data=!4m6!3m5!1s0!7e2!8m2!3d33.7311917!4d73.0364941!18m1!1e1?entry=gps';
  const redirect=(path:string):typeof fetch=>async()=>new Response(null,{
    status:302,headers:{location:'https://www.google.com/maps/place/'+path+data}
  });
  const result=await resolveSharedGoogleMapsPin(android,{allowMapStart:true,fetcher:redirect('33.731192,73.036494')});
  assert.deepEqual(result,{ok:true,pin:{lat:33.7311917,lon:73.0364941},verifiedBy:'google_maps_place',
    customerConfirmationRequired:true,roadEntranceConfirmed:false});
  for(const title of ['33.731193,73.036494','33.731192,73.036495','33.731,73.036']){
    assert.deepEqual(await resolveSharedGoogleMapsPin(android,{allowMapStart:true,fetcher:redirect(title)}),{
      ok:false,reason:'NOT_EXACT_PIN'
    });
  }
});

test('booking can centre a map from an Android place ID while staff still require a pin',async()=>{
  const android='https://maps.app.goo.gl/mqtzzfiXLo3M4BBt5?g_st=ac';
  const feature='0x38dfbefce01e6917:0x3e66e0de3e2598c0';
  const cid='4496528523106031808';
  const named='https://www.google.com/maps/place/Shah+Faisal+Mosque/data=!4m2!3m1!1s'+feature+'!18m1!1e1';
  const centre=[33.730288,73.0369511];
  const embed='https://www.google.com/maps?output=embed&cid='+cid;
  const forwarded='https://www.google.com/maps/embed?origin=public&pb=fixture';
  const calls:string[]=[];
  const fetcher:typeof fetch=async(request)=>{
    const url=String(request);calls.push(url);
    if(url===android)return new Response(null,{status:302,headers:{location:named}});
    if(url===embed)return new Response(null,{status:301,headers:{location:forwarded}});
    assert.equal(url,forwarded);
    return new Response('ignored viewport 31.4823558,74.4849408\ninitEmbed('+JSON.stringify([[[feature,'Public landmark',centre,cid]]])+');',{
      headers:{'Content-Type':'text/html; charset=UTF-8'}
    });
  };
  assert.deepEqual(await resolveSharedGoogleMapsPin('Shah Faisal Mosque\n'+android,{fetcher,allowMapStart:true}),{
    ok:true,start:{lat:centre[0],lon:centre[1]}
  });
  assert.equal(calls.length,3);
  calls.length=0;
  assert.deepEqual(await resolveSharedGoogleMapsPin(android,{fetcher}),{ok:false,reason:'NOT_EXACT_PIN'});
  assert.deepEqual(calls,[android]);
  assert.deepEqual(await resolveSharedGoogleMapsPin(named+'!3d33.73!4d73.036',{allowMapStart:true}),{
    ok:true,start:{lat:33.73,lon:73.036}
  });
  assert.deepEqual(await resolveSharedGoogleMapsPin(named,{allowMapStart:true,fetcher:async()=>new Response(
    'initEmbed([["0x1:0x2","Different place",[33.73,73.036],"2"]]);',{headers:{'Content-Type':'text/html'}}
  )}),{ok:false,reason:'NOT_EXACT_PIN'});
});

test('SSRF and unsafe redirects fail closed; never request attacker/private hosts',async()=>{
  let calls=0;
  const blocked=[
    'http://maps.app.goo.gl/example',
    'https://maps.app.goo.gl.evil.test/abc',
    'http://127.0.0.1:8000/private',
    'https://example.test/?q=33.2992325,73.2534561',
    'https://user:pass@maps.app.goo.gl/abc',
    'https://maps.app.goo.gl:8443/x7KMJZuXFG74HqQg8',
  ];
  for(const value of blocked){
    const r=await resolveSharedGoogleMapsPin(value,{
      fetcher:async()=>{calls++;return new Response('{}')}
    });
    assert.equal(r.ok,false,value);
  }
  assert.equal(calls,0);
  for(const target of [
    'https://evil.example/private',
    'http://www.google.com/maps?q=33.3,73.2',
    'http://127.0.0.1:8787/secrets',
    'file:///etc/passwd',
    'https://maps.google.com.evil.test/?q=33.3,73.2'
  ]){
    const r=await resolveSharedGoogleMapsPin(short,{fetcher:async()=>new Response(null,{
      status:302,headers:{location:target}
    })});
    assert.equal(r.ok,false,target);
  }
});

test('dead, cyclic, nonsensical share links fail without inventing coordinates',async()=>{
  const missing=await resolveSharedGoogleMapsPin(short,{
    fetcher:async()=>new Response('No route',{status:404})
  });
  assert.deepEqual(missing,{ok:false,reason:'REDIRECT_UNAVAILABLE'});
  let calls=0;
  const cyclic=await resolveSharedGoogleMapsPin(short,{maxRedirects:2,fetcher:async()=>{
    calls++;
    return new Response(null,{status:302,headers:{location:short}});
  }});
  assert.equal(cyclic.ok,false);
  assert.equal(calls,2);
  const invalid=await resolveSharedGoogleMapsPin(short,{
    fetcher:async()=>{throw new Error('Network unavailable')}
  });
  assert.equal(invalid.ok,false);
});

test('bounds input length and excludes control characters',async()=>{
  for(const value of ['a'.repeat(2500),short+'\n',short+'\0']){
    const r=await resolveSharedGoogleMapsPin(value);
    assert.equal(r.ok,false);
  }
});


test('conflicting explicit pins and URL authority bypasses are rejected without network',async()=>{
  const values=[
    'https://www.google.com/maps/place/Test/data=!3d33.7!4d73.08!3d33.71!4d73.09',
    'https://www.google.com/maps/place/Test/data=!3d33.7!4d73.08?data=!3d33.71!4d73.09',
    'https://www.google.com/maps/place/33.7,73.08?query=33.71,73.09',
    'https://www.google.com/maps/place/33.7,73.08?query=0,0',
    'https://www.google.com/maps?query=33.7,73.08&q=33.71,73.09',
    'https://www.google.com/maps?query=33.7,73.08&query=33.71,73.09',
    'https://www.google.com/maps/dir/?query=33.7,73.08',
    'https://www.google.com/maps/dir?query=33.7,73.08',
    'https://user:pass@www.google.com/maps?query=33.7,73.08',
    'https://www.google.com:8443/maps?query=33.7,73.08'
  ];
  let calls=0;
  for(const value of values){
    assert.equal((await resolveSharedGoogleMapsPin(value,{fetcher:async()=>{calls++;throw new Error('No fetch');}})).ok,false,value);
    assert.equal(parseGooglePlacePin(value),null,value);
  }
  assert.equal(calls,0);
  const redirect=await resolveSharedGoogleMapsPin(short,{fetcher:async()=>new Response(null,{status:302,headers:{Location:values[0]}})});
  assert.equal(redirect.ok,false);
  const same=await resolveSharedGoogleMapsPin('https://www.google.com/maps/place/33.7,73.08?query=33.7,73.08');
  assert.equal(same.ok,true);
});
