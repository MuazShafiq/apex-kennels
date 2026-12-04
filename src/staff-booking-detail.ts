import {ownerInvoicePanelStyles} from './staff-invoice-approval.ts';
import type {SavedReview} from './staff-saved-review.ts';
import {renderStaffNav,staffNavAssets} from './staff-navigation.ts';
import type {staffDetailNavigation} from './staff-console.ts';
import {availableStayActions,readStayHistory,type StayAction,type StayEvent} from './staff-stay.ts';
import {countBilledDays,type Quote} from './pricing.ts';
import {APEX_STAFF_THEME_CSS,APEX_STAFF_BRAND} from './apex-brand.ts';
import {Client} from '@neondatabase/serverless';
import {isSyntheticBooking} from './synthetic-booking.ts';
import type {BoardingDetails,PersonalityTrait} from './boarding-details.ts';
import {staffTransportPaneCss} from './staff-transport-review.ts';
import {staffEstimateStyles} from './staff-invoice-draft.ts';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function parseStaffBookingId(url:URL):string {
  const id=url.searchParams.get('id')??'';
  if(!UUID.test(id))throw new Error('Invalid booking ID');
  return id;
}
export type StaffPet={name:string;breed:string|null;care_details?:BoardingDetails|null};
export type StaffBookingDetail={
  id:string;status:string;createdAt:string;startDate:string;endDate:string;
  customerName:string;email:string|null;phone:string|null;accommodationType:string|null;
  stayHistory?:StayEvent[];
  pets:StaffPet[];isSynthetic:boolean;hasFormDetails:boolean;
  transportLocation?:{latitude:number;longitude:number;service:string;customerConfirmed:boolean;
    dropoffLatitude?:number|null;dropoffLongitude?:number|null}|null;
  ownerAddress:string|null;pickupDropoffRequested:boolean|null;cameraCageRequested:boolean|null;
  emergencyContactPhone:string|null;petGender:string|null;petAgeDescription:string|null;
  vaccinationStatus:string|null;distemperHistory:string|null;veterinarianPhone:string|null;
  personalityTraits:Partial<Record<PersonalityTrait,boolean>>|null;
  specialInstructions:string|null;medicationFeedingInstructions:string|null;termsAccepted:boolean|null;
};
type Row={
  id:string;status:string;created_at:string;start_date:string;end_date:string;
  customer_name:string;email:string|null;phone:string|null;accommodation_type:string|null;
  external_submission_id:string|null;has_form_details:boolean;
  owner_address:string|null;pickup_dropoff_requested:boolean|null;camera_cage_requested:boolean|null;
  emergency_contact_phone:string|null;pet_gender:string|null;pet_age_description:string|null;
  vaccination_status:string|null;distemper_history:string|null;veterinarian_phone:string|null;
  personality_traits:StaffBookingDetail['personalityTraits'];
  special_instructions:string|null;medication_feeding_instructions:string|null;terms_accepted:boolean|null;
};

/** Read ONLY the selected booking's details; never fetch raw payloads or unrelated customers. */
export async function readStaffBookingDetail(databaseUrl:string,id:string):Promise<StaffBookingDetail|null>{
  if(!UUID.test(id))throw new Error('Invalid booking ID');
  const db=new Client(databaseUrl);
  await db.connect();
  try{
    const booking=await db.query<Row>(`
      SELECT b.id::text AS id,b.status,b.created_at::text AS created_at,
        b.start_date::text AS start_date,b.end_date::text AS end_date,
        b.accommodation_type,c.full_name AS customer_name,c.email,c.phone,
        b.external_submission_id,
        (d.booking_id IS NOT NULL) AS has_form_details,
        d.owner_address,d.pickup_dropoff_requested,d.camera_cage_requested,
        d.emergency_contact_phone,d.pet_gender,d.pet_age_description,
        d.vaccination_status,d.distemper_history,d.veterinarian_phone,
        d.personality_traits,d.special_instructions,d.medication_feeding_instructions,d.terms_accepted
      FROM public.booking_requests b
      JOIN public.customers c ON c.id=b.customer_id
      LEFT JOIN public.booking_form_details d ON d.booking_id=b.id
      WHERE b.id=$1
      LIMIT 1`,[id]);
    const row=booking.rows[0];
    if(!row)return null;
    const petRows=await db.query<StaffPet>(`
      SELECT p.name,p.breed,to_jsonb(bp)->'care_details' AS care_details
      FROM public.booking_pets bp
      JOIN public.pets p ON p.id=bp.pet_id
      WHERE bp.booking_id=$1
      ORDER BY (to_jsonb(bp)->>'care_details' IS NOT NULL),p.name,p.id
      LIMIT 100`,[id]);
    let transportLocation:StaffBookingDetail['transportLocation']=null;
    try{
      const location=await db.query<{
        latitude:number;longitude:number;service:string;customer_confirmed:boolean;
        dropoff_latitude:number|null;dropoff_longitude:number|null
      }>(
        'SELECT latitude,longitude,service,customer_confirmed,dropoff_latitude,dropoff_longitude FROM public.booking_transport_locations WHERE booking_id=$1',
        [id]
      );
      if(location.rows[0]){
        const l=location.rows[0];
        transportLocation={latitude:l.latitude,longitude:l.longitude,
          service:l.service,customerConfirmed:l.customer_confirmed,
          dropoffLatitude:l.dropoff_latitude,dropoffLongitude:l.dropoff_longitude};
      }
    }catch(error){
      // Existing production still runs the original Google Form until this
      // additive table is migrated. An absent table is not a failed booking.
      if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
    }
    let stayHistory:StayEvent[]|undefined;
    try{stayHistory=await readStayHistory(db,id);}
    catch(error){
      if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
    }
    return {
      stayHistory,
      id:row.id,status:row.status,createdAt:row.created_at,
      startDate:row.start_date,endDate:row.end_date,
      customerName:row.customer_name,email:row.email,phone:row.phone,
      accommodationType:row.accommodation_type,pets:petRows.rows,transportLocation,
      isSynthetic:isSyntheticBooking({customerName:row.customer_name,petName:petRows.rows.map(p=>p.name).join(', '),externalResponseId:row.external_submission_id??undefined}),hasFormDetails:row.has_form_details,
      ownerAddress:row.owner_address,pickupDropoffRequested:row.pickup_dropoff_requested,
      cameraCageRequested:row.camera_cage_requested,emergencyContactPhone:row.emergency_contact_phone,
      petGender:row.pet_gender,petAgeDescription:row.pet_age_description,
      vaccinationStatus:row.vaccination_status,distemperHistory:row.distemper_history,
      veterinarianPhone:row.veterinarian_phone,personalityTraits:row.personality_traits,
      specialInstructions:row.special_instructions,
      medicationFeedingInstructions:row.medication_feeding_instructions,termsAccepted:row.terms_accepted
    };
  }finally{await db.end();}
}
const esc=(v:string):string=>v.replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]??c));
const present=(s:string|null|undefined)=>s?esc(s):'<span class="missing">Not recorded</span>';
const yesNo=(v:boolean|null)=>v===null?'<span class="missing">Not recorded</span>':v?'Yes':'No';
const traitLabels:Record<PersonalityTrait,string>={
  friendly:'Friendly',fears:'Fears / anxiety',climber:'Climber',
  foodSensitivities:'Food sensitivities',barksExcessively:'Excessive barking',
  allergies:'Allergies',biteHistory:'Bite history',medicalConditions:'Medical conditions'
};
function value(label:string,value:string):string{
  return '<div class="item"><dt>'+esc(label)+'</dt><dd>'+value+'</dd></div>';
}
function section(title:string,contents:string):string{
  return '<section class="panel"><h2>'+esc(title)+'</h2><dl class="detail-grid">'+contents+'</dl></section>';
}

