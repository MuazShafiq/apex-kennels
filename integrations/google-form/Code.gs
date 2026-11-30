/**
 * Apex Kennels: Form-bound Google Apps Script adapter.
 * Owner-gated shadow intake is active; do not change its cutoff, trigger or secrets
 * when syncing source. Billing, customer messages and auto-approvals remain OFF.
 * Map stable Form item IDs, never question titles or Sheet column numbers.
 *
 * Required Script Properties (never commit values):
 *   APEX_INTAKE_ENABLED = false | true
 *   APEX_API_URL = https://apex-kennels-api.muaz-shafiq18.workers.dev/api/ingest
 *   APEX_INTAKE_TOKEN = [private runtime bearer token]
 *   APEX_FIELD_MAP = JSON object of semantic fields -> Form item IDs
 *   APEX_OWNER_APPROVED_LIVE = false unless explicit owner go-live approval
 * Canary-only (does not enable regular intake): APEX_CANARY_OWNER_NAME, APEX_CANARY_COMPLETE
 * Optional, for explicitly approved manual reconciliation:
 *   APEX_RECONCILE_AFTER = ISO timestamp, e.g. 2026-11-05T00:00:00+05:00
 */

function apexProperties() {
  return PropertiesService.getScriptProperties();
}

function apexProductionWebhookConfig() {
  var props=apexProperties();
  var url=props.getProperty('APEX_API_URL');
  var token=props.getProperty('APEX_INTAKE_TOKEN');
  var mapRaw=props.getProperty('APEX_FIELD_MAP');
  // Fail closed: do not let a live Google Form trigger use the staging URL.
  if (url!=='https://apex-kennels-api.muaz-shafiq18.workers.dev/api/ingest') {
    throw new Error('Production Worker endpoint not explicitly configured');
  }
  if (!token || token.length<32 || !mapRaw) {
    throw new Error('Apex production webhook properties incomplete');
  }
  return {url:url,token:token,map:JSON.parse(mapRaw)};
}

function apexConfig() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED')!=='true') return null;
  if (props.getProperty('APEX_OWNER_APPROVED_LIVE')!=='true') {
    throw new Error('Live intake is blocked pending owner approval');
  }
  return apexProductionWebhookConfig();
}

