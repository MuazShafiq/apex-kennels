import type {SavedReview} from './staff-saved-review.ts';
import type {RateTerms} from './rate-card.ts';
import {APEX_STAFF_THEME_CSS,APEX_STAFF_BRAND} from './apex-brand.ts';
import {Client} from '@neondatabase/serverless';
import {isSyntheticBooking} from './synthetic-booking.ts';
import {buildApexInvoiceDraft,type ApexDraftQuote} from './apex-invoice-draft.ts';
import {countBilledDays} from './pricing.ts';
import {renderInvoiceHtml} from './invoice.ts';
import type {RouteEstimate} from './transport-route.ts';
import type {VerifiedPetrolRate} from './islamabad-petrol-rate.ts';
import type {StaffBookingDetail} from './staff-booking-detail.ts';
import type {StaffFilter} from './staff-bookings.ts';
import type {Quote} from './pricing.ts';
import type {DeliveryState} from './invoice-delivery.ts';

export type StaffInvoiceSource={
  bookingId:string;
  customerName:string;
  petNames:string;
  petBreeds?:string;
  petCount:number;
  cameraPetCount?:number;
  startDate:string;
  endDate:string;
  status:string;
  cameraCageRequested:boolean|null;
  transportRequested:boolean|null;
  /** Optional new website pin; legacy Form records have no confirmed pin. */
  transportLocation?:{latitude:number;longitude:number;service:'pickup'|'dropoff'|'both';customerConfirmed:boolean;
    dropoffLatitude?:number|null;dropoffLongitude?:number|null}|null;
  synthetic:boolean;
};
export type StaffPackageChoice='daily'|'monthly';
export type StaffPackageSelection=StaffPackageChoice|'auto';
export type StaffDraftReview={
  booking:StaffInvoiceSource;
  packageChoice:StaffPackageChoice;
  draft:ApexDraftQuote|null;
  /** Generated only after the staff-verified route and fresh fuel lookup. */
  transport?:{route:RouteEstimate;fuelRate?:VerifiedPetrolRate};
  issues:string[];
  previewOnly:true;
  canSend:false;
  canApprove:false;
};

/** Use the booking detail's existing read for the initial estimate pane. */
export function staffInvoiceSourceFromDetail(booking:StaffBookingDetail):StaffInvoiceSource{
  const pets=[...booking.pets].sort((a,b)=>a.name.localeCompare(b.name));
  const location=booking.transportLocation;
  const service=location?.service;
  const transportLocation:StaffInvoiceSource['transportLocation']=location&&(service==='pickup'||service==='dropoff'||service==='both')
    ? {...location,service}:null;
  return {
    bookingId:booking.id,customerName:booking.customerName,petNames:pets.map(pet=>pet.name).join(', '),
    petCount:pets.length,
    cameraPetCount:pets.filter(pet=>pet.care_details?.cameraCageRequested??booking.cameraCageRequested).length,
    startDate:booking.startDate,endDate:booking.endDate,status:booking.status,
    cameraCageRequested:booking.cameraCageRequested,transportRequested:booking.pickupDropoffRequested,
    transportLocation,synthetic:booking.isSynthetic,
  };
}

export function parseStaffDraftRequest(url:URL):{bookingId:string;packageChoice:StaffPackageSelection}{
  const bookingId=url.searchParams.get('id')??'';
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(bookingId)){
    throw new Error('Invalid booking id');
  }
  const choice=url.searchParams.get('package')??'auto';
  if(choice!=='auto'&&choice!=='daily'&&choice!=='monthly')throw new Error('Invalid package choice');
  return {bookingId,packageChoice:choice};
}
type Row={
  id:string;customer_name:string;pet_names:string;pet_breeds:string|null;pet_count:number|string;camera_pet_count:number|string;
  start_date:string;end_date:string;status:string;
  camera_cage_requested:boolean|null;pickup_dropoff_requested:boolean|null;
  external_submission_id:string|null;
};

