import {createHash} from 'node:crypto';
import {APEX_STAFF_THEME_CSS,APEX_STAFF_BRAND} from './apex-brand.ts';
import {isTransportServiceLocation} from './transport-service-area.ts';
import type {StaffInvoiceSource,StaffPackageChoice} from './staff-invoice-draft.ts';
import type {CoordinatedDraft} from './transport-quote-from-pins.ts';
import type {RouteEstimate} from './transport-route.ts';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export type StaffTransportSelection={
  bookingId:string;packageChoice:StaffPackageChoice;visit:'pickup'|'dropoff'|'both';
  customerPin:{lat:number;lon:number};
  dropoffPin?:{lat:number;lon:number};dropoffConfirmed:boolean;
  customerConfirmed:boolean;kennelConfirmed:boolean;accessConfirmed:boolean;
  action:'quote'|'save';revision:number;reviewedQuote?:string;
};

export function parseStaffTransportSelection(form:URLSearchParams):StaffTransportSelection{
  const allowed=new Set(['id','package','visit','latitude','longitude',
    'dropoffLatitude','dropoffLongitude','dropoffConfirmed',
    'customerConfirmed','kennelConfirmed','accessConfirmed','action','revision','reviewedQuote']);
  if([...form.keys()].some(k=>!allowed.has(k))||
     [...allowed].some(k=>form.getAll(k).length>1))
    throw new Error('Invalid transport form fields');
  const required=(key:string):string=>{
    const v=form.get(key);
    if(!v)throw new Error('Missing '+key);
    return v;
  };
  const bookingId=required('id');
  if(!UUID.test(bookingId))throw new Error('Invalid booking reference');
  const packageChoice=required('package');
  if(packageChoice!=='daily'&&packageChoice!=='monthly')
    throw new Error('Invalid boarding rate selection');
  const visit=required('visit');
  if(visit!=='pickup'&&visit!=='dropoff'&&visit!=='both')
    throw new Error('Choose pickup, drop-off, or both');
  const coordinate=(key:string):number=>{
    const raw=required(key);
    if(!/^-?\d{1,3}(?:\.\d{1,10})?$/.test(raw))throw new Error('Invalid '+key);
    const value=Number(raw);
    if(!Number.isFinite(value))throw new Error('Invalid '+key);
    return value;
  };
  const lat=coordinate('latitude'),lon=coordinate('longitude');
  if(!isTransportServiceLocation(lat,lon))
    throw new Error('Customer pin is outside Islamabad / Rawalpindi transport coverage');
  const dropLat=form.get('dropoffLatitude'),dropLon=form.get('dropoffLongitude');
  let dropoffPin:StaffTransportSelection['dropoffPin'];
  if(dropLat||dropLon){
    if(visit!=='both'||!dropLat||!dropLon)
      throw new Error('Different drop-off requires pickup and drop-off and both coordinates');
    const dLat=coordinate('dropoffLatitude'),dLon=coordinate('dropoffLongitude');
    if(!isTransportServiceLocation(dLat,dLon))
      throw new Error('Drop-off pin is outside Islamabad / Rawalpindi transport coverage');
    dropoffPin={lat:dLat,lon:dLon};
  }
  const confirmed=(key:string):boolean=>{
    const value=form.get(key);
    if(value!==null&&value!=='yes')throw new Error('Invalid road confirmation');
    return value==='yes';
  };
  const dropoffConfirmed=confirmed('dropoffConfirmed');
  if(dropoffConfirmed&&!dropoffPin)throw new Error('Unexpected drop-off confirmation');
  const action=required('action');
  if(action!=='quote'&&action!=='save')throw new Error('Invalid transport action');
  const rawRevision=required('revision');
  if(!/^(0|[1-9]\d{0,6})$/.test(rawRevision) || Number(rawRevision)>1000000)
    throw new Error('Invalid estimate revision');
  const reviewedQuote=form.get('reviewedQuote');
  if(reviewedQuote!==null&&(action!=='save'||!/^[1-9]\d{0,9}\.[a-f0-9]{64}$/.test(reviewedQuote)))
    throw new Error('Invalid reviewed quote');
  return {
    bookingId,packageChoice,visit,customerPin:{lat,lon},
    ...(dropoffPin?{dropoffPin}:{}),dropoffConfirmed,
    customerConfirmed:confirmed('customerConfirmed'),
    kennelConfirmed:confirmed('kennelConfirmed'),
    accessConfirmed:confirmed('accessConfirmed'),
    action,revision:Number(rawRevision),...(reviewedQuote!==null?{reviewedQuote}:{})
  };
}
const esc=(s:string):string=>s.replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]??c));
const money=(n:number):string=>'Rs. '+n.toLocaleString('en-PK');
const decimal=(n:number,digits:number):string=>n.toLocaleString('en-PK',{maximumFractionDigits:digits});
const standaloneTransportCss=`
*{box-sizing:border-box}body{margin:0;font:15px/1.5 'Apex Inter Tight',Inter,system-ui,sans-serif}
.wrap{max-width:1480px;margin:26px auto;padding:0 clamp(14px,3vw,46px)}
.wrap .apex-mini-brand{margin-bottom:15px}.wrap .back{display:inline-flex;align-items:center;min-height:44px;font-weight:650}
h1{margin:8px 0 0;font-size:clamp(30px,4.6vw,50px);letter-spacing:-.045em;line-height:1.04}
.intro{margin:10px 0 18px}
`;
export const staffTransportPaneCss=`
.staff-transport h2{margin:0 0 12px;font-size:20px;letter-spacing:-.025em}
.staff-transport .transport-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start;margin-top:16px}
.staff-transport .panel{min-width:0;background:white;border:1px solid #d4e1eb;border-radius:17px;padding:clamp(14px,2vw,23px);margin:16px 0;overflow-wrap:anywhere}
.transport-panels .staff-transport .transport-grid{margin-top:0}
.staff-transport .transport-grid>.panel{margin:0}.staff-transport .transport-grid>.panel p:first-child{margin-top:0}
.staff-transport .panel p:last-child{margin-bottom:0}.staff-transport .panel .panel{box-shadow:none}
.staff-transport :is(.gate-map,.change-transport){display:inline-flex;align-items:center;min-height:44px}
.staff-transport :is(input,select,button){font:inherit}
.staff-transport :is(input[type=number],select){display:block;width:100%;min-height:44px;padding:8px 10px;border:1px solid #82797d;border-radius:8px}
.staff-transport .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px}
.staff-transport label{display:block;margin:12px 0}.staff-transport .form-grid label{margin:0}
.staff-transport .service{margin:12px 0 16px;padding:0;border:0;min-width:0}
.staff-transport .service legend{margin-bottom:8px;font:600 11px/1.2 'Apex JetBrains',monospace;letter-spacing:.22em;text-transform:uppercase}
.staff-transport .services{display:inline-flex;gap:2px;max-width:100%;flex-wrap:wrap;padding:4px;border-radius:11px;background:#eef6fa}
.staff-transport .services label{position:relative;display:flex;align-items:center;min-height:38px;margin:0;padding:4px 14px;border-radius:8px;cursor:pointer;font-weight:750}
.staff-transport .services input{position:absolute;width:1px;height:1px;opacity:0}
.staff-transport .services label:has(input:focus-visible){outline:2px solid #9e122b;outline-offset:2px}
.staff-transport .services label:has(input:checked){background:#120709;color:#fff}
.staff-transport .checks{display:grid;gap:8px;margin:16px 0}
.staff-transport .check{display:flex;gap:12px;align-items:flex-start;min-height:44px;margin:0;padding:12px 14px;border:1px solid #d4e1eb;border-radius:12px;cursor:pointer;font-size:14.5px;line-height:1.4}
.staff-transport .check input{flex:0 0 auto;width:21px;height:21px;margin:1px 0 0;accent-color:#120709}
.staff-transport .check small{display:block;margin-top:2px;color:#584a53;font-size:13px}
.staff-transport .gate-cards{display:grid;gap:10px}
.staff-transport .gate-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:12px 14px;border-radius:12px;background:#f3f8fa;box-shadow:inset 0 0 0 1px #dce8ee;line-height:1.25}
.staff-transport .gate-card b,.staff-transport .gate-card small,.staff-transport .gate-coordinates{display:block}
.staff-transport .gate-coordinates{margin:4px 0;font:500 13px/1.3 'Apex JetBrains',monospace}
.staff-transport .gate-card small{color:#584a53;font-size:13px}
.staff-transport .gate-map{gap:6px;font-weight:750;font-size:14px}
.staff-transport .gate-map svg{flex:none}
.staff-transport .gate-options{margin:12px 0;color:#584a53;font-size:13px}
.staff-transport .gate-options summary{cursor:pointer;font-weight:700}
.staff-transport .gate-options label{color:#120709}
.staff-transport [hidden]{display:none!important}
.staff-transport .transport-action{display:flex;align-items:center;gap:12px}
.staff-transport .transport-action p{color:#584a53;font-size:13px}
.staff-transport .transport-calculate-short{display:none}
.staff-transport .transport-action button:disabled{background:#e3ebef;color:#584a53;cursor:not-allowed;box-shadow:none}
.staff-transport button{min-height:44px;padding:8px 14px;border:0;cursor:pointer;font-weight:750}
.staff-transport .nowrap{white-space:nowrap}.staff-transport .muted{color:#584a53}
.staff-transport .warn{color:#734320;background:#fff0df;border-radius:7px;padding:8px 10px}
.staff-transport .chip{display:inline-block;padding:3px 8px;border-radius:6px;background:#fff0df;color:#734320;font-size:12px;font-weight:750}
.staff-transport .route-heading{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.staff-transport .route-heading .chip{letter-spacing:normal}
.staff-transport .route-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:300px;margin:0;padding:24px;border:1px dashed #d4e1eb;border-radius:14px;text-align:center;color:#41373b}
.staff-transport .route-placeholder strong{font-size:17px;color:#120709}
.staff-transport .route-diagram{overflow:hidden;border-radius:14px;background:#0e0809}
.staff-transport .route-diagram svg{display:block;width:100%;height:auto}
.staff-transport .route-distance{font-family:'Apex JetBrains',monospace}
.staff-transport .route-loops{list-style:none;margin:12px 0 0;padding:0}
.staff-transport .route-loops li{padding:10px 0;border-top:1px solid #dce8ee}
.staff-transport .route-loop-heading{display:flex;justify-content:space-between;gap:8px;font-weight:750}
.staff-transport .route-loops p{margin:4px 0 0;color:#41373b;font-size:13.5px}
.staff-transport .transport-total{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:12px 0;padding-top:12px;border-top:2px solid #120709;font-weight:800}
.staff-transport .transport-total strong{font-size:clamp(26px,3vw,34px);letter-spacing:-.04em;line-height:1.1}
.transport-result .transport-grid>div>.panel:first-child{margin-top:0}
.staff-transport .transport-estimate{margin-top:16px}
.staff-transport .transport-estimate summary{cursor:pointer;font-weight:700}
.staff-transport :is(.route-figures,.estimate-figures){display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:7px 12px;margin:16px 0}
.staff-transport :is(.route-figures,.estimate-figures) dd{margin:0;text-align:right;font-weight:700}
.staff-transport .estimate-figures .total{border-top:1px solid #d4e1eb;padding-top:8px;font-weight:800}
.staff-transport .fuel-evidence{padding-left:10px;border-left:2px solid #fd6e6e;font-size:13px}
@media(max-width:1099px){.staff-transport .transport-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:640px){
  .staff-transport .form-grid{grid-template-columns:minmax(0,1fr)}
  .transport-panels .transport-ready .transport-action{position:fixed;z-index:5;inset:auto 0 0;display:flex;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:#f2f8fc;border-top:1px solid #d4e1eb;box-shadow:0 -8px 20px #12070912}
  .transport-panels .transport-ready .transport-action>*{flex:1}
  .transport-panels .transport-ready .transport-action p{margin:0}
  .transport-panels .transport-ready .transport-calculate-full{display:none}
  .transport-panels .transport-ready .transport-calculate-short{display:inline}
  body:has(#transport:not([hidden]) .transport-ready) .mobile-action{display:none}
}
@media(max-width:350px){.staff-transport .gate-card{grid-template-columns:minmax(0,1fr)}}

`;
const layout=(title:string,body:string):string=>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta name="robots" content="noindex,nofollow"><title>'+esc(title)+' | Apex Kennels</title>'+
  '<style>'+APEX_STAFF_THEME_CSS+standaloneTransportCss+staffTransportPaneCss+'</style>'
  +'<script defer src="/site/staff-nav.js"></script></head><body>'+
  '<main class="wrap">'+APEX_STAFF_BRAND+body+'</main></body></html>'