/** Ignore harmless whitespace differences in Form labels without rewriting the form. */
function apexNormalizeLabel(value) {
  return String(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Support both the single-choice and checkbox grid variants, without reading answers. */
function apexGridMetadata(item) {
  var type = item.getType();
  if (type === FormApp.ItemType.GRID) return item.asGridItem();
  if (type === FormApp.ItemType.CHECKBOX_GRID) return item.asCheckboxGridItem();
  return null;
}

function apexBuildPayload(formResponse, fieldMap) {
  if (!formResponse || !formResponse.getId()) {
    throw new Error('Google response has no stable response ID');
  }
  var valuesById = {};
  var itemsById = {};
  formResponse.getItemResponses().forEach(function(answer) {
    var id=String(answer.getItem().getId());
    valuesById[id] = answer.getResponse();
    itemsById[id] = answer.getItem();
  });

  function answerFor(name) {
    var itemId=fieldMap[name];
    if (!itemId) return undefined;
    var value=valuesById[String(itemId)];
    if (value === undefined || value === null || value === '') return undefined;
    if (value instanceof Date) {
      return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    if (Array.isArray(value)) return value.join(', ');
    return String(value).trim();
  }

  function yesNo(name) {
    var value=answerFor(name);
    if (value === undefined) return undefined;
    if (value === 'No') return false;
    if (/^Yes(?: |$)/.test(value)) return true;
    throw new Error('Unexpected answer for ' + name);
  }

  function traitsFromGrid() {
    var id=fieldMap.personalityGrid;
    if (!id) return undefined;
    var item=itemsById[String(id)];
    var responses=valuesById[String(id)];
    if (!item || !Array.isArray(responses)) return undefined;
    var grid=apexGridMetadata(item);
    if (!grid) throw new Error('Personality traits item is no longer a grid');
    var labels=grid.getRows().map(apexNormalizeLabel);
    var columns=grid.getColumns().map(apexNormalizeLabel);
    if (labels.length!==responses.length || columns.length!==2 ||
        columns.indexOf('Yes')===-1 || columns.indexOf('No')===-1) {
      throw new Error('Personality grid shape or choices changed');
    }
    var keys={
      'Friendly':'friendly','Fears (thunderstorms etc)':'fears','Climber':'climber',
      'Food Sensitivities':'foodSensitivities','Barks Excessively':'barksExcessively',
      'Allergies':'allergies','Bite History':'biteHistory','Medical Conditions':'medicalConditions'
    };
    var found={};
    var out={};
    labels.forEach(function(label,index){
      var key=keys[label];
      if (!key || found[key]) throw new Error('Unexpected or duplicate personality grid row');
      found[key]=true;
      var choice=responses[index];
      // Checkbox grids return String[][]; a single-choice grid returns String[].
      if (Array.isArray(choice)) {
        if (choice.length > 1) throw new Error('Multiple answers selected for one personality trait');
        choice=choice[0];
      }
      if (choice===null || choice===undefined || choice==='') return;
      choice=apexNormalizeLabel(choice);
      if (choice!=='Yes' && choice!=='No') {
        throw new Error('Unexpected personality grid answer; manual review required');
      }
      out[key]=(choice==='Yes');
    });
    if (Object.keys(found).length!==Object.keys(keys).length) {
      throw new Error('Personality trait rows changed; manual review required');
    }
    return out;
  }
  var accepted=answerFor('termsAccepted') === 'I have read and accept all the terms and conditions';

  return {
    source:'google_form',
    externalResponseId:String(formResponse.getId()),
    customerName:answerFor('customerName'),
    email:answerFor('email') || formResponse.getRespondentEmail() || undefined,
    phone:answerFor('phone'),
    petName:answerFor('petName'),
    startDate:answerFor('startDate'),
    endDate:answerFor('endDate'),
    accommodationType:answerFor('accommodationType'),
    details:{
      ownerAddress:answerFor('ownerAddress'),
      pickupDropoffRequested:yesNo('pickupDropoffRequested'),
      cameraCageRequested:yesNo('cameraCageRequested'),
      emergencyContactPhone:answerFor('emergencyContactPhone'),
      breed:answerFor('breed'),
      gender:answerFor('gender'),
      age:answerFor('age'),
      vaccinationStatus:answerFor('vaccinationStatus'),
      distemperHistory:answerFor('distemperHistory'),
      veterinarianPhone:answerFor('veterinarianPhone'),
      personalityTraits:traitsFromGrid(),
      specialInstructions:answerFor('specialInstructions'),
      medicationFeedingInstructions:answerFor('medicationFeedingInstructions'),
      termsAccepted:accepted
    }
  };
}

function apexSubmit(formResponse, config) {
  var payload = apexBuildPayload(formResponse,config.map);
  var response = UrlFetchApp.fetch(config.url,{
    method:'post',
    contentType:'application/json',
    headers:{Authorization:'Bearer '+config.token},
    payload:JSON.stringify(payload),
    muteHttpExceptions:true,
    followRedirects:false
  });
  var status=response.getResponseCode();
  // An unchanged repeated submission is a success, not a duplicate booking.
  if (status !== 200 && status !== 201) {
    // Intentionally omit request/response bodies, private tokens and personal data.
    throw new Error('Apex intake failed with HTTP '+status+'; retry via reconciliation after review');
  }
  return status;
}

function onApexFormSubmit(event) {
  var props=apexProperties();
  var live=props.getProperty('APEX_INTAKE_ENABLED')==='true';
  var canaryMarker=props.getProperty('APEX_CANARY_OWNER_NAME');
  if (!live && !canaryMarker) return;
  if (!event || !event.response) throw new Error('Requires a Form submit event');
  if (live) {
    if (canaryMarker) throw new Error('Disarm test canary before enabling live intake');
    var liveConfig=apexConfig(); // Enforces recorded owner approval.
    // Old queued Form events or manually replayed responses must NEVER be
    // imported just because real intake was enabled after they were created.
    var boundary=props.getProperty('APEX_LIVE_START_AFTER');
    var boundaryMs=Date.parse(boundary||'');
    if (!boundary || isNaN(boundaryMs)) {
      throw new Error('Live intake requires recorded start cutoff');
    }
    var submittedAt=event.response.getTimestamp();
    if (!submittedAt || isNaN(submittedAt.getTime())) {
      throw new Error('Form response timestamp missing');
    }
    if (submittedAt.getTime()<boundaryMs) return;
    apexSubmit(event.response,liveConfig);
    return;
  }

  // Canary is a single, explicitly named synthetic response; all other
  // real customer submissions are ignored while normal intake is disabled.
  var mapRaw=props.getProperty('APEX_FIELD_MAP');
  if (!mapRaw) throw new Error('Cannot match Form canary without saved field IDs');
  var map=JSON.parse(mapRaw);
  var customerId=String(map.customerName);
  var petId=String(map.petName);
  var candidateName, candidatePet;
  event.response.getItemResponses().forEach(function(answer){
    var id=String(answer.getItem().getId());
    if (id===customerId) candidateName=String(answer.getResponse()).trim();
    if (id===petId) candidatePet=String(answer.getResponse()).trim();
  });
  if (candidateName!==canaryMarker || candidatePet!=='APEX SYNTHETIC CANARY PET') return;

  var lock=LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Canary is already processing; retry after inspecting trigger execution');
  try {
    if (props.getProperty('APEX_CANARY_COMPLETE')==='true') return;
    apexSubmit(event.response,apexProductionWebhookConfig());
    props.setProperty('APEX_CANARY_COMPLETE','true');
    Logger.log('APEX REAL FORM CANARY PASS: one synthetic submission delivered. Response ID: '+String(event.response.getId())+'. Intake remains disabled for ordinary customers.');
  } finally {
    lock.releaseLock();
  }
}

/**
 * Idempotently install exactly one Form-specific submit trigger while intake is
 * disabled. Does not access historical responses or send any HTTP request.
 */
function apexArmRealFormCanary() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED')!=='false') {
    throw new Error('Disable regular intake before arming a synthetic canary');
  }
  if (props.getProperty('APEX_OWNER_APPROVED_LIVE')==='true') {
    throw new Error('Canary must not be armed with live intake approval already set');
  }
  var form=FormApp.getActiveForm();
  if (!form) throw new Error('Must run in the original Form-bound Apps Script project');
  // Recheck the saved form item IDs; do not rebuild/overwrite them during a cutover.
  validateApexSavedFieldMap();
  apexProductionWebhookConfig();
  var triggers=ScriptApp.getProjectTriggers().filter(function(trigger){
    return trigger.getHandlerFunction()==='onApexFormSubmit';
  });
  if (triggers.length>1) throw new Error('Multiple Apex submit triggers exist; review them before cutover');
  if (triggers.length===1) {
    var t=triggers[0];
    if (t.getEventType()!==ScriptApp.EventType.ON_FORM_SUBMIT ||
        t.getTriggerSource()!==ScriptApp.TriggerSource.FORMS ||
        t.getTriggerSourceId()!==form.getId()) {
      throw new Error('Existing Apex trigger is not bound to the intended Form submit event');
    }
  } else {
    ScriptApp.newTrigger('onApexFormSubmit').forForm(form).onFormSubmit().create();
  }
  var marker='APEX CANARY '+Utilities.getUuid().slice(0,12).toUpperCase();
  props.setProperties({
    APEX_CANARY_OWNER_NAME:marker,
    APEX_CANARY_COMPLETE:'false',
    APEX_INTAKE_ENABLED:'false'
  });
  Logger.log('APEX CANARY ARMED: submit ONE clearly synthetic real Form response. Owner Name exactly: '+marker+' ; Dog Name exactly: APEX SYNTHETIC CANARY PET. Normal customer submissions remain ignored. No old responses are imported.');
}

/** Turns off the synthetic test gate without enabling regular intake. */
function apexDisarmRealFormCanary() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED')!=='false') {
    throw new Error('Cannot change canary settings when live intake is enabled');
  }
  props.deleteProperty('APEX_CANARY_OWNER_NAME');
  props.deleteProperty('APEX_CANARY_COMPLETE');
  Logger.log('APEX CANARY DISARMED: regular intake remains disabled; the trigger remains installed.');
}