/** Read-only, parameterized fetch of invoice-relevant data. NEVER load private care/health notes. */
export async function readStaffInvoiceSource(databaseUrl:string,bookingId:string):Promise<StaffInvoiceSource|null>{
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(bookingId)){
    throw new Error('Invalid booking id');
  }
  const db=new Client(databaseUrl);
  await db.connect();
  try{
    const result=await db.query<Row>(
      "SELECT b.id::text AS id,b.status,c.full_name AS customer_name,"
      +"b.start_date::text AS start_date,b.end_date::text AS end_date,"
      +"d.camera_cage_requested,d.pickup_dropoff_requested,"
      +"COALESCE(STRING_AGG(p.name, ', ' ORDER BY p.name),'') AS pet_names,"
      +"COALESCE(STRING_AGG(DISTINCT p.breed, ', ' ORDER BY p.breed),'') AS pet_breeds,"
      +"COUNT(bp.pet_id)::integer AS pet_count,"
      +"COUNT(bp.pet_id) FILTER (WHERE COALESCE("
      +"(to_jsonb(bp)->'care_details'->>'cameraCageRequested')::boolean,d.camera_cage_requested)"
      +")::integer AS camera_pet_count,"
      +"b.external_submission_id "
      +"FROM public.booking_requests b "
      +"JOIN public.customers c ON c.id=b.customer_id "
      +"LEFT JOIN public.booking_form_details d ON d.booking_id=b.id "
      +"LEFT JOIN public.booking_pets bp ON bp.booking_id=b.id "
      +"LEFT JOIN public.pets p ON p.id=bp.pet_id "
      +"WHERE b.id=$1 GROUP BY b.id,c.id,d.booking_id",
      [bookingId]
    );
    const row=result.rows[0];
    if(!row)return null;
    let transportLocation:StaffInvoiceSource['transportLocation']=null;
    try{
      const pin=await db.query<{latitude:number;longitude:number;
        service:'pickup'|'dropoff'|'both';customer_confirmed:boolean;
        dropoff_latitude:number|null;dropoff_longitude:number|null}>(
        'SELECT latitude,longitude,service,customer_confirmed,dropoff_latitude,dropoff_longitude '+
        'FROM public.booking_transport_locations WHERE booking_id=$1',
        [bookingId]
      );
      if(pin.rows[0])transportLocation={
        latitude:pin.rows[0].latitude,longitude:pin.rows[0].longitude,
        service:pin.rows[0].service,customerConfirmed:pin.rows[0].customer_confirmed,
        dropoffLatitude:pin.rows[0].dropoff_latitude,dropoffLongitude:pin.rows[0].dropoff_longitude
      };
    }catch(error){
      // The replacement website is not live and this additive table may not exist.
      if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
    }
    return {
      bookingId:row.id,
      customerName:row.customer_name,
      petNames:row.pet_names,
      petBreeds:row.pet_breeds||undefined,
      petCount:Number(row.pet_count),
      cameraPetCount:Number(row.camera_pet_count),
      startDate:row.start_date,
      endDate:row.end_date,
      status:row.status,
      cameraCageRequested:row.camera_cage_requested,
      transportRequested:row.pickup_dropoff_requested,transportLocation,
      synthetic:isSyntheticBooking({customerName:row.customer_name,petName:row.pet_names,externalResponseId:row.external_submission_id??undefined}),
    };
  }finally{
    await db.end();
  }
}

/**
 * Never converts a booking into a customer-facing invoice.
 * This is a pricing *estimate*, not confirmed accommodation availability,
 * and missing transport is an intentionally unpriced line.
 */
export function prepareStaffDraftReview(
  source:StaffInvoiceSource,
  selection:StaffPackageSelection,
  card?:RateTerms
):StaffDraftReview{
  source={...source,synthetic:source.synthetic||isSyntheticBooking({customerName:source.customerName,petName:source.petNames})};
  const packageChoice:StaffPackageChoice=selection==='auto'?'daily':selection;
  const issues:string[]=[];
  if(source.status!=='approved')issues.push('Booking is not approved for boarding.');
  if(source.cameraCageRequested===null){
    issues.push('Cage preference missing; do not assume normal cage.');
    return {booking:source,packageChoice,draft:null,issues,previewOnly:true,canSend:false,canApprove:false};
  }
  if(source.transportRequested===null){
    issues.push('Transport preference missing; no complete estimate is possible.');
    return {booking:source,packageChoice,draft:null,issues,previewOnly:true,canSend:false,canApprove:false};
  }
  if(!Number.isSafeInteger(source.petCount)||source.petCount<1||source.petCount>100){
    issues.push('No reliable pet quantity; verify booking before pricing.');
    return {booking:source,packageChoice,draft:null,issues,previewOnly:true,canSend:false,canApprove:false};
  }
  const monthly=packageChoice==='monthly';
  const billedDays=countBilledDays(source.startDate,source.endDate,'inclusive_days');
  if(monthly&&billedDays!==30){
    issues.push('The monthly discount applies to a 30 billed-day stay.');
    return {booking:source,packageChoice,draft:null,issues,previewOnly:true,canSend:false,canApprove:false};
  }
  if(monthly)issues.push('30-day discount: confirm dates before approving the invoice.');
  if((source.cameraPetCount??Number(source.cameraCageRequested))>0)issues.push('Camera cage REQUESTED: check availability.');
  if(source.transportRequested)issues.push(
    'Transport amount excluded. Check pickup location and driving route before quoting.'
  );
  const draft=buildApexInvoiceDraft({
    startDate:source.startDate,endDate:source.endDate,
    cage:source.cameraCageRequested?'camera':'normal',
    petCount:source.petCount,cameraPetCount:source.cameraPetCount,fullMonthPackageSelected:monthly,
    transport:{requested:source.transportRequested},
  },card);
  return {booking:source,packageChoice,draft,issues,previewOnly:true,canSend:false,canApprove:false};
}

/**
 * Staff-only printable review copy. This has no official invoice number,
 * bank details, approval or sending action. Deliberately refuse incomplete
 * transport pricing or incomplete boarding rates.
 */
