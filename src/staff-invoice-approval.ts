import type {InvoiceCorrection} from './invoice-correction.ts';
import {APEX_STAFF_BRAND,APEX_STAFF_THEME_CSS} from './apex-brand.ts';
import type {ReviewSnapshot,SavedReview} from './staff-saved-review.ts';
import type {ApprovedInvoice} from './invoice-approval.ts';
import type {InvoiceDelivery} from './invoice-delivery-store.ts';
import {invoiceOwnerPageStyles,ownerInvoicePanelStyles} from './staff-invoice-approval-css.ts';
export {ownerInvoicePanelStyles} from './staff-invoice-approval-css.ts';

type InvoicePage={saved?:SavedReview;invoice?:ApprovedInvoice;correction?:InvoiceCorrection;delivery?:InvoiceDelivery;
  paymentSummary?:string;approvalEnabled:boolean;issuanceEnabled:boolean;sendEnabled:boolean};

const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(amount:number)=>amount.toLocaleString('en-PK');
const pkr=(amount:number)=>'PKR '+money(amount);
const hidden=(name:string,value:string)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
const check=(name:string,text:string,required=false)=>'<label class="check"><input type="checkbox" name="'+name+'" value="true"'+
  (required?' required':'')+'><span>'+text+'</span></label>';
const field=(name:string,text:string,extra='')=>'<label class="field" for="'+name+'">'+text+'</label><input id="'+name+'" name="'+name+'" '+extra+'>';
const syntheticWarning='<p class="invoice-message warn" role="status"><strong>SYNTHETIC · NOT PAYABLE · CUSTOMER DELIVERY BLOCKED</strong></p>';
const status=(label:string,tone:string)=>'<span class="invoice-chip '+tone+'">'+label+'</span>';
const timeFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
  hourCycle:'h23',timeZone:'Asia/Karachi'});