const cage=(choice:boolean|null|undefined)=>typeof choice==='boolean'
  ?choice?'Camera cage':'Standard cage'
  :present(null);
const vaccination=(status:string|null|undefined)=>!status||status==='None'||status==='Partially vaccinated'
  ?present(status)+'<br><strong>Staff vaccination review required</strong>'
  :present(status);
function careTraits(traits:BoardingDetails['personalityTraits']|null):string{
  return Object.entries(traitLabels).map(([key,label])=>'<div class="trait">'+esc(label)
    +': <strong>'+yesNo(traits?.[key as PersonalityTrait]??null)+'</strong></div>').join('');
}
function renderAdditionalDog(pet:StaffPet,care:BoardingDetails):string{
  return section(pet.name,
    value('Breed',present(pet.breed))
    +value('Requested cage',cage(care.cameraCageRequested))
    +value('Vaccination status',vaccination(care.vaccinationStatus))
    +value('Canine distemper history',present(care.distemperHistory))
    +value('Vet phone number',present(care.veterinarianPhone))
    +value('Pet gender',present(care.gender))
    +value('Pet age',present(care.age))
    +value('Medication and feeding',present(care.medicationFeedingInstructions))
    +value('Special instructions',present(care.specialInstructions))
    +value('Owner-reported traits and health',careTraits(care.personalityTraits)));
}

const stayLabels:Record<StayAction,string>={
  start_review:'Start review',approve:'Approve stay',decline:'Decline stay',
  check_in:'Record check-in',check_out:'Record check-out'
};
const eventLabels:Record<StayAction,string>={
  start_review:'Review started',approve:'Stay approved',decline:'Stay declined',
  check_in:'Checked in',check_out:'Checked out'
};
const localDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Karachi'});
const localWeekday=new Intl.DateTimeFormat('en-GB',{weekday:'short',timeZone:'Asia/Karachi'});
const localDateTime=new Intl.DateTimeFormat('en-GB',{
  day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Karachi',
});
const asLocalDay=(date:string)=>new Date(date+'T00:00:00+05:00');
const pkr=(amount:number)=>amount.toLocaleString('en-PK');
function dateTime(value:string):string{
  const date=new Date(value);
  return Number.isFinite(date.getTime())?localDateTime.format(date):value;
}