/**
 * Resumable reconciliation for new submissions, never historical backfill.
 * Safe to repeat: the Worker treats identical Google response IDs as idempotent.
 * Every successful POST advances a cursor. A failed POST stops immediately;
 * the next run resumes at the same response, and Apps Script reports the error.
 * This is NOT scheduled until an authorized operator installs the hourly trigger.
 */
function reconcileApexRecentResponses() {
  var config=apexConfig();
  if (!config) throw new Error('Apex intake is disabled; no reconciliation performed');
  var props=apexProperties();
  var activated=Date.parse(props.getProperty('APEX_LIVE_START_AFTER')||'');
  var since=Date.parse(props.getProperty('APEX_RECONCILE_AFTER')||'');
  if (!isFinite(activated) || !isFinite(since) || since<activated) {
    throw new Error('Recovery window must start no earlier than the live activation cutoff');
  }

  var result=apexReconcileResponseBatch_(props,config,since,'APEX_RECONCILE_CURSOR');
  Logger.log('APEX RECOVERY: delivered '+result.processed+
    ' response(s); morePending='+result.morePending+'. No customer data logged.');
  return result;
}

function apexReconcileResponseBatch_(props,config,since,cursorKey) {
  var lock=LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Apex reconciliation is already running');
  try {
    var cursor={timestampMs:since-1,responseId:''};
    var stored=props.getProperty(cursorKey);
    if (stored) {
      try {cursor=JSON.parse(stored);}
      catch (_) {throw new Error('Invalid recovery cursor; manual review required');}
      if (!cursor || !Number.isSafeInteger(cursor.timestampMs) ||
          cursor.timestampMs<since-1 || typeof cursor.responseId!=='string' ||
          cursor.responseId.length>256) {
        throw new Error('Invalid recovery cursor; manual review required');
      }
    }
    var form=FormApp.getActiveForm();
    if (!form) throw new Error('Run from the original Form-bound Apps Script');
    // One millisecond of overlap ensures equal-timestamp responses are not lost.
    // The response ID is the deterministic tie-breaker within that timestamp.
    var scanFrom=new Date(Math.max(since-1,cursor.timestampMs-1));
    var pending=form.getResponses(scanFrom).map(function(response){
      var timestamp=response.getTimestamp();
      var id=response.getId();
      var ms=timestamp && timestamp.getTime();
      if (!Number.isSafeInteger(ms) || !id || typeof id!=='string') {
        throw new Error('Unexpected Form response metadata; manual review required');
      }
      return {response:response,timestampMs:ms,responseId:id};
    }).filter(function(row){
      return row.timestampMs>=since &&
        (row.timestampMs>cursor.timestampMs ||
         (row.timestampMs===cursor.timestampMs && row.responseId>cursor.responseId));
    }).sort(function(a,b){
      return a.timestampMs-b.timestampMs ||
        (a.responseId<b.responseId?-1:a.responseId>b.responseId?1:0);
    });

    var processed=0,created=0;
    pending.slice(0,50).forEach(function(row){
      if(apexSubmit(row.response,config)===201)created++;
      // Write AFTER the successful POST; an interruption may replay one
      // response, which the Worker safely deduplicates by response ID.
      cursor={timestampMs:row.timestampMs,responseId:row.responseId};
      props.setProperty(cursorKey,JSON.stringify(cursor));
      processed++;
    });
    return {processed:processed,created:created,morePending:pending.length>50};
  } finally {
    lock.releaseLock();
  }
}