export function renderPrintableStaffReview(review:StaffDraftReview,reviewDate:string):string{
  if(!review.draft||review.booking.transportRequested)
    throw new Error('A complete boarding-only estimate is required');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(reviewDate))
    throw new Error('Invalid review date');
  return renderInvoiceHtml({
    number:'REVIEW-'+review.booking.bookingId.slice(0,8).toUpperCase(),
    issuedOn:reviewDate,
    billedTo:review.booking.customerName,
    petName:review.booking.petNames,
    petBreed:review.booking.petBreeds,
    status:'DRAFT',
    reviewOnly:true,
    demo:review.booking.synthetic
  },review.draft.quote);
}

function esc(v:string):string{
  return v.replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]??c));
}
const pkr=(n:number)=>'PKR '+n.toLocaleString('en-PK');
const saveAvailable=(source:StaffInvoiceSource)=>source.transportRequested===false
  &&['requested','reviewing','approved'].includes(source.status);
function renderSaveEstimate(review:StaffDraftReview,revision:number,currentVersion?:number,returnToPane?:{lane?:StaffFilter}):string{
  const source=review.booking;
  const lane=returnToPane?.lane;
  const query=returnToPane?'?'+new URLSearchParams({return:'estimate',...(lane?{from:'run',status:lane.status,q:lane.query}:{})}):'';
  return '<form method="post" action="/staff/draft/save'+esc(query)+'">'
    +'<input type="hidden" name="id" value="'+esc(source.bookingId)+'">'
    +'<input type="hidden" name="package" value="'+esc(review.packageChoice)+'">'
    +'<input type="hidden" name="revision" value="'+revision+'">'
    +(currentVersion===undefined?'':'<input type="hidden" name="rateCard" value="'+currentVersion+'">')
    +'<button type="submit">'+(source.synthetic?(revision?'Update synthetic test draft':'Save synthetic test draft')
      :(revision?'Update saved draft':'Save internal draft'))+'</button></form>';
}
function quoteRows(quote:Quote,preview:boolean):string{
  const lines=[...quote.lines];
  if(preview&&!lines.some(line=>/^Grooming(?: |$)/i.test(line.label))){
    const transport=lines.findIndex(line=>line.label==='Pet transport');
    lines.splice(transport<0?lines.length:transport,0,{label:'Grooming',quantity:1,unitPricePkr:0,totalPkr:0});
  }
  const money=(amount:number)=>amount.toLocaleString('en-PK');
  return lines.map(line=>{
    const grooming=preview&&line.totalPkr===0&&/^Grooming(?: |$)/i.test(line.label);
    const label=preview&&line.label==='Standard boarding'?'Boarding · standard'
      :preview&&line.label==='Camera cage boarding'?'Boarding · camera cage':grooming?'Grooming':line.label;
    const quantity=grooming?'—':money(line.quantity);
    const rate=line.unitPricePkr===0?'Free':money(line.unitPricePkr);
    return '<tr><th scope="row">'+esc(label)+'</th><td class="number line-quantity">'+quantity
      +'</td><td class="number line-rate">'+rate
      +'</td><td class="line-calculation">'+(grooming?rate:quantity+' × '+rate)
      +'</td><td class="number">'+money(line.totalPkr)+'</td></tr>';
  }).join('');
}

export type EstimateInvoiceReadiness={
  access:'disabled'|'owner-only'|'owner';
  ownerPanel?:string;
  approved?:{id:string;status:'approved'|'issued';number:string;quote:Quote;packageChoice:StaffPackageChoice;
    delivery?:DeliveryState|'not-recorded'|'unavailable';issuedAt?:string;deliveryUpdatedAt?:string;providerAccepted?:boolean};
  paymentReady?:boolean;
  transportFresh?:boolean;
};

function estimatePdfPreview(title:string,url:string):string{
  return '<div class="estimate-pdf-preview" data-invoice-pdf="'+esc(url)+'">'
    +'<canvas hidden role="img" aria-label="'+esc(title)+', first page"></canvas>'
    +'<p data-pdf-status aria-live="polite">Open the PDF to view all pages.</p></div>';
}

const deliveryDate=new Intl.DateTimeFormat('en-GB',{
  day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Karachi',
});
function invoiceTime(value?:string):string{
  if(!value)return '';
  const at=new Date(value);
  return Number.isFinite(at.getTime())?'<time datetime="'+esc(at.toISOString())+'">'+esc(deliveryDate.format(at))+'</time>':'';
}

