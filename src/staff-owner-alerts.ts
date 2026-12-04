import {renderStaffNav,staffNavAssets} from './staff-navigation.ts';
import type {OwnerAlertFilter,OwnerAlertPage,OwnerAlertRow} from './owner-alert-store.ts';

const queuePath='/staff/owner-alerts';
const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const filters=[['open','Open'],['delivered','Delivered'],['all','All']] as const;
const statusLabels={
  queued:['neutral','Queued'],
  sending:['info','Sending'],
  provider_accepted:['info','Accepted · delivery unconfirmed'],
  delivered:['success','Delivered'],
  failed:['danger','Not delivered'],
  ambiguous:['warning','Delivery unknown'],
} as const;
const dateFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

function stamp(value?:string):string{
  const date=new Date(value??'');
  return Number.isNaN(date.getTime())?'':`<time datetime="${date.toISOString()}">${dateFormat.format(date)}</time>`;
}

function alertHref(filter:OwnerAlertFilter,page=0,id?:string):string{
  const query=new URLSearchParams();
  if(id)query.set('id',id);
  if(filter!=='open')query.set('filter',filter);
  if(page>0)query.set('page',String(page));
  return escapeHtml(query.size?queuePath+'?'+query:queuePath);
}

function deliveryState(row:OwnerAlertRow,now:number){
  const elapsed=now-Date.parse(row.updatedAt);
  return row.state==='sending'&&elapsed>120000?'ambiguous':row.state;
}
function isOverdue(row:OwnerAlertRow,now:number):boolean{
  return row.state==='provider_accepted'&&(row.errorKind==='status_overdue'||now-Date.parse(row.updatedAt)>86400000);
}
function statusChip(row:OwnerAlertRow,enabled:boolean,now:number):string{
  const state=deliveryState(row,now);
  const [tone,label]=isOverdue(row,now)?['warning','Accepted · no delivery report for 24 h']
    :state==='queued'&&!enabled?['neutral','Waiting · sending is off']:statusLabels[state];
  return `<span class="al-chip al-${tone}">${label}</span>`;
}
function bib(row:OwnerAlertRow):string{
  return `<span class="al-ref"><span>REF</span><b>${escapeHtml(row.bookingId.slice(0,8).toUpperCase())}</b></span>`;
}
function dogNames(row:OwnerAlertRow):string{
  return escapeHtml(row.dogNames?.filter(Boolean).join(', ')||'Booking request');
}
function nextStep(row:OwnerAlertRow,enabled:boolean,now:number):string{
  switch(deliveryState(row,now)){
    case 'ambiguous': return 'Check WhatsApp, then record what happened.';
    case 'provider_accepted': return isOverdue(row,now)?'No delivery report after 24 hours. Record the verified status.':'Waiting for WhatsApp’s delivery report.';
    case 'failed':
      if(row.attempts>=3)return 'Attempts used. Open the booking.';
      if(row.providerMessageId)return 'Check the provider’s result.';
      return enabled?'Queue a retry, or open the booking.':'Sending is off. Open the booking.';
    case 'queued': return enabled?'Sends on the next run.':'Waits until sending is switched on.';
    case 'sending': return 'Sending now.';
    case 'delivered': return 'Nothing to do.';
  }
}

function timeline(row:OwnerAlertRow,now:number):string{
  const state=deliveryState(row,now);
  const accepted=!!row.providerMessageId||state==='provider_accepted'||state==='delivered';
  const renderStep=(title:string,kind:string,note='')=>`<li class="al-${kind}"><span class="al-step-dot" aria-hidden="true">${{done:'✓',fail:'×',unknown:'?'}[kind]??''}</span><span><b>${title}</b>${note?'<small>'+note+'</small>':''}</span></li>`;
  return '<ol class="al-steps" aria-label="Alert delivery">'+
    renderStep('Queued','done',stamp(row.queuedAt))+
    renderStep('Sending',state==='sending'?'wait':row.attempts?'done':'todo',state==='sending'?'In progress':'')+
    renderStep('Accepted by WhatsApp',accepted?'done':state==='failed'?'fail':state==='ambiguous'?'unknown':'todo',
      state==='ambiguous'?'No verified outcome':state==='failed'&&!accepted?'No provider acceptance':'')+
    renderStep('Delivered to the owner’s phone',state==='delivered'?'done':accepted&&state==='failed'?'fail':accepted?'wait':'todo',
      state==='provider_accepted'?(isOverdue(row,now)?'No report after 24 h':'Delivery is not yet confirmed'):'')+'</ol>';
}

