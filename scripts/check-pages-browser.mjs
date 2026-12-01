/** Closed production Pages rehearsal. Only the read-only pin endpoint accepts POST here. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,devices,webkit} from 'playwright';
import {confirmExactPin,fillBookingCareAndContact,fillBookingThroughDog} from './gate-picker-browser-fixture.mjs';

const pages = 'https://apexkennels.pages.dev';
const worker = 'https://apex-kennels-api.muaz-shafiq18.workers.dev';
const paths = ['/', '/book', '/book/app.js', '/book/styles.css', '/book/vendor/maplibre-gl-5.6.1.js'];
const origins = [pages, worker];
if (process.env.APEX_PAGES_DEPLOYMENT_ORIGIN) {
  const deployment = new URL(process.env.APEX_PAGES_DEPLOYMENT_ORIGIN);
  assert.match(deployment.origin, /^https:\/\/[a-f0-9]{8}\.apexkennels\.pages\.dev$/);
  origins.push(deployment.origin);
}
for (const path of paths) {
  const hashes = await Promise.all(origins.map(async origin => {
    const response = await fetch(origin + path, {redirect:'manual',signal:AbortSignal.timeout(15000)});
    assert.equal(response.status, 200, origin + path);
    return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  }));
  assert.equal(new Set(hashes).size, 1, 'Public content differs at ' + path);
}
console.log('PASS homepage, booking HTML, app, CSS and map library byte parity');

for (const [engine, device] of [[webkit, 'iPhone 13'], [chromium, 'Pixel 7']]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage(devices[device]);
    const errors = [];
    const blocked = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (['GET','HEAD'].includes(request.method()) ||
          (request.method() === 'POST' && url.origin === pages && url.pathname === '/api/book/location')) {
        return route.continue();
      }
      blocked.push(url.pathname);
      return route.abort();
    });

    const home = await page.goto(pages, {waitUntil:'domcontentloaded'});
    assert.equal(home.status(), 200);
    assert.match(await page.title(), /Apex Kennels/);
    const configResponse = page.waitForResponse(pages + '/api/book/config');
    await page.locator('a[href="/book"]:visible').first().click();
    await page.waitForURL(pages + '/book');
    assert.deepEqual(await (await configResponse).json(), {enabled:false});

    await fillBookingThroughDog(page);
    await page.locator('#transport-pickup').check();
    await page.locator('#transport-dropoff').check();
    await confirmExactPin(page, '33.700000, 73.080000');
    await page.locator('#same-dropoff').uncheck();
    await confirmExactPin(page, '33.580000, 73.020000', 'dropoff-');
    await fillBookingCareAndContact(page);
    assert.equal(await page.locator('#submit').isDisabled(), true);
    assert.equal(await page.locator('[data-booking-availability]').textContent(), 'Online requests are currently unavailable.');
    assert.equal(await page.locator('[name="whatsappServiceOptIn"]').isChecked(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    const exact = await page.evaluate(async () => {
      const result = await fetch('/api/book/location', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({link:'33.7, 73.08'}),
      });
      return {status:result.status,body:await result.json()};
    });
    assert.equal(exact.status, 200);
    assert.equal(exact.body.latitude, 33.7);
    assert.equal(exact.body.longitude, 73.08);
    assert.deepEqual(errors, []);
    assert.deepEqual(blocked, []);
    console.log('PASS ' + engine.name() + ' ' + browser.version() + ' ' + device + ' on Pages, final preview and live pin API');
  } finally {
    await browser.close();
  }
}