function time(value?:string):string{
  const date=new Date(value??'');
  return Number.isFinite(date.getTime())?'<time datetime="'+date.toISOString()+'">'+esc(timeFormat.format(date))+'</time>':'';
}
function form(action:string,id:string,body:string,button:string,intent='approve_only'):string{
  return '<form method="post" action="/staff/invoices/'+action+'"'+(action==='retry'?' class="retry-form"':'')+'>'+
    hidden('id',id)+body+'<button type="submit"'+(action==='approve'?' name="intent" value="'+intent+'"':'')+'>'+button+'</button></form>';
}
function quoteLines(quote:ReviewSnapshot['quote']):string{
  const rows=quote.lines.map(line=>'<li><span><strong>'+esc(line.label)+'</strong><small>'+money(line.quantity)+
    ' × '+pkr(line.unitPricePkr)+'</small></span><b>'+pkr(line.totalPkr)+'</b></li>');
  rows.push(...quote.discounts.map(discount=>'<li><strong>'+esc(discount.label)+'</strong><b>−'+pkr(discount.amountPkr)+'</b></li>'));
  return '<ul class="quote-lines">'+rows.join('')+'</ul>';
}
function quoteTotals(quote:ReviewSnapshot['quote'],source:ReviewSnapshot['quote']):string{
  const discount=quote.subtotalPkr-quote.totalPkr;
  const difference=quote.totalPkr-source.totalPkr;
  const change=difference>0?'+':difference<0?'−':'';
  return '<dl><dt>Lines</dt><dd>'+pkr(quote.subtotalPkr)+'</dd><dt>Discounts</dt><dd>'+
    (discount?'−':'')+pkr(discount)+'</dd><dt class="final">Final total</dt><dd class="final">'+pkr(quote.totalPkr)+
    '</dd><dt>Calculated estimate</dt><dd>'+pkr(source.totalPkr)+'</dd><dt>Difference</dt><dd class="variance">'+
    change+pkr(Math.abs(difference))+'</dd></dl>';
}
function evidence(review:ReviewSnapshot,revision:number):string{
  const source=review.ownerOverride?.sourceQuote??review.quote;
  const calculations=source.lines.map(l=>'<li>'+esc(l.label)+' · '+money(l.quantity)+' × '+pkr(l.unitPricePkr)+'</li>');
  calculations.push(...source.discounts.map(d=>'<li>'+esc(d.label)+' · −'+pkr(d.amountPkr)+'</li>'));
  let result='<section class="calc-evidence"><h3>Calculation evidence</h3><p>Saved calculation · never edited</p><ul>'+
    calculations.join('')+'<li>Rate card · '+esc(review.rateVersion)+'</li><li>Saved review · revision '+revision+'</li></ul>';
  if(review.transport){
    const {route,fuelRate}=review.transport;
    const fuel=review.pricingSnapshot?.transport?.fuel;
    const price=fuel?.pkrPerLitre??fuelRate?.pricePkrPerLitre;
    const note=fuel?.note??fuelRate?.geographicBasis;
    result+='<details><summary>Route and fuel evidence</summary><p>Service · '+esc(review.transportService??'missing; refresh estimate')+
      '. Total driven · '+route.totalDrivenKm+' km. First loop · '+route.loopDistanceKm+' km'+
      (route.dropoffLoopDistanceKm!==undefined?' · drop-off loop '+route.dropoffLoopDistanceKm+' km':'')+'.</p>'+
      '<p>Customer entrance · '+route.customerPin.lat+', '+route.customerPin.lon+
      (route.dropoffPin?' · Drop-off entrance · '+route.dropoffPin.lat+', '+route.dropoffPin.lon:'')+'</p><p>'+
      esc(review.transportLocationSource==='staff_confirmed'?'Staff-confirmed entrance for a legacy Form booking.':
        review.transportLocationSource==='customer_record'?'Customer-confirmed booking location.':'Entrance evidence missing. Refresh the estimate.')+'</p>';
    if(price!==undefined)result+='<p>Fuel · '+pkr(price)+' per litre. Effective '+esc(fuel?.effective??fuelRate?.effectiveDate??'')+
      '. Checked '+esc(fuel?.checkedAt??fuelRate?.retrievedAt??'')+'. '+esc(note??'')+'</p>';
    if(fuelRate)result+='<p>Source · '+esc(fuelRate.sourceUrl)+'</p>';
    result+='</details>';
  }
  return result+'</section>';
}
function ownerEditor(saved:SavedReview):string{
  const review=saved.snapshot,source=review.ownerOverride?.sourceQuote??review.quote;
  const edited=Boolean(review.ownerOverride);
  return '<section class="invoice-card" id="owner-editor" data-booking="'+esc(review.booking.id)+'" data-revision="'+saved.revision+'">'+
    '<div class="section-heading"><h2>Owner invoice</h2><span class="invoice-chip '+(edited?'ok':'info')+'" id="editor-state" '+
    'data-saved-label="'+(edited?'Saved · ready for approval':'Calculated')+'">'+(edited?'Saved · ready for approval':'Calculated')+'</span></div>'+
    '<p class="muted">Add, remove, edit and reorder lines and discounts before approval.'+
    (edited?' Saved revision '+saved.revision+' · '+time(saved.updatedAt)+'.':'')+'</p>'+
    '<noscript><p>JavaScript is required to edit invoice rows. You can still review the saved PDF.</p></noscript>'+
    '<input type="hidden" id="editor-current" value="'+esc(JSON.stringify(review.quote))+'">'+
    '<input type="hidden" id="editor-defaults" value="'+esc(JSON.stringify(source))+'">'+
    '<p class="invoice-message warn" id="edit-error" role="alert" tabindex="-1" hidden></p>'+
    '<div class="editor-grid"><div class="editor-lines"><h3>Invoice lines</h3><div class="invoice-row-key" aria-hidden="true">'+
    '<span></span><span>Line</span><span>Qty</span><span>Price</span><span>Amount</span><span></span></div>'+
    '<div id="invoice-rows"></div><button type="button" class="secondary" id="add-invoice-row">Add line</button>'+
    '<h3>Discounts</h3><div id="invoice-discounts"></div>'+
    '<button type="button" class="secondary" id="add-invoice-discount">Add discount</button></div>'+
    '<aside class="editor-side"><section class="invoice-totals" aria-label="Final invoice totals">'+
    '<div id="invoice-live-preview" role="status" aria-live="polite">'+quoteTotals(review.quote,source)+'</div></section>'+
    evidence(review,saved.revision)+'</aside></div>'+
    '<p id="edit-status" role="status"></p><div class="editor-actions" id="editor-actions" hidden>'+
    '<span><strong>Unsaved changes</strong><small id="edit-total"></small></span>'+
    '<button type="button" class="editor-undo" id="undo-invoice-edit">Undo</button>'+
    '<button type="button" id="save-invoice-edit">Save changes</button></div>'+
    '<div class="editor-foot"><button type="button" class="quiet" id="reset-invoice-edit" hidden>Reset to calculated estimate</button>'+
    (review.ownerOverride?.previousQuote?'<button type="button" class="quiet" id="undo-saved-invoice-edit">Undo last saved edit</button>':'')+'</div>'+
    (edited?'<details><summary>Recent owner edits</summary><ol>'+
      review.ownerOverride!.history.map(h=>'<li>Revision '+h.revision+' · '+esc(h.action)+' · '+esc(h.actor)+' · '+time(h.at)+' · '+pkr(h.totalPkr)+'</li>').join('')+
      '</ol></details>':'')+'</section>';
}
function approvePanel(review:ReviewSnapshot,revision:number,data:InvoicePage,includePayment=false):string{
  const canIssue=data.issuanceEnabled&&!review.booking.synthetic;
  const canRecordConsent=data.sendEnabled&&!review.booking.synthetic;
  let content='<section class="invoice-card" id="approval-panel"><h2>Invoice approval</h2>'+
    '<p>Approval assigns the next invoice number and freezes the prices and payment recipient. Sign in recently to complete this action.</p>'+
    (includePayment?'<p>Payment recipient · '+esc(data.paymentSummary??'Secure HBL configuration must be checked before approval.')+'</p>':'');
  if(!data.approvalEnabled)return content+'<p class="invoice-message warn" role="status">Invoice approval is disabled.</p></section>';
  content+='<p class="invoice-message warn" id="approve-unsaved" hidden>Save or undo your invoice changes first.</p>'+
    form('approve',review.booking.id,hidden('revision',String(revision))+'<p id="approve-reason">'+
      (review.booking.synthetic?'Review only.':!canIssue?'The invoice stays approved until issuance is available.':
        canRecordConsent?'No WhatsApp agreement recorded for this invoice.':'WhatsApp delivery is disabled.')+
      '</p><p class="invoice-message ok" id="approve-ready" role="status" hidden>Review complete. Approval rechecks the current booking, saved revision and payment setup.</p>'+
      (review.transport?check('transportVerified','I checked the actual kennel entrance, Bawli approach and customer entrances, including both driving loops.',true)+
        check('fuelVerified','I verified this saved fuel price with its date and source, and checked exceptions.',true):'')+
      (canRecordConsent?'<fieldset><legend>Customer WhatsApp consent</legend><p>Record explicit consent to receive this invoice PDF. Leave all three fields blank for approval without delivery.</p>'+
        field('phone','Consenting WhatsApp number','type="tel" autocomplete="off" maxlength="24"')+
        field('consentedAt','Consent time (UTC ISO timestamp)','placeholder="YYYY-MM-DDThh:mm:ssZ" maxlength="30"')+
        field('evidence','Consent evidence reference','maxlength="200" autocomplete="off"')+'</fieldset>':'')+
      check('confirmed','I reviewed this exact saved revision and payment recipient.'+
        (canIssue&&canRecordConsent?' If I choose to send, I authorize sending the immutable PDF to the explicitly consenting recipient.':''),true),
      canIssue?'Approve &amp; issue':'Approve',canIssue?'issue_only':'approve_only');
  return content+'</section>';
}
function timeline(invoice:ApprovedInvoice,data:InvoicePage):string{
  const delivery=data.delivery;
  const state=delivery?.state;
  const accepted=state==='provider_accepted'||state==='delivered'||Boolean(delivery?.providerMessageId);
  const unknown=state==='ambiguous'||state==='sending';
  const stopped=state==='queued'&&Boolean(data.correction);
  const current=stopped?'Queued delivery stopped':state==='queued'?'Queued':state==='sending'?'Sending':state==='ambiguous'?'Delivery unknown':
    state==='failed'?'Not delivered':state==='delivered'?'Delivered':accepted?'Sent · awaiting delivery confirmation':
    invoice.status==='issued'?'Issued':'Approved';
  const tone=state==='failed'?'danger':unknown?'warn':state==='delivered'?'ok':'info';
  const step=(label:string,stepTone:'done'|'waiting'|'unknown'|'failed',note:string,at?:string)=>
    '<li class="timeline-'+stepTone+'"><span class="step-dot" aria-hidden="true">'+
    (stepTone==='done'?'✓':stepTone==='unknown'?'?':stepTone==='failed'?'×':'')+'</span><span><b>'+label+
    '</b><small>'+[note,time(at)].filter(Boolean).join(' · ')+'</small></span></li>';
  const deliveryNote=stopped?'Stopped before dispatch':state==='delivered'?'Confirmed':state==='failed'?'Not delivered':state==='ambiguous'?'Check status first':
    state==='sending'?'Sending':state==='queued'?'Queued':'Awaiting confirmation';
  const waitingIssue=invoice.snapshot.review.booking.synthetic?'Review only':'Awaiting issuance';
  const showDelivery=data.sendEnabled||Boolean(delivery)||Boolean(invoice.snapshot.consent);
  return '<div class="section-heading"><h2 id="delivery-heading">Invoice delivery</h2>'+status(current,tone)+'</div>'+
    '<ol class="delivery-timeline">'+step('Approved','done','',invoice.snapshot.approvedAt)+
    step('Issued',invoice.status==='issued'?'done':'waiting',invoice.status==='issued'?'':waitingIssue,invoice.issuedAt)+
    (showDelivery?step('Accepted by WhatsApp',accepted?'done':unknown?'unknown':state==='failed'?'failed':'waiting',
      accepted?'':unknown?'Awaiting reconciliation':state==='failed'?'Acceptance not recorded':'Awaiting acceptance',
      state==='provider_accepted'?delivery?.updatedAt:undefined)+
      step('Delivered to the phone',state==='delivered'?'done':unknown?'unknown':state==='failed'?'failed':'waiting',
        deliveryNote,state==='delivered'||state==='failed'?delivery?.updatedAt:undefined):'')+
    (data.correction?step('Correction recorded','done','',data.correction.createdAt):'')+'</ol>'+
    (delivery?'<p class="muted">Delivery attempts · '+delivery.attempts+' of 3'+
      (delivery.errorKind?' · '+esc(delivery.errorKind):'')+'</p>':'');
}
function deliveryPanel(invoice:ApprovedInvoice,data:InvoicePage):string{
  const state=data.delivery?.state;
  let content='<section class="invoice-card" aria-labelledby="delivery-heading">'+timeline(invoice,data);
  if(invoice.status==='issued'){
    const id=encodeURIComponent(invoice.id);
    content+='<p class="invoice-links"><a class="secondary" href="/staff/invoices/open.pdf?id='+id+
      '" target="_blank" rel="noopener">Open invoice</a><a class="quiet" href="/staff/invoices/pdf?id='+id+'">Download issued PDF</a></p>';
  }
  if(data.correction)return content+'</section>';
  if(state==='queued')content+='<section id="queued-invoice-status" tabindex="-1">'+
    '<h3>Queued delivery</h3><p>If delivery is still queued, you can stop it before it sends.</p>'+
    '<button type="button" class="quiet" id="stop-queued-invoice" hidden>Stop queued delivery</button></section>';
  if(invoice.status==='approved'){
    if(invoice.snapshot.review.booking.synthetic)content+='<p>Synthetic approvals cannot be issued.</p>';
    else if(!data.issuanceEnabled||invoice.snapshot.deliveryRequested&&!data.sendEnabled)content+=
      '<p class="invoice-message warn">'+(!data.issuanceEnabled?'Invoice issuance is disabled.':'WhatsApp delivery is disabled. The approved delivery intent is saved.')+
      '</p><button type="button" disabled>'+(invoice.snapshot.deliveryRequested?'Issue &amp; send invoice':'Issue invoice '+esc(invoice.snapshot.invoiceNumber))+'</button>';
    else content+=form('issue',invoice.id,check('confirmed',invoice.snapshot.deliveryRequested?
      'Continue issuance and WhatsApp delivery using the frozen snapshot and recorded consent.':
      'Issue the PDF from this approved snapshot and securely configured payment details.',true),
      invoice.snapshot.deliveryRequested?'Issue &amp; send invoice':'Issue invoice '+esc(invoice.snapshot.invoiceNumber));
    return content+'</section>';
  }
  const consent=invoice.snapshot.consent;
  if(invoice.snapshot.review.booking.synthetic)return content+'</section>';
  if(!consent){
    if(data.sendEnabled)content+='<p>No WhatsApp agreement is recorded for this invoice. Download the PDF to share it directly.</p>';
    return content+'</section>';
  }
  content+='<p>Invoice PDF consent recorded '+time(consent.consentedAt)+' · WhatsApp number ending '+esc(consent.phone.slice(-4))+'.</p>';
  if(!data.sendEnabled)content+='<p class="invoice-message warn">Customer WhatsApp delivery is disabled.</p>'+
    (state==='queued'?'<button type="button" disabled>Resume sending</button>':'');
  else if(!state||state==='queued')content+=form('send',invoice.id,check('confirmed',
    'Send this issued invoice PDF to the explicitly consenting recipient.',true),state==='queued'?'Resume sending':'Send on WhatsApp');
  else if(state==='failed'&&!data.delivery?.providerMessageId&&(data.delivery?.attempts??3)<3)content+=form('retry',invoice.id,
    check('confirmed','I checked the reported failure and confirm a safe retry.',true),'Retry failed delivery');
  else if(state==='failed')content+='<p class="invoice-message warn">Check Meta failure evidence with the owner before taking another action.</p>';
  if(state==='ambiguous'||state==='sending')content+='<section id="reconcile-delivery" tabindex="-1">'+
    '<h3>Check delivery status</h3><p>Check the outcome against Meta records. Wait at least two minutes after a send begins. Keep one delivery channel while the outcome remains unknown.</p>'+
    form('reconcile',invoice.id,field('messageId','Confirmed Meta message ID (leave blank only if definitely not sent)','maxlength="506" autocomplete="off"')+
      check('confirmedNotSent','Meta evidence confirms that no customer message was sent.')+
      field('evidence','Reconciliation evidence reference','required maxlength="200" autocomplete="off"')+
      check('confirmed','I checked Meta records and confirm exactly one reconciliation outcome. This action does not resend.',true),'Save reconciliation')+'</section>';
  return content+'</section>';
}
function correctionPanel(invoice:ApprovedInvoice,data:InvoicePage):string{
  const number=esc(invoice.snapshot.invoiceNumber);
  const correction=data.correction;
  if(correction)return '<section class="invoice-card correction-record"><div class="section-heading"><h2>Recorded correction</h2>'+
    status('Original '+number+' unchanged','neutral')+'</div>'+
    '<p><strong>'+(correction.kind==='cancel'?'Future issuance and delivery cancelled':'Manual Canva replacement '+esc(correction.replacementNumber??''))+'</strong></p>'+
    '<p>'+esc(correction.reason)+' · '+esc(correction.actor)+' · '+time(correction.createdAt)+'</p>'+
    (correction.replacementReference?'<p>Private replacement evidence · '+esc(correction.replacementReference)+'</p>':'')+'</section>';
  const state=data.delivery?.state;
  const queued=state==='queued';
  const unknown=state==='sending'||state==='ambiguous';
  const reconcile=Boolean(invoice.snapshot.consent)&&(state==='sending'||state==='ambiguous');
  const replacement=invoice.status==='issued';
  return '<section class="invoice-card correction-entry"><h2>Corrections</h2>'+
    '<p>The original invoice, its number and its PDF stay unchanged.</p>'+
    '<button type="button" class="quiet" id="open-correction" hidden>Record a correction</button>'+
    '<dialog class="correction-dialog" id="correction-dialog" aria-labelledby="correction-title"><h2 id="correction-title">Record a correction?</h2>'+
    (queued||unknown?'<div id="correction-blocked"><p class="invoice-message warn"><strong>Reconcile delivery first</strong><br>Check invoice '+number+
      '’s '+(queued?'queued':'unconfirmed')+' delivery before recording a correction.</p><div class="dialog-actions">'+
      '<button type="button" class="secondary" data-close-correction>Close</button><a class="action" href="'+
      (queued?'#queued-invoice-status':reconcile?'#reconcile-delivery':'/staff/invoices/view?id='+encodeURIComponent(invoice.id))+
      '" id="check-correction-status">Check status</a></div></div>':'')+
    (unknown?'':'<form method="post" action="/staff/invoices/correct"'+(queued?' hidden':'')+'>'+hidden('id',invoice.id)+
      '<div id="correction-entry"><p>Choose what happened.</p><fieldset class="correction-options"><legend>Correction type</legend>'+
      '<label><input type="radio" name="kind" value="cancel" checked><span><strong>Stop future issuance and delivery</strong><small>Keep the original record.</small></span></label>'+
      (replacement?'<label><input type="radio" name="kind" value="replace"><span><strong>Record a manual Canva replacement</strong><small>Use a separate invoice and number.</small></span></label>':'')+
      '</fieldset><div id="correction-replacement" hidden>'+
      (replacement?field('replacementNumber','Replacement four-digit number','pattern="[0-9]{4}" inputmode="numeric" maxlength="4" disabled')+
      field('replacementReference','Private replacement evidence reference','maxlength="200" autocomplete="off" disabled'):'')+
      '</div><label class="field" for="reason">Correction reason</label><textarea id="reason" name="reason" rows="3" required maxlength="200"></textarea>'+
      '<div class="dialog-actions"><button type="button" class="secondary" data-close-correction>Cancel</button>'+
      '<button type="button" id="review-correction">Review correction</button></div></div>'+
      '<div id="correction-review" hidden><h3 tabindex="-1">Review correction</h3><p id="correction-summary"></p>'+
      '<p class="correction-reason"></p><ul class="correction-effects"><li>Original '+number+' and its PDF stay unchanged.</li>'+
      '<li>Any WhatsApp message already sent stays with its recipient.</li><li>This records the correction without a new PDF or customer message.</li>'+
      '<li id="correction-numbering" hidden>The next invoice number follows the recorded replacement.</li></ul>'+
      check('confirmed','I’ve checked this. A correction can’t be edited afterwards.',true)+
      '<div class="dialog-actions"><button type="button" class="quiet" data-close-correction>Cancel</button>'+
      '<button type="button" class="secondary" id="edit-correction">Back</button>'+
      '<button type="submit" disabled>Record correction</button></div></div></form>')+'</dialog></section>';
}