function invoiceDeliveryTimeline(invoice:NonNullable<EstimateInvoiceReadiness['approved']>,label:string):string{
  const state=invoice.delivery;
  const accepted=state==='provider_accepted'||state==='delivered'||invoice.providerAccepted;
  const done=state==='delivered';
  const failed=state==='failed';
  const step=(text:string,tone:'done'|'failed'|'waiting',note?:string)=>'<li data-tone="'+tone+'"><span class="delivery-dot" aria-hidden="true">'
    +(tone==='done'?'✓':tone==='failed'?'×':'')+'</span><span><strong>'+text+'</strong>'+ (note??'')+'</span></li>';
  const acceptedLabel=accepted?'':failed?'<small>Acceptance not recorded</small>':'<small>Awaiting acceptance</small>';
  const deliveryLabel=done?'':state==='provider_accepted'?'<small>Awaiting delivery confirmation</small>'
    :label?'<small>'+esc(label)+'</small>':'';
  const html='<p class="issued-meta"><strong>No. '+esc(invoice.number)+'</strong><span>'+pkr(invoice.quote.totalPkr)+'</span></p>'
    +'<ol class="delivery-timeline">'+step('Issued','done',invoiceTime(invoice.issuedAt))
    +step('Accepted by WhatsApp',accepted?'done':failed?'failed':'waiting',
      acceptedLabel+(state==='provider_accepted'?invoiceTime(invoice.deliveryUpdatedAt):''))
    +step('Delivered',done?'done':failed?'failed':'waiting',deliveryLabel+
      (done||failed?invoiceTime(invoice.deliveryUpdatedAt):''))+'</ol>';
  return html+(failed?'<p class="delivery-note">The invoice is still issued. Open it to review delivery options.</p>':'');
}

export const staffEstimateStyles=`
.estimate-pane{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px;align-items:start}
.estimate-pane .owner-invoice-inline{grid-column:1/-1;min-width:0}
.estimate-pane .panel{margin:0;min-width:0}
.estimate-pane h2{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.estimate-pane fieldset{min-width:0;border:0;padding:0;margin:0}
.estimate-pane legend,.wrap .estimate-copy-label{margin-bottom:8px;font:600 11px/1.2 'Apex JetBrains',monospace;letter-spacing:.22em;text-transform:uppercase}
.estimate-rate{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;min-height:44px;border:1px solid #d4e1eb;border-radius:12px;margin-bottom:8px;cursor:pointer}
.estimate-rate input{width:20px;height:20px;margin:1px 0 0;accent-color:#120709;flex:none}
.estimate-rate:has(input:checked){border-color:#120709;box-shadow:inset 0 0 0 1px #120709}
.estimate-rate:has(input:disabled){color:#685d62;background:#f6fafc;cursor:not-allowed}
.estimate-rate span{display:block}
.estimate-rate span span{font-size:13.5px;color:#41373b}
.estimate-pane button,.estimate-pane .action{font:inherit;font-weight:750;min-height:44px;padding:8px 12px;cursor:pointer}
.estimate-pane .action{display:inline-flex;align-items:center}
.estimate-pane .estimate-cta{display:flex;gap:6px 12px;flex-wrap:wrap;align-items:center;margin:12px 0 0}
.estimate-pane .estimate-lines{overflow:auto;margin-top:14px}
.estimate-pane .estimate-lines:focus-visible{outline:2px solid #120709;outline-offset:2px}
.estimate-pane .line-calculation{display:none}
.estimate-pane table{width:100%;border-collapse:collapse;font-size:14.5px;line-height:1.4}
.estimate-pane :is(td,th){padding:9px 8px;text-align:left;border-bottom:1px solid #dce8ee}
.estimate-pane .number{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.estimate-pane thead th{border-bottom:2px solid #120709;font:700 10.5px/1.3 'Apex JetBrains',monospace;letter-spacing:.16em;text-transform:uppercase;color:#584a53}
.estimate-pane tfoot tr:last-child{font-weight:850}
.estimate-pane tfoot tr:last-child>*{border-top:2px solid #120709;border-bottom:0}
.estimate-pane .estimate-review{min-width:0}
.estimate-copy{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:340px;padding:24px;background:#f6fafc;border:1px dashed #d4e1eb;border-radius:14px;text-align:center;color:#41373b}
.estimate-copy strong{color:#120709;font-size:17px}
.estimate-copy-current{display:grid;gap:8px;padding:16px;background:#fff;border:1px solid #d4e1eb;border-radius:14px}
.estimate-copy-current p{margin:0}
.estimate-pdf-preview{overflow:hidden;border-radius:6px;background:#fff;box-shadow:0 1px 2px #1207092e,0 18px 34px -22px #1207098c}
.estimate-pdf-preview canvas:not([hidden]){display:block;width:100%;height:auto}
.estimate-pdf-preview [data-pdf-status]{margin:0;padding:18px;text-align:center;color:#584a53}
.estimate-pdf-preview+.estimate-copy-current{margin-top:12px}
.estimate-notes{margin-top:12px;font-size:13.5px;color:#41373b}
.estimate-notes summary{cursor:pointer;font-weight:700}
.estimate-notes ul{padding-left:20px}
.estimate-pane .estimate-invoice{padding:16px;margin-top:16px;background:#fff;border:1px solid #d4e1eb;border-radius:18px}
.estimate-pane .estimate-invoice ul{list-style:none;padding:0;margin:10px 0}
.estimate-pane .estimate-invoice li{display:flex;align-items:baseline;gap:9px;padding-block:3px}
.estimate-invoice li::before{content:"";flex:none;width:10px;height:10px;border-radius:50%;border:1.5px solid #a9bac4}
.estimate-invoice li[data-done]::before{background:#286146;border-color:#286146}
.estimate-invoice .issued-meta{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:0 0 12px}
.estimate-invoice .issued-meta strong{font-size:17px}
.estimate-invoice .delivery-timeline{display:grid;gap:10px;list-style:none;margin:0 0 14px;padding:0}
.estimate-invoice .delivery-timeline li{align-items:flex-start;gap:10px;padding:0}
.estimate-invoice .delivery-timeline li::before{display:none}
.delivery-timeline .delivery-dot{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;border:2px solid #b9cad4;font-size:14px;font-weight:800;line-height:1}
.delivery-timeline [data-tone=done] .delivery-dot{color:#fff;background:#216846;border-color:#216846}
.delivery-timeline [data-tone=failed] .delivery-dot{color:#fff;background:#9e122b;border-color:#9e122b}
.delivery-timeline small,.delivery-timeline time{font-size:12.5px;color:#584a53;margin-left:6px}
.estimate-invoice .delivery-note{padding:12px 14px;border-radius:12px;background:#fbe3e7;color:#88132a}
.estimate-invoice .chip.delivery-failed{background:#fbe3e7;color:#88132a}
.estimate-invoice h2{justify-content:space-between}
.estimate-invoice .invoice-secondary{color:#120709;background:#fff;border:1px solid #d4e1eb}
.estimate-invoice .invoice-secondary:first-child{border-color:#120709}
@media(max-width:640px){body:has(#estimate:not([hidden]) .estimate-issued-mobile) main>.mobile-action{display:none}}
@media(max-width:899px){.estimate-pane{grid-template-columns:minmax(0,1fr)}}
@media(max-width:640px){
  .estimate-pane thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .estimate-pane :is(table,tbody,tfoot){display:block}
  .estimate-pane tr{display:grid;grid-template-columns:minmax(0,1fr) auto;border-bottom:1px solid #dce8ee}
  .estimate-pane tbody th{grid-column:1/-1;padding-bottom:0}
  .estimate-pane :is(td,th){border:0;padding:6px 3px}
  .estimate-pane :is(.line-quantity,.line-rate){display:none}
  .estimate-pane .line-calculation{display:block;color:#584a53;white-space:nowrap}
}
`;