const hidden=(k:string,v:string|number|boolean):string=>'<input type="hidden" name="'+k+'" value="'+esc(String(v))+'">';
function gateMap(lat:number|null|undefined,lon:number|null|undefined):string{
  if(typeof lat!=='number'||typeof lon!=='number'||!isTransportServiceLocation(lat,lon))return '';
  return '<a class="gate-map" target="_blank" rel="noopener noreferrer" aria-label="Open in Google Maps (opens in a new tab)" href="https://www.google.com/maps?q='
    +encodeURIComponent(lat+','+lon)+'">Open in Google Maps'
    +'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg></a>';
}

const gateCard=(title:string,lat:number,lon:number,note:string,extra='')=>'<div class="gate-card"'+extra+'><div><b>'+title+'</b>'
    +'<span class="gate-coordinates">'+lat.toFixed(6)+', '+lon.toFixed(6)+'</span><small>'+note+'</small></div>'
    +gateMap(lat,lon)+'</div>';

type FixedRouteEvidence={verifiedOn:string;reference:string};
type TransportFormOptions={formAction?:string};
type TransportResultOptions=TransportFormOptions&{changeHref?:string};

export function renderStaffTransportFormPane(source:StaffInvoiceSource,
  packageChoice:StaffPackageChoice,revision:number,fixedRoute?:FixedRouteEvidence,options:TransportFormOptions={}):string{
  const location=source.transportLocation;
  const visit=location?.service??'';
  const recorded=!!location&&isTransportServiceLocation(location.latitude,location.longitude);
  const separate=recorded&&location.dropoffLatitude!=null&&location.dropoffLongitude!=null
    &&isTransportServiceLocation(location.dropoffLatitude,location.dropoffLongitude);
  const option=(value:string,label:string)=>'<label><input type="radio" name="visit" value="'+value+'"'+
    (visit===value?' checked':'')+' required>'+label+'</label>';
  const check=(name:string,title:string,hint:string,extra='')=>'<label class="check"'+extra+'>'
    +'<input type="checkbox" name="'+name+'" value="yes"><span>'+title+'<small>'+hint+'</small></span></label>';
  const coordinates='<div class="form-grid">'
    +'<label>Customer gate latitude<input name="latitude" type="number" step="any" min="23" max="38" required value="'+
    (location?esc(String(location.latitude)):'')+'"></label>'
    +'<label>Customer gate longitude<input name="longitude" type="number" step="any" min="60" max="78" required value="'+
    (location?esc(String(location.longitude)):'')+'"></label></div>'
    +'<p class="muted">Use the customer-approved Maps pin. Verify the exact vehicle entrance for a legacy Form booking.</p>'
    +'<details data-dropoff-fields'+(separate?' open':'')+'><summary>Different drop-off location (optional for Both)</summary>'
    +'<p class="muted">Leave blank when the dog will return to the pickup gate.</p>'
    +'<div class="form-grid"><label>Drop-off latitude<input name="dropoffLatitude" type="number" step="any" min="23" max="38" value="'+
    (location?.dropoffLatitude!=null?esc(String(location.dropoffLatitude)):'')+'"></label>'
    +'<label>Drop-off longitude<input name="dropoffLongitude" type="number" step="any" min="60" max="78" value="'+
    (location?.dropoffLongitude!=null?esc(String(location.dropoffLongitude)):'')+'"></label></div></details>';
  return '<div class="staff-transport"><div class="transport-grid"><section class="panel"><h2>Gates &amp; checks</h2>'
    +'<form data-transport-review action="'+esc(options.formAction??'/staff/transport')+'" method="post">'
    +hidden('id',source.bookingId)+hidden('revision',revision)+hidden('action','quote')
    +'<fieldset class="service"><legend>Service</legend><div class="services">'+option('pickup','Pickup')
    +option('dropoff','Drop-off')+option('both','Both')+'</div></fieldset>'
    +(recorded?'<div class="gate-cards">'
      +gateCard(visit==='dropoff'?'Drop-off gate':'Pickup gate',location.latitude,location.longitude,'Pin from the booking')
      +(separate?gateCard('Drop-off gate · different',location.dropoffLatitude!,location.dropoffLongitude!,
        'Separate drop-off pin from the booking',' data-dropoff-card'):'')+'</div>':'')
    +'<details class="gate-options"'+(!recorded?' open':'')+'><summary>Gate coordinates and boarding rate</summary>'
    +coordinates+'<label>Boarding rate<select name="package">'
    +'<option value="daily"'+(packageChoice==='daily'?' selected':'')+'>Daily</option>'
    +'<option value="monthly"'+(packageChoice==='monthly'?' selected':'')+'>30-day package</option></select></label></details>'
    +'<div class="checks" role="group" aria-label="Verification">'
    +check('customerConfirmed','<span data-primary-gate-check>I verified the '+(visit==='dropoff'?'drop-off':visit?'pickup':'customer')
      +' gate and vehicle access</span>','The pin sits on the entrance our vehicle uses, not the street.')
    +check('dropoffConfirmed','I verified the separate drop-off gate and vehicle access',
      'Only when the dog returns to a different gate.',' data-dropoff-check')
    +(fixedRoute?'<p>Fixed kennel entrance and Bawli approach verified '+esc(fixedRoute.verifiedOn)+' ('+esc(fixedRoute.reference)+').</p>':
      check('kennelConfirmed','I verified the kennel entrance pin','The vehicle gate the route starts and ends at.')
      +check('accessConfirmed','I verified the Bawli road-access waypoint','Every loop uses the Bawli approach both ways.'))
    +'</div><div class="transport-action"><p data-transport-hint aria-live="polite">Tick all checks first.</p>'
    +'<button class="action" type="submit" aria-label="Calculate transport"><span class="transport-calculate-full">Calculate transport</span><span class="transport-calculate-short">Calculate</span></button></div></form></section>'
    +'<section class="panel"><h2 class="route-heading">Route &amp; charge <span class="chip">Not calculated</span></h2>'
    +'<p class="route-placeholder"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
    +'<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11Z"/><circle cx="12" cy="10" r="2.2"/></svg>'
    +'<strong>No route yet</strong><span>Each trip is a full loop: kennel, Bawli, gate, Bawli, kennel.</span></p></section></div></div>';
}