function recoveryForm(action:'reconcile'|'retry',row:OwnerAlertRow,body:string,label:string):string{
  return `<form class="al-form" method="post" action="${queuePath}/${action}"><input type="hidden" name="id" value="${escapeHtml(row.bookingId)}">${body}
    <label class="check"><input type="checkbox" name="confirmed" value="true" required><span>I checked Meta evidence and confirm this action.</span></label>
    <button class="al-button ${action==='reconcile'?'al-primary':''}" type="submit">${label}</button></form>`;
}
const evidence='<label class="al-field">Evidence reference (no personal data)<input name="evidence" maxlength="200" required autocomplete="off"></label>';

function renderRecovery(row:OwnerAlertRow,enabled:boolean,now:number):string{
  const state=deliveryState(row,now);
  const knownProviderResult=state==='provider_accepted'||(state==='failed'&&!!row.providerMessageId);
  let verification='<p class="al-fine">There is no delivery outcome to record in this state.</p>';
  if(knownProviderResult){
    verification=recoveryForm('reconcile',row,
      '<p class="al-fine">Record a status supported by delivery or failure evidence from Meta. Saving never sends a message.</p>'+
      '<fieldset><legend>Verified provider status</legend><label class="al-choice"><input type="radio" name="deliveryState" value="delivered" required><span>Delivered</span></label>'+
      '<label class="al-choice"><input type="radio" name="deliveryState" value="failed"><span>Not delivered</span></label></fieldset>'+evidence,'Save verified status');
  }else if(state==='ambiguous'){
    verification=recoveryForm('reconcile',row,
      '<p class="al-fine">Record the outcome you verified in WhatsApp Manager. Saving never sends a message.</p>'+
      '<fieldset data-alert-outcome><legend>Verified outcome</legend>'+
      '<label class="al-choice"><input type="radio" name="confirmedNotSent" value="false" required><span>WhatsApp has the message<small>Use the provider message ID from WhatsApp Manager.</small></span></label>'+
      '<label class="al-choice"><input type="radio" name="confirmedNotSent" value="true"><span>Confirmed not sent<small>Use definite evidence such as a Meta support answer.</small></span></label></fieldset>'+
      '<label class="al-field" data-provider-field>Provider message ID<input name="messageId" maxlength="506" autocomplete="off"></label>'+evidence,'Save verified status');
  }

  let retry:string;
  if(state==='failed'&&!row.providerMessageId&&row.attempts<3&&enabled){
    retry=recoveryForm('retry',row,`<p class="al-fine">Queues the same alert as attempt ${row.attempts+1} of 3.</p>`,'Queue retry');
  }else{
    const reason=state==='failed'&&row.attempts>=3?'All 3 attempts used. Open the booking to follow up.'
      :state==='failed'&&row.providerMessageId?'WhatsApp accepted the request. Retrying could send it twice.'
      :state==='delivered'?'Delivered. Nothing to retry.'
      :state==='provider_accepted'?'WhatsApp accepted it. Retrying could send it twice.'
      :state==='ambiguous'?'Check WhatsApp and record a verified outcome first.'
      :!enabled?'Owner alert sending is switched off.':'The current attempt is still pending.';
    retry=`<p class="al-fine">${reason}</p><button class="al-button" type="button" disabled>Queue retry</button>`;
  }
  return `<section class="al-box"><h3>Record verified status</h3>${verification}</section>
    <section class="al-box"><h3>Queue retry</h3>${retry}</section>`;
}