export function renderStaffEstimatePane(review:StaffDraftReview,options:{
  saved:SavedReview|null|undefined; currentVersion?:number; useSaved:boolean;
  lane?:StaffFilter; invoice:EstimateInvoiceReadiness;
}):string{
  const {booking:source}=review;
  const {saved,currentVersion,invoice}=options;
  const approved=invoice.approved;
  const locked=!!approved;
  const selectedRate=approved?.packageChoice??review.packageChoice;
  const quote=approved?.quote??(options.useSaved?saved?.snapshot.quote:review.draft?.quote);
  const bookingId=encodeURIComponent(source.bookingId);
  const savedVersion=saved?.snapshot.pricingSnapshot?.rateCardVersion;
  const days=countBilledDays(source.startDate,source.endDate,'inclusive_days');
  const boardingRates=quote?.lines.filter(line=>line.label==='Standard boarding'||line.label==='Camera cage boarding')
    .map(line=>pkr(line.unitPricePkr)+' · '+line.label).join(' / ');
  const transportUnpriced=source.transportRequested===true&&!quote?.lines.some(line=>line.label==='Pet transport');
  const rateForm='<form method="get" action="/staff/booking#estimate">'
    +'<input type="hidden" name="id" value="'+bookingId+'"><input type="hidden" name="tab" value="estimate">'
    +(options.lane?'<input type="hidden" name="from" value="run"><input type="hidden" name="status" value="'+esc(options.lane.status)
      +'"><input type="hidden" name="q" value="'+esc(options.lane.query)+'">':'')
    +'<fieldset'+(locked?' disabled':'')+'><legend>Boarding rate</legend>'
    +'<label class="estimate-rate"><input type="radio" name="package" value="daily"'+(selectedRate==='daily'?' checked':'')
    +'><span><strong>Daily boarding</strong><span>'+(boardingRates?boardingRates+' per dog per billed day':'Per dog per billed day')
    +'</span></span></label>'
    +'<label class="estimate-rate"><input type="radio" name="package" value="monthly" aria-describedby="estimate-package-rule"'
    +(selectedRate==='monthly'?' checked':'')+(days!==30?' disabled':'')
    +'><span><strong>30-day package</strong><span id="estimate-package-rule">Exactly 30 inclusive billed days'
    +(days!==30?' · this stay has '+days:'')+'</span></span></label></fieldset>'
    +(!locked?'<button type="submit">'+(options.useSaved?'Price with current rates':'Update estimate')+'</button>':'')+'</form>';
  const transportName=source.transportLocation?.service==='both'?'Pick-up & drop-off · 2 loops'
    :source.transportLocation?.service==='pickup'?'Pick-up':source.transportLocation?.service==='dropoff'?'Drop-off':'Transport';
  const totals=quote?'<div class="estimate-lines" tabindex="0" role="region" aria-label="Estimate amounts">'
    +'<table><thead><tr><th scope="col">Service</th><th scope="col" class="number">Qty</th>'
    +'<th scope="col" class="number">Rate</th><th scope="col" class="number">Amount</th></tr></thead>'
    +'<tbody>'+quoteRows(quote,!options.useSaved&&!locked)+(transportUnpriced?'<tr><th scope="row">'+esc(transportName)
      +'</th><td class="number line-quantity">1</td><td class="number line-rate">—</td><td class="line-calculation">1 × —</td><td class="number">Not priced</td></tr>':'')+'</tbody>'
    +'<tfoot><tr><th colspan="3" scope="row">Subtotal</th><td class="number">'+pkr(quote.subtotalPkr)+'</td></tr>'
    +quote.discounts.map(discount=>'<tr><th colspan="3" scope="row">'+esc(discount.label)
      +'</th><td class="number">− '+pkr(discount.amountPkr)+'</td></tr>').join('')
    +'<tr><th colspan="3" scope="row">'+(transportUnpriced?'Review total · boarding only':'Review total')
    +'</th><td class="number">'+pkr(quote.totalPkr)+'</td></tr></tfoot></table></div>'
    :'<p>Estimate unavailable. Review the booking details below.</p>';
  const actions=locked?'':source.transportRequested===true
    ?'<a class="action" data-detail-jump href="#transport">'+(saved?'Review transport to update pricing':'Review transport before saving')+'</a>'
    :review.draft&&saveAvailable(source)&&!options.useSaved&&saved!==undefined
      ?renderSaveEstimate(review,saved?.revision??0,currentVersion,{lane:options.lane}):'';
  const reviewPdf='/staff/draft/saved.pdf?id='+bookingId;
  const reviewCopy=saved?estimatePdfPreview('Review copy PDF',reviewPdf)+'<div class="estimate-copy-current"><p><strong>Saved revision '+saved.revision+'</strong> · '+pkr(saved.snapshot.quote.totalPkr)+'</p>'
    +'<p>Saved '+(savedVersion===undefined?'before versioned rate cards':'on rate card '+savedVersion)
    +(currentVersion!==undefined?'. Updating uses rate card '+currentVersion:'')+'.</p>'
    +'<div class="estimate-cta"><a class="action" href="/staff/draft/saved.pdf?id='+bookingId+'">Open review copy</a>'
    +'<a href="/staff/draft/saved.pdf?id='+bookingId+'&amp;download=1">Download PDF</a></div></div>'
    :'<div class="estimate-copy"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
      +'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/></svg>'
      +'<strong>'+(saved===null?'No review copy yet':'Review copy unavailable')+'</strong>'
      +(saved===null?'<span>Save the estimate to create it.</span>':'')+'</div>';
  const preview=review.draft&&source.transportRequested===false&&!options.useSaved&&!locked
    ?'<div class="estimate-cta"><a href="/staff/draft?id='+bookingId+'&amp;package='+review.packageChoice
      +'&amp;format=print">Preview review PDF</a></div>':'';
  const issueNotes=options.useSaved&&!transportUnpriced
    ?review.issues.filter(issue=>!issue.startsWith('Transport amount excluded.')):review.issues;
  const invoiceHref=approved?'/staff/invoices/view?id='+encodeURIComponent(approved.id):'';
  const deliveryLabel=approved?.delivery===undefined?''
    :({queued:'Queued',sending:'Sending',provider_accepted:'Accepted by WhatsApp',delivered:'Delivered',
      failed:'Not delivered',ambiguous:'Delivery status uncertain','not-recorded':'No delivery recorded',
      unavailable:'Delivery status unavailable'} satisfies Record<NonNullable<typeof approved.delivery>,string>)[approved.delivery];
  const frozenNote=approved?'<p class="estimate-frozen">Invoice '+esc(approved.number)+' is '+approved.status
    +'. Its amounts are frozen.</p>':'';
  const issuedPdf=approved?'/staff/invoices/pdf?id='+encodeURIComponent(approved.id):'';
  const issued=approved?.status==='issued'
    ?estimatePdfPreview('Issued invoice PDF',issuedPdf):reviewCopy+preview;
  const issuedActions='<div class="estimate-cta"><a class="action invoice-secondary" href="'+invoiceHref+'">Open invoice</a>'
    +'<a class="action invoice-secondary" href="'+issuedPdf+'">Download PDF</a></div>';
  const issuedMobile='<div class="mobile-action estimate-issued-mobile"><p>'+esc(deliveryLabel||'Issued')+'</p>'
    +'<a class="action" href="'+invoiceHref+'">Review invoice status</a></div>';
  return '<div class="estimate-pane" id="estimate"><section class="panel" aria-labelledby="estimate-heading">'
    +'<h2 id="estimate-heading">Estimate <span class="chip">'+(source.synthetic?'TEST RECORD':saved?'Saved revision '+saved.revision:
      saved===null?'Not saved':'Saved status unavailable')+'</span></h2>'
    +(locked?'':'<p>Staff estimate · not payable</p>')+rateForm+totals+frozenNote+(actions?'<div class="estimate-cta">'+actions+'</div>':'')
    +(!locked&&issueNotes.length?'<details class="estimate-notes"><summary>Review before saving</summary><ul>'
      +issueNotes.map(issue=>'<li>'+esc(issue)+'</li>').join('')+'</ul></details>':'')
    +'</section><section class="estimate-review" aria-labelledby="estimate-copy-heading"><h2 class="estimate-copy-label" id="estimate-copy-heading">'
    +(approved?.status==='issued'?'Invoice '+esc(approved.number):'Review copy')+'</h2>'
    +issued+(saved?'<script type="module" src="/site/staff-invoice-preview.js"></script>':'')
    +'<section class="estimate-invoice" aria-labelledby="estimate-invoice-heading">'
    +'<h2 id="estimate-invoice-heading">Invoice <span class="chip'+(approved?.delivery==='failed'?' delivery-failed':'')+'">'
    +(approved?.status==='issued'?deliveryLabel||'Issued':approved?'Approved':invoice.access==='disabled'?'Approval off':'Owner review')+'</span></h2>'
    +(approved?.status==='issued'?(invoice.ownerPanel?'':invoiceDeliveryTimeline(approved,deliveryLabel)+issuedActions+issuedMobile):'<ul><li'+(source.status==='approved'?' data-done':'')+'>Stay '+(source.status==='approved'?'approved':'needs approval')+'</li><li'
    +(saved?' data-done':'')+'>'
    +(saved?'Estimate saved':saved===null?'Save the estimate':'Saved estimate status unavailable')+'</li>'
    +(source.transportRequested===true&&invoice.transportFresh!==undefined
      ?'<li>'+(invoice.transportFresh?'Saved route and fuel evidence is within its review window':'Review current route and fuel evidence')+'</li>':'')
    +(invoice.paymentReady===undefined?'':'<li>'+(invoice.paymentReady?'Payment setup present':'Payment setup needed')+'</li>')+'</ul>'
    +(invoice.access==='disabled'?'<p>Invoice approval is disabled.</p>'
      :invoice.access==='owner-only'?'<p>Invoice approval requires an owner.</p>'
      :approved?(invoice.ownerPanel?'':'<a class="action" href="'+invoiceHref+'">Open approved invoice</a>')
      :saved&&!source.synthetic&&!invoice.ownerPanel?'<a class="action" href="/staff/invoices/review?id='+bookingId+'">Open owner invoice review</a>':''))
    +'</section></section>'+(invoice.ownerPanel?'<div class="owner-invoice-inline">'+invoice.ownerPanel+'</div>':'')+'</div>';
}