export function renderStaffTransportForm(source:StaffInvoiceSource,
  packageChoice:StaffPackageChoice,revision:number,fixedRoute?:FixedRouteEvidence):string{
  return layout('Transport review',
    '<a class="back" href="/staff/draft?id='+encodeURIComponent(source.bookingId)+'">← Boarding estimate</a>'+
    '<h1>Price pickup & drop-off</h1>'+
    (revision>0?'<p><a href="/staff/invoices/review?id='+encodeURIComponent(source.bookingId)+'">Owner approval of saved estimate</a></p>':'')+
    '<p class="intro"><strong>'+esc(source.customerName)+'</strong> · '+esc(source.petNames)+
    ' · Booking '+esc(source.bookingId.slice(0,8).toUpperCase())+'</p>'+
    renderStaffTransportFormPane(source,packageChoice,revision,fixedRoute)
  );
}

/** Compare a versioned screen with fresh server prices. Check timestamps may advance. */
export function transportQuoteFingerprint(result:CoordinatedDraft):string|undefined {
  const {pricingSnapshot,fuelRateSnapshot,quote}=result.draft;
  const fuel=pricingSnapshot?.transport?.fuel;
  if(!pricingSnapshot||!fuel||!result.route.ok)return;
  const route=result.route.estimate;
  const material=[
    quote,route.loopDistanceKm,route.dropoffLoopDistanceKm,route.plannedRoundTrips,route.totalDrivenKm,
    [route.kennelPin,route.kennelAccessWaypoint,route.customerPin,route.dropoffPin]
      .map(pin=>pin?[pin.lat,pin.lon]:null),
    fuel.source,fuel.effective,fuel.pkrPerLitre,fuel.note,fuelRateSnapshot?.sourceUrl,
  ];
  return pricingSnapshot.rateCardVersion+'.'+createHash('sha256').update(JSON.stringify(material)).digest('hex');
}