/** Pausing intake also pauses scheduled recovery without deleting the trigger. */
function apexHourlyRecovery() {
  if (apexProperties().getProperty('APEX_INTAKE_ENABLED')!=='true') return;
  reconcileApexRecentResponses();
}

/**
 * One-time manual opt-in from the original Form-bound Apps Script project.
 * Uses native Apps Script scheduling and its trigger-failure email reporting;
 * no new service, paid provider, customer message or credentials.
 */
function apexInstallHourlyRecovery() {
  if (!apexConfig()) throw new Error('Activate owner-approved shadow intake first');
  var props=apexProperties();
  var activated=Date.parse(props.getProperty('APEX_LIVE_START_AFTER')||'');
  var since=Date.parse(props.getProperty('APEX_RECONCILE_AFTER')||'');
  if (!isFinite(activated) || !isFinite(since) || since<activated) {
    throw new Error('Valid post-activation recovery boundary required');
  }
  if (!FormApp.getActiveForm()) throw new Error('Expected the original Form-bound project');
  var triggers=ScriptApp.getProjectTriggers().filter(function(trigger){
    return trigger.getHandlerFunction()==='apexHourlyRecovery';
  });
  if (triggers.length>1) throw new Error('Duplicate recovery triggers; manual review required');
  if (triggers.length===1) {
    if (triggers[0].getEventType()!==ScriptApp.EventType.CLOCK ||
        triggers[0].getTriggerSource()!==ScriptApp.TriggerSource.CLOCK) {
      throw new Error('Recovery trigger type mismatch');
    }
    Logger.log('APEX RECOVERY: existing hourly trigger retained; nothing installed.');
    return;
  }
  ScriptApp.newTrigger('apexHourlyRecovery').timeBased().everyHours(1).create();
  Logger.log('APEX RECOVERY: one hourly trigger installed; no historical imports performed.');
}

/** Lists only question titles and IDs, never submitted personal answers. */
function listApexFormItemIds() {
  var form=FormApp.getActiveForm();
  if (!form) throw new Error('Run in the bound Form Apps Script editor');
  Logger.log(JSON.stringify(form.getItems().map(function(item){
    return {id:String(item.getId()),title:item.getTitle()};
  })));
}

/**
 * Local-only validation of ONE explicitly synthetic test response.
 * Does not send anything, and logs presence/absence only.
 */
function validateApexSyntheticResponseMapping() {
  var props=apexProperties();
  var raw=props.getProperty('APEX_FIELD_MAP');
  var testId=props.getProperty('APEX_TEST_RESPONSE_ID');
  if (!raw || !testId) throw new Error('Set APEX_FIELD_MAP and APEX_TEST_RESPONSE_ID');
  var form=FormApp.getActiveForm();
  if (!form) throw new Error('Run in the bound Form Apps Script editor');
  var response=form.getResponse(testId);
  if (!response) throw new Error('Synthetic response ID not found');
  var payload=apexBuildPayload(response,JSON.parse(raw));
  var fields=['customerName','email','phone','petName','startDate','endDate'];
  var detailsFields=['ownerAddress','pickupDropoffRequested','cameraCageRequested','emergencyContactPhone',
    'breed','gender','age','vaccinationStatus','distemperHistory','veterinarianPhone',
    'personalityTraits','specialInstructions','medicationFeedingInstructions','termsAccepted'];
  Logger.log(JSON.stringify({
    core:fields.map(function(field){return {field:field,provided:!!payload[field]};}),
    details:detailsFields.map(function(field){
      return {field:field,provided:payload.details[field]!==undefined};
    })
  }));
}


/**
 * Propose a stable ID map from the verified Form structure, with no answers
 * or personal data. Does NOT save the property or trigger any webhook.
 * Review the output before copying to Script Property APEX_FIELD_MAP.
 */
