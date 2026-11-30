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
.staff-transport .transport-grid>.panel{margin:0}.staff-transport .transport-grid>.panel p:first-child{margin-top:0}
.staff-transport .panel p:last-child{margin-bottom:0}.staff-transport .panel .panel{box-shadow:none}
.staff-transport :is(.gate-map,.change-transport){display:inline-flex;align-items:center;min-height:44px}
.staff-transport :is(input,select,button){font:inherit}
.staff-transport :is(input[type=number],select){display:block;width:100%;min-height:44px;padding:8px 10px;border:1px solid #82797d;border-radius:8px}
.staff-transport .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px}
.staff-transport label{display:block;margin:12px 0}.staff-transport .form-grid label{margin:0}
.staff-transport .service{margin:12px 0;padding:0;border:0}.staff-transport .service legend{font-weight:650}
.staff-transport .services{display:flex;gap:8px;flex-wrap:wrap}
.staff-transport .services label{display:flex;gap:5px;align-items:center;min-height:44px;margin:0;padding:5px 9px;border:1px solid #82797d;border-radius:9px;cursor:pointer}
.staff-transport .services label:has(input:checked){background:#def0fa;color:#120709;border-color:#120709}
.staff-transport .check{display:flex;gap:9px;align-items:flex-start;min-height:44px}
.staff-transport .check input{flex:0 0 auto;width:20px;height:20px;margin:1px 0 0}
.staff-transport .check small{display:block;color:#584a53;font-size:13px}
.staff-transport button{min-height:44px;padding:8px 14px;border:0;cursor:pointer;font-weight:750}
.staff-transport .nowrap{white-space:nowrap}.staff-transport .muted{color:#584a53}
.staff-transport .warn{color:#734320;background:#fff0df;border-radius:7px;padding:8px 10px}
.staff-transport .chip{display:inline-block;padding:3px 8px;border-radius:6px;background:#fff0df;color:#734320;font-size:12px;font-weight:750}
.staff-transport .route-placeholder{text-align:center;padding:36px 12px;background:#f2f8fc;border:1px dashed #9eacb8;border-radius:10px}
.staff-transport .route-placeholder strong{display:block}
.staff-transport .route-loops{list-style:none;margin:0;padding:14px;border-radius:12px;color:#eef7ff;background:#120709}
.staff-transport .route-loops li+li{margin-top:10px;padding-top:10px;border-top:1px solid #766470}
.staff-transport .route-loop-heading{display:flex;justify-content:space-between;gap:8px;font-weight:750}
.staff-transport .route-loops p{margin:5px 0 0;color:#cbdce7;font-size:13px}
.staff-transport :is(.route-figures,.estimate-figures){display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:7px 12px;margin:16px 0}
.staff-transport :is(.route-figures,.estimate-figures) dd{margin:0;text-align:right;font-weight:700}
.staff-transport .estimate-figures .total{border-top:1px solid #d4e1eb;padding-top:8px;font-weight:800}
.staff-transport .fuel-evidence{padding-left:10px;border-left:2px solid #fd6e6e;font-size:13px}
@media(max-width:1099px){.staff-transport .transport-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:580px){.staff-transport .form-grid{grid-template-columns:minmax(0,1fr)}}
`;
const layout=(title:string,body:string):string=>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta name="robots" content="noindex,nofollow"><title>'+esc(title)+' | Apex Kennels</title>'+
  '<style>'+APEX_STAFF_THEME_CSS+standaloneTransportCss+staffTransportPaneCss+'</style></head><body>'+
  '<main class="wrap">'+APEX_STAFF_BRAND+body+'</main></body></html>'
const hidden=(k:string,v:string|number|boolean):string=>'<input type="hidden" name="'+k+'" value="'+esc(String(v))+'">';
function gateMap(lat:number|null|undefined,lon:number|null|undefined):string{
  if(typeof lat!=='number'||typeof lon!=='number'||!isTransportServiceLocation(lat,lon))return '';
  return '<a class="gate-map" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q='
    +encodeURIComponent(lat+','+lon)+'">Open in Google Maps (opens in a new tab)</a>';
}

type FixedRouteEvidence={verifiedOn:string;reference:string};
type TransportFormOptions={formAction?:string};
type TransportResultOptions=TransportFormOptions&{changeHref?:string};

export function renderStaffTransportFormPane(source:StaffInvoiceSource,
  packageChoice:StaffPackageChoice,revision:number,fixedRoute?:FixedRouteEvidence,options:TransportFormOptions={}):string{
  const location=source.transportLocation;
  const visit=location?.service??'';
  const option=(value:string,label:string)=>'<label><input type="radio" name="visit" value="'+value+'"'+
    (visit===value?' checked':'')+' required>'+label+'</label>';
  return '<div class="staff-transport"><div class="transport-grid"><section class="panel"><h2>Gates &amp; checks</h2>'+
    '<p class="muted">Confirm the exact vehicle entrance for the requested service.</p>'+
    '<form action="'+esc(options.formAction??'/staff/transport')+'" method="post">'+
    hidden('id',source.bookingId)+hidden('revision',revision)+hidden('action','quote')+
    '<label>Boarding rate<select name="package">'+
    '<option value="daily"'+(packageChoice==='daily'?' selected':'')+'>Daily</option>'+
    '<option value="monthly"'+(packageChoice==='monthly'?' selected':'')+'>30-day package</option></select></label>'+
    '<fieldset class="service"><legend>Service</legend><div class="services">'+option('pickup','Pickup')+
    option('dropoff','Drop-off')+option('both','Both')+'</div></fieldset>'+
    '<div class="form-grid">'+
    '<label>Customer gate latitude<input name="latitude" type="number" step="any" min="23" max="38" required value="'+
    (location?esc(String(location.latitude)):'')+'"></label>'+
    '<label>Customer gate longitude<input name="longitude" type="number" step="any" min="60" max="78" required value="'+
    (location?esc(String(location.longitude)):'')+'"></label></div>'+
    gateMap(location?.latitude,location?.longitude)+
    '<p class="muted">The first location is the pickup gate for Both, or the selected service gate for a one-way trip. '+
    'Use the customer-approved Maps pin; old Google Form addresses must be verified.</p>'+
    '<details class="panel"'+(location?.dropoffLatitude!=null&&location?.dropoffLongitude!=null?' open':'')+'>'+
    '<summary><strong>Different drop-off location</strong> (optional for Both)</summary>'+
    '<p class="muted">Leave blank when the dog will return to the pickup gate.</p>'+
    '<div class="form-grid"><label>Drop-off latitude<input name="dropoffLatitude" type="number" step="any" min="23" max="38" value="'+
      (location?.dropoffLatitude!=null?esc(String(location.dropoffLatitude)):'')+'"></label>'+
    '<label>Drop-off longitude<input name="dropoffLongitude" type="number" step="any" min="60" max="78" value="'+
      (location?.dropoffLongitude!=null?esc(String(location.dropoffLongitude)):'')+'"></label></div>'+
    gateMap(location?.dropoffLatitude,location?.dropoffLongitude)+
    '<label class="check"><input type="checkbox" name="dropoffConfirmed" value="yes">I verified the separate drop-off gate and vehicle access</label></details>'+
    '<label class="check"><input type="checkbox" name="customerConfirmed" value="yes"><span>I verified the customer gate and vehicle access'+
    '<small>The pin sits on the entrance the vehicle uses.</small></span></label>'+
    (fixedRoute?'<p>Fixed kennel entrance and Bawli approach verified '+esc(fixedRoute.verifiedOn)+' ('+esc(fixedRoute.reference)+').</p>':
    '<label class="check"><input type="checkbox" name="kennelConfirmed" value="yes">I verified the kennel entrance pin</label>'+
    '<label class="check"><input type="checkbox" name="accessConfirmed" value="yes">I verified the Bawli road-access waypoint</label>')+
    '<button type="submit">Calculate transport</button></form></section>'+
    '<section class="panel"><h2>Route &amp; charge <span class="chip">Not calculated</span></h2>'+
    '<p class="route-placeholder"><strong>No route yet</strong>Each service is a full loop via Bawli in both directions.</p></section></div></div>';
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
  return '<div class="staff-transport">'+
    (options.changeHref?'<a class="change-transport" href="'+esc(options.changeHref)+'">← Change transport details</a>':'')+
    (changed?'<p class="warn" role="alert">The estimate changed. Review these figures before saving.</p>':'')+
    '<div class="transport-grid"><section class="panel"><h2>Route &amp; charge</h2>'+
    (route?routeLoops(route,input)+'<dl class="route-figures"><dt>Total driven</dt><dd>'+decimal(route.totalDrivenKm,3)
      +' km</dd></dl>':'<p class="route-placeholder"><strong>No route yet</strong>Check the gates and road access.</p>')+
    fuelDetails(result.draft)+'</section>'+
    '<section class="panel"><h2>Review-only estimate</h2><dl class="estimate-figures"><dt>Boarding + requested extras</dt><dd>'+
    money(boarding)+'</dd><dt>Transport'+(line?' (rounded up)':'')+'</dt><dd>'+(line?money(line.totalPkr):'Not priced')+'</dd>'+
    '<dt class="total">Review total</dt><dd class="total">'+money(result.draft.quote.totalPkr)+'</dd></dl>'+
    '<p class="muted">Staff approval is required. The transport charge covers fuel and its markup.</p></section></div>'+
    (issues?'<section class="panel"><h2>Review before final approval</h2><ul>'+issues+'</ul></section>':'')+
    (ready?'<form method="post" action="'+esc(options.formAction??'/staff/transport')+'" class="panel">'+replay+
      '<p class="warn">Saving checks the route, rate card and fuel price again. '+
      'The saved result is an internal estimate, not an issued invoice.</p>'+
      '<button type="submit">Save review-only estimate</button></form>':
      '<p class="warn">No estimate can be saved until the route and current fuel rate are verified.</p>')+'</div>';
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