// Schematic from the approved board. Distances appear only from the
// calculated loops below. The drawing does not represent road geometry.
function routeDiagram(route:RouteEstimate,input:StaffTransportSelection):string{
  const split=input.visit==='both'&&!!route.dropoffPin;
  const gate=split||input.visit==='pickup'?'Pickup gate':input.visit==='dropoff'?'Drop-off gate':'Pickup &amp; drop-off gate';
  return '<div class="route-diagram"><svg viewBox="0 0 560 230" role="img" aria-label="Route diagram: kennel entrance, Bawli and customer gates">'
    +'<g fill="none" stroke="#bfe3f4" stroke-width="3" stroke-linecap="round">'
    +'<path d="M52 186 C120 196 170 150 214 118"/><path d="M214 118 C300 70 380 78 470 46"/>'
    +(split?'<path d="M214 118 C300 140 380 150 460 184" stroke-dasharray="2 7"/>':'')+'</g>'
    +'<g fill="#bfe3f4"><rect x="44" y="178" width="16" height="16" rx="3"/><circle cx="470" cy="46" r="8"/></g>'
    +'<g fill="#0e0809" stroke="#bfe3f4" stroke-width="3"><circle cx="214" cy="118" r="8"/>'
    +(split?'<circle cx="460" cy="184" r="8"/>':'')+'</g>'
    +'<g fill="#fff" font-size="14" font-weight="800"><text x="40" y="214">Kennel entrance</text><text x="186" y="98">Bawli</text>'
    +'<text x="462" y="30" text-anchor="end">'+gate+'</text>'
    +(split?'<text x="452" y="211" text-anchor="end">Drop-off gate</text>':'')+'</g>'
    +'<text x="168" y="80" fill="#bfe3f4" font-size="11" class="route-distance">both ways via</text></svg></div>';
}

