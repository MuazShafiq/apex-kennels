import {createHmac, timingSafeEqual} from 'node:crypto';
import {lastInvoiceNumber,nextInvoiceNumber} from './invoice-number.ts';
import {karachiDay, scheduledCard, type CardDraft} from './rate-card.ts';
import {
  publishRateCard, readBusinessSettings, RateCardMutationError, withdrawRateCard,
} from './rate-card-store.ts';
import {maskedConfiguredPayment, type ApprovalConfig} from './invoice-approval.ts';
import {FUEL_SOURCE, fetchCurrentIslamabadPetrolBaseline} from './islamabad-petrol-rate.ts';
import {isStaffOperationalOwner} from './staff-owner-role.ts';
import {renderStaffNav, staffNavAssets} from './staff-navigation.ts';

type Settings = Awaited<ReturnType<typeof readBusinessSettings>>;
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]!);
const asDate = (value: string) => new Intl.DateTimeFormat('en-GB', {
  dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Karachi',
}).format(new Date(value));
const asEffectiveDay = new Intl.DateTimeFormat('en-GB', {dateStyle:'medium', timeZone:'Asia/Karachi'});
const settingsHeaders = {
  'Content-Type':'text/html; charset=utf-8',
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const fields = [
  ['stdDaily','Standard boarding','PKR',500,50000,1],
  ['cameraDaily','Camera cage','PKR',500,50000,1],
  ['packageDiscount','30-day package discount','PKR',0,200000,1],
  ['kmPerLitre','Fuel economy','km per litre',3,40,.1],
  ['markupPct','Markup on fuel cost','%',0,100,1],
  ['freshnessHours','Route and fuel freshness','hours',1,168,1],
  ['fixedFuelPkr','Fixed fuel price','PKR/L',100,1000,.01],
] as const;

export type BusinessSettingsDeps = {
  read?:typeof readBusinessSettings;
  publish?:typeof publishRateCard;
  withdraw?:typeof withdrawRateCard;
  fetchFuelBaseline?:typeof fetchCurrentIslamabadPetrolBaseline;
};

function csrf(request: Request): string {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  // The assertion remains private. The browser receives only a token scoped
  // to this action and this signed Access session.
  return assertion ? createHmac('sha256', assertion).update('apex-business-settings-csrf-v1').digest('hex') : '';
}

function json(body: unknown, status = 200, headers: Record<string,string> = {}): Response {
  return Response.json(body, {status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
}

function renderBusinessSettings(settings: Settings, email: string, token: string, owner: boolean, invoice: ApprovalConfig): string {
  const {now, current, cards, impact, highestReservedNumber} = settings;
  const scheduled = scheduledCard(cards, now);
  const nextNumber = nextInvoiceNumber(highestReservedNumber);
  const payment = maskedConfiguredPayment(invoice);
  const canPublish = owner && !!token;
  const invoiceOwner = isStaffOperationalOwner(email, invoice.ownerEmail, invoice.additionalOwnerEmails);
  const staffDisplayName = email.split('@')[0].split(/[._+-]+/).filter(Boolean)
    .map(part => part.charAt(0).toLocaleUpperCase('en')+part.slice(1)).join(' ') || 'You';
  const readOnly = canPublish ? '' : ' disabled';
  const help = new Map<string,string>([
    ['packageDiscount','Exactly 30 billed days, either cage, chosen by staff.'],
    ['freshnessHours','Checked within this window before an invoice is issued.'],
  ]);
  const scopeTags = (tags: string[], offWebsite = false) =>
    '<span class="settings-scope" role="list" aria-label="Feeds">'+tags.map(tag=>'<span role="listitem">'+tag+'</span>').join('')
    +(offWebsite?'<span role="listitem" class="settings-scope-neutral">Not on website</span>':'')+'</span>';
  const boardingScope = scopeTags(['Website','/book','Estimates','Invoice drafts']);
  const transportScope = scopeTags(['Estimates','Invoice drafts'],true);
  const invoiceCheckScope = scopeTags(['Invoice checks'],true);
  const fixed = '<span class="settings-fixed">Fixed</span>';
  const input = (field: typeof fields[number]) => {
    const [key,label,unit,min,max,step] = field;
    const boarding = unit==='PKR';
    return '<label class="settings-field" for="'+key+'"><span>'+label+'</span><span class="settings-control'+(boarding?' settings-currency':'')+'">'
      +(boarding?'<span class="settings-prefix" aria-hidden="true">PKR</span>':'')
      +'<input id="'+key+'" name="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'"'
      +' value="'+escapeHtml(current[key])+'" aria-describedby="'+(help.has(key)?key+'-help ':'')+key+'-error" required'+readOnly+'>'
      +'<span aria-hidden="true">'+(boarding?(key==='packageDiscount'?'per dog':'a day'):unit)
      +'</span></span>'+(help.has(key)?'<small id="'+key+'-help" class="settings-help">'+help.get(key)+'</small>':'')
      +'<small id="'+key+'-error" class="settings-error"></small>'
      +(boarding?boardingScope:key==='freshnessHours'?invoiceCheckScope:transportScope)+'</label>';
  };
  const cardDraft:CardDraft = {
    stdDaily:current.stdDaily,cameraDaily:current.cameraDaily,packageDiscount:current.packageDiscount,
    kmPerLitre:current.kmPerLitre,markupPct:current.markupPct,freshnessHours:current.freshnessHours,
    fuelMode:current.fuelMode,fixedFuelPkr:current.fixedFuelPkr,fixedUntil:current.fixedUntil,fixedReason:current.fixedReason,
  };
  const state = {card:cardDraft,latest:Math.max(...cards.map(card=>card.version)),scheduled:scheduled?.version,today:karachiDay(now),impact};
  const history = cards.map(card => '<li><div><strong>Version '+card.version+'</strong>'
    +'<span class="settings-chip">'+(card.withdrawnAt?'Withdrawn':card.version===current.version?'In effect':card.version===scheduled?.version?'Scheduled':'Superseded')+'</span></div>'
    +'<p>'+escapeHtml(card.withdrawnAt?'Was to start '+asDate(card.effectiveFrom):asDate(card.effectiveFrom))+'</p>'
    +'<p>'+escapeHtml(card.summary)+'</p></li>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<meta name="robots" content="noindex,nofollow"><title>Business settings | Apex Kennels</title>'+staffNavAssets
    +'<link rel="stylesheet" href="/site/business-settings.css"><script defer src="/site/business-settings.js"></script></head><body>'
    +renderStaffNav('settings',true,email)
    +'<main class="settings" data-state="'+escapeHtml(JSON.stringify(state))+'" data-csrf="'+escapeHtml(token)+'">'
    +'<header class="settings-title"><div><h1 tabindex="-1">Business settings<span>.</span></h1>'
    +'<p>Rate card version '+current.version+' · in effect since '+escapeHtml(asEffectiveDay.format(new Date(current.effectiveFrom)))+'</p></div>'
    +(canPublish?'<span class="settings-chip">Owner only</span>':'')+'</header>'
    +'<p class="settings-status" role="status"></p>'
    +(canPublish?'':'<p class="settings-notice">Read-only. Only the owner can publish rate cards.</p>')
    +`<section class="settings-reach" aria-label="Where these settings go"><div class="settings-reach-live">
      <h2><i><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"></path></svg></i>Feeds live prices</h2><p class="rd">When a version takes effect, these recalculate from it. Only the numbers change.</p><ul><li><b>Website price figures</b><span>Standard, camera and 30-day package prices on the homepage rate card and on /book</span></li>
        <li><b>/book stay summary</b><span>Boarding subtotal and the 30-day package price, per dog</span></li>
        <li><b>New estimates and unsaved ones</b><span>Boarding lines and the transport charge (fuel economy, markup, fuel price)</span></li>
        <li><b>Invoice drafts not yet approved</b><span>Repriced when the estimate is saved again</span></li>
        <li><b>Stay Log Fact posts</b><span>Prices quoted in posts made after the change</span></li></ul></div><div class="settings-reach-fixed">
      <h2><i><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg></i>Never changes on its own</h2><p class="rd">Edited by the design and website team, or frozen on purpose.</p><ul><li><b>Website wording and layout</b><span>Headlines, descriptions, photos, sections and the booking steps</span></li>
        <li><b>Grooming and billed days</b><span>Free grooming and the billed-day rule are fixed promises, not settings</span></li>
        <li><b>Saved estimates</b><span>Keep their rates until someone saves them again</span></li>
        <li><b>Approved and issued invoices</b><span>Keep the rate card, fuel price and payment details they were issued with</span></li>
        <li><b>Route points</b><span>Kennel entrance and Bawli waypoint, changed only with the developer</span></li></ul></div></section>`
    +'<div class="settings-layout"><nav class="settings-sections" aria-label="Settings sections">'
    +'<a href="#rates" aria-current="location"><span aria-hidden="true">01</span>Rates &amp; packages</a><a href="#transport"><span aria-hidden="true">02</span>Transport</a><a href="#invoices"><span aria-hidden="true">03</span>Invoices &amp; payments</a>'
    +'<a href="#access"><span aria-hidden="true">04</span>Access</a><a href="#history"><span aria-hidden="true">05</span>Change history</a></nav>'
    +'<form class="settings-form" novalidate><section id="rates"><h2>Rates &amp; packages</h2>'
    +'<p>Per dog, per billed day. Website price figures, the booking form, estimates, invoice drafts and Stay Log Fact posts read these.</p><div class="settings-grid">'+fields.slice(0,3).map(input).join('')
    +'<div class="settings-derived" aria-live="polite"><strong>Package prices</strong>'
    +'<div><span>Standard <output id="stdPackage"></output></span><span>Camera cage <output id="cameraPackage"></output></span></div>'+boardingScope+'</div></div>'
    +'<dl class="settings-facts"><dt>Grooming</dt><dd>Free with every stay. A website promise, not a setting.'+fixed+'</dd><dt>Billed days</dt><dd>Arrival and collection both count.'+fixed+'</dd></dl></section>'
    +'<section id="transport"><h2>Transport</h2><p>Charge = total km ÷ fuel economy × fuel price × (1 + markup), rounded up to the whole rupee. Each pickup or drop-off is a full loop from the kennel entrance via Bawli.</p>'
    +'<div class="settings-grid"><div class="settings-field"><span>Vehicle</span><small class="settings-help">Apex van · petrol</small></div>'+fields.slice(3,6).map(input).join('')+'</div>'
    +'<fieldset'+readOnly+'><legend>Fuel price</legend>'+transportScope+'<label><input type="radio" name="fuelMode" value="published"'
    +(current.fuelMode==='published'?' checked':'')+'> <span>Published national petrol rate<small class="settings-help" id="published-fuel" role="status">Checking published rate…</small></span></label>'
    +'<label><input type="radio" name="fuelMode" value="fixed"'+(current.fuelMode==='fixed'?' checked':'')+'> <span>Fixed price<small class="settings-help">Use when the published rate is unavailable or doesn’t apply. Requires a reason and expires at the end of the selected date in Karachi.</small></span></label></fieldset>'
    +'<div class="settings-grid" id="fixed-settings"'+(current.fuelMode==='fixed'?'':' hidden')+'>'+input(fields[6])
    +'<label class="settings-field" for="fixedUntil"><span>End date</span><input id="fixedUntil" name="fixedUntil" type="date" min="'+state.today
    +'" value="'+escapeHtml(current.fixedUntil)+'" aria-describedby="fixedUntil-error"'+readOnly+'><small id="fixedUntil-error" class="settings-error"></small></label>'
    +'<label class="settings-field" for="fixedReason"><span>Reason</span><input id="fixedReason" name="fixedReason" type="text" maxlength="120" value="'
    +escapeHtml(current.fixedReason)+'" aria-describedby="fixedReason-error"'+readOnly+'><small id="fixedReason-error" class="settings-error"></small></label></div>'
    +'<dl class="settings-facts"><dt>Route points</dt><dd>Every saved route keeps the kennel entrance, Bawli waypoint and confirmed gate points it used.</dd><dt>Fuel baseline</dt><dd>National price excluding Islamabad pump freight. Tolls and driver time are excluded.</dd></dl>'
    +'<div class="settings-example"><strong>Worked example · 82.6 km</strong><p id="transport-example" aria-live="polite">Waiting for a fuel price.</p></div></section>'
    +'<section id="invoices"><h2>Invoices &amp; payments</h2><dl>'
    +'<dt>Next invoice number</dt><dd>'+(nextNumber>lastInvoiceNumber?'Sequence exhausted':String(nextNumber).padStart(4,'0')+' · numbers are never reused')+'</dd>'
    +'<dt>Payment details</dt><dd>'+escapeHtml(payment??'Awaiting verified payment details')+'</dd>'
    +'<dt>Invoice approval</dt><dd>'+(invoice.enabled==='true'?'Enabled':'Off')+'</dd>'
    +'<dt>Invoice issuance</dt><dd>'+(invoice.enabled==='true'&&invoice.issuanceEnabled==='true'?'Enabled':'Off')+'</dd>'
    +'<dt>WhatsApp invoice sending</dt><dd>'+(invoice.deliveryEnabled==='true'?'Enabled':'Off')+'</dd></dl>'
    +(canPublish?'<a class="settings-secondary" href="/staff/settings/payment-verification">Replace payment details</a>'
      +'<p>Requires a recent owner sign-in and re-verification.</p>':'')
    +'<p class="settings-example">Issued invoices keep the rate card, fuel price and payment details they were issued with. Corrections are recorded separately.</p></section>'
    +'<section id="access"><h2>Access</h2><div class="settings-access-list">'
    +'<article class="settings-access-role"><h3>'+escapeHtml(staffDisplayName)+' <span class="settings-chip">'+(owner?'Owner':'Staff')+'</span></h3><p>'
    +(owner?'Change business settings, approve and issue invoices, everything staff can do'
      :invoiceOwner?'Manage invoices when the invoice workflow is enabled. Use the Run sheet, estimates and Stay Log Studio.'
      :'Run sheet, bookings, estimates, Stay Log Studio. Sees rates, can’t change them')+'</p></article>'
    +'<article class="settings-access-role"><h3>Front desk <span class="settings-chip">Staff</span></h3>'
    +'<p>Run sheet, bookings, estimates, Stay Log Studio. Sees rates, can’t change them</p></article>'
      +'</div><p class="settings-access-note">People and roles are managed in the staff sign-in system, not here.</p></section>'
    +'<section id="history"><h2>Change history</h2><ul class="settings-history">'+history+'</ul>'
    +(canPublish&&scheduled?'<button type="button" id="withdraw-card" data-version="'+scheduled.version+'">Withdraw version '+scheduled.version+'</button>':'')
    +'</section>'
    +(canPublish?'<div class="settings-bar" hidden><span role="status"></span><button type="button" id="discard">Discard</button>'
      +'<button type="button" id="review">Review and publish</button></div>':'')+'</form></div>'
    +(canPublish?'<dialog id="review-card" aria-labelledby="review-heading"><h2 id="review-heading">Publish rate card version '+(state.latest+1)+'?</h2>'
      +'<table class="settings-diff"><thead><tr><th scope="col">Change</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody id="review-changes"></tbody></table>'
      +'<ul id="review-impact" class="settings-impact"></ul>'
      +(scheduled?'<p>Version '+scheduled.version+' scheduled for '+escapeHtml(asDate(scheduled.effectiveFrom))
        +' will be withdrawn when you publish this. Its version stays in the history.</p>':'')
      +'<fieldset><legend>When it takes effect</legend><label><input type="radio" name="start" value="now" checked> Now</label>'
      +'<label><input type="radio" name="start" value="date"> From a date</label><label for="starts">Effective date in Karachi</label><input id="starts" type="date" disabled></fieldset>'
      +'<label class="settings-check"><input id="confirm-card" type="checkbox"> I’ve checked these figures.</label>'
      +'<p id="publish-result" role="status"></p><div class="settings-dialog-actions"><button type="button" id="cancel">Cancel</button>'
      +'<button type="button" id="publish" aria-disabled="true">Publish</button></div></dialog>':'')
    +'</main></body></html>';
}

function renderPaymentVerification(actor:string,invoice:ApprovalConfig):string {
  const payment = maskedConfiguredPayment(invoice);
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<title>Payment re-verification | Apex Kennels</title>'+staffNavAssets
    +'<link rel="stylesheet" href="/site/business-settings.css"></head><body>'
    +renderStaffNav('settings',true,actor)
    +'<main class="settings"><header class="settings-title"><div><h1>Payment re-verification<span>.</span></h1></div></header>'
    +'<section><h2>Payment recipient</h2><p>'+escapeHtml(payment??'Awaiting verified payment details')+'</p>'
    +'<ol><li>Confirm the replacement HBL recipient and account information with the owner through the private verification channel.</li>'
    +'<li>Have the authorized operator update the protected payment configuration after separate approval.</li>'
    +'<li>Verify the masked recipient in Business Settings before resuming invoice issuance.</li></ol>'
    +'<p>Previously issued invoices retain their original payment details and PDFs.</p>'
    +'<a class="settings-secondary" href="/staff/settings#invoices">Back to invoices and payments</a></section></main></body></html>';
}

export async function handleBusinessSettings(
  request: Request, databaseUrl: string, actor: string, owner: boolean, recent: boolean,
  invoice: ApprovalConfig, readJson: (request:Request, limit?:number)=>Promise<unknown>,
  deps: BusinessSettingsDeps = {},
): Promise<Response> {
  const url = new URL(request.url);
  const token = owner ? csrf(request) : '';
  if (url.pathname === '/staff/settings/fuel-baseline') {
    if (request.method !== 'GET') return json({error:'Method not allowed'},405,{Allow:'GET'});
    const result = await (deps.fetchFuelBaseline ?? fetchCurrentIslamabadPetrolBaseline)();
    if (!result.ok) return json({error:'Published petrol rate unavailable'},503);
    const {pricePkrPerLitre,effectiveDate,retrievedAt} = result.rate;
    return json({pricePkrPerLitre,effectiveDate,retrievedAt,attribution:FUEL_SOURCE.attribution});
  }
  if (url.pathname === '/staff/settings/payment-verification') {
    if (request.method !== 'GET') return json({error:'Method not allowed'},405,{Allow:'GET'});
    if (!owner || !recent || !token) return json({error:'Sign in again as the owner to verify payment details.'},403);
    return new Response(renderPaymentVerification(actor,invoice),{headers:settingsHeaders});
  }
  if (url.pathname === '/staff/settings') {
    if (request.method !== 'GET') return json({error:'Method not allowed'},405,{Allow:'GET'});
    try {
      const settings = await (deps.read ?? readBusinessSettings)(databaseUrl);
      return new Response(renderBusinessSettings(settings,actor,token,owner,invoice),{headers:settingsHeaders});
    } catch { return json({error:'Business settings unavailable'},503); }
  }
  const publish = url.pathname === '/staff/settings/rate-cards';
  const withdrawal = /^\/staff\/settings\/rate-cards\/([1-9]\d{0,9})\/withdraw$/.exec(url.pathname);
  if (!publish && !withdrawal) return json({error:'Not found'},404);
  if (request.method !== 'POST') return json({error:'Method not allowed'},405,{Allow:'POST'});
  if (!owner || !recent) return json({error:'Sign in again as the owner to publish rates.'},403);
  const sent = request.headers.get('X-Apex-Settings-CSRF') ?? '';
  if (request.headers.get('Origin') !== url.origin || !token || !/^[a-f0-9]{64}$/.test(sent)
    || !timingSafeEqual(Buffer.from(sent),Buffer.from(token))) return json({error:'Reload Business settings and try again.'},403);
  if (request.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase() !== 'application/json') {
    return json({error:'JSON required'},415);
  }
  let body:unknown;
  try { body = await readJson(request,4096); }
  catch { return json({error:'Check the publishing fields.'},422); }
  try {
    if (publish) return json(await (deps.publish ?? publishRateCard)(databaseUrl,actor,body));
    const version = Number(withdrawal![1]);
    if (version > 2147483647 || !body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) {
      return json({error:'Invalid withdrawal'},422);
    }
    return json(await (deps.withdraw ?? withdrawRateCard)(databaseUrl,actor,version));
  } catch (error) {
    if (error instanceof RateCardMutationError) return json({code:error.code,error:error.message,errors:error.fields},error.status);
    return json({error:'Business settings unavailable'},503);
  }
}