function renderStayControls(b:StaffBookingDetail,actionQuery:string):{actions:string;history:string;nextAction?:StayAction}{
  if(!b.stayHistory)return {actions:'',history:''};
  const history=b.stayHistory;
  const revision=history.at(-1)?.revision??0;
  const actions=availableStayActions(b.status,history);
  const ordered=actions.includes('decline')&&actions.includes('approve')
    ? ['decline','approve'] as const : actions;
  const forms=ordered.map(action=>
    '<form method="post" action="/staff/booking/action?'+esc(actionQuery)+'"'
    +(action==='approve'||action==='decline'?' data-stay-confirm="'+action+'"':'')+'>'
    +'<input type="hidden" name="action" value="'+action+'">'
    +'<input type="hidden" name="revision" value="'+revision+'">'
    +'<input type="hidden" name="expectedStatus" value="'+esc(b.status)+'">'
    +(action==='approve'?'<label><input type="checkbox" name="vaccinationAttested" value="yes" required> I reviewed the vaccination status for each dog.</label>':'')
    +(action==='decline'?'<label for="decline-reason">Decline reason</label><textarea id="decline-reason" name="reason" maxlength="250" required></textarea>':'')
    +'<button class="action'+(action==='decline'?' danger':'')+'" type="submit">'+stayLabels[action]+'</button></form>').join('');
  const events=history.map(event=>'<li><strong>'+stayLabels[event.action]+'</strong> '
    +esc(dateTime(event.recorded_at))+' · '+esc(event.actor)
    +'<br>'+esc(event.prior_status)+' → '+esc(event.new_status)
    +(event.vaccination_attested?' · Vaccination reviewed':'')
    +(event.reason?'<br>'+esc(event.reason):'')+'</li>').join('');
  return {
    actions:forms?'<section class="stay-actions" id="stay-decisions" tabindex="-1"><h3>Stay decisions</h3><div>'+forms+'</div></section>':'',
    history:'<section class="panel stay" id="history"><h2>Stay history</h2>'
      +(events?'<ol>'+events+'</ol>':'<p>No stay actions recorded.</p>')+'</section>',
    nextAction:actions[0],
  };
}

function renderStayStatus(b:StaffBookingDetail,checkedIn:boolean,controls:string):string{
  const status=checkedIn?'checked-in':b.status;
  const steps=[
    {id:'requested',label:'Requested',at:b.createdAt},
    {id:'reviewing',label:'In review',at:b.stayHistory?.find(event=>event.action==='start_review')?.recorded_at},
    {id:'approved',label:'Approved',at:b.stayHistory?.find(event=>event.action==='approve')?.recorded_at},
    {id:'checked-in',label:'Checked in',at:b.stayHistory?.find(event=>event.action==='check_in')?.recorded_at},
    {id:'completed',label:'Checked out',at:b.stayHistory?.find(event=>event.action==='check_out')?.recorded_at},
  ];
  if(status==='declined'||status==='cancelled'){
    steps.splice(2,3,{id:status,label:status==='declined'?'Declined':'Cancelled',
      at:status==='declined'?b.stayHistory?.find(event=>event.action==='decline')?.recorded_at:undefined});
  }
  const active=steps.findIndex(step=>step.id===status);
  const track=steps.map((step,index)=>'<li'+(index===active?' aria-current="step"':step.at?' class="recorded"':'')
    +'><span class="status-dot" aria-hidden="true"></span><b>'+step.label+'</b>'
    +(step.at&&index===active?'<small>'+esc(dateTime(step.at))+'</small>':'')+'</li>').join('');
  return '<section class="panel status-panel" aria-labelledby="stay-status"><h2 class="detail-sr" id="stay-status">Stay status</h2>'
    +'<ol class="status-steps">'+track+'</ol>'+controls+'</section>';
}

function renderEstimateSummary(saved:SavedReview|null|undefined,preview:Quote|undefined,b:StaffBookingDetail):string{
  const title='<aside class="panel estimate-summary" aria-labelledby="estimate-summary"><h2 id="estimate-summary">Estimate</h2>';
  if(saved===null&&preview){
    const lines=preview.lines.filter(line=>line.totalPkr>0).map(line=>{
      const boarding=line.label==='Standard boarding'||line.label==='Camera cage boarding';
      return '<dt>'+esc(boarding?'Boarding, '+line.quantity+' × '+pkr(line.unitPricePkr):line.label)+'</dt><dd>'+pkr(line.totalPkr)+'</dd>';
    }).join('');
    const discounts=preview.discounts.map(discount=>'<dt>'+esc(discount.label)+'</dt><dd>−'+pkr(discount.amountPkr)+'</dd>').join('');
    const service=b.transportLocation?.service;
    const transport=service==='pickup'?'Pick-up':service==='dropoff'?'Drop-off':service==='both'?'Pick-up & drop-off':'Transport';
    return title+'<p class="estimate-total">PKR '+pkr(preview.totalPkr)+'</p><dl>'+lines+discounts
      +'<dt>Grooming</dt><dd>Free</dd>'
      +(b.pickupDropoffRequested||service?'<dt>'+esc(transport)+'</dt><dd>Not priced</dd>':'')
      +'</dl><a class="chip estimate-unsaved" data-detail-jump href="#estimate" aria-label="Not saved. Review estimate">Not saved</a></aside>';
  }
  if(!saved)return title+'<p class="estimate-total">'+(saved===null?'Not saved':'Open estimate')+'</p>'
    +'<p class="muted">'+(saved===null?'Review the rates and save a revision to see its total here.'
      :'Open the estimate to check its current status.')+'</p>'
    +'<a class="action" data-detail-jump href="#estimate">Review estimate</a></aside>';
  const money=(value:number)=>value===0?'Free':pkr(value);
  const {quote}=saved.snapshot;
  const lines=quote.lines.map(line=>'<dt>'+esc(line.label)+'</dt><dd>'+money(line.totalPkr)+'</dd>').join('');
  const discounts=quote.discounts.map(discount=>'<dt>'+esc(discount.label)+'</dt><dd>−'
    +pkr(discount.amountPkr)+'</dd>').join('');
  return title+'<p class="estimate-total">PKR '+pkr(quote.totalPkr)+'</p><dl>'+lines+discounts+'</dl>'
    +'<p class="estimate-revision">Saved revision '+saved.revision+'</p>'
    +'<a class="action" data-detail-jump href="#estimate">View saved estimate</a></aside>';
}