function routeLoops(route:RouteEstimate,input:StaffTransportSelection):string{
  const distinctDropoff=input.dropoffPin&&
    (input.dropoffPin.lat!==input.customerPin.lat||input.dropoffPin.lon!==input.customerPin.lon);
  const first=input.visit==='dropoff'?'Drop-off':'Pickup';
  const loops:{service:string;km:number|undefined}[]=[{service:first,km:route.loopDistanceKm}];
  if(input.visit==='both'){
    const secondKm=route.plannedRoundTrips===2
      ?route.dropoffLoopDistanceKm??(distinctDropoff?undefined:route.loopDistanceKm)
      :undefined;
    loops.push({service:'Drop-off',km:secondKm});
  }
  return '<ol class="route-loops" aria-label="Route sequence">'+loops.map(({service,km},index)=>
    '<li><div class="route-loop-heading"><span>Loop '+(index+1)+' · '+service+'</span>'
    +'<span class="nowrap">'+(km===undefined?'Unavailable':decimal(km,3)+' km')+'</span></div>'
    +'<p>Vehicle entrance → Bawli → '+service.toLowerCase()+' gate → Bawli → vehicle entrance</p></li>'
  ).join('')+'</ol>';
}

function fuelDetails(draft:CoordinatedDraft['draft']):string{
  const pricing=draft.pricingSnapshot?.transport;
  if(pricing){
    const fuel=pricing.fuel;
    const amount=(n:number)=>'Rs. '+n.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
    return '<dl class="route-figures"><dt>Fuel used at '+decimal(pricing.kmPerLitre,1)+' km/L</dt><dd>'
      +decimal(pricing.litres,3)+' L</dd><dt>Petrol price</dt><dd>PKR '+decimal(fuel.pkrPerLitre,2)
      +'/L</dd><dt>Fuel cost</dt><dd>'+amount(pricing.fuelCost)+'</dd><dt>With '+decimal(pricing.markupPct,0)
      +'% markup on fuel</dt><dd>'+amount(pricing.exact)+'</dd></dl>'
      +'<p class="fuel-evidence">'+esc(fuel.note)+' · Effective '+esc(fuel.effective)+' · Checked '+esc(fuel.checkedAt)+'</p>';
  }
  const fuel=draft.fuelRateSnapshot;
  return fuel?'<p class="fuel-evidence">Pakistan national notified petrol rate, excluding Islamabad pump freight. PKR '
    +decimal(fuel.pricePkrPerLitre,2)+'/L · Effective '+esc(fuel.effectiveDate)+' · Checked '+esc(fuel.retrievedAt)+'</p>':'';
}

