import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';
import {handleBusinessSettings} from '../src/staff-business-settings.ts';
import {renderStaffConsoleHtml} from '../src/staff-console.ts';
import {syntheticBookings} from '../src/staff-bookings.ts';
import {renderStaffTransportForm} from '../src/staff-transport-review.ts';
import {handleWorkerRequest} from '../src/cloudflare-worker.ts';
import {renderStaffDraftReview,prepareStaffDraftReview} from '../src/staff-invoice-draft.ts';
import {renderStaffPinChecker} from '../src/staff-location.ts';
import {renderInvoiceApprovalPage} from '../src/staff-invoice-approval.ts';
import {makeReviewSnapshot} from '../src/staff-saved-review.ts';
import {confirmExactPin,revealPinInput,pastePin,stubMapLibrary,moveSyntheticMap,waitForBrowser,fillBookingThroughDog,fillBookingCareAndContact} from './gate-picker-browser-fixture.mjs';

const demoSource={
  bookingId:'a2026111-0e00-4c11-8a00-000000000033',
  customerName:'APEX CANARY TRANSPORT',petNames:'APEX SYNTHETIC CANARY PET',
  petCount:1,startDate:'2026-12-10',endDate:'2026-12-12',
  status:'requested',cameraCageRequested:false,transportRequested:true,synthetic:true,
  transportLocation:{latitude:33.70,longitude:73.08,service:'both',customerConfirmed:true}
};
const base=process.cwd();
const detail={
  id:demoSource.bookingId,customerName:demoSource.customerName,status:'reviewing',stayHistory:[],
  createdAt:'2026-11-10T00:00:00Z',startDate:demoSource.startDate,endDate:demoSource.endDate,
  email:null,phone:'0000000000',accommodationType:null,isSynthetic:true,hasFormDetails:true,
  pets:[{name:'APEX SYNTHETIC CANARY PET',breed:'Synthetic'},{name:'APEX SYNTHETIC SECOND DOG',breed:'Synthetic'}],
  transportLocation:{...demoSource.transportLocation,dropoffLatitude:33.712530,dropoffLongitude:73.061420},
  ownerAddress:'Synthetic location',pickupDropoffRequested:true,cameraCageRequested:false,
  emergencyContactPhone:'0000000000',petGender:null,petAgeDescription:null,
  vaccinationStatus:null,distemperHistory:null,veterinarianPhone:null,
  personalityTraits:null,specialInstructions:null,medicationFeedingInstructions:null,termsAccepted:true
};
const rate={version:3,effectiveFrom:'2026-11-01T00:00:00+05:00',stdDaily:2500,cameraDaily:3000,
  packageDays:30,packageDiscount:10000,kmPerLitre:12,markupPct:20,freshnessHours:24,fuelMode:'published',
  fixedFuelPkr:null,fixedUntil:null,fixedReason:null,summary:'Current rates',createdBy:'owner@example.test',createdAt:'2026-11-01T00:00:00+05:00'};
