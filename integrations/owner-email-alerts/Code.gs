/**
 * Apex Kennels internal booking email alerts (standalone Apps Script project).
 *
 * Polls the Worker's authenticated /api/owner-email-feed every 5 minutes and
 * emails the configured staff recipient through MailApp (the owner's existing
 * Google account; no paid service). Independent of the Google Form intake
 * script, WhatsApp messaging and invoice issuance. Emails contain no customer
 * name, phone, address, health or location data; details stay behind
 * Cloudflare Access on the linked staff page.
 *
 * Script properties (Project Settings > Script properties):
 *   APEX_EMAIL_ALERTS_ENABLED  "true" to send; anything else pauses polling
 *   APEX_FEED_URL              https://apex-kennels-api.muaz-shafiq18.workers.dev/api/owner-email-feed
 *   APEX_FEED_SECRET           same value as Worker secret OWNER_EMAIL_FEED_SECRET
 *   APEX_ALERT_RECIPIENT       primary staff email address
 *   APEX_ALERT_BACKUP          backup staff email address (receives a copy)
 * Managed automatically: APEX_CURSOR_AT, APEX_CURSOR_ID
 */
var APEX_STAFF_BASE='https://apex-kennels-api.muaz-shafiq18.workers.dev';
var APEX_MAX_PAGES_PER_RUN=3;

function apexEmailProps_() {
  var p=PropertiesService.getScriptProperties();
  return {
    store:p,
    enabled:p.getProperty('APEX_EMAIL_ALERTS_ENABLED')==='true',
    url:p.getProperty('APEX_FEED_URL')||'',
    secret:p.getProperty('APEX_FEED_SECRET')||'',
    recipient:(p.getProperty('APEX_ALERT_RECIPIENT')||'').trim(),
    backup:(p.getProperty('APEX_ALERT_BACKUP')||'').trim(),
    cursorAt:p.getProperty('APEX_CURSOR_AT'),
    cursorId:p.getProperty('APEX_CURSOR_ID')
  };
}

function apexValidateConfig_(c) {
  if (!/^https:\/\/[^/]+\/api\/owner-email-feed$/.test(c.url)) throw new Error('APEX_FEED_URL must be the Worker owner-email-feed HTTPS URL');
  if (c.secret.length<32) throw new Error('APEX_FEED_SECRET missing or too short');
  var address=/^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;
  if (!address.test(c.recipient)) throw new Error('APEX_ALERT_RECIPIENT must be the primary email address');
  if (c.backup&&(!address.test(c.backup)||c.backup.toLowerCase()===c.recipient.toLowerCase()))
    throw new Error('APEX_ALERT_BACKUP must be a distinct email address');
}

function apexSendAlert_(c, subject, body) {
  var message={to:c.recipient,subject:subject,body:body,name:'Apex Kennels bookings'};
  if (c.backup) message.cc=c.backup;
  MailApp.sendEmail(message);
}

function apexFetchFeed_(c, cursorAt, cursorId) {
  var url=c.url;
  if (cursorAt&&cursorId) url+='?after='+encodeURIComponent(cursorAt)+'&afterId='+encodeURIComponent(cursorId);
  var res=UrlFetchApp.fetch(url,{method:'get',muteHttpExceptions:true,followRedirects:false,
    headers:{Authorization:'Bearer '+c.secret}});
  var status=res.getResponseCode();
  if (status!==200) throw new Error('Apex email feed returned HTTP '+status+'; no cursor change');
  var body=JSON.parse(res.getContentText());
  if (!body||!Array.isArray(body.items)) throw new Error('Apex email feed returned an invalid body');
  return body;
}

function apexFormatDate_(iso) {
  var parts=String(iso).split('-');
  var months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return parts.length===3?Number(parts[2])+' '+months[Number(parts[1])-1]+' '+parts[0]:String(iso);
}