export function renderStaffTransportResultPane(
  input:StaffTransportSelection,result:CoordinatedDraft,fixedRouteVerified=false,changed=false,options:TransportResultOptions={}
):string {
  const line=result.draft.quote.lines.find(l=>l.label==='Pet transport');
  const pricing=result.draft.pricingSnapshot?.transport;
  const ready=result.route.ok&&!!line&&
    !!(result.draft.fuelRateSnapshot||pricing?.fuel.source==='fixed')&&
    input.customerConfirmed&&(fixedRouteVerified||input.kennelConfirmed&&input.accessConfirmed)&&
    (!input.dropoffPin||input.dropoffConfirmed);
  const route=result.route.ok?result.route.estimate:null;
  const warnings=[...result.draft.unresolved];
  if(!result.route.ok)warnings.push(result.route.detail);

  const issues=warnings.map(x=>'<li>'+esc(x)+'</li>').join('');
  const keys:Record<string,string|number|boolean>={
    id:input.bookingId,package:input.packageChoice,visit:input.visit,
    latitude:input.customerPin.lat,longitude:input.customerPin.lon,revision:input.revision
  };
  const reviewedQuote=transportQuoteFingerprint(result);
  if(reviewedQuote)keys.reviewedQuote=reviewedQuote;
  if(input.dropoffPin){
    keys.dropoffLatitude=input.dropoffPin.lat;
    keys.dropoffLongitude=input.dropoffPin.lon;
  }
  const flags=['customerConfirmed','kennelConfirmed','accessConfirmed','dropoffConfirmed'] as const;
  const replay=Object.entries(keys).map(([k,v])=>hidden(k,v)).join('')+
    flags.filter(k=>input[k]).map(k=>hidden(k,'yes')).join('')+hidden('action','save');
  const boarding=result.draft.quote.lines.filter(row=>row.label!=='Pet transport').reduce((total,row)=>total+row.totalPkr,0)
    -result.draft.quote.discounts.reduce((total,row)=>total+row.amountPkr,0);
  const gateStatus=(confirmed:boolean)=>confirmed?'Vehicle access verified for this review':'Vehicle access needs verification';
  const checks='<section class="panel"><h2>Gates &amp; checks</h2><div class="gate-cards">'
    +gateCard(input.visit==='dropoff'?'Drop-off gate':input.visit==='both'&&!input.dropoffPin?'Pickup &amp; drop-off gate':'Pickup gate',input.customerPin.lat,input.customerPin.lon,gateStatus(input.customerConfirmed))
    +(input.dropoffPin?gateCard('Drop-off gate · different',input.dropoffPin.lat,input.dropoffPin.lon,gateStatus(input.dropoffConfirmed)):'')
    +'</div><p class="muted">'+(fixedRouteVerified?'Kennel entrance and Bawli approach verified.'
      :(input.kennelConfirmed?'Kennel entrance verified.':'Kennel entrance needs verification.')
      +' '+(input.accessConfirmed?'Bawli approach verified.':'Bawli approach needs verification.'))+'</p>'
    +(options.changeHref?'<a class="change-transport" href="'+esc(options.changeHref)+'">Change transport details</a>':'')
    +'</section>';
  return '<div class="staff-transport transport-result">'+
    (changed?'<p class="warn" role="alert">The estimate changed. Review these figures before saving.</p>':'')+
    '<div class="transport-grid"><div>'+checks+
    '<section class="panel transport-estimate"><h2>Review-only estimate</h2><dl class="estimate-figures"><dt>Boarding + requested extras</dt><dd>'+
    money(boarding)+'</dd><dt>Transport'+(line?' (rounded up)':'')+'</dt><dd>'+(line?money(line.totalPkr):'Not priced')+'</dd>'+
    '<dt class="total">Review total</dt><dd class="total">'+money(result.draft.quote.totalPkr)+'</dd></dl>'+
    (issues?'<details><summary>Review before final approval</summary><ul>'+issues+'</ul></details>':'')+'</section></div>'+
    '<section class="panel"><h2 class="route-heading">Route &amp; charge <span class="chip">'+
    (ready?'Review only':route?'Not priced':'Not calculated')+'</span></h2>'+
    (route?routeDiagram(route,input)+routeLoops(route,input)+'<dl class="route-figures"><dt>Total driven</dt><dd>'+decimal(route.totalDrivenKm,3)
      +' km</dd></dl>':'<p class="route-placeholder"><strong>No route yet</strong>Check the gates and road access.</p>')+
    fuelDetails(result.draft)+
    (line?'<div class="transport-total"><span>Transport, rounded up</span><strong>PKR '+line.totalPkr.toLocaleString('en-PK')+'</strong></div>':'')+
    (ready?'<form method="post" action="'+esc(options.formAction??'/staff/transport')+'">'+replay+
      '<p class="muted">Saving checks the route, rate card and fuel price again. The saved result is a review-only estimate.</p>'+
      '<button class="action" type="submit">Save review-only estimate</button></form>':
      '<p class="warn">No estimate can be saved until the route and current fuel rate are verified.</p>')+
    '<p class="muted">Fuel only: tolls and pump-price differences aren’t included.</p></section></div></div>';
}

export function renderStaffTransportResult(
  source:StaffInvoiceSource,input:StaffTransportSelection,result:CoordinatedDraft,fixedRouteVerified=false,changed=false
):string {
  return layout('Transport estimate',
    '<a class="back" href="/staff/transport?id='+encodeURIComponent(source.bookingId)+'">← Change transport details</a>'+
    '<h1>Transport estimate</h1>'+
    '<p class="intro">'+esc(source.customerName)+' · '+esc(source.petNames)+'</p>'+
    renderStaffTransportResultPane(input,result,fixedRouteVerified,changed)
  );
}