function apexProposedFieldMap() {
  var form=FormApp.getActiveForm();
  if (!form) throw new Error('Open this script from the live Form editor');
  var items=form.getItems();
  var names={
    startDate:'Boarding Period (start date)',
    endDate:'Boarding Period (end date)',
    customerName:"Owner's Name",
    ownerAddress:'Address',
    pickupDropoffRequested:'Will you require pick-up and drop-off for your pet?',
    cameraCageRequested:'Camera Cage with 24/7 CCTV:',
    phone:'Phone number',
    emergencyContactPhone:'Emergency Contact number',
    petName:"Dog's Name",
    breed:'Breed',
    gender:'Gender',
    age:'Age',
    vaccinationStatus:'Vaccination status',
    distemperHistory:'Has your pet ever been diagnosed with Canine Distemper?',
    veterinarianPhone:'Veterinarian contact number',
    specialInstructions:'Special Instructions',
    medicationFeedingInstructions:'Medications and Feeding Instructions'
  };
  var map={};
  Object.keys(names).forEach(function(field){
    var matches=items.filter(function(item){
      return item.getTitle().trim()===names[field];
    });
    if(matches.length!==1){
      throw new Error('Review question ' + field + ' (expected exactly one matching title; found '+matches.length+')');
    }
    map[field]=String(matches[0].getId());
  });
  var traitRows=['Friendly','Fears (thunderstorms etc)','Climber','Food Sensitivities',
    'Barks Excessively','Allergies','Bite History','Medical Conditions'];
  var grids=items.filter(function(item){
    var grid=apexGridMetadata(item);
    if (!grid) return false;
    var rows=grid.getRows().map(apexNormalizeLabel);
    var columns=grid.getColumns().map(apexNormalizeLabel);
    return traitRows.length===rows.length &&
      traitRows.every(function(row,i){return rows[i]===row;}) &&
      columns.length===2 && columns.indexOf('Yes')!==-1 && columns.indexOf('No')!==-1;
  });
  if(grids.length!==1) throw new Error('Personality trait grid not uniquely identified');
  map.personalityGrid=String(grids[0].getId());
  var consent=items.filter(function(item) {
    if(item.getType()!==FormApp.ItemType.CHECKBOX) return false;
    return item.asCheckboxItem().getChoices().some(function(choice){
      return choice.getValue()==='I have read and accept all the terms and conditions';
    });
  });
  if(consent.length!==1) throw new Error('Terms checkbox not uniquely identified');
  map.termsAccepted=String(consent[0].getId());
  // Email may be native Form collection, not a normal item; don't invent an ID.
  return map;
}

/** Read-only. Logs item IDs, never response contents. */
function proposeApexFieldMap() {
  Logger.log('APEX_FIELD_MAP PROPOSAL (item IDs only, no answers): '+JSON.stringify(apexProposedFieldMap()));
}

/**
 * One-time safe setup: saves the verified, metadata-only ID map while OFF.
 * No responses are read and no trigger, HTTP call or database write occurs.
 * This must never be used to reconfigure an already-live intake.
 */
function stageApexFieldMapDisabled() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED') === 'true') {
    throw new Error('Cannot replace field map while live intake is enabled');
  }
  var map=apexProposedFieldMap();
  props.setProperties({
    APEX_FIELD_MAP:JSON.stringify(map),
    APEX_INTAKE_ENABLED:'false'
  });
  Logger.log('APEX FIELD MAP STAGED: '+Object.keys(map).length+
    ' question IDs verified. APEX_INTAKE_ENABLED=false. No responses read or sent.');
}

/** Checks saved item IDs match current form metadata; never reads responses. */
function validateApexSavedFieldMap() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED') !== 'false') {
    throw new Error('Require disabled intake during metadata verification');
  }
  var raw=props.getProperty('APEX_FIELD_MAP');
  if (!raw) throw new Error('APEX_FIELD_MAP is not configured');
  var stored=JSON.parse(raw);
  var expected=apexProposedFieldMap();
  var keys=Object.keys(expected);
  if (Object.keys(stored).length!==keys.length ||
      keys.some(function(key){return String(stored[key]) !== String(expected[key]);})) {
    throw new Error('Stored field map differs from current form metadata; intake remains disabled');
  }
  Logger.log('APEX FIELD MAP VERIFIED: '+keys.length+
    ' item IDs match. Intake disabled. No customer responses accessed.');
}


/**
 * Dry-run of the real Form's question IDs and response parsing using in-memory
 * synthetic answers. NEVER calls FormResponse.submit(), getResponses(),
 * UrlFetchApp.fetch(), or saves test records. No secrets are required.
 */