const ownerInvoiceScript='<script src="/book/owner-invoice-editor.js" defer></script>';

export function renderOwnerInvoiceEditorPanel(data:Omit<InvoicePage,'saved'|'invoice'|'correction'|'delivery'>&{saved:SavedReview}):string{
  if(!data.approvalEnabled)return '';
  const {saved}=data;
  return '<div class="owner-invoice-workflow">'+(saved.snapshot.booking.synthetic?syntheticWarning:'')+ownerEditor(saved)+approvePanel(saved.snapshot,saved.revision,data,true)+'</div>'+ownerInvoiceScript;
}

function invoiceSummary(data:InvoicePage,review:ReviewSnapshot,revision:number,preview?:string):string{
  const {invoice,saved}=data;
  const source=review.ownerOverride?.sourceQuote??review.quote;
  const payment=invoice?.snapshot.payment;
  const paymentText=payment?payment.bank+' · '+payment.accountTitle+' · account ending '+payment.accountNumber.slice(-4):
    data.paymentSummary??'Secure HBL configuration must be checked before approval.';
  const editor=!invoice&&saved&&data.approvalEnabled;
  return '<section class="invoice-card invoice-summary"><div class="section-heading"><h2>'+
    (invoice?'Approved snapshot':'Saved estimate')+'</h2>'+
    (invoice?status('Approved snapshot · locked','neutral'):status('Revision '+revision,'info'))+'</div>'+
    (invoice?'<p class="invoice-message neutral">Lines, discounts and the total are locked to invoice '+esc(invoice.snapshot.invoiceNumber)+'.</p>':'')+
    '<p>Payment recipient · '+esc(paymentText)+'</p>'+
    (preview?'<p><a class="quiet" href="'+preview+'">Review '+(invoice?'frozen':'saved')+' estimate PDF</a></p>':'')+
    (editor?'':'<div class="editor-grid"><div>'+quoteLines(review.quote)+'</div><aside class="editor-side">'+
      '<section class="invoice-totals" aria-label="Final invoice totals">'+quoteTotals(review.quote,source)+'</section>'+
      evidence(review,revision)+'</aside></div>')+'</section>';
}

