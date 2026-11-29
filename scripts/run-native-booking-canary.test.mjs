import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCanaryBindings} from './run-native-booking-canary.mjs';

const booking='APEX_PUBLIC_BOOKING_ENABLED';
const fixture=enabled=>[
  {name:'ASSETS',type:'assets'},
  ...['DATABASE_URL','TURNSTILE_SITE_KEY','TURNSTILE_SECRET_KEY','APEX_OWNER_EMAIL_FEED_ENABLED',
    'OWNER_EMAIL_FEED_SECRET'].map(name=>({name,type:'secret_text'})),
  {name:booking,type:'plain_text',text:enabled?'true':'false'},
  {name:'APEX_STAFF_DRAFTS_ENABLED',type:'plain_text',text:'true'},
  {name:'LOCATION_SEARCH_BUDGET',type:'durable_object_namespace',namespace_id:'fixture'},
];

test('allows only the reviewed booking change across the two Worker inventories',()=>{
  assert.doesNotThrow(()=>verifyCanaryBindings(fixture(false),fixture(true).reverse()));
  const changed=fixture(true);
  changed.find(item=>item.name==='APEX_STAFF_DRAFTS_ENABLED').text='false';
  assert.throws(()=>verifyCanaryBindings(fixture(false),changed),/other Worker bindings/);
  assert.throws(()=>verifyCanaryBindings(fixture(false),fixture(true).filter(item=>item.name!=='OWNER_EMAIL_FEED_SECRET')),
    /required Worker binding/);
});

test('refuses closed-state drift, unreadable activation flags and duplicate bindings',()=>{
  assert.throws(()=>verifyCanaryBindings(fixture(true),fixture(true)),/Unexpected booking gate/);
  const baseline=fixture(false);
  const exposed=[...fixture(true),{name:'WHATSAPP_ALERTS_ENABLED',type:'plain_text',text:'true'}];
  assert.throws(()=>verifyCanaryBindings(baseline,exposed),/activation boundary/);
  const unreadable=[...fixture(true),{name:'APEX_INVOICE_ISSUANCE_ENABLED',type:'secret_text'}];
  assert.throws(()=>verifyCanaryBindings(baseline,unreadable),/activation boundary/);
  assert.throws(()=>verifyCanaryBindings(baseline,[...fixture(true),{name:booking,type:'plain_text',text:'true'}]),
    /Unexpected Worker binding inventory/);
});