function testApexSyntheticFormMapping() {
  var props=apexProperties();
  if (props.getProperty('APEX_INTAKE_ENABLED') !== 'false') {
    throw new Error('Disable intake before testing the Form mapping');
  }
  var raw=props.getProperty('APEX_FIELD_MAP');
  if (!raw) throw new Error('Run stageApexFieldMapDisabled first');
  var map=JSON.parse(raw);
  var expected=apexProposedFieldMap();
  var fields=Object.keys(expected);
  if (Object.keys(map).length!==fields.length ||
      fields.some(function(name){return String(map[name])!==String(expected[name]);})) {
    throw new Error('Saved Form item IDs differ from live metadata');
  }
  var form=FormApp.getActiveForm();
  var sample={
    startDate:new Date(2026,11,10,12,0,0),
    endDate:new Date(2026,11,12,12,0,0),
    customerName:'APEX SYNTHETIC OWNER',
    ownerAddress:'Synthetic sample address',
    pickupDropoffRequested:'No',
    cameraCageRequested:'Yes (Additional charges 500 per day apply)',
    phone:'03000000000',
    emergencyContactPhone:'03000000001',
    petName:'APEX SYNTHETIC PET',
    breed:'Mixed breed',
    gender:'Male',
    age:'3 years',
    vaccinationStatus:'Fully vaccinated and booster is up to date',
    distemperHistory:'No',
    veterinarianPhone:'03000000002',
    specialInstructions:'Synthetic sample only',
    medicationFeedingInstructions:'Synthetic feeding notes only',
    termsAccepted:['I have read and accept all the terms and conditions']
  };

  var responses=fields.map(function(field) {
    var item=form.getItemById(Number(map[field]));
    var answer=sample[field];
    if (field==='personalityGrid') {
      var grid=apexGridMetadata(item);
      if (!grid) throw new Error('Personality question is not a grid');
      var isCheckbox=item.getType()===FormApp.ItemType.CHECKBOX_GRID;
      answer=grid.getRows().map(function(row,index){
        var chosen=index===0 ? 'Yes' : 'No';
        return isCheckbox ? [chosen] : chosen;
      });
    }
    if (answer===undefined) throw new Error('Missing synthetic fixture for '+field);
    return {
      getItem:function(){return item;},
      getResponse:function(){return answer;}
    };
  });
  var syntheticResponse={
    getId:function(){return 'APEX-IN-MEMORY-TEST-ONLY';},
    getItemResponses:function(){return responses;},
    getRespondentEmail:function(){return 'synthetic@example.invalid';}
  };
  var payload=apexBuildPayload(syntheticResponse,map);
  if (payload.customerName!=='APEX SYNTHETIC OWNER' ||
      payload.email!=='synthetic@example.invalid' ||
      payload.startDate!=='2026-12-10' || payload.endDate!=='2026-12-12' ||
      payload.petName!=='APEX SYNTHETIC PET' ||
      payload.details.ownerAddress!=='Synthetic sample address' ||
      payload.details.cameraCageRequested!==true ||
      payload.details.pickupDropoffRequested!==false ||
      payload.details.termsAccepted!==true ||
      !payload.details.personalityTraits ||
      payload.details.personalityTraits.friendly!==true ||
      payload.details.personalityTraits.medicalConditions!==false ||
      payload.details.medicationFeedingInstructions!=='Synthetic feeding notes only') {
    throw new Error('In-memory Form mapping did not preserve required synthetic fields');
  }
  Logger.log('APEX SYNTHETIC FORM MAPPING PASSED: 19 IDs, dates, contact, add-ons, grid, pet care and consent. No responses read/submitted, no HTTP request.');
  return payload;
}


/**
 * Single staging preflight. Rechecks and saves the metadata-only map,
 * validates it, and runs an entirely in-memory synthetic response.
 * This DOES NOT submit a Form response, add a trigger, send an HTTP
 * request, import historical bookings, or enable ingestion.
 */
function apexPreflight() {
  stageApexFieldMapDisabled();
  validateApexSavedFieldMap();
  var sample=testApexSyntheticFormMapping();
  if (apexProperties().getProperty('APEX_INTAKE_ENABLED') !== 'false') {
    throw new Error('Unsafe configuration: intake must remain disabled');
  }
  Logger.log('APEX PREFLIGHT PASS: 19 question IDs verified, synthetic conversion passed, intake disabled. No customer responses read or sent.');
  return sample;
}


/**
 * Cloud execution of the canonical synthetic Form mapping against an ISOLATED
 * Cloudflare staging Worker and Neon development branch only.
 * No real FormResponse is created, no trigger is installed, and no customer
 * answer is read. The staging URL cannot be configured to production.
 *
 * Before first run: provision the separate staging Worker against Neon's
 * "local-development" branch. Set Script Property APEX_STAGING_INTAKE_TOKEN
 * to the separate staging Worker's INTAKE_API_SECRET (never production's).
 */
function apexTestStagingDelivery() {
  var config=apexProperties();
  if (config.getProperty('APEX_INTAKE_ENABLED') !== 'false') {
    throw new Error('Cannot test delivery while real Form intake is enabled');
  }
  var token=config.getProperty('APEX_STAGING_INTAKE_TOKEN');
  if(!token || token.length<32) throw new Error('Missing separate staging intake token');
  var url='https://apex-kennels-intake-staging.muaz-shafiq18.workers.dev/api/ingest';
  var payload=apexPreflight();
  payload.externalResponseId='apex-form-staging-synthetic-'+Utilities.getUuid();

  function send(body) {
    var response=UrlFetchApp.fetch(url,{
      method:'post',
      contentType:'application/json',
      headers:{Authorization:'Bearer '+token},
      payload:JSON.stringify(body),
      muteHttpExceptions:true,
      followRedirects:false
    });
    var status=response.getResponseCode();
    // Only read the short status fields from trusted staging responses.
    // Do not log raw response bodies, tokens, medical notes or customer data.
    var output={};
    if(status===200 || status===201) {
      try {output=JSON.parse(response.getContentText());}
      catch(_){throw new Error('Staging returned invalid JSON at HTTP '+status);}
    }
    return {status:status,created:output.created,bookingId:output.bookingId};
  }

  var first=send(payload);
  if(first.status!==201 || first.created!==true || !first.bookingId) {
    throw new Error('Staging synthetic intake failed (first request HTTP '+first.status+')');
  }
  var repeat=send(payload);
  if(repeat.status!==200 || repeat.created!==false ||
      repeat.bookingId!==first.bookingId) {
    throw new Error('Staging retry was not idempotent (HTTP '+repeat.status+')');
  }
  var changed=JSON.parse(JSON.stringify(payload));
  changed.details.medicationFeedingInstructions='Changed synthetic feeding instruction';
  var conflict=send(changed);
  if(conflict.status!==409) {
    throw new Error('Staging changed-care response did not reject with HTTP 409 (got '+conflict.status+')');
  }
  Logger.log('APEX STAGING DELIVERY PASS: 201 new / 200 same / 409 changed. Synthetic fixture ID: '+payload.externalResponseId+'. No real Form response, invoice or customer email.');
}