export function renderOwnerInvoiceLockedPanel(data:Omit<InvoicePage,'saved'>&{invoice:ApprovedInvoice}):string{
  if(!data.approvalEnabled)return '';
  const {invoice}=data;
  return '<div class="owner-invoice-workflow">'+(invoice.snapshot.review.booking.synthetic?syntheticWarning:'')+invoiceSummary(data,invoice.snapshot.review,invoice.snapshot.reviewRevision)+
    deliveryPanel(invoice,data)+correctionPanel(invoice,data)+'</div>'+(data.correction?'':ownerInvoiceScript);
}

export function renderInvoiceApprovalPage(data:InvoicePage):string{
  const {saved,invoice}=data;
  const review=invoice?.snapshot.review??saved?.snapshot;
  if(!review)throw new Error('Missing invoice review');
  const revision=invoice?.snapshot.reviewRevision??saved!.revision;
  const id=review.booking.id;
  const title=invoice?'Invoice '+esc(invoice.snapshot.invoiceNumber):'Owner invoice';
  const preview=invoice?'/staff/invoices/preview.pdf?id='+encodeURIComponent(invoice.id):'/staff/draft/saved.pdf?id='+encodeURIComponent(id);
  const editor=!invoice&&saved&&data.approvalEnabled;
  const booking='/staff/booking?id='+encodeURIComponent(id)+'&amp;tab=estimate';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta name="robots" content="noindex,nofollow"><title>Apex | '+title+'</title><style>'+APEX_STAFF_THEME_CSS+ownerInvoicePanelStyles+invoiceOwnerPageStyles+
    '</style></head><body><main class="owner-invoice-page owner-invoice-workflow"><nav aria-label="Staff">'+APEX_STAFF_BRAND+'<a class="quiet" href="'+booking+'">Estimate &amp; invoice</a></nav>'+
    '<header class="invoice-heading"><div><p>Estimate &amp; invoice</p><h1>'+title+'</h1><p>'+esc(review.booking.petNames)+
    ' · '+esc(review.booking.customerName)+'</p><p>'+esc(review.booking.startDate)+' → '+esc(review.booking.endDate)+'</p></div>'+
    '<strong>'+pkr(review.quote.totalPkr)+'</strong></header>'+
    (review.booking.synthetic?syntheticWarning:'')+
    invoiceSummary(data,review,revision,preview)+
    (editor?ownerEditor(saved):'')+(invoice?deliveryPanel(invoice,data)+correctionPanel(invoice,data):approvePanel(review,revision,data))+
    '</main>'+((editor||invoice&&!data.correction)?ownerInvoiceScript:'')+'</body></html>';
}