export function renderStaffDraftReview(review:StaffDraftReview,site:'staff'|'demo'='staff',options:{enableSaving?:boolean;savedRevision?:number;saved?:SavedReview|null;currentVersion?:number}={}):string{
  const source=review.booking;
  const savedRevision=options.saved?.revision??options.savedRevision??0;
  const savedVersion=options.saved?.snapshot.pricingSnapshot?.rateCardVersion;
  const formAction=site==='staff'?'/staff/draft':'/demo/draft';
  const select='<form method="get" action="'+formAction+'">'
    +'<input type="hidden" name="id" value="'+esc(source.bookingId)+'">'
    +'<label for="package">Boarding rate</label>'
    +'<select id="package" name="package">'
    +'<option value="daily"'+(review.packageChoice==='daily'?' selected':'')+'>Daily boarding</option>'
    +'<option value="monthly"'+(review.packageChoice==='monthly'?' selected':'')+'>30-day package</option>'
    +'</select><button type="submit">Update estimate</button></form>';
  const rows=review.draft?.quote.lines.map(x=>'<tr><td>'+esc(x.label)+'</td>'
    +'<td class="number">'+x.quantity+'</td><td class="number">'+pkr(x.unitPricePkr)
    +'</td><td class="number">'+pkr(x.totalPkr)+'</td></tr>').join('')??'';
  const issueHtml=review.issues.map(x=>'<li>'+esc(x)+'</li>').join('');
  const discounts=review.draft?.quote.discounts.map(d=>'<div class="discount"><span>'+esc(d.label)+'</span><strong>− '+pkr(d.amountPkr)+'</strong></div>').join('')??'';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    +'<meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<meta name="robots" content="noindex,nofollow"><title>Apex | Invoice review</title>'
    +'<style>:root{font-family:Inter,system-ui,sans-serif;background:#f6f7f4;color:#17352a}'
    +'*{box-sizing:border-box}body{margin:0}.wrap{max-width:950px;margin:36px auto;padding:0 20px}'
    +'h1{font-size:clamp(28px,4vw,44px);letter-spacing:-.045em;margin:12px 0}p{line-height:1.6}'
    +'.tag{font-size:11px;font-weight:800;letter-spacing:.15em;color:#7a8e80;text-transform:uppercase}'
    +'.panel{background:white;border:1px solid #dce5dd;border-radius:16px;padding:26px;margin:18px 0}'
    +'.banner{background:#fff3d7;color:#7a5421;border:1px solid #ecc78e;padding:16px 20px;border-radius:12px;font-weight:700}'
    +'form{display:flex;align-items:end;gap:12px;flex-wrap:wrap}label{display:block;font-size:12px;color:#658074;margin-bottom:6px}'
    +'select,button{padding:11px;border-radius:7px;border:1px solid #cedbd0;font:inherit;font-size:13px}'
    +'button{background:#214b36;color:white;border:0;cursor:pointer}a{color:#235b43}'
    +'table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #e5eee7;padding:14px 8px;text-align:left}'
    +'th{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#7c9183}'
    +'.number{text-align:right;white-space:nowrap}.sum{display:flex;justify-content:space-between;margin-top:26px;font-size:18px;font-weight:750}'
    +'ul{line-height:1.8;color:#6a5231;font-size:13px}.muted{color:#708579;font-size:12px}'
    +'.discount{display:flex;justify-content:space-between;gap:12px;margin-top:16px;color:#386d45;font-weight:700;font-size:13px}'
    +'@media(max-width:620px){.panel{padding:15px}table{font-size:11px}}'+APEX_STAFF_THEME_CSS+'</style></head><body>'
    +'<main class="wrap">'+APEX_STAFF_BRAND+'<a href="'+(site==='staff'?'/staff':'/demo/staff')+'">← Booking queue</a>'
    +'<div class="tag" style="margin-top:30px">Apex Kennels / Owner review</div>'
    +'<h1>Boarding price estimate</h1>'
    +(options.saved&&options.currentVersion!==undefined
      ?'<div class="panel"><p>Saved estimate · '+pkr(options.saved.snapshot.quote.totalPkr)+'</p><p>'
        +(savedVersion===undefined?'Saved before versioned rate cards.':'Saved on rate card version '+savedVersion+'.')
        +' Re-saving uses version '+options.currentVersion+' and creates a new revision.</p>'
        +'<a href="/staff/draft/saved.pdf?id='+encodeURIComponent(source.bookingId)+'">Open saved estimate PDF</a></div>':'')
    +'<div class="banner">STAFF ESTIMATE · NOT PAYABLE'
    +(source.synthetic||site==='demo'?' · SYNTHETIC DATA':'')+'</div>'
    +'<div class="panel"><p><strong>'+esc(source.customerName)+'</strong> · '+esc(source.petNames)
    +'</p><p class="muted">'+esc(source.startDate)+' to '+esc(source.endDate)
    +' · Booking '+esc(source.bookingId.slice(0,8))
    +' · '+esc(source.status.toUpperCase())+'</p>'+select+'</div>'
    +(review.draft
      ? '<div class="panel"><table><thead><tr><th>Service</th><th class="number">Qty</th>'
        +'<th class="number">Rate</th><th class="number">Subtotal</th></tr></thead><tbody>'
        +rows+'</tbody></table>'+discounts+'<div class="sum"><span>'
        +(source.transportRequested?'Boarding-only estimate · transport excluded':'Provisional subtotal')
        +'</span><span>'+pkr(review.draft.quote.totalPkr)+'</span></div>'
        +(site==='staff'&&source.transportRequested
          ?'<p><a href="/staff/transport?id='+encodeURIComponent(source.bookingId)+'">Calculate pickup / drop-off</a></p>':'')
        +(site==='staff'&&!source.transportRequested
          ?'<p><a href="/staff/draft?id='+encodeURIComponent(source.bookingId)
            +'&amp;package='+encodeURIComponent(review.packageChoice)
            +'&amp;format=print">Preview invoice (PDF)</a></p>':'')
        +(site==='staff'&&options.enableSaving&&saveAvailable(source)
          ?renderSaveEstimate(review,savedRevision,options.currentVersion)
            +(savedRevision?'<p><a href="/staff/invoices/review?id='+encodeURIComponent(source.bookingId)+'">Owner approval</a></p><p><a href="/staff/draft/saved?id='
              +encodeURIComponent(source.bookingId)+'">View saved Canva invoice</a> · <a href="/staff/draft/saved.pdf?id='+encodeURIComponent(source.bookingId)+'&amp;download=1">Download Canva PDF</a></p>':'')
          :'')
        +'</div>'
      : '<div class="panel"><strong>Estimate unavailable.</strong><p>Resolve the issues below.</p></div>')
    +'<div class="panel"><div class="tag">Needs attention</div><ul>'
    +issueHtml+'</ul><p class="muted">Invoice creation and payment are not available here.</p></div>'
    +'</main></body></html>';
}
