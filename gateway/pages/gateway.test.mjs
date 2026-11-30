import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {test} from 'node:test';
import gateway from './site/_worker.js';
import {handleWorkerRequest} from '../../src/cloudflare-worker.ts';

const base = 'https://apexkennels.pages.dev';
function mock() {
  const forwarded = [];
  const env = {
    APEX_BACKEND: {
      async fetch(request) {
        forwarded.push(request);
        return new Response('upstream', {status: 200, headers: {
          'X-Robots-Tag': 'noindex, nofollow',
          'Content-Security-Policy': "default-src 'none'; connect-src 'self'",
        }});
      },
    },
  };
  return {env, forwarded};
}

const publicAssets = ['/api/rate-card/current', '/', '/book', '/book/', '/book/index.html', '/book/app.js',
  '/book/styles.css', '/site/v106/home.css', '/site/inter-tight.woff2', '/book/vendor/maplibre-gl-5.6.1.js'];
for (const path of publicAssets) {
  test('GET ' + path + ' forwards through binding', async () => {
    const {env, forwarded} = mock();
    const response = await gateway.fetch(new Request(base + path), env);
    assert.equal(response.status, 200);
    assert.equal(forwarded.length, 1);
    assert.equal(new URL(forwarded[0].url).pathname, path);
    assert.equal(new URL(forwarded[0].url).origin, base);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  });
}

test('root falls back to booking when the upstream homepage is unavailable on the old Worker', async () => {
  const forwarded = [];
  const response = await gateway.fetch(new Request(base + '/?campaign=boarding', {
    headers: {Cookie: 'discard-this'},
  }), {APEX_BACKEND: {async fetch(request) {
    forwarded.push(request);
    return request.url.includes('/book?')
      ? new Response('booking', {headers: {'X-Robots-Tag': 'noindex, nofollow'}})
      : new Response('not found', {status: 404});
  }}});
  assert.equal(await response.text(), 'booking');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.deepEqual(forwarded.map(request => request.url), [base + '/?campaign=boarding', base + '/book?campaign=boarding']);
  assert.ok(forwarded.every(request => request.headers.get('cookie') === null));
});

test('GET config is forwarded without changing public origin', async () => {
  const {env, forwarded} = mock();
  assert.equal((await gateway.fetch(new Request(base + '/api/book/config'), env)).status, 200);
  assert.equal(forwarded[0].url, base + '/api/book/config');
});

for (const path of ['/api/book/location', '/api/book']) {
  test('POST ' + path + ' preserves same-origin JSON body without privileged headers', async () => {
    const {env, forwarded} = mock();
    const response = await gateway.fetch(new Request(base + path, {
      method: 'POST',
      headers: {
        'Origin': base, 'Content-Type': 'application/json',
        'Authorization': 'Bearer forged', 'Cookie': 'session=forged',
        'Cf-Access-Jwt-Assertion': 'forged', 'X-Forwarded-Host': 'staff.example.test',
      },
      body: '{"link":"33.6,73.0"}',
    }), env);
    assert.equal(response.status, 200);
    assert.equal(forwarded.length, 1);
    assert.equal(forwarded[0].headers.get('Origin'), base);
    for (const h of ['authorization', 'cookie', 'cf-access-jwt-assertion', 'x-forwarded-host']) {
      assert.equal(forwarded[0].headers.get(h), null);
    }
    assert.equal(await forwarded[0].text(), '{"link":"33.6,73.0"}');
  });
}

for (const path of ['/staff', '/staff/booking', '/api/ingest', '/api/health',
  '/api/whatsapp/webhook', '/api/invoice-delivery/webhook', '/demo/staff',
  '/demo/invoice', '/bookish', '/book/%2f..%2fstaff', '/book//staff']) {
  test('restricted path fails closed: ' + path, async () => {
    const {env, forwarded} = mock();
    const response = await gateway.fetch(new Request(base + path), env);
    assert.equal(response.status, 404);
    assert.equal(forwarded.length, 0);
  });
}

for (const [path, method] of [['/', 'POST'], ['/book/app.js', 'POST'],
  ['/api/rate-card/current', 'POST'], ['/api/book/config', 'POST'], ['/api/book/location', 'GET'], ['/api/book', 'GET']]) {
  test('wrong method rejected: ' + method + ' ' + path, async () => {
    const {env, forwarded} = mock();
    const response = await gateway.fetch(new Request(base + path, {method}), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Allow'), method === 'GET' ? 'POST' : 'GET');
    assert.equal(forwarded.length, 0);
  });
}

test('staff Pages gateway is disabled by default even with an asserted identity', async () => {
  const {env, forwarded} = mock();
  const response = await gateway.fetch(new Request(base + '/staff', {
    headers: {'Cf-Access-Jwt-Assertion': 'aaa.bbb.ccc'},
  }), env);
  assert.equal(response.status, 404);
  assert.equal(forwarded.length, 0);
});

test('enabled staff Pages gateway denies missing or malformed Access assertion', async () => {
  const {env, forwarded} = mock();
  env.APEX_STAFF_PAGES_ENABLED = 'true';
  for (const token of [null, 'forged', 'a.b', 'a..c', 'a.b.c, d.e.f']) {
    const headers = token ? {'Cf-Access-Jwt-Assertion': token} : {};
    const response = await gateway.fetch(new Request(base + '/staff', {headers}), env);
    assert.equal(response.status, 403);
  }
  assert.equal(forwarded.length, 0);
});

test('preview and immutable deployment URLs cannot use the canonical staff gateway', async () => {
  const {env, forwarded} = mock();
  env.APEX_STAFF_PAGES_ENABLED = 'true';
  for (const origin of ['https://preview.apexkennels.pages.dev', 'https://0123abcd.apexkennels.pages.dev']) {
    const request = new Request(origin + '/staff', {headers:{'Cf-Access-Jwt-Assertion':'aaa.bbb.ccc'}});
    assert.equal((await gateway.fetch(request, env)).status, 404);
  }
  assert.equal(forwarded.length, 0);
});

test('enabled staff gateway forwards only the signed Access assertion to the validating Worker', async () => {
  const {env, forwarded} = mock();
  env.APEX_STAFF_PAGES_ENABLED = 'true';
  const response = await gateway.fetch(new Request(base + '/staff/booking?id=synthetic', {
    headers: {
      'Cf-Access-Jwt-Assertion': 'aaa.bbb.ccc',
      'Authorization': 'Bearer forged',
      'Cookie': 'CF_Authorization=never-forward',
      'X-Forwarded-Host': 'other.example',
    },
  }), env);
  assert.equal(response.status, 200); // Mock backend; not an auth test.
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, base + '/staff/booking?id=synthetic');
  assert.equal(forwarded[0].headers.get('Cf-Access-Jwt-Assertion'), 'aaa.bbb.ccc');
  for (const h of ['authorization', 'cookie', 'x-forwarded-host'])
    assert.equal(forwarded[0].headers.get(h), null);
});