/**
 * One controlled go-live action, AFTER Fatima explicitly approves capture of
 * customer and pet-care data. Recording approval is separate; this function
 * cannot grant consent on the owner's behalf. Billing remains disconnected.
 */
function apexActivateShadowIntake() {
  var props=apexProperties();
  if (props.getProperty('APEX_OWNER_APPROVED_LIVE')!=='true') {
    throw new Error('Fatima must explicitly approve real customer data handling before activation');
  }
  if (props.getProperty('APEX_INTAKE_ENABLED')!=='false') {
    throw new Error('Shadow intake is not disabled; refusing to change the start cutoff');
  }
  if (props.getProperty('APEX_CANARY_OWNER_NAME') ||
      props.getProperty('APEX_CANARY_COMPLETE')) {
    throw new Error('Disarm the one-shot synthetic canary before live activation');
  }
  validateApexSavedFieldMap();
  apexProductionWebhookConfig();
  var form=FormApp.getActiveForm();
  if (!form) throw new Error('Expected original Google Form-bound project');
  var triggers=ScriptApp.getProjectTriggers().filter(function(trigger){
    return trigger.getHandlerFunction()==='onApexFormSubmit';
  });
  if (triggers.length!==1 ||
      triggers[0].getEventType()!==ScriptApp.EventType.ON_FORM_SUBMIT ||
      triggers[0].getTriggerSource()!==ScriptApp.TriggerSource.FORMS ||
      triggers[0].getTriggerSourceId()!==form.getId()) {
    throw new Error('Exactly one correct Form submit trigger is required');
  }
  var start=new Date().toISOString();
  // Set the import boundary BEFORE the enabled flag, in one properties call.
  props.setProperties({
    APEX_LIVE_START_AFTER:start,
    APEX_RECONCILE_AFTER:start,
    APEX_INTAKE_ENABLED:'true'
  });
  Logger.log('APEX SHADOW INTAKE ACTIVATED: new responses after '+start+
    ' only. Google Form and Sheet remain operational. Invoices and customer messages disabled. No historical backfill.');
}

/** One action to stop real customer forwarding without editing triggers. */
function apexPauseShadowIntake() {
  apexProperties().setProperty('APEX_INTAKE_ENABLED','false');
  Logger.log('APEX SHADOW INTAKE PAUSED: Google Form and Sheet unaffected; no new webhook deliveries.');
}

var APEX_NATIVE_BOOKING_URL='https://apexkennels.pages.dev/book';
var APEX_CLOSED_FORM_MESSAGE='Apex Kennels now accepts booking requests at '+APEX_NATIVE_BOOKING_URL;
var APEX_LEGACY_FINAL_CURSOR='APEX_LEGACY_FINAL_CURSOR';

function apexRequireNativeBookingLive_() {
  var response=UrlFetchApp.fetch('https://apexkennels.pages.dev/api/book/config',{
    muteHttpExceptions:true, followRedirects:false
  });
  if(response.getResponseCode()!==200)throw new Error('Could not verify the native booking site');
  var config=JSON.parse(response.getContentText());
  if(!config||config.enabled!==true||typeof config.siteKey!=='string'||!config.siteKey.trim()){
    throw new Error('Native booking must be live before legacy retirement');
  }
}

function apexLegacyForm_() {
  var form=FormApp.getActiveForm();
  if(!form)throw new Error('Run from the original Form-bound project');
  return form;
}

/** Only after permanent native activation and verified live booking. */
function apexCloseLegacyFormForCutover() {
  apexRequireNativeBookingLive_();
  if(!apexConfig())throw new Error('Legacy intake must remain active for final reconciliation');
  var form=apexLegacyForm_();
  if(form.isAcceptingResponses())apexProperties().deleteProperty(APEX_LEGACY_FINAL_CURSOR);
  form.setCustomClosedFormMessage(APEX_CLOSED_FORM_MESSAGE);
  form.setAcceptingResponses(false);
  apexRequireClosedLegacyForm_();
  Logger.log('APEX CUTOVER: legacy Form closed with the native booking link. Intake and recovery remain active.');
}

function apexRequireClosedLegacyForm_() {
  var form=apexLegacyForm_();
  if(form.isAcceptingResponses()||form.getCustomClosedFormMessage()!==APEX_CLOSED_FORM_MESSAGE){
    throw new Error('Close the original Form with the native booking message first');
  }
  return form;
}

/** Repeat until a run reports zero checked responses and no pending entries. */
function apexReconcileClosedLegacyForm() {
  apexRequireNativeBookingLive_();
  apexRequireClosedLegacyForm_();
  return apexVerifyLegacyResponseLedger_();
}

function apexVerifyLegacyResponseLedger_() {
  var config=apexConfig();
  if(!config)throw new Error('Legacy intake must remain active for final reconciliation');
  var props=apexProperties();
  var activated=Date.parse(props.getProperty('APEX_LIVE_START_AFTER')||'');
  if(!isFinite(activated))throw new Error('Live intake requires a recorded start cutoff');
  // Recheck every eligible response with the idempotent write endpoint. The
  // recurring recovery cursor is left in place for rollback.
  var result=apexReconcileResponseBatch_(props,config,activated,APEX_LEGACY_FINAL_CURSOR);
  Logger.log('APEX CUTOVER: checked '+result.processed+' response(s); created '+result.created+
    ' missing booking(s); morePending='+result.morePending+'. No customer data logged.');
  return result;
}

