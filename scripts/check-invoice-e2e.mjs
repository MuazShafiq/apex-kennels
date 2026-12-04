/** Browser proof over actual Worker routes, synthetic signed Access identity,
 * branded PDF renderer, and injected in-memory persistence/provider fakes.
 * No live Access, Neon, Meta or customer calls; no production configuration.
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {handleWorkerRequest} from '../src/cloudflare-worker.ts';
import {prepareStaffDraftReview} from '../src/staff-invoice-draft.ts';
import {makeReviewSnapshot} from '../src/staff-saved-review.ts';
import {prepareOwnerEdit} from '../src/owner-invoice-edit.ts';
import {prepareApproval,requireInvoiceOwner} from '../src/invoice-approval.ts';

const owner='owner@example.test',issuer='https://invoice-browser-test.cloudflareaccess.com';
const audience='synthetic-invoice-browser-audience-123';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'synthetic-browser-key',alg:'RS256',use:'sig'};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const now=Math.floor(Date.now()/1000);
const data=encode({alg:'RS256',kid:jwk.kid})+'.'+encode({iss:issuer,aud:audience,email:owner,iat:now-1,exp:now+3600});
const token=data+'.'+sign('sha256',Buffer.from(data),privateKey).toString('base64url');
const template=new Uint8Array(await readFile(new URL('../public/invoice/branded-artwork.pdf',import.meta.url)));
const editorScript=await readFile(new URL('../public/book/owner-invoice-editor.js',import.meta.url));
const mark=await readFile(new URL('../public/book/apex-dog-mark.svg',import.meta.url));
const previewAssets=new Map([
  ['/site/staff-nav.js','application/javascript'],['/site/staff-nav.css','text/css'],
  ['/site/inter-tight.woff2','font/woff2'],['/site/jetbrains-mono.woff2','font/woff2'],
  ['/site/staff-invoice-preview.js','application/javascript'],
  ['/site/vendor/pdfjs-6.5.438/pdf.min.mjs','application/javascript'],
  ['/site/vendor/pdfjs-6.5.438/pdf.worker.min.mjs','application/javascript'],
]);
async function invoiceAssets(request) {
  const path=new URL(request.url).pathname;
  if(path==='/invoice/branded-artwork.pdf')return new Response(template,{headers:{'Content-Type':'application/pdf'}});
  const mime=previewAssets.get(path);
  if(!mime)return new Response('Not found',{status:404});
  return new Response(await readFile(new URL('../public'+path,import.meta.url)),{headers:{'Content-Type':mime}});
}
const bank={bank:'HBL',accountTitle:'SYNTHETIC BROWSER TEST ONLY',accountNumber:'00000000000000',iban:'PK00HABB0000000000000000'};
const env={DATABASE_URL:'synthetic://no-database',APEX_INVOICE_APPROVAL_ENABLED:'true',APEX_INVOICE_ISSUANCE_ENABLED:'true',APEX_INVOICE_WHATSAPP_ENABLED:'true',APEX_INVOICE_OWNER_EMAIL:owner,APEX_INVOICE_BANK_JSON:JSON.stringify(bank),STAFF_ACCESS_AUD:audience,STAFF_ACCESS_ISSUER:issuer,STAFF_ALLOWED_EMAILS:owner,WHATSAPP_ACCESS_TOKEN:'synthetic-browser-token-'.repeat(3),WHATSAPP_PHONE_NUMBER_ID:'123456789012',WHATSAPP_GRAPH_VERSION:'v24.0',APEX_INVOICE_WHATSAPP_TEMPLATE:'synthetic_invoice_pdf',APEX_STAFF_DRAFTS_ENABLED:'true',ASSETS:{fetch:invoiceAssets}};
const originalFetch=globalThis.fetch;
let jwksRequests=0;
globalThis.fetch=async target=>{
  assert.equal(String(target),issuer+'/cdn-cgi/access/certs','Unexpected network call from Worker test');
  jwksRequests++;return Response.json({keys:[jwk]});
};
let fixture,invoice,pdf,delivery,deliveredPdf,correction;
const effects={approvals:0,issues:0,queued:0,provider:0,retries:0,reconciliations:0};
function reset(){
  const id=randomUUID();
  // All fields are synthetic. synthetic:false deliberately exercises the
  // deliverable-record branch; persistence/provider dependencies are always fake.
  fixture={snapshot:makeReviewSnapshot(prepareStaffDraftReview({bookingId:id,customerName:'Browser Fixture Owner',petNames:'Synthetic Browser Dog',petCount:1,startDate:'2026-12-01',endDate:'2026-12-03',status:'requested',cameraCageRequested:false,transportRequested:false,synthetic:false},'daily')),revision:1,updatedBy:owner,updatedAt:new Date().toISOString()};
  invoice=null;pdf=null;delivery=null;deliveredPdf=null;correction=null;
}
function queue(){
  assert.equal(invoice?.status,'issued');assert(invoice.snapshot.consent);
  if(!delivery){effects.queued++;delivery={state:'queued',attempts:0,updatedAt:new Date().toISOString(),providerMessageId:null,errorKind:null};}
}
let editFailure=false;
const deps={
  loadInvoiceCorrection:async()=>correction,
  recordInvoiceCorrection:async(_url,id,actor,_config,input)=>{assert.equal(id,invoice.id);assert.equal(actor,owner);correction={...input,actor,createdAt:new Date().toISOString()};return correction;},
  saveOwnerInvoiceEdit:async(_url,id,revision,rows,action,actor)=>{
    if(editFailure)throw new Error('Synthetic edit failure');
    assert.equal(id,fixture.snapshot.booking.id);assert.equal(revision,fixture.revision);
    fixture={snapshot:prepareOwnerEdit(fixture,rows,action,actor),revision:revision+1,updatedBy:actor,updatedAt:new Date().toISOString()};return {revision:fixture.revision};
  },
  loadSavedReview:async(_url,id)=>id===fixture.snapshot.booking.id?structuredClone(fixture):null,
  loadApprovedInvoice:async(_url,id)=>invoice&&[invoice.id,invoice.snapshot.review.booking.id].includes(id)?structuredClone(invoice):null,
  approveInvoice:async(_url,input,actor,config)=>{
    requireInvoiceOwner(actor,config);
    const snapshot=prepareApproval(fixture,{...input,invoiceNumber:'2300'},actor,config);
    if(invoice)return structuredClone(invoice);
    effects.approvals++;invoice={id:randomUUID(),snapshot:structuredClone(snapshot),status:'approved'};return structuredClone(invoice);
  },
  issueInvoice:async(_url,id,actor,config,bytes)=>{
    requireInvoiceOwner(actor,config,true);assert.equal(id,invoice.id);
    if(invoice.status==='issued')return structuredClone(invoice);
    assert.equal(new TextDecoder().decode(bytes.slice(0,5)),'%PDF-');
    effects.issues++;pdf=new Uint8Array(bytes);
    invoice={...invoice,status:'issued',issuedAt:new Date().toISOString(),pdfSha256:createHash('sha256').update(pdf).digest('hex')};
    if(invoice.snapshot.deliveryRequested)queue();
    return structuredClone(invoice);
  },
  loadIssuedInvoicePdf:async(_url,id)=>id===invoice?.id&&pdf?new Uint8Array(pdf):null,
  loadInvoiceDelivery:async()=>delivery?structuredClone(delivery):null,
  enqueueInvoiceDelivery:async()=>queue(),
  dispatchInvoiceDelivery:async()=>{
    if(delivery?.state!=='queued')return;
    effects.provider++;deliveredPdf=new Uint8Array(pdf);
    delivery={...delivery,state:'provider_accepted',attempts:delivery.attempts+1,updatedAt:new Date().toISOString(),providerMessageId:'wamid.synthetic_browser_'+effects.provider,errorKind:null};
  },
  retryInvoiceDelivery:async()=>{
    assert.equal(delivery?.state,'failed');assert.equal(delivery.providerMessageId,null);assert(delivery.attempts<3);
    effects.retries++;delivery={...delivery,state:'queued',errorKind:null};
  },
  reconcileInvoiceDelivery:async(_url,_id,actor,input)=>{
    assert.equal(actor,owner);assert.equal(delivery?.state,'ambiguous');assert(input.evidence);
    assert.equal(input.confirmedNotSent,true);effects.reconciliations++;
    delivery={...delivery,state:'failed',errorKind:'failed',updatedAt:new Date().toISOString()};
  }
};
reset();
let origin;
const errors=[];
const issuedPdfResponses=[];
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url??'/',origin);
    if(url.pathname==='/book/owner-invoice-editor.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(editorScript);return;}
    if(url.pathname==='/book/apex-dog-mark.svg'){res.writeHead(200,{'Content-Type':'image/svg+xml'});res.end(mark);return;}
    const parts=[];for await(const part of req)parts.push(part);
    const headers=new Headers();for(const [name,value] of Object.entries(req.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);
    const request=new Request(url,{method:req.method,headers,...(['GET','HEAD'].includes(req.method??'GET')?{}:{body:Buffer.concat(parts)})});
    const response=await handleWorkerRequest(request,env,undefined,{
      invoiceWorkflow:deps,loadReview:deps.loadSavedReview,
      detail:async(_url,id)=>{
        const booking=fixture.snapshot.booking;
        return booking.id===id?{...booking,createdAt:fixture.updatedAt,status:'completed',
          pets:[{name:booking.petNames,breed:booking.petBreeds}],hasFormDetails:true,
          isSynthetic:false,cameraCageRequested:false,pickupDropoffRequested:false}:null;
      },
    });
    const bytes=Buffer.from(await response.arrayBuffer());
    if(url.pathname==='/staff/invoices/pdf'&&response.ok)issuedPdfResponses.push(bytes);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(bytes);
  }catch(error){errors.push(error);res.writeHead(500);res.end('Synthetic test server failure');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
origin='http://127.0.0.1:'+server.address().port;
let browser;
let groups=0;const pass=text=>{groups++;console.log('PASS '+text);};
try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true,extraHTTPHeaders:{'Cf-Access-Jwt-Assertion':token}});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error));
  await page.route('**/*',route=>{
    assert(new URL(route.request().url()).origin===origin,'Browser attempted external network');return route.continue();
  });
  const goReview=()=>page.goto(origin+'/staff/invoices/review?id='+fixture.snapshot.booking.id);
  const confirm=()=>page.locator('form:not([action="/staff/invoices/correct"]) input[name="confirmed"]').check();
  const submit=async name=>{await Promise.all([page.waitForURL('**/staff/invoices/view?id=*'),page.getByRole('button',{name,exact:true}).click()]);};
  await goReview();
  for(const width of [320,1440]){
    const editorPage=await context.newPage();
    await editorPage.setViewportSize({width,height:900});
    await editorPage.goto(origin+'/staff/invoices/review?id='+fixture.snapshot.booking.id);
    await editorPage.locator('#invoice-rows fieldset').first().waitFor();
    assert.equal(await editorPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await editorPage.locator('#invoice-rows .edit-tag').first().textContent(),'Calculated · 3 × 2,500');
    await editorPage.locator('#owner-editor').screenshot({path:'mobile-owner-invoice-editor-'+width+'.png'});
    await editorPage.close();
  }
  await page.getByRole('button',{name:'Add line',exact:true}).click();
  const custom=page.locator('#invoice-rows fieldset').last();
  await custom.getByLabel('Description').fill('Owner custom charge');
  await custom.getByLabel('Unit price (PKR)').fill('600');
  await page.getByRole('button',{name:'Add discount',exact:true}).click();
  await page.locator('#invoice-discounts').getByLabel('Discount amount (PKR)').fill('100');
  assert.match(await page.locator('#invoice-live-preview').innerText(),/8,000/);
  assert.equal(await page.getByRole('button',{name:'Approve & issue',exact:true}).isVisible(),false);
  await page.getByRole('button',{name:'Move line 2 up',exact:true}).click();
  assert.equal(await page.locator('#invoice-rows fieldset').nth(0).getByLabel('Description').inputValue(),'Owner custom charge');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  editFailure=true;await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.locator('#edit-error').waitFor({state:'visible'});
  assert.equal(await page.locator('#edit-error').evaluate(el=>el===document.activeElement),true);
  assert.equal(await page.locator('#invoice-rows fieldset').last().getByLabel('Description').inputValue(),'Owner custom charge');
  editFailure=false;
  await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'Save changes',exact:true}).click()]);
  assert.equal(fixture.revision,2);assert.equal(fixture.snapshot.quote.totalPkr,8000);
  assert.equal(await page.locator('#invoice-rows fieldset').last().getByLabel('Description').inputValue(),'Owner custom charge');
  assert.equal(await page.getByRole('button',{name:'Reset to calculated estimate',exact:true}).isVisible(),false);
  await page.getByRole('button',{name:'Add line',exact:true}).click();
  await page.getByRole('button',{name:'Reset to calculated estimate',exact:true}).click();
  assert.match(await page.locator('#invoice-live-preview').innerText(),/7,500/);
  await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'Save changes',exact:true}).click()]);
  assert.equal(fixture.snapshot.quote.totalPkr,7500);
  assert.equal(fixture.snapshot.ownerOverride.history.at(-1).action,'reset');
  await page.getByRole('button',{name:'Add line',exact:true}).click();
  await page.locator('#invoice-rows fieldset').last().getByLabel('Unit price (PKR)').fill('200');
  await page.getByRole('button',{name:'Reset to calculated estimate',exact:true}).click();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'Save changes',exact:true}).click()]);
  assert.equal(fixture.snapshot.quote.totalPkr,7700);assert.equal(fixture.snapshot.ownerOverride.history.at(-1).action,'edit');
  pass('owner arbitrary rows, discounts, reorder, undo, save/reopen/reset and accessible failure preserve edits');
  reset();await goReview();
  assert(await page.getByLabel('Consenting WhatsApp number').count()===1);
  const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overlap:[...document.querySelectorAll('.check')].some(el=>el.querySelector('input').getBoundingClientRect().right>el.querySelector('span').getBoundingClientRect().left)}));
  assert(layout.scroll<=layout.width+2);assert.equal(layout.overlap,false);
  await page.getByLabel('Consenting WhatsApp number').fill('03000000000');
  await page.getByLabel('Consent time (UTC ISO timestamp)').fill(new Date().toISOString());
  await page.getByLabel('Consent evidence reference',{exact:true}).fill('Synthetic browser invoice PDF opt-in reference');
  await confirm();await submit('Approve & send invoice');
  assert.equal(invoice.snapshot.deliveryRequested,true);assert.equal(invoice.status,'issued');
  assert.equal(delivery.state,'provider_accepted');assert.equal(effects.approvals,1);assert.equal(effects.issues,1);assert.equal(effects.queued,1);assert.equal(effects.provider,1);
  const timeline=page.locator('.delivery-timeline');
  assert.deepEqual(await timeline.locator('li.timeline-done b').allTextContents(),['Approved','Issued','Accepted by WhatsApp']);
  assert.equal(await timeline.locator('li.timeline-waiting b').textContent(),'Delivered to the phone');
  await page.screenshot({path:'mobile-invoice-e2e.png',fullPage:true});
  pass('390px owner flow: labels/focus/alignment and single approve, issue & send action');

  const downloadPromise=page.waitForEvent('download');await page.getByRole('link',{name:'Download issued PDF'}).click();
  const downloaded=await downloadPromise;const bytes=new Uint8Array(await readFile(await downloaded.path()));
  assert.deepEqual(bytes,pdf);assert.deepEqual(bytes,deliveredPdf);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),invoice.pdfSha256);
  const openUrl=new URL(await page.getByRole('link',{name:'Open invoice',exact:true}).getAttribute('href'),origin);
  const inline=await context.request.get(openUrl.href);
  assert.equal(inline.status(),200);
  assert.match(inline.headers()['content-disposition'],/^inline;/);
  assert.deepEqual(new Uint8Array(await inline.body()),bytes);
  pass('browser open, download and fake provider use identical immutable branded PDF bytes');
  for (const width of [390,1440]) {
    const previewPage=await context.newPage();
    await previewPage.setViewportSize({width,height:900});
    const bookingUrl=origin+'/staff/booking?id='+fixture.snapshot.booking.id+'&tab=estimate';
    const beforePreview=issuedPdfResponses.length;
    const pdfResponse=previewPage.waitForResponse(response=>new URL(response.url()).pathname==='/staff/invoices/pdf');
    await previewPage.goto(bookingUrl);
    const canvas=previewPage.locator('.estimate-pdf-preview canvas');
    await previewPage.locator('.estimate-pdf-preview').scrollIntoViewIfNeeded();
    await canvas.waitFor({timeout:10000});
    assert.equal((await pdfResponse).status(),200);
    assert.equal(issuedPdfResponses.length,beforePreview+1);
    assert.deepEqual(new Uint8Array(issuedPdfResponses.at(beforePreview)),bytes);
    assert(await canvas.evaluate(el=>{
      const pixels=el.getContext('2d').getImageData(Math.floor(el.width/2),0,1,el.height).data;
      const top=Math.floor(el.height*.09)*4,body=Math.floor(el.height*.71)*4;
      return el.height>el.width&&pixels[top]<80&&pixels[body]>235;
    }));
    assert.equal(await previewPage.locator('#owner-editor').count(),0);
    assert.equal(await previewPage.locator('#estimate .owner-invoice-workflow').count(),1);
    assert.equal(await previewPage.locator('#estimate .estimate-pdf-preview').count(),1);
    assert.equal(await previewPage.getByRole('link',{name:'Download issued PDF',exact:true}).count(),1);
    assert(await previewPage.getByText('Accepted by WhatsApp',{exact:true}).first().isVisible());
    await previewPage.evaluate(()=>document.fonts.ready);
    await previewPage.locator('.estimate-review').screenshot({path:'mobile-invoice-preview-'+width+'.png'});
    await previewPage.close();
  }
  const denied=await browser.newContext();
  assert.equal((await denied.request.get(origin+'/staff/invoices/pdf?id='+invoice.id)).status(),403);
  assert.equal((await denied.request.get(openUrl.href)).status(),403);
  assert.equal((await denied.request.get(origin+'/staff/draft/saved.pdf?id='+fixture.snapshot.booking.id)).status(),403);
  await denied.close();
  pass('phone and desktop staff previews paint the immutable PDF; unauthenticated PDF request denied');

  const post=async action=>context.request.post(origin+'/staff/invoices/'+action,{headers:{Origin:origin},form:{id:invoice.id,confirmed:'true'},maxRedirects:0});
  for(const action of ['issue','send','send'])assert.equal((await post(action)).status(),303);
  assert.equal(effects.issues,1);assert.equal(effects.queued,1);assert.equal(effects.provider,1);
  pass('duplicate issue/send POSTs preserve one PDF and one provider action');

  const beforeIssueOnly={...effects};
  const whatsappSettings=['APEX_INVOICE_WHATSAPP_ENABLED','WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_GRAPH_VERSION','APEX_INVOICE_WHATSAPP_TEMPLATE'];
  const savedWhatsapp=Object.fromEntries(whatsappSettings.map(key=>[key,env[key]]));
  for(const key of whatsappSettings)delete env[key];
  try{
    reset();await goReview();
    assert.equal(await page.getByLabel('Consenting WhatsApp number').count(),0);
    assert.equal(await page.getByRole('button',{name:'Approve & send invoice',exact:true}).count(),0);
    const forbidden=await context.request.post(origin+'/staff/invoices/approve',{headers:{Origin:origin},
      form:{id:fixture.snapshot.booking.id,revision:'1',confirmed:'true',intent:'issue_and_send'},
      maxRedirects:0});
    assert.equal(forbidden.status(),503);
    assert.deepEqual(effects,beforeIssueOnly);
    await confirm();await submit('Approve & issue');
    assert.equal(invoice.status,'issued');
    assert.equal(invoice.snapshot.deliveryRequested,false);
    assert.equal(invoice.snapshot.consent,undefined);
    assert.equal((await post('send')).status(),503);

    reset();
    env.APEX_INVOICE_ISSUANCE_ENABLED='false';
    await goReview();
    assert.equal(await page.getByRole('button',{name:'Approve & issue',exact:true}).count(),0);
    await confirm();await submit('Approve');
    assert.equal(invoice.status,'approved');
    assert.equal((await post('issue')).status(),503);
    env.APEX_INVOICE_ISSUANCE_ENABLED='true';
    await page.reload();
    await confirm();await submit('Issue invoice 2300');
    assert.equal(invoice.status,'issued');
    assert.equal(invoice.snapshot.deliveryRequested,false);
    assert.equal(invoice.snapshot.consent,undefined);
    assert.deepEqual(effects,{...beforeIssueOnly,approvals:beforeIssueOnly.approvals+2,issues:beforeIssueOnly.issues+2});
    pass('approval and separate or combined PDF issuance work without WhatsApp configuration, consent or effects');
  }finally{
    Object.assign(env,savedWhatsapp);
    env.APEX_INVOICE_ISSUANCE_ENABLED='true';
  }

  // Simulate interruption AFTER approval but BEFORE issuance, then exercise
  // the actual recovery form against the frozen intent and recorded consent.
  reset();const recoveryInput={bookingId:fixture.snapshot.booking.id,revision:1,confirmed:true,transportVerified:false,fuelVerified:false,deliveryRequested:true,consent:{phone:'03000000000',purpose:'invoice_pdf',consentedAt:new Date().toISOString(),evidence:'Synthetic recovery consent'}};
  await deps.approveInvoice(env.DATABASE_URL,recoveryInput,owner,{enabled:'true',issuanceEnabled:'true',deliveryEnabled:'true',ownerEmail:owner,bankDetailsJson:JSON.stringify(bank)});
  await page.goto(origin+'/staff/invoices/view?id='+invoice.id);
  assert.equal(await page.getByRole('button',{name:'Issue & send invoice'}).count(),1);
  await confirm();await submit('Issue & send invoice');
  assert.equal(invoice.status,'issued');assert.equal(delivery.state,'provider_accepted');
  pass('interrupted combined approval resumes through Issue & send invoice');

  delivery={state:'failed',attempts:1,updatedAt:new Date().toISOString(),providerMessageId:null,errorKind:'failed'};
  await page.reload();
  const retryButton=page.getByRole('button',{name:'Retry failed delivery'});
  assert.equal(await retryButton.count(),1);
  assert.equal(await retryButton.evaluate(button=>getComputedStyle(button).position),'fixed');
  assert.equal(await retryButton.evaluate(button=>button.form.action.endsWith('/staff/invoices/retry')),true);
  const beforeRetry=effects.provider;await confirm();await submit('Retry failed delivery');
  assert.equal(effects.retries,1);assert.equal(effects.provider,beforeRetry+1);assert.equal(delivery.state,'provider_accepted');
  const openCorrection=()=>page.getByRole('button',{name:'Record a correction',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Record a correction?'});
  const currentDelivery=delivery;
  delivery={...delivery,state:'queued',providerMessageId:null};
  await page.reload();
  await openCorrection();
  assert(await dialog.getByText('Reconcile delivery first',{exact:true}).isVisible());
  assert.equal(await dialog.getByRole('button',{name:'Record correction',exact:true}).count(),0);
  await page.keyboard.press('Escape');
  assert(await page.getByRole('button',{name:'Record a correction',exact:true}).evaluate(el=>el===document.activeElement));
  await openCorrection();
  await dialog.getByRole('link',{name:'Check status',exact:true}).click();
  await page.locator('#queued-invoice-status:focus').waitFor();
  await page.getByRole('button',{name:'Stop queued delivery',exact:true}).click();
  await dialog.getByLabel('Correction reason',{exact:true}).fill('Stop the synthetic queue before dispatch');
  await dialog.getByRole('button',{name:'Review correction',exact:true}).click();
  await dialog.locator('input[name="confirmed"]').check();
  const beforeQueueStop={...effects};
  await submit('Record correction');
  assert.equal(correction?.kind,'cancel');
  assert.deepEqual(effects,beforeQueueStop);
  assert.equal(await page.getByRole('button',{name:'Resume sending',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Stop queued delivery',exact:true}).count(),0);
  correction=null;
  delivery={...currentDelivery,state:'ambiguous',attempts:2,providerMessageId:null,errorKind:'ambiguous'};
  await page.reload();assert.equal(await page.getByRole('button',{name:'Retry failed delivery'}).count(),0);
  await openCorrection();
  assert(await dialog.getByText('Reconcile delivery first',{exact:true}).isVisible());
  await dialog.getByRole('link',{name:'Check status',exact:true}).click();
  await page.locator('#reconcile-delivery:focus').waitFor();
  assert.equal(await dialog.count(),0);
  assert.equal(await page.getByRole('button',{name:'Save reconciliation'}).count(),1);
  await page.getByLabel('Meta evidence confirms that no customer message was sent.').check();
  await page.getByLabel('Reconciliation evidence reference').fill('Synthetic provider lookup reference');
  const beforeRepair=effects.provider;await confirm();await submit('Save reconciliation');
  assert.equal(delivery.state,'failed');assert.equal(effects.reconciliations,1);assert.equal(effects.provider,beforeRepair);
  pass('failed retry and ambiguous reconciliation are distinct; reconciliation never sends');

  const beforeCorrection={...effects};
  await openCorrection();
  await dialog.getByRole('radio',{name:/Record a manual Canva replacement/}).check();
  await dialog.getByLabel('Replacement four-digit number').fill('123');
  await dialog.getByLabel('Private replacement evidence reference').fill('Synthetic evidence reference');
  await dialog.getByLabel('Correction reason',{exact:true}).fill('Synthetic controlled correction only');
  await dialog.getByRole('button',{name:'Review correction',exact:true}).click();
  assert(await dialog.getByLabel('Replacement four-digit number').isVisible());
  await dialog.getByLabel('Replacement four-digit number').fill('2301');
  await dialog.getByRole('button',{name:'Review correction',exact:true}).click();
  assert(await dialog.getByText('Manual Canva replacement 2301',{exact:true}).isVisible());
  assert(await dialog.getByRole('button',{name:'Record correction',exact:true}).isDisabled());
  await dialog.getByRole('button',{name:'Back',exact:true}).click();
  await dialog.getByRole('radio',{name:/Stop future issuance and delivery/}).check();
  await dialog.getByRole('button',{name:'Review correction',exact:true}).click();
  assert(await dialog.getByText('Stop future issuance and delivery.',{exact:true}).isVisible());
  await dialog.locator('input[name="confirmed"]').check();
  await submit('Record correction');
  assert.equal(await page.getByRole('heading',{name:'Recorded correction',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Retry failed delivery',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Record correction',exact:true}).count(),0);
  assert.equal(invoice.status,'issued');assert.deepEqual(effects,beforeCorrection);
  assert.equal(correction.kind,'cancel');
  assert.equal(correction.replacementNumber,undefined);
  assert.equal(await timeline.locator('li:last-child b').textContent(),'Correction recorded');
  pass('controlled correction keeps immutable issued artifact visible and removes further mutation controls');

  const beforeDisabled={...effects};
  env.APEX_INVOICE_WHATSAPP_ENABLED='false';assert.equal((await post('send')).status(),503);
  env.APEX_INVOICE_ISSUANCE_ENABLED='false';assert.equal((await post('issue')).status(),503);
  env.APEX_INVOICE_APPROVAL_ENABLED='false';assert.equal((await post('send')).status(),503);
  assert.deepEqual(effects,beforeDisabled);
  assert.equal(errors.length,0);assert(jwksRequests>0);
  pass('all disabled flags return 503 without persistence/provider effects');
  reset();
  const reviewPage=await context.newPage();
  const reviewResponse=reviewPage.waitForResponse(response=>new URL(response.url()).pathname==='/staff/draft/saved.pdf');
  await reviewPage.goto(origin+'/staff/booking?id='+fixture.snapshot.booking.id+'&tab=estimate');
  await reviewPage.locator('.estimate-pdf-preview').scrollIntoViewIfNeeded();
  await reviewPage.getByRole('img',{name:'Review copy PDF, first page'}).waitFor({timeout:10000});
  assert.equal((await reviewResponse).headers()['x-frame-options'],'DENY');
  assert(await reviewPage.getByRole('link',{name:'Open review copy'}).isVisible());
  assert.equal(await reviewPage.locator('#owner-editor').count(),0);
  await reviewPage.close();
  pass('saved review PDF paints on the estimate tab with the no-frame policy and open link');

  env.APEX_INVOICE_APPROVAL_ENABLED='true';
  const editorPage=await context.newPage();
  editorPage.on('pageerror',error=>errors.push(error));
  const estimateUrl=origin+'/staff/booking?id='+fixture.snapshot.booking.id+'&tab=estimate';
  const editorResponse=await editorPage.goto(estimateUrl);
  assert.match(editorResponse.headers()['content-security-policy'],/connect-src [^;]*\/staff\/invoices\/edit/);
  await editorPage.locator('#estimate #owner-editor #invoice-rows fieldset').first().waitFor();
  assert.equal(await editorPage.locator('form[action="/staff/invoices/approve"]').count(),1);
  await editorPage.getByRole('button',{name:'Add line',exact:true}).click();
  const row=editorPage.locator('#invoice-rows fieldset').last();
  await row.getByLabel('Description').fill('Synthetic inline save');
  await row.getByLabel('Unit price (PKR)').fill('100');
  assert.equal(await editorPage.getByRole('button',{name:'Approve',exact:true}).isVisible(),false);
  assert.equal(await editorPage.getByRole('button',{name:'Save changes',exact:true}).count(),1);
  await Promise.all([editorPage.waitForEvent('load'),editorPage.getByRole('button',{name:'Save changes',exact:true}).click()]);
  assert.equal(fixture.revision,2);
  assert.equal(fixture.snapshot.quote.totalPkr,7600);
  assert.equal(editorPage.url(),estimateUrl);
  env.APEX_INVOICE_OWNER_EMAIL='other@example.test';
  const staffResponse=await editorPage.reload();
  assert.equal(staffResponse.status(),200);
  assert.doesNotMatch(staffResponse.headers()['content-security-policy'],/\/staff\/invoices\/edit/);
  assert.equal(await editorPage.locator('#owner-editor').count(),0);
  assert.equal(await editorPage.locator('form[action="/staff/invoices/approve"]').count(),0);
  env.APEX_INVOICE_OWNER_EMAIL=owner;
  env.APEX_INVOICE_WHATSAPP_ENABLED='true';
  env.APEX_INVOICE_ISSUANCE_ENABLED='true';
  fixture.snapshot.booking.synthetic=true;
  await editorPage.reload();
  await editorPage.getByText('SYNTHETIC · NOT PAYABLE · CUSTOMER DELIVERY BLOCKED',{exact:true}).waitFor();
  assert.equal(await editorPage.getByRole('button',{name:'Approve',exact:true}).count(),1);
  assert.equal(await editorPage.getByRole('button',{name:/Approve &|Send on WhatsApp/}).count(),0);
  await editorPage.close();
  assert.equal(errors.length,0);
  pass('Estimate tab saves owner edits in place and hides owner controls for disabled and staff-only sessions');

  await context.close();console.log('PASS '+groups+' invoice browser groups; synthetic memory/provider fakes only');
}finally{
  if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));globalThis.fetch=originalFetch;
}