/** Pure formatting, exported for local syntax/behaviour checks. */
function apexBuildAlertEmail(item) {
  var source=item.source==='website'?'Website booking':item.source==='google_form'?'Google Form booking':'Staff-entered booking';
  var test=item.synthetic?'[TEST] ':'';
  var dates=apexFormatDate_(item.startDate)+' to '+apexFormatDate_(item.endDate);
  var link=APEX_STAFF_BASE+'/staff/booking?id='+encodeURIComponent(item.id);
  var subject=test+'New Apex booking request #'+item.reference+' ('+dates+')';
  var lines=[
    item.synthetic?'This is a clearly marked TEST booking. Do not schedule or invoice it.\n':'',
    source+' received.',
    '',
    'Reference: #'+item.reference,
    'Stay: '+dates,
    'Dogs: '+item.dogs,
    'Transport requested: '+(item.transportRequested?'Yes (review pickup/drop-off before quoting)':'No'),
    'Camera cage: '+(item.cameraCage?'Yes':'No'),
    '',
    'Open the private booking (staff sign-in required):',
    link,
    '',
    'No invoice or customer message has been sent. Review and contact the customer from the staff page.'
  ];
  return {subject:subject,body:lines.join('\n').replace(/^\n/,'')};
}

/** Time-driven entry point. Advances the cursor only after each email is sent. */
function apexOwnerEmailPoll() {
  var lock=LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var c=apexEmailProps_();
    if (!c.enabled) return;
    apexValidateConfig_(c);
    var at=c.cursorAt, id=c.cursorId;
    if (!at||!id) {
      // First run: start from the newest booking. Never email historical bookings.
      var first=apexFetchFeed_(c,null,null);
      if (first.cursor) c.store.setProperties({APEX_CURSOR_AT:first.cursor.after,APEX_CURSOR_ID:first.cursor.afterId});
      Logger.log('APEX EMAIL: cursor initialised; no historical alerts sent.');
      return;
    }
    var sent=0;
    for (var page=0; page<APEX_MAX_PAGES_PER_RUN; page++) {
      var body=apexFetchFeed_(c,at,id);
      for (var i=0;i<body.items.length;i++) {
        var item=body.items[i];
        if (MailApp.getRemainingDailyQuota()<(c.backup?2:1)) {Logger.log('APEX EMAIL: daily mail quota insufficient; will retry.'); return;}
        var mail=apexBuildAlertEmail(item);
        apexSendAlert_(c,mail.subject,mail.body);
        at=item.createdAt; id=item.id;
        c.store.setProperties({APEX_CURSOR_AT:at,APEX_CURSOR_ID:id});
        sent++;
      }
      if (!body.more) break;
    }
    if (sent) Logger.log('APEX EMAIL: sent '+sent+' alert(s). No customer data logged.');
  } finally {
    lock.releaseLock();
  }
}

/** Run once from the editor: authorizes MailApp/UrlFetch and sends one test email. */
function apexOwnerEmailSendTest() {
  var c=apexEmailProps_();
  apexValidateConfig_(c);
  var status=UrlFetchApp.fetch(c.url,{method:'get',muteHttpExceptions:true,followRedirects:false,
    headers:{Authorization:'Bearer '+c.secret}}).getResponseCode();
  var mail=apexBuildAlertEmail({id:'00000000-0000-4000-8000-000000000000',reference:'TEST0000',source:'website',
    startDate:'2027-01-10',endDate:'2027-01-12',dogs:1,transportRequested:false,cameraCage:false,synthetic:true});
  apexSendAlert_(c,mail.subject+' - setup check',
    'Setup check from the Apex email alert script. Feed HTTP status: '+status+'.\n\n'+mail.body);
  Logger.log('APEX EMAIL: test email sent; feed HTTP '+status+'.');
}

/** Run once from the editor after the test email arrives. Idempotent. */
function apexInstallOwnerEmailTrigger() {
  var existing=ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='apexOwnerEmailPoll';});
  if (existing.length>1) throw new Error('Duplicate email alert triggers; remove extras manually');
  if (existing.length===1) {Logger.log('APEX EMAIL: trigger already installed.'); return;}
  ScriptApp.newTrigger('apexOwnerEmailPoll').timeBased().everyMinutes(5).create();
  Logger.log('APEX EMAIL: 5-minute trigger installed.');
}

/** Pause without deleting state: set APEX_EMAIL_ALERTS_ENABLED to anything but "true". */
function apexOwnerEmailStatus() {
  var c=apexEmailProps_();
  Logger.log('APEX EMAIL: enabled='+c.enabled+' url='+(c.url?'set':'missing')+' secret='+(c.secret.length>=32?'set':'missing')+
    ' recipient='+(c.recipient?'set':'missing')+' backup='+(c.backup?'set':'missing')+' cursor='+(c.cursorAt?'set':'unset')+
    ' triggers='+ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='apexOwnerEmailPoll';}).length);
}