function separateDropoff(location:StaffBookingDetail['transportLocation']):boolean{
  return location?.service==='both'&&location.dropoffLatitude!=null&&location.dropoffLongitude!=null
    &&Number.isFinite(location.dropoffLatitude)&&Number.isFinite(location.dropoffLongitude)
    &&(location.dropoffLatitude!==location.latitude||location.dropoffLongitude!==location.longitude);
}

function savedTransportMatches(saved:SavedReview|null|undefined,location:StaffBookingDetail['transportLocation']):boolean{
  const route=saved?.snapshot.transport?.route;
  if(!route||!location?.customerConfirmed||saved?.snapshot.transportService!==location.service
    ||route.customerPin?.lat!==location.latitude||route.customerPin.lon!==location.longitude)return false;
  return separateDropoff(location)
    ?route.dropoffPin?.lat===location.dropoffLatitude&&route.dropoffPin?.lon===location.dropoffLongitude
    :!route.dropoffPin;
}

function renderStayDates(b:StaffBookingDetail,days:number|undefined,saved:SavedReview|null|undefined):string{
  const location=b.transportLocation;
  const service=location?.service;
  const estimate=savedTransportMatches(saved,location)?'Estimate saved for review':'Needs transport review';
  const loops=[
    service==='pickup'||service==='both'?'Pickup on arrival':'',
    service==='dropoff'||service==='both'?'Drop-off on collection'+(separateDropoff(location)?' · separate gate':''):'',
  ].filter(Boolean);
  const transport=loops.length?loops.map((label,index)=>'<li>Loop '+(index+1)+' · '+label
    +' <span class="chip">'+estimate+'</span></li>').join('')
    :b.pickupDropoffRequested?'<li>Pickup or drop-off requested <span class="chip">Check the gate details</span></li>':'';
  const date=(label:string,key:string)=>{
    const day=asLocalDay(key);
    return '<div><span class="detail-sr">'+label+' </span>'
      +(days===undefined?'':'<span>'+localWeekday.format(day)+'</span>')
      +'<b>'+(days===undefined?esc(key):'<time datetime="'+esc(key)+'">'+localDate.format(day)+'</time>')+'</b></div>';
  };
  const accommodation=b.accommodationType??(b.cameraCageRequested===null?''
    :b.cameraCageRequested?'Camera cage requested':'Standard cage requested');
  const count=days===undefined?'Billed days unavailable':days+(days===1?' billed day':' billed days');
  const ticks=Array.from({length:days!==undefined&&days<=30?days:0},()=>'<span></span>').join('');
  return '<section class="panel stay-dates" aria-label="Stay dates"><p><strong>'+count+'</strong>'
    +(accommodation?' · '+esc(accommodation):'')+'</p><div class="date-rail" aria-hidden="true">'+ticks+'</div>'
    +'<div class="date-ends">'+date('Arrival',b.startDate)+date('Collection',b.endDate)+'</div>'
    +(transport?'<ul class="date-loops">'+transport+'</ul>':'')+'</section>';
}

function nextDetailAction(b:StaffBookingDetail,action:StayAction|undefined,saved:SavedReview|null|undefined):{target:string;label:string;prompt:string}{
  if(b.status==='reviewing'&&(b.pickupDropoffRequested||b.transportLocation)
    &&!savedTransportMatches(saved,b.transportLocation)){
    return {target:'#transport',label:'Go to transport',prompt:'Check the gates and road access'};
  }
  if(action)return {target:'#stay-decisions',label:stayLabels[action],prompt:'Review the stay details'};
  if(b.stayHistory&&['declined','cancelled','completed'].includes(b.status)){
    return {target:'#history',label:'View history',prompt:'This stay is closed'};
  }
  return {target:'#estimate',label:'Review estimate',prompt:'Check the estimate for this stay'};
}