test('Pages forwarding still enforces the Worker signed identity and exact allowlist', async t => {
  const issuer = 'https://apex-pages-gateway-test.cloudflareaccess.com';
  const audience = 'synthetic-apex-staff-audience';
  const {privateKey,publicKey} = generateKeyPairSync('rsa',{modulusLength:2048});
  const key = {...publicKey.export({format:'jwk'}),kid:'pages-fixture',alg:'RS256',use:'sig'};
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const issued = Math.floor(Date.now()/1000);
  function jwt(claims = {}) {
    const body = encode({alg:'RS256',kid:key.kid})+'.'+encode({
      iss:issuer,aud:audience,email:' STAFF@example.test ',iat:issued-10,exp:issued+60,...claims,
    });
    return body+'.'+sign('sha256',Buffer.from(body),privateKey).toString('base64url');
  }
  t.mock.method(globalThis,'fetch',async url => {
    assert.equal(String(url),issuer+'/cdn-cgi/access/certs');
    return Response.json({keys:[key]});
  });

  let queueReads = 0;
  const backend = {fetch: request => handleWorkerRequest(request,{
    DATABASE_URL:'postgresql://unused.invalid/fixture',
    STAFF_ACCESS_AUD:audience,STAFF_ACCESS_ISSUER:issuer,
    STAFF_ALLOWED_EMAILS:'staff@example.test',
    APEX_STAFF_OPERATIONAL_OWNER_EMAILS:'outside@example.test',
  },undefined,{list:async () => {queueReads++; return [];}})};
  const env = {APEX_STAFF_PAGES_ENABLED:'true',APEX_BACKEND:backend};
  const request = token => new Request(base+'/staff/api/bookings',{
    headers:token?{'Cf-Access-Jwt-Assertion':token}:{},
  });
  const signed = jwt();
  const signatureStart = signed.lastIndexOf('.')+1;
  const tampered = signed.slice(0,signatureStart)+(signed[signatureStart]==='A'?'B':'A')+signed.slice(signatureStart+1);
  for (const token of [undefined,tampered,jwt({aud:'different-app'}),jwt({exp:issued-1}),jwt({email:'outside@example.test'})]) {
    const response = await gateway.fetch(request(token),env);
    assert.equal(response.status,403);
    assert.equal(queueReads,0);
  }
  const response = await gateway.fetch(request(signed),env);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{items:[],limit:50,readOnly:true});
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(queueReads,1);
});

test('enabled staff POST uses same-origin Pages URL and preserves the form body only for staff', async () => {
  const {env, forwarded} = mock();
  env.APEX_STAFF_PAGES_ENABLED = 'true';
  const response = await gateway.fetch(new Request(base + '/staff/location', {
    method:'POST',
    headers: {
      Origin:base,
      'Content-Type':'application/x-www-form-urlencoded',
      'Cf-Access-Jwt-Assertion':'aaa.bbb.ccc',
    },
    body:'gate=synthetic',
  }), env);
  assert.equal(response.status, 200);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].headers.get('Origin'), base);
  assert.equal(await forwarded[0].text(), 'gate=synthetic');
  assert.equal(forwarded[0].headers.get('Cf-Access-Jwt-Assertion'), 'aaa.bbb.ccc');
});

test('enabled staff path rejects unsupported methods and lookalikes', async () => {
  const {env, forwarded} = mock();
  env.APEX_STAFF_PAGES_ENABLED = 'true';
  const assertion = {'Cf-Access-Jwt-Assertion':'aaa.bbb.ccc'};
  const wrongMethod = await gateway.fetch(new Request(base + '/staff', {
    method:'PUT', headers:assertion
  }), env);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('Allow'), 'GET, POST');
  const lookalike = await gateway.fetch(new Request(base + '/staffing', {
    headers:assertion
  }), env);
  assert.equal(lookalike.status, 404);
  assert.equal(forwarded.length, 0);
});

test('missing service binding fails closed', async () => {
  const response = await gateway.fetch(new Request(base + '/'), {});
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
