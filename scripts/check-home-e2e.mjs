import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const root=new URL('../public/',import.meta.url);
const types={html:'text/html',css:'text/css',js:'application/javascript',webp:'image/webp',
  png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
const server=createServer(async(request,response)=>{
  const path=new URL(request.url,'http://127.0.0.1').pathname;
  const ext=path.split('.').at(-1);
  try{
    const body=await readFile(new URL(path==='/'?'index.html':'.'+path,root));
    response.writeHead(200,{'Content-Type':path==='/'?types.html:types[ext]??'application/octet-stream'});
    response.end(body);
  }catch{response.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const card={version:1,effectiveFrom:'2020-01-01T00:00:00Z',stdDaily:2500,
  cameraDaily:3000,packageDays:30,packageDiscount:10000};
let browser;
try{
  browser=await chromium.launch();
  for(const [width,height] of [[320,568],[390,844],[1440,900]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
    let intercepted,receiveRoute;
    await page.route('**/api/rate-card/current',route=>{
      receiveRoute(route);
    });
    const open=async()=>{
      intercepted=new Promise(resolve=>{receiveRoute=resolve;});
      const request=page.waitForRequest(base+'/api/rate-card/current',{timeout:10000});
      await Promise.all([page.goto(base,{waitUntil:'domcontentloaded'}),request]);
      await page.waitForFunction(()=>document.querySelector('[data-c-out]').value&&
        document.querySelector('[data-apex-site]').dataset.rates==='pending');
    };
    const rates=page.locator('[data-apex-site]');
    const status=page.locator('[data-rate-status]');
    const slots=page.locator('[data-rate]:not(s)');
    const fallback=async()=>{
      assert.ok((await slots.allTextContents()).every(text=>text==='On request'));
      assert.equal(await page.locator('.rate [data-rate="stdDaily"]').evaluate(node=>getComputedStyle(node).fontSize),'16px');
      assert.equal(await page.locator('p.amt > span').first().isVisible(),false);
      assert.equal(await page.locator('[data-c-tot]').textContent(),'—');
    };
    const answer=async(status,json)=>{
      const route=await intercepted;
      await route.fulfill({status,json});
    };
    await open();
    await fallback();
    assert.equal(await status.textContent(),'');
    await answer(503,{code:'RATES_DISABLED',legacy:card});
    await page.waitForFunction(()=>document.querySelector('[data-apex-site]').dataset.rates==='unavailable');
    await fallback();
    assert.equal(await status.textContent(),'Current rates are unavailable. Contact us to confirm boarding prices.');
    assert.equal(await status.getByRole('link',{name:'Contact us'}).getAttribute('href'),'#contact');
    assert.equal(await page.locator('#contact').count(),1);
    assert.equal(await page.locator('s[data-rate]:visible').count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await open();
    await answer(200,{...card,effectiveFrom:'9999-01-01T00:00:00Z'});
    await page.waitForFunction(()=>document.querySelector('[data-apex-site]').dataset.rates==='unavailable');
    await fallback();
    await open();
    await answer(200,card);
    await page.waitForFunction(()=>document.querySelector('[data-apex-site]').dataset.rates==='priced');
    assert.equal(await rates.getAttribute('data-rates'),'priced');
    assert.equal(await status.textContent(),'');
    assert.equal(await page.locator('p.amt > span').first().isVisible(),true);
    await page.getByRole('button',{name:'30 days',exact:true}).click();
    assert.equal(await page.locator('[data-c-tot]').textContent(),'Rs 65,000');
    await page.locator('label:has(input[name="apx-c-space"][value="camera"])').click();
    assert.equal(await page.locator('[data-c-tot]').textContent(),'Rs 80,000');
    const plate=page.locator(width>height?'.stage .plate':'.plate-p');
    await plate.evaluate(image=>image.decode());
    assert.match(await plate.getAttribute('src'),width>height?/hero-landscape-r12\.webp$/:/hero-portrait\.webp$/);
    assert.equal(await page.locator('[data-cine-hero] canvas, [data-cine-hero] .dl').count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Home V12 passed at 320, 390 and 1440 px: pending, unavailable, future and current rate cards, inclusive package and reduced-motion hero.');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