const detailStyles=`
*{box-sizing:border-box}body{margin:0;font-size:15px;line-height:1.5}
.wrap{max-width:1600px;margin:clamp(18px,2.2vw,32px) auto 40px;padding:0 clamp(16px,2.2vw,32px)}
.detail-sr,.wrap .status-panel:has(.stay-actions.enhanced) .stay-actions h3{position:absolute!important;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.wrap a{text-underline-offset:3px}
.wrap .panel{margin:0;padding:clamp(16px,2vw,24px);border:1px solid #d4e1eb;border-radius:18px;min-width:0}
.wrap h2,.wrap h3{margin:0 0 12px;letter-spacing:-.025em;line-height:1.2}
.wrap h2{font-size:20px}.wrap h3{font-size:16px}
.wrap h2,.wrap h3,.wrap p{overflow-wrap:anywhere}
.wrap p{margin-top:0}
.detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px;margin:0}
.detail-grid .item{min-width:0}.detail-grid dt{color:#584a53;font-size:12px}
dd{margin:0;font-weight:650;white-space:pre-wrap;overflow-wrap:anywhere}
.missing,.fine{color:#584a53;font-weight:400}.fine{font-size:13px}.trait{padding:3px 0;font-size:13px;font-weight:400}
.banner,.notice{padding:12px 16px;border:1px solid #edd2a0;background:#fff1d8;color:#704707;font-weight:700}
.banner{margin:16px 0 0}.notice{grid-column:1/-1}
.actions{display:flex;gap:10px;flex-wrap:wrap}
.wrap .action{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 14px;font:inherit;font-weight:750;text-decoration:none}
.detail-nav{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 16px}
.detail-nav a{display:inline-flex;align-items:center;min-height:44px;padding:6px 11px;border-radius:9px;color:#120709;text-decoration:none;font-weight:700;overflow-wrap:anywhere}
.detail-nav a:hover{background:#fff;text-decoration:underline}
.detail-crumb{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.detail-crumb span{color:#584a53}
.detail-siblings{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.detail-hero{display:grid;grid-template-columns:minmax(0,1fr) 380px;align-items:stretch;gap:18px}
.booking-plaque{position:relative;isolation:isolate;display:flex;flex-direction:column;justify-content:space-between;gap:18px;min-width:0;min-height:250px;padding:clamp(20px,3vw,34px);border-radius:20px;color:#eef7ff;background:#120709 url(/site/v106/raven-plaque-texture.webp) center/cover;background-blend-mode:screen}
.booking-plaque::before{content:"";position:absolute;left:calc(50% - 22px);top:10px;width:44px;height:7px;border-radius:5px;background:#eef6fa;box-shadow:inset 0 1px 3px #12070988,0 1px #fff2}
.booking-plaque::after{content:"";position:absolute;bottom:0;left:24px;width:54px;height:3px;background:#fd6e6e}
.booking-ref,.physical-dates{font-family:'Apex JetBrains',monospace;font-variant-numeric:tabular-nums}
.booking-ref{color:#c9dce7;font-size:12px;font-weight:700;letter-spacing:.1em}
.physical-nameplate{position:relative;isolation:isolate;display:flex;align-items:center;flex-wrap:wrap;gap:7px 16px;align-self:flex-start;max-width:100%;padding:10px clamp(14px,2vw,24px);border-radius:12px;background:linear-gradient(90deg,transparent 50%,rgba(84,8,13,.3)),linear-gradient(180deg,#24121a,#160a0d 55%,#0e0608);box-shadow:inset 0 -3px 7px #0e0608,0 4px 14px #0e0608}
.physical-nameplate::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;background:url(/site/v106/nameplate-texture.webp) right bottom/54% auto no-repeat;mix-blend-mode:screen;mask-image:linear-gradient(90deg,transparent 40%,#000 96%)}

.physical-nameplate h1{margin:0;min-width:0;font-size:max(20px,calc(clamp(34px,4.2vw,50px) * var(--name-scale, 1)));font-weight:900;letter-spacing:-.025em;line-height:1;overflow-wrap:anywhere;text-transform:uppercase;background:linear-gradient(#fff 0%,#f2f5f8 38%,#ced7df 56%,#e9eef2 76%,#fff);background-clip:text;color:transparent;filter:drop-shadow(0 2px 2px #000c)}
.physical-nameplate h1:focus{outline:none}
.physical-nameplate.roll-call{display:grid;width:100%}
.physical-nameplate.roll-call::after{content:"";position:absolute;inset:0;border-style:solid;border-width:12px 30px;border-image:url(/site/v106/staff-nameplate-frame.png) 160 376 / 12px 30px stretch;pointer-events:none}
.physical-nameplate.roll-call::before{mask-image:linear-gradient(180deg,transparent,#000 70%)}
.physical-nameplate .roll-names{display:grid;gap:6px;padding-bottom:10px;border-bottom:1px solid #bfe3f429;color:#eef7ff;background:none;filter:none;font-size:clamp(20px,2vw,24px)}
.roll-dog{display:grid;align-items:baseline;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 9px}
.roll-dog small{font:700 9px/1.3 'Apex JetBrains',monospace;letter-spacing:.08em;color:#bfe3f4}
.roll-dog small:last-child{text-align:right}

.physical-dates{display:flex;gap:10px;align-items:center;min-width:0;font-size:12px;font-weight:750;letter-spacing:.04em;text-transform:uppercase;overflow-wrap:anywhere}
.physical-dates::before{content:"";flex:none;width:3px;height:22px;background:#ff4d55;transform:skewX(-23deg)}
.plaque-status{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#dce8ee}
.plaque-meta{color:#dce8ee;margin:8px 0 0!important;font-size:15.5px;line-height:1.45}
.plaque-status>span:not(.chip){font-size:13px}
.booking-ref-slash{color:#ff4d55;margin-inline:3px}
.chip{display:inline-block;max-width:100%;padding:3px 7px;border-radius:6px;background:#e5edf2;color:#31242b;font-size:12px;font-weight:750}
.chip[data-status=requested],.chip[data-status=reviewing]{background:#bfe3f4;color:#143e65}
.chip[data-status=approved],.chip[data-status=checked-in],.chip[data-status=completed]{background:#d7f0e6;color:#174a3b}
.chip[data-status=declined],.chip[data-status=cancelled]{background:#ffe2e5;color:#812133}
.wrap .estimate-summary{display:flex;flex-direction:column;align-items:flex-start;padding:22px 22px 20px;border-radius:20px}
.wrap .estimate-summary h2{font:600 11px/1.2 'Apex JetBrains',monospace;letter-spacing:.23em;text-transform:uppercase;margin:0 0 8px}
.estimate-summary .estimate-total{font-variant-numeric:tabular-nums}
.estimate-summary .estimate-total{margin:4px 0 12px;font-size:clamp(29px,10vw,40px);font-weight:900;line-height:1.05;letter-spacing:-.045em}
.estimate-summary dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 12px;align-self:stretch;margin:0 0 10px}.estimate-summary dt{min-width:0;overflow-wrap:anywhere}
.estimate-summary dd{text-align:right;font-size:14px;font-variant-numeric:tabular-nums}.estimate-revision{color:#584a53;font-size:13px;font-weight:700}
.estimate-summary .action{margin-top:auto}
.estimate-summary .estimate-unsaved{background:#faefd4;color:#704707;text-decoration:none;padding:4px 9px}
.wrap .stay-dates,.wrap .status-panel{margin:16px 0 0}
.stay-dates p{margin:0 0 9px;text-align:center}
.date-rail{position:relative;display:flex;align-items:center;justify-content:space-between;height:13px}
.date-rail::before{content:"";position:absolute;inset:5px 0 auto;height:3px;border-radius:2px;background:#fd6e6e}
.date-rail span{position:relative;height:11px;width:2px;background:#120709}
.date-rail span:only-child{margin-inline:auto}
.date-ends{display:flex;justify-content:space-between;gap:10px;margin-top:4px;color:#584a53;font-size:13px}
.date-ends div{min-width:0;overflow-wrap:anywhere}
.date-ends div:last-child{text-align:right}
.date-ends b{display:block;color:#120709;font-size:15px;font-weight:800}
.date-loops{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;list-style:none;margin:12px 0 0;padding:0;font-size:13px}
.wrap .status-panel{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px 28px;padding:18px 22px}
.status-steps{display:flex;flex:1 1 520px;min-width:0;list-style:none;margin:0;padding:0}
.status-steps li{position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 0;min-width:0;padding:23px 5px 0 0;color:#584a53;font-size:13px;line-height:1.25;overflow-wrap:anywhere}
.status-steps li:not(:last-child)::before{content:"";position:absolute;top:7px;left:18px;right:2px;height:2px;border-radius:1px;background:#d4e1eb}
.status-dot{position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;background:white;box-shadow:inset 0 0 0 2px #b9cad4}
.status-steps li[aria-current=step]{color:#120709;font-weight:850}
.status-steps li[aria-current=step] .status-dot{background:#fd6e6e;box-shadow:inset 0 0 0 2.5px #120709,0 0 0 4px #fd6e6e38}
.status-steps .recorded .status-dot,.status-steps .recorded:not(:last-child)::before{background:#120709}
.status-steps .recorded .status-dot{box-shadow:none}.status-steps small{font-size:12px;font-weight:400;color:#584a53}
.stay-actions{scroll-margin-top:12px}
.stay-actions>div{display:flex;flex-wrap:wrap;gap:10px}
.stay-actions form{display:grid;align-content:start;gap:10px;min-width:0}
.stay-actions textarea{width:min(100%,420px);min-height:85px;padding:10px;border:1px solid #82797d;border-radius:10px;font:inherit}
.stay-actions label:has([type=checkbox]){display:flex;align-items:flex-start;gap:10px}
.stay-actions input[type=checkbox]{flex:none;width:20px;height:20px;margin:1px 0 0}
.stay-actions button{cursor:pointer;border:0}
.wrap .stay-actions .danger,.wrap .stay-confirm-cancel{background:#fff;color:#9e122b;border:1.5px solid #9e122b;box-shadow:none}
.wrap .stay-confirm-cancel{border-color:#d4e1eb;color:#120709}
.stay-confirm{width:min(500px,calc(100% - 32px));max-height:calc(100dvh - 32px);padding:24px 24px 20px;border:0;border-radius:18px;color:#120709;background:#fff;box-shadow:0 30px 70px -24px #0009}
.stay-confirm::backdrop{background:#0e080980}
.stay-confirm .stay-confirm-buttons{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:10px;margin-top:4px}
.stay li{overflow-wrap:anywhere;margin:8px 0}
.detail-tabs{margin:22px 0 14px;gap:8px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
.detail-tabs a{flex:none;padding-inline:16px;border:1px solid #d4e1eb;border-radius:11px;background:#fff;font-weight:750;white-space:nowrap}
.detail-tabs .tab-alert{margin-left:7px;padding:1px 5px;border-radius:5px;background:#faefd4;color:#704707;font-size:11px}
.detail-tabs a[aria-selected=true]{color:#fff;background:#120709;border-color:#120709}
[role=tabpanel]{scroll-margin-top:12px}
.detail-tabs [hidden],[role=tabpanel][hidden]{display:none}
.overview-panels,.transport-panels{display:grid;gap:14px}
.overview-panels{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
.overview-panels .fine{grid-column:1/-1;margin:0}
.transport-panels .fine{margin:0}.transport-panels .actions{margin-top:0}
.mobile-action{display:none}
@media(max-width:1239px){.detail-hero{grid-template-columns:1fr}}
@media(max-width:899px){.stay-actions{width:100%}.stay-actions.enhanced>div>button{flex:1}}
@media(max-width:640px){
  .wrap{margin-top:18px;padding-bottom:100px}
  .detail-nav{margin-bottom:12px}
  .detail-grid,.overview-panels{grid-template-columns:1fr}
  .booking-plaque{min-height:0;gap:14px;padding:22px 18px 18px}
  .physical-nameplate{gap:5px 10px;padding:8px 18px;border-radius:9px}
  .physical-dates{font-size:9px;letter-spacing:.12em;gap:6px}
  .physical-dates::before{height:18px;width:2px}
  .wrap .status-panel{padding:16px}
  .status-steps li{font-size:11.5px}
  .detail-crumb span{display:none}
  .mobile-action{position:fixed;z-index:4;inset:auto 0 0;display:flex;justify-content:space-between;align-items:center;gap:9px;padding:9px 14px calc(9px + env(safe-area-inset-bottom));background:#f2f8fc;border-top:1px solid #d4e1eb;box-shadow:0 -8px 20px #12070912}
  .mobile-action p{margin:0;min-width:0;font-size:13px}
  .mobile-action .action{flex:0 0 auto}
  .stay-actions form{flex-basis:100%}
}
`;