let published,liveRate=rate;
const pages={
  '/staff/invoices/review':renderInvoiceApprovalPage({saved:{snapshot:makeReviewSnapshot(prepareStaffDraftReview({...demoSource,transportRequested:false,transportLocation:undefined},'daily')),revision:1,updatedBy:'owner@example.test',updatedAt:new Date().toISOString()},approvalEnabled:true,issuanceEnabled:false,sendEnabled:false}),
  '/demo/staff':renderStaffConsoleHtml(syntheticBookings,{demo:true,filter:{query:'',status:'all'}}),
  '/staff/transport':renderStaffTransportForm(demoSource,'daily',0),
  '/staff/draft':renderStaffDraftReview(prepareStaffDraftReview(demoSource,'daily')),
  '/staff/location':renderStaffPinChecker()
};
const server=createServer(async(req,res)=>{
  const url=new URL(req.url??'/', 'http://127.0.0.1');
  if(url.pathname==='/staff/booking'){
    if(!url.searchParams.has('id'))url.searchParams.set('id',detail.id);
    const response=await handleWorkerRequest(new Request(url),{
      DATABASE_URL:'synthetic-no-database',STAFF_ACCESS_AUD:'synthetic-audience',STAFF_ALLOWED_EMAILS:'owner@example.test',
      APEX_STAFF_DRAFTS_ENABLED:'true',APEX_RATE_CARDS_ENABLED:'true',
    },undefined,{
      context:{access:{aud:'synthetic-audience',getIdentity:async()=>({email:'owner@example.test'})}},
      detail:async()=>detail,readRateCard:async()=>rate,loadReview:async()=>null,
    });
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  if(url.pathname.startsWith('/staff/settings')){
    const headers=new Headers({...req.headers,'Cf-Access-Jwt-Assertion':'synthetic-settings-fixture'});
    const method=req.method;
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const origin='http://127.0.0.1:'+server.address().port;
    const request=new Request(origin+req.url,{method,headers,...(method==='POST'?{body:Buffer.concat(chunks)}:{})});
    const response=await handleBusinessSettings(request,'synthetic-no-database','owner@example.test',true,true,
      {},r=>r.json(),{
        read:async()=>({now:new Date('2026-11-28T09:00:02Z'),current:liveRate,cards:liveRate===rate?[rate]:[liveRate,rate],
          impact:{issued:1,saved:2,open:3},highestReservedNumber:0}),
        fetchFuelBaseline:async()=>({ok:true,rate:{product:'Motor Spirit (Petrol)',pricePkrPerLitre:330,currency:'PKR',unit:'litre',
          effectiveDate:'2026-11-16',retrievedAt:'2026-11-28T09:00:02Z',publisher:'OilPrices.pk',notificationAuthority:'OGRA',
          sourceUrl:'https://oilprices.pk/api/latest',geographicBasis:'Pakistan national notified price; Islamabad pump freight excluded',
          daysSinceEffective:12,requiresStaffReview:true}}),
        publish:async(_url,_actor,body)=>{
          published=body;
          liveRate={...rate,...body.card,version:4,effectiveFrom:'2026-11-28T09:00:01Z',summary:'Fixture publication'};
          return {version:4,effectiveFrom:liveRate.effectiveFrom,summary:liveRate.summary,withdrew:null};
        },
      });
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  if(url.pathname==='/api/rate-card/current'){
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({version:1,effectiveFrom:'2026-01-01T00:00:00Z',stdDaily:2500,cameraDaily:3000,packageDays:30,packageDiscount:10000}));return;
  }
  if(url.pathname==='/api/book/config'){
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({enabled:false}));return;
  }
  if(url.pathname==='/api/book/location'){
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(payload.link.startsWith('https://www.google.com/maps/place/')){
      res.writeHead(422,{'content-type':'application/json'});
      res.end(JSON.stringify({code:'NOT_EXACT_PIN',error:'That link has no exact pin.'}));
      return;
    }
    const pair=/^(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)$/.exec(payload.link);
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify(pair?{latitude:Number(pair[1]),longitude:Number(pair[2])}:{latitude:33.7,longitude:73.08}));return;
  }
  if(pages[url.pathname]){
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(pages[url.pathname]);return;
  }
  let route=url.pathname;
  if(route==='/book'||route==='/book/')route='/book/index.html';
  if((!route.startsWith('/book/')&&!route.startsWith('/site/')) || route.includes('..')){
    res.writeHead(404);res.end();return;
  }
  const filename=resolve(base,'public',route.slice(1));
  if(!filename.startsWith(resolve(base,'public')+sep)){res.writeHead(404);res.end();return;}
  try{
    const bytes=await readFile(filename);
    const mime=route.endsWith('.css')?'text/css':route.endsWith('.js')?'application/javascript':
      route.endsWith('.svg')?'image/svg+xml':route.endsWith('.woff2')?'font/woff2':
      route.endsWith('.webp')?'image/webp':route.endsWith('.png')?'image/png':'text/html';
    res.writeHead(200,{'content-type':mime});res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const results=[];
const assert=(v,m)=>{if(!v)throw new Error(m);};
try{
 for(const [name,viewport] of [
   ['small-phone',{width:320,height:740}],
   ['iphone',{width:390,height:844}],
   ['large-phone',{width:430,height:932}],
   ['tablet',{width:768,height:1024}],
   ['desktop',{width:1440,height:900}],
   ['wide-desktop',{width:2200,height:1000}]
 ]){
  const page=await browser.newPage({viewport,deviceScaleFactor:1,isMobile:name.includes('phone')||name==='iphone',hasTouch:true});
  await stubMapLibrary(page);
  await page.route('**/challenges.cloudflare.com/**',route=>route.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const [route,label] of [['/book','book'],['/demo/staff','dashboard'],['/staff/transport','transport'],['/staff/booking','detail'],['/staff/draft','draft'],['/staff/location','location'],['/staff/invoices/review','approval'],['/staff/settings','settings']]){
   await page.goto('http://127.0.0.1:'+port+route,{waitUntil:'domcontentloaded'});
   await page.waitForTimeout(200);
   const size=await page.evaluate(()=>({
     window:window.innerWidth,scroll:document.documentElement.scrollWidth,
     body:document.body.scrollWidth
   }));
   assert(size.scroll<=size.window+2,name+' '+label+' has horizontal overflow '+JSON.stringify(size));
   // Background is owned by the full-width page surface, not a centered
   // content panel. Collapsed child margins must not push the body's paint
   // below the top of the viewport.
   const paint=await page.evaluate(()=>{
     const body=document.body,shell=document.querySelector('.shell');
     return {
       bodyTop:body.getBoundingClientRect().top,
       bodyHeight:body.getBoundingClientRect().height,
       shellWidth:shell?.getBoundingClientRect().width??null,
       clientWidth:document.documentElement.clientWidth,
       shellBackground:shell?getComputedStyle(shell).backgroundImage:null,
       mainBackground:document.querySelector('main')?getComputedStyle(document.querySelector('main')).backgroundImage:null,
       bodyBackground:getComputedStyle(body).backgroundImage
     };
   });
   if(label==='dashboard'){
     assert(paint.shellWidth>=paint.clientWidth-1,name+' dashboard surface misses viewport edges');
     assert(paint.shellBackground?.includes('linear-gradient'),name+' dashboard full-width gradient missing');
     assert(paint.mainBackground==='none',name+' dashboard gradient must not be on capped main');
     const seam=await page.evaluate(()=>{
       const shell=document.querySelector('.shell')?.getBoundingClientRect();
       const sidebar=document.querySelector('.sidebar');
       const sb=sidebar?.getBoundingClientRect();
       const main=document.querySelector('main')?.getBoundingClientRect();
       const sidebarVisible=sidebar&&getComputedStyle(sidebar).display!=='none';
       return {left:main?.left,right:main?.right,
         expectedLeft:sidebarVisible?sb?.right:shell?.left,
         expectedRight:shell?.right};
     });
     assert(Math.abs(seam.right-seam.expectedRight)<2,
       name+' dashboard leaves an unpainted right gutter '+JSON.stringify(seam));
     assert(Math.abs(seam.left-seam.expectedLeft)<2,
       name+' dashboard leaves an unpainted sidebar seam '+JSON.stringify(seam));
   }else if(['detail','draft','transport','location','approval'].includes(label)){
     assert(Math.abs(paint.bodyTop)<1,name+' '+label+' first-child margin moved the page background');
     assert(paint.bodyHeight>=viewport.height-1,name+' '+label+' background too short');
     assert(paint.bodyBackground?.includes('linear-gradient'),name+' '+label+' body gradient missing');
   }
   if(label==='book'){
     const mark=page.locator('.top .logo .mk');
     assert(await mark.count()===1,name+' booking nav missing Apex badge');
     const mask=await mark.evaluate(el=>getComputedStyle(el).maskImage);
     assert(mask.startsWith('url('),name+' booking badge missing shepherd mask');
     const markUrl=mask.slice(5,-2);
     assert((await page.request.get(markUrl)).ok(),name+' booking shepherd asset failed to load');
     const heights=await page.locator('label.card:has(input[name="cameraCageRequested"])')
       .evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
     assert(heights.length===2,name+' boarding choices missing');
     assert(Math.abs(heights[0]-heights[1])<1,
       name+' standard and camera cards unequal: '+JSON.stringify(heights));
   }else if(['dashboard','settings','detail'].includes(label)){
     const mark=page.locator('.ak-st-badge');
     assert(await mark.count()===1,name+' '+label+' missing Apex badge');
    const mask=await mark.evaluate(el=>getComputedStyle(el,'::after').maskImage);
     assert(mask.startsWith('url('),name+' '+label+' missing approved shepherd mask');
     assert((await page.request.get(mask.slice(5,-2))).ok(),name+' '+label+' shepherd asset failed to load');
   }else{
     const logo=page.locator('img[src="/book/apex-dog-mark.svg"]').first();
     assert(await logo.count()===1,name+' '+label+' missing Apex mark');
     assert(await logo.evaluate(el=>el.complete&&el.naturalWidth>0),name+' '+label+' logo failed to load');
   }
   if(label==='detail'){
     const engraving=page.locator('.physical-nameplate h1');
     assert(JSON.stringify(await engraving.locator('.roll-dog > span').allTextContents())===JSON.stringify(detail.pets.map(pet=>pet.name)),name+' missing pet names from the engraving');
     assert(await engraving.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=20 && el.scrollWidth<=el.clientWidth),
       name+' long multi-dog engraving exceeds the readable nameplate');
     const overview=page.getByRole('tab',{name:'Overview'});
     const transport=page.getByRole('tab',{name:'Transport'});
     const estimate=page.getByRole('tab',{name:'Estimate & invoice'});
     await overview.waitFor();
     assert(await overview.getAttribute('aria-selected')==='true',name+' Overview not selected');
     await overview.press('ArrowRight');
     assert(await transport.getAttribute('aria-selected')==='true', name+' keyboard did not select Transport');
     assert(!(await page.locator('#overview').isVisible())&&await page.locator('#transport').isVisible(),name+' detail tab panel visibility');
     assert(await page.locator('#transport form').getAttribute('action')==='/staff/booking?id='+detail.id+'&tab=transport',name+' Transport left protected detail');
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' embedded transport overlaps viewport');
     if(name==='iphone'){
       const form=page.locator('[data-transport-review]');
       const calculate=form.getByRole('button',{name:'Calculate transport'});
       assert(await form.getByText('Separate drop-off pin from the booking').isVisible(),'Missing recorded drop-off pin');
       assert(await calculate.isDisabled(),'Unchecked gates allowed calculation');
       const approvals=page.getByRole('button',{name:'Approve stay',exact:true});
       await approvals.click();
       const approval=page.getByRole('dialog',{name:'Approve this stay?'});
       assert(await approval.getByRole('checkbox').evaluate(el=>el.required&&!el.checked),'Vaccination attestation missing');
       await approval.getByRole('button',{name:'Cancel'}).click();
       await page.waitForFunction(()=>document.activeElement?.textContent==='Approve stay');
       await page.getByRole('button',{name:'Decline',exact:true}).click();
       assert(await page.getByRole('dialog',{name:'Decline this stay?'}).getByLabel('Decline reason')
         .evaluate(el=>el.required),'Decline reason missing');
       await page.keyboard.press('Escape');
       for(const check of await form.getByRole('checkbox').all())await check.check();
       assert(await calculate.isEnabled(),'Verified gates did not allow calculation');
       await form.getByRole('radio',{name:'Pickup',exact:true}).check();
       const values=await form.evaluate(el=>Object.fromEntries(new FormData(el)));
       assert(values.visit==='pickup'&&!values.dropoffLatitude&&!values.dropoffConfirmed&&!values.customerConfirmed,
         'Inactive drop-off fields or old attestation sent');
       assert(await calculate.isDisabled(),'Changing service retained the attestation');
       await transport.focus();
     }
     await transport.press('ArrowRight');
     assert(await estimate.getAttribute('aria-selected')==='true',name+' keyboard did not select Estimate');
     assert(new URL(page.url()).searchParams.get('tab')==='estimate',name+' query link did not keep the active tab');
     assert(await page.locator('#estimate').getByText('Review transport before saving', {exact:false}).isVisible(),name+' transport pricing prerequisite is missing');
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' embedded estimate overlaps viewport');
     await overview.click();
   }
   if(label==='settings'){
     await page.getByRole('heading',{name:'Business settings.'}).waitFor();
     assert(await page.locator('h1').evaluate(el=>el===document.activeElement),name+' settings heading does not receive focus');
     assert(await page.locator('#stdPackage').textContent()===(liveRate===rate?'PKR 65,000':'PKR 71,000'),name+' settings package price missing');
     await page.getByText(/PKR 330\/L.*effective 2026-11-16.*checked/).waitFor();
     assert(/PKR 2,726 rounded up/.test(await page.locator('#transport-example').textContent()),name+' incorrect transport example');
     const menu=page.locator('.ak-st-menu summary');
     if(viewport.width<900){
       await menu.press('ArrowDown');
       await page.locator('#ak-st-mobile a[aria-current]').waitFor({state:'visible'});
       assert(await page.locator('#ak-st-mobile a[aria-current]').evaluate(el=>el===document.activeElement),name+' menu did not focus current tab');
       await page.keyboard.press('Escape');
       assert(await menu.evaluate(el=>el===document.activeElement),name+' menu did not restore trigger focus');
     }
     if(name==='small-phone'){
       await page.getByRole('link',{name:'Replace payment details'}).click();
       await page.getByRole('heading',{name:'Payment re-verification.'}).waitFor();
       assert((await page.locator('main').getByRole('textbox').count())===0,name+' payment verification exposes an edit field');
       await page.getByRole('link',{name:'Back to invoices and payments'}).click();
       const sectionNav=page.getByRole('navigation',{name:'Settings sections'});
       await sectionNav.getByRole('link',{name:'Transport',exact:true}).click();
       await sectionNav.locator('a[href="#transport"][aria-current="location"]').waitFor();
       await sectionNav.getByRole('link',{name:'Rates & packages',exact:true}).click();
       await page.getByLabel('30-day package discount').fill('75000');
       assert(await page.locator('#stdPackage').textContent()==='—',name+' invalid package produced a price');
       assert(await page.getByLabel('30-day package discount').getAttribute('aria-invalid')==='true',name+' package error not linked');
       await page.getByLabel('30-day package discount').fill('10000');
       await page.getByLabel('Standard boarding').fill('2700');
       await page.getByRole('button',{name:'Review and publish'}).click();
       const dialog=page.getByRole('dialog');
       await dialog.waitFor();
       assert((await dialog.getByRole('row',{name:/Standard boarding/}).getByRole('cell').allTextContents()).join('|')
         ==='Standard boarding|2,500|2,700',name+' review comparison does not match the edited rate');
       assert((await dialog.innerText()).includes('1 issued invoices unchanged'),name+' missing review impact');
       assert(await dialog.getByRole('button',{name:'Publish',exact:true}).getAttribute('aria-disabled')==='true',name+' unconfirmed publish allowed');
       await dialog.getByRole('checkbox').check();
       await dialog.getByRole('button',{name:'Publish',exact:true}).click();
       await page.getByText('Rate card version 4 published.',{exact:false}).waitFor();
       assert(await page.locator('#stdPackage').textContent()==='PKR 71,000',name+' published rate did not render');
       assert(published.expectedLatestVersion===3&&published.card.stdDaily===2700&&published.confirmed===true,
         name+' publish did not send the reviewed card');
     }
   }
   if(label==='approval'){
     const approvalConfirm=page.locator('input[name="confirmed"]');
     await approvalConfirm.focus();
     assert(await approvalConfirm.evaluate(el=>el===document.activeElement),name+' approval confirmation cannot receive focus');
     assert(await page.locator('input[name="invoiceNumber"]').count()===0,name+' approval asks for a manual invoice number');
     assert(await page.getByText(/Approval assigns the next invoice number/).isVisible(),name+' automatic-number explanation missing');
     const checks=await page.locator('.check').evaluateAll(nodes=>nodes.map(node=>{const a=node.querySelector('input').getBoundingClientRect(),b=node.querySelector('span').getBoundingClientRect();return {right:a.right,left:b.left};}));
     assert(checks.every(x=>x.right<=x.left),name+' approval checkbox overlaps label');
     await page.getByRole('button',{name:'Approve'}).click();
     assert(await approvalConfirm.evaluate(el=>!el.validity.valid),name+' unconfirmed approval accepted');
   }
   await page.screenshot({path:'mobile-'+name+'-'+label+'.png',fullPage:label!=='book'});
   results.push({viewport:name,page:label,...size});
  }
  await page.goto('http://127.0.0.1:'+port+'/book',{waitUntil:'domcontentloaded'});
  await fillBookingThroughDog(page);
  const checkboxAlignment=selector=>[...document.querySelectorAll(selector)].map(label=>{
    const mark=label.querySelector('.cb').getBoundingClientRect();
    const text=label.querySelector('.cb + span');
    const lineHeight=parseFloat(getComputedStyle(text).lineHeight)||20;
    const copy=text.getBoundingClientRect();
    return {name:label.querySelector('input').name,gap:copy.left-mark.right,
      dy:Math.abs((mark.top+mark.bottom)/2-(copy.top+lineHeight/2))};
  });
  const verifyAlignment=items=>{
    for(const item of items){
      assert(item.gap>=7,name+' '+item.name+' checkbox overlaps label '+JSON.stringify(item));
      assert(item.dy<7,name+' '+item.name+' checkbox not aligned to text '+JSON.stringify(item));
    }
  };
  const choices=await page.evaluate(checkboxAlignment,'.tchoice .tbox');
  verifyAlignment(choices);

  await page.locator('#transport-pickup').check();
  assert(await page.locator('#pickup-location').isVisible(),name+' pickup must reveal location');
  await page.locator('#choose-map').click();
  await page.locator('#map-confirm').waitFor({state:'visible'});
  await moveSyntheticMap(page,33.7,73.08);
  const picker=await page.locator('#gate-picker').boundingBox();
  assert(picker&&picker.width<=viewport.width+2&&picker.x>=-1,name+' map picker exceeds viewport');
  const controls=await page.locator('#gate-picker button:visible').evaluateAll(nodes=>nodes.map(node=>{
    const r=node.getBoundingClientRect();return {text:node.textContent,width:r.width,height:r.height};
  }));
  assert(controls.every(control=>control.width>=44&&control.height>=44),name+' map controls have undersized touch targets '+JSON.stringify(controls));
  assert(await page.locator('#gate-picker a[href*="openfreemap.org"]').isVisible(),name+' OpenFreeMap attribution missing');
  assert(await page.locator('#gate-picker a[href*="openstreetmap.org"]').isVisible(),name+' OpenStreetMap attribution missing');
  await page.screenshot({path:'mobile-'+name+'-map-picker.png',fullPage:false});
  const canvas=page.locator('#map-canvas canvas');
  await canvas.focus();
  assert(await canvas.evaluate(el=>el===document.activeElement),name+' map keyboard focus missing');
  await canvas.press('ArrowRight');
  await waitForBrowser(page,()=>document.querySelector('#map-confirm').disabled===false);
  await page.locator('#map-confirm').focus();
  await page.locator('#map-confirm').press('Enter');
  await page.locator('#gate-picker').waitFor({state:'hidden'});
  const card=page.locator('#gate-card.ok');
  await card.waitFor({state:'visible'});
  assert(await card.evaluate(el=>el===document.activeElement),name+' confirmation does not focus the card');
  assert(await page.locator('#choose-map').isHidden(),name+' confirmed location still shows initial options');
  assert(await page.locator('#adjust-pin').isVisible(),name+' confirmed location lacks Adjust pin');
  const change=page.locator('#change-gate');
  await change.click();
  const alternatives=page.locator('#pickup-location .alt');
  assert(await alternatives.count()===3,name+' should have three alternatives to Choose on map');
  for(const alternative of await alternatives.all()){
    const bounds=await alternative.boundingBox();
    assert(bounds&&bounds.height>=44&&bounds.width>=44,name+' location option has an undersized touch target');
  }
  await page.locator('#choose-map').click();
  await page.locator('#map-close').click();
  assert(await page.locator('#choose-map').evaluate(el=>el===document.activeElement),name+' cancelled map does not restore launcher focus');
  const openMaps=page.locator('#pickup-location').getByRole('link',{name:/Open Google Maps/});
  assert(await openMaps.getAttribute('target')==='_blank',name+' Google Maps link should open a new tab');
  await revealPinInput(page);
  assert(await page.locator('#maps-link').evaluate(input=>getComputedStyle(input).fontSize)==='16px',
    name+' paste field is too small for mobile focus');
  assert((await page.locator('#maps-link').boundingBox()).height>=44,name+' Maps field has an undersized touch target');
  await page.locator('#pickup-location').screenshot({path:'mobile-'+name+'-location-options.png'});
  await pastePin(page.locator('#maps-link'),'https://www.google.com/maps/search/?api=1&query=33.7%2C73.08');
  await page.locator('#map-confirm:enabled').click();
  assert(await card.isVisible(),name+' confirmed pickup pin is missing');
  await change.click();
  await revealPinInput(page);
  await pastePin(page.locator('#maps-link'),'https://www.google.com/maps/place/Unnamed/@33.7,73.08,17z');
  const refusal=page.locator('#coordinate-status').filter({hasText:'That link has no exact pin.'});
  await refusal.waitFor();
  assert(await page.locator('#pickup-location [data-keep]').isVisible(),name+' invalid link did not retain the current location');
  assert(await page.locator('#gate-state').innerText()==='Confirmed',name+' invalid replacement changed confirmation status');
  await page.locator('#pickup-location [data-keep-btn]').click();
  assert(await card.isVisible(),name+' Cancel did not restore the confirmed pickup');
  assert(/33\.70000, 73\.08000/.test(await page.locator('#gate-coordinates').innerText()),name+' confirmed coordinates changed');

  await page.locator('#transport-dropoff').check();
  assert(await page.locator('#same-dropoff').isChecked(),
    name+' Both should reuse pickup gate by default');
  assert(!(await page.locator('#dropoff-location').isVisible()),
    name+' duplicate location form should be hidden by default');
  await page.locator('#same-dropoff').uncheck();
  assert(await page.locator('#dropoff-location').isVisible(),
    name+' different drop-off must reveal second location');
  await confirmExactPin(page,'33.580000, 73.020000','dropoff-');
  assert(await page.locator('#dropoff-gate-card.ok').isVisible(),
    name+' different drop-off coordinates not accepted');
  assert(await page.locator('#gate-card.ok').isVisible(),
    name+' second location overwrote pickup');
  const expanded=await page.evaluate(()=>({
    width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
  }));
  assert(expanded.scroll<=expanded.width+2,name+' expanded transport overflows screen '+JSON.stringify(expanded));
  await page.screenshot({path:'mobile-'+name+'-map-and-gates.png',fullPage:true});
  await page.locator('#transport-none').check();
  assert(!(await page.locator('#pickup-location').isVisible())&&
    !(await page.locator('#dropoff-location').isVisible()),
    name+' No transport did not collapse selected services');
  assert(!(await page.locator('#transport-pickup').isChecked())&&
    !(await page.locator('#transport-dropoff').isChecked()),
    name+' No transport did not clear other choices');
  await fillBookingCareAndContact(page);
  verifyAlignment(await page.evaluate(checkboxAlignment,'[data-f="termsAccepted"] .chk'));
  assert(await page.locator('#preview').isVisible(),name+' booking closed state disappeared');
  assert(await page.locator('#submit').isDisabled(),name+' submit enabled on a closed gate');
  assert(errors.length===0,name+' JS errors: '+errors.join(';'));
  await page.close();
 }
 console.log(JSON.stringify({ok:true,results},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