function apexLegacyTriggers_(form) {
  var grouped={onApexFormSubmit:[],apexHourlyRecovery:[]};
  ScriptApp.getProjectTriggers().forEach(function(trigger){
    var handler=trigger.getHandlerFunction();
    if(handler==='onApexFormSubmit'){
      if(trigger.getEventType()!==ScriptApp.EventType.ON_FORM_SUBMIT||
         trigger.getTriggerSource()!==ScriptApp.TriggerSource.FORMS||
         trigger.getTriggerSourceId()!==form.getId())throw new Error('Unexpected legacy submit trigger');
      grouped.onApexFormSubmit.push(trigger);
    }else if(handler==='apexHourlyRecovery'){
      if(trigger.getEventType()!==ScriptApp.EventType.CLOCK||
         trigger.getTriggerSource()!==ScriptApp.TriggerSource.CLOCK)throw new Error('Unexpected recovery trigger');
      grouped.apexHourlyRecovery.push(trigger);
    }
  });
  return grouped;
}

/** After private Form-to-Neon reconciliation readback, stop only the legacy triggers. */
function apexDisableRetiredLegacyIntake() {
  apexRequireNativeBookingLive_();
  var form=apexRequireClosedLegacyForm_();
  var props=apexProperties();
  if(props.getProperty('APEX_LEGACY_RETIRED')!=='true'){
    var result=apexVerifyLegacyResponseLedger_();
    if(result.processed||result.morePending){
      throw new Error('Final drain checked additional responses; verify the ledger and run again');
    }
  }
  var grouped=apexLegacyTriggers_(form);
  props.setProperties({APEX_INTAKE_ENABLED:'false',APEX_LEGACY_RETIRED:'true'});
  grouped.onApexFormSubmit.concat(grouped.apexHourlyRecovery).forEach(function(trigger){
    ScriptApp.deleteTrigger(trigger);
  });
  var remaining=apexLegacyTriggers_(form);
  if(remaining.onApexFormSubmit.length||remaining.apexHourlyRecovery.length){
    throw new Error('Legacy trigger readback found remaining triggers');
  }
  Logger.log('APEX CUTOVER: legacy trigger deletion verified; Form and booking history preserved.');
}

/** After the retired Worker version is serving and the legacy route returns 404. */
function apexRemoveRetiredLegacyIntakeCredential() {
  apexRequireNativeBookingLive_();
  var form=apexRequireClosedLegacyForm_();
  var props=apexProperties();
  var grouped=apexLegacyTriggers_(form);
  if(props.getProperty('APEX_LEGACY_RETIRED')!=='true'||
     props.getProperty('APEX_INTAKE_ENABLED')!=='false'||
     grouped.onApexFormSubmit.length||grouped.apexHourlyRecovery.length){
    throw new Error('Disable and verify the legacy intake triggers first');
  }
  var response=UrlFetchApp.fetch('https://apex-kennels-api.muaz-shafiq18.workers.dev/api/ingest',{
    method:'post',contentType:'application/json',payload:'{}',
    muteHttpExceptions:true,followRedirects:false
  });
  if(response.getResponseCode()!==404)throw new Error('The legacy Worker route is still present');
  props.deleteProperty('APEX_INTAKE_TOKEN');
  if(props.getProperty('APEX_INTAKE_TOKEN'))throw new Error('Retired Form credential is still present');
  Logger.log('APEX CUTOVER: retired Form credential removed. Rollback requires a newly provisioned matching credential.');
}

/** Rollback before credential removal, or after the operator restores both credentials. */
function apexRestoreRetiredLegacyIntake() {
  var form=apexLegacyForm_();
  var props=apexProperties();
  if(props.getProperty('APEX_LEGACY_RETIRED')!=='true'||
     props.getProperty('APEX_OWNER_APPROVED_LIVE')!=='true'){
    throw new Error('Retired owner-approved legacy intake is required for restoration');
  }
  apexProductionWebhookConfig();
  var grouped=apexLegacyTriggers_(form);
  if(grouped.onApexFormSubmit.length>1||grouped.apexHourlyRecovery.length>1){
    throw new Error('Resolve duplicate legacy triggers before rollback');
  }
  if(!grouped.onApexFormSubmit.length)ScriptApp.newTrigger('onApexFormSubmit').forForm(form).onFormSubmit().create();
  if(!grouped.apexHourlyRecovery.length)ScriptApp.newTrigger('apexHourlyRecovery').timeBased().everyHours(1).create();
  props.setProperty('APEX_INTAKE_ENABLED','true');
  form.setAcceptingResponses(true);
  if(!form.isAcceptingResponses())throw new Error('Legacy Form did not reopen');
  props.deleteProperty('APEX_LEGACY_RETIRED');
  props.deleteProperty(APEX_LEGACY_FINAL_CURSOR);
  Logger.log('APEX CUTOVER: legacy intake restored with the original window and cursor.');
}