function renderDetail(row:OwnerAlertRow,enabled:boolean,now:number):string{
  const notes=row.errorKind==='ambiguous'?'The latest attempt has no verified outcome.'
    :row.errorKind==='failed'?'The latest attempt failed.'
    :row.errorKind==='status_overdue'?'No delivery report after 24 hours.':'';
  return `<section class="al-box"><header class="al-detail-head">${bib(row)}<div><h2>${dogNames(row)}</h2><p>New booking request</p></div></header>
    <p class="al-current-status">${statusChip(row,enabled,now)}</p>${timeline(row,now)}
    <dl class="al-summary"><dt>Attempts</dt><dd>${row.attempts} of 3</dd><dt>Updated</dt><dd>${stamp(row.updatedAt)}</dd>${notes?'<dt>Note</dt><dd>'+notes+'</dd>':''}</dl>
    <a class="al-button" href="/staff/booking?id=${escapeHtml(encodeURIComponent(row.bookingId))}">Open private booking</a>
    </section>${renderRecovery(row,enabled,now)}`;
}

export function renderOwnerAlerts(queue:OwnerAlertPage,options:{enabled:boolean;page:number;filter:OwnerAlertFilter;
  selected?:OwnerAlertRow;showDetail?:boolean;email?:string;showTools?:boolean;now?:number}):string{
  const {enabled,page,filter,showDetail,email,showTools,now=Date.now()}=options;
  const selected=showDetail?options.selected:queue.rows[0];
  const heading=queue.attentionCount===0?'All alerts settled':queue.attentionCount===1?'1 alert needs you':queue.attentionCount+' alerts need you';
  const filterNav=filters.map(([key,label])=>`<a href="${alertHref(key)}"${key===filter?' aria-current="page"':''}>${label}</a>`).join('');
  const rows=queue.rows.map(row=>`<li><a class="al-row" href="${alertHref(filter,page,row.bookingId)}"${row.bookingId===selected?.bookingId?' aria-current="true"':''}>
    ${bib(row)}<strong class="al-name">${dogNames(row)}</strong>${statusChip(row,enabled,now)}
    <span class="al-meta">New booking request · ${row.attempts?'attempt '+row.attempts+' of 3':'not sent yet'} · updated ${stamp(row.updatedAt)}
      · <b>${nextStep(row,enabled,now)}</b></span></a></li>`).join('');
  const pager=page>0||queue.hasMore?`<nav class="al-paging" aria-label="Alert pages">
    ${page>0?'<a class="al-button" href="'+alertHref(filter,page-1)+'">Previous page</a>':''}
    ${queue.hasMore?'<a class="al-button" href="'+alertHref(filter,page+1)+'">Next page</a>':''}</nav>`:'';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="robots" content="noindex,nofollow"><title>Apex | Owner alerts</title>${staffNavAssets}
    <link rel="stylesheet" href="/site/staff-owner-alerts.css"><script defer src="/site/staff-owner-alerts.js"></script></head>
    <body class="owner-alerts">${renderStaffNav('alerts',!!showTools,email)}<main class="al-wrap">
    <header class="al-top"><div><h1>${heading}<span>.</span></h1><p>Private WhatsApp alerts about new booking requests</p></div>
    <nav class="al-filters" aria-label="Filter alerts">${filterNav}</nav></header>
    <p class="al-activation ${enabled?'al-success':'al-warning'}" role="status">
    ${enabled?'<strong>Owner alerts are on.</strong> New booking requests generate private alerts.':
      '<strong>Owner alert sending is switched off.</strong> Queued alerts wait and retries are paused.'}</p>
    <div class="al-grid${showDetail?' al-detail-selected':''}">
      <div class="al-queue"><ul class="al-list" aria-label="Alerts">${rows||'<li class="al-fine">Nothing here for this filter.</li>'}</ul>${pager}</div>
      <div class="al-detail"><a class="al-button al-back" href="${alertHref(filter,page)}">← Owner alerts</a>
      ${selected?renderDetail(selected,enabled,now):showDetail?'<p class="al-fine">No alert found for this booking.</p>':''}</div>
    </div></main></body></html>`;
}