/** Staff-only HTML. All customer-controlled content is HTML-escaped; no data leaves the server. */
export function renderStaffBookingDetail(b:StaffBookingDetail,navigation?:ReturnType<typeof staffDetailNavigation>,chrome?:{
  email:string;showTools:boolean;savedEstimate?:SavedReview|null;estimatePreview?:Quote;currentRateVersion?:number;transportPane?:string;estimatePane?:string;ownerInvoicePanel?:boolean;
}):string {
  const petText=b.pets.length
    ? b.pets.map(p=>esc(p.name)+(p.breed?' ('+esc(p.breed)+')':'')).join(', ')
    : '<span class="missing">No linked pets</span>';
  const extraPets=b.pets.filter(pet=>pet.care_details);
  const primary=extraPets.length?b.pets.find(pet=>!pet.care_details)?.name:undefined;
  const form=b.hasFormDetails
    ? section('Boarding & transport',
        value('Pickup / drop-off requested',yesNo(b.pickupDropoffRequested))
        +value('Owner address',present(b.ownerAddress))
        +value('Boarding terms accepted',yesNo(b.termsAccepted)))
      +section(primary?primary+' · Health & emergency':'Health & emergency',
        value('Requested cage',cage(b.cameraCageRequested))
        +value('Vaccination status',vaccination(b.vaccinationStatus))
        +value('Canine distemper history',present(b.distemperHistory))
        +value('Emergency contact number',present(b.emergencyContactPhone))
        +value('Vet phone number',present(b.veterinarianPhone))
        +value('Pet gender',present(b.petGender))
        +value('Pet age',present(b.petAgeDescription)))
      +section(primary?primary+' · Care instructions':'Care instructions',
        value('Medication and feeding',present(b.medicationFeedingInstructions))
        +value('Special instructions',present(b.specialInstructions))
        +value('Owner-reported traits and health',careTraits(b.personalityTraits)))
      +extraPets.map(pet=>renderAdditionalDog(pet,pet.care_details!)).join('')
    : '<section class="notice">Full boarding details are missing. Check the original Google Form before confirming this stay.</section>';
  const location=b.transportLocation;
  const transport=location&&Number.isFinite(location.latitude)&&Number.isFinite(location.longitude)
    &&location.latitude>=23&&location.latitude<=38&&location.longitude>=60&&location.longitude<=78
    ? section('Pickup / drop-off location',
        value('Requested service',esc(location.service==='both'?'Pickup and drop-off':
          location.service==='pickup'?'Pickup only':location.service==='dropoff'?'Drop-off only':'Unknown'))
        +value(location.service==='dropoff'?'Drop-off pin':'Pickup pin',
          esc(location.latitude.toFixed(6)+', '+location.longitude.toFixed(6)))
        +value('View '+(location.service==='dropoff'?'drop-off':'pickup')+' location',
          '<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q='
          +encodeURIComponent(location.latitude+','+location.longitude)+'">Open in Google Maps</a>')
        +(separateDropoff(location)
          ? value('Different drop-off pin',esc(location.dropoffLatitude!.toFixed(6)+', '+location.dropoffLongitude!.toFixed(6)))
           +value('View drop-off location','<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q='
             +encodeURIComponent(location.dropoffLatitude+','+location.dropoffLongitude)+'">Open in Google Maps</a>')
          :location.service==='both'?value('Drop-off location','Same as pickup'): '')
      )+'<p class="fine">Check road access before confirming the transport price.</p>'
    : '';
  const bookingHref=encodeURIComponent(b.id);
  const transportContent=chrome?.transportPane??
    ((transport||section('Transport',value('Requested transport',yesNo(b.pickupDropoffRequested))))
      +(b.pickupDropoffRequested===true||b.transportLocation
        ?'<div class="actions"><a class="action" href="/staff/transport?id='+bookingHref+'&amp;view=standalone">Price pickup / drop-off</a></div>':''));
  const checkedIn=b.status==='approved'&&!!b.stayHistory?.some(event=>event.action==='check_in');
  const status=checkedIn?'Checked in':b.status==='reviewing'?'In review':b.status.charAt(0).toUpperCase()+b.status.slice(1);
  const latest=b.stayHistory?.at(-1);
  let days:number|undefined;
  try{days=countBilledDays(b.startDate,b.endDate,'inclusive_days');}
  catch{/* Show the stored dates even when a historical record is invalid. */}
  const controls=renderStayControls(b,navigation?.actionQuery??new URLSearchParams({id:b.id}).toString());
  const saved=chrome?.savedEstimate;
  const next=nextDetailAction(b,controls.nextAction,saved);
  const names=b.pets.length?b.pets.map(pet=>pet.name).join(' · '):'No linked pets';
  // The approved plaque scales longer engravings from an eight-character name.
  const nameScale=Math.min(1,8/Math.max(1,Array.from(names.toUpperCase()).length));
  const primaryPets=b.pets.filter(pet=>!pet.care_details);
  const nameplate=b.pets.length>1
    ? '<div class="physical-nameplate roll-call"><h1 class="roll-names" tabindex="-1">'+b.pets.map((pet,index)=>{
        const camera=pet.care_details?.cameraCageRequested??(pet===primaryPets[0]&&primaryPets.length===1?b.cameraCageRequested:null);
        return '<span class="roll-dog"><small>Dog '+(index+1)+'</small><span>'+esc(pet.name)+'</span><small>'
          +(camera===true?'Camera':camera===false?'Standard':'Not recorded')+'</small></span>';
      }).join('')+'</h1>'
    : '<div class="physical-nameplate" style="--name-scale:'+nameScale.toFixed(3)+'"><h1 tabindex="-1">'+esc(names)+'</h1>';
  const breeds=[...new Set(b.pets.map(pet=>pet.breed).filter(Boolean))].join(', ');
  const meta=[breeds,b.pets.length===1?b.petGender:null,b.pets.length===1?b.petAgeDescription:null,
    'Owner '+b.customerName,'Received '+dateTime(b.createdAt)].filter(Boolean).join(' · ');
  const plateDates=days===undefined?b.startDate+' → '+b.endDate:localDate.formatRange(asLocalDay(b.startDate),asLocalDay(b.endDate));
  const savedVersion=saved?.snapshot.pricingSnapshot?.rateCardVersion;
  const currentVersion=chrome?.currentRateVersion;
  const estimate=chrome?.estimatePane??('<section class="panel estimate" id="estimate"><h2>Estimate &amp; invoice</h2>'
    +(saved?'<p>Saved revision '+saved.revision+' · PKR '+pkr(saved.snapshot.quote.totalPkr)+'</p>'
      +'<p>'+(savedVersion===undefined?'Saved before versioned rate cards.':'Saved on rate card version '+savedVersion+'.')
      +(currentVersion===undefined?'':' Re-saving uses version '+currentVersion+' and creates a new revision.')+'</p>'
      +'<p><a href="/staff/draft/saved.pdf?id='+bookingHref+'">Open saved estimate PDF</a></p>'
      :'<p>Review boarding rates and saved pricing for this stay.</p>')
    +'<a class="action" href="/staff/draft?id='+bookingHref+'&amp;view=standalone">Review price estimate</a></section>');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
   +'<meta name="viewport" content="width=device-width,initial-scale=1">'
   +'<meta name="robots" content="noindex,nofollow"><title>Apex | Booking details</title>'
   +(chrome?staffNavAssets:'')+'<style>'+APEX_STAFF_THEME_CSS+detailStyles
   +(chrome?.transportPane?staffTransportPaneCss:'')+(chrome?.estimatePane?staffEstimateStyles:'')+(chrome?.ownerInvoicePanel?ownerInvoicePanelStyles:'')+'</style></head><body>'
   +(chrome?renderStaffNav('run',chrome.showTools,chrome.email):'')+'<main class="wrap">'+(chrome?'':APEX_STAFF_BRAND)
   +'<nav class="detail-nav" aria-label="Run sheet navigation"><div class="detail-crumb">'
   +'<a href="'+esc(navigation?.back??('/staff?stay='+bookingHref+'&focus=stay#selected-stay'))+'">← Run sheet</a>'
   +(navigation?.position?'<span>'+esc(navigation.position)+'</span>':'')+'</div>'
   +'<div class="detail-siblings">'
   +(navigation?.previous?'<a href="'+esc(navigation.previous.href)+'">Previous: '+esc(navigation.previous.name)+'</a>':'')
   +(navigation?.next?'<a href="'+esc(navigation.next.href)+'">Next: '+esc(navigation.next.name)+'</a>':'')+'</div></nav>'
   +'<div class="detail-hero"><header class="booking-plaque"><span class="booking-ref">REF <span class="booking-ref-slash">/</span> '+esc(b.id.slice(0,8).toUpperCase())+'</span>'
   +nameplate+'<span class="physical-dates" aria-hidden="true">'+esc(plateDates)+'</span></div>'
   +'<div><div class="plaque-status"><span class="chip" data-status="'+esc(checkedIn?'checked-in':b.status)+'">'+esc(status)+'</span>'
   +(latest?'<span>'+esc(eventLabels[latest.action])+' by '+esc(latest.actor)+' · '+esc(dateTime(latest.recorded_at))+'</span>':'')
   +'</div><p class="plaque-meta">'+esc(meta)+'</p></div></header>'+renderEstimateSummary(saved,chrome?.estimatePreview,b)+'</div>'
   +(b.isSynthetic?'<div class="banner">TEST RECORD · DO NOT CONTACT</div>':'')
   +renderStayDates(b,days,saved)+renderStayStatus(b,checkedIn,controls.actions)
   +'<nav class="detail-nav detail-tabs" data-detail-tabs aria-label="Booking sections"><a href="#overview">Overview</a><a href="#transport">Transport'
   +(next.target==='#transport'?'<span class="tab-alert" aria-hidden="true">△ 1</span>':'')+'</a>'
   +'<a href="#estimate">Estimate &amp; invoice</a>'+(b.stayHistory?'<a href="#history">History</a>':'')+'</nav>'
   +'<div class="overview-panels" id="overview"><section class="panel"><h2>Owner &amp; booking</h2><dl class="detail-grid">'
   +value('Booking ID',esc(b.id))
   +value('Received',esc(b.createdAt))
   +value('Pets',petText)
   +value('Assigned accommodation',present(b.accommodationType))
   +value('Owner phone',present(b.phone))
   +value('Owner email',present(b.email))
   +'</dl></section>'+form
   +'<p class="fine">Health and care details came from the owner. Confirm anything unclear before accepting the booking.</p></div>'
   +'<div class="transport-panels" id="transport">'+transportContent+'</div>'
   +estimate+controls.history+'<div class="mobile-action"><p>'+next.prompt+'</p><a class="action" data-detail-jump href="'
   +next.target+'">'+next.label+'</a></div>'
   +'</main></body></html>';
}
