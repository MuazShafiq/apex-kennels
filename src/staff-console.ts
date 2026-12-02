import {renderStaffNav,staffNavAssets} from './staff-navigation.ts';
import {CLOSED_BOOKING_STATUSES,matchesStaffStatus,type StaffBooking,type StaffFilter,type StaffRosterDog} from './staff-bookings.ts';
import {countBilledDays} from './pricing.ts';

export type StaffPage = {demo:boolean;filter:StaffFilter;email?:string;selectedId?:string;now?:Date;showToolLinks?:boolean};

const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]??c));
const shortDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short'});
const weekday=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',weekday:'short'});
const fullDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const dateKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'});
const checkedIn=(row:StaffBooking)=>row.status==='approved'&&!!row.checkedInAt;
const byArrival=(a:StaffBooking,b:StaffBooking)=>Number(checkedIn(b))-Number(checkedIn(a));
const dateFromKey=(date:string)=>new Date(date+'T00:00:00+05:00');
const stays=(count:number)=>count+(count===1?' stay':' stays');
const roster=(dogs:StaffRosterDog[],dark=false)=>'<ul class="stay-roster'+(dark?' dark':'')+'">'+dogs.map(dog=>
  '<li><span>'+esc(dog.name)+'</span><small'+(dog.camera===true?' class="camera"':'')+'>'
  +(dog.camera===true?'Camera':dog.camera===false?'Standard':'Not recorded')+'</small></li>').join('')+'</ul>';
const dogName=(row:StaffBooking)=>row.petNames||'Dog name missing';
const reference=(row:StaffBooking)=>esc(row.id.startsWith('DEMO-')?row.id.slice(-3):row.id.slice(0,4).toUpperCase());
const hasTransport=(row:StaffBooking)=>row.transportRequested===true||!!row.transportService||row.savedTransportEstimate===true;
const statusLabel={
  requested:'New request',reviewing:'In review',approved:'Approved',declined:'Declined',cancelled:'Cancelled',completed:'Completed',
};
const filters=[
  ['all','All'],['requested','New'],['reviewing','In review'],['approved','Approved'],['closed','Closed'],
] as const;

const styles=`
:root{font:16px/1.45 'Apex Inter Tight',system-ui,sans-serif;color:#120709;background:#f2f8fc;--hair:#d3e3ec;--muted:#5b5156;--raven:#120709;--powder:#bfe3f4}
*{box-sizing:border-box}body{margin:0}.shell{container:run-sheet / inline-size;min-height:100vh;background:linear-gradient(180deg,#eef6fa,#f2f8fc 400px)}a{color:inherit}a,button,input,select{outline-offset:4px}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #9e122b}
main{--gutter:clamp(16px,2.2cqw,32px);padding:clamp(18px,2.2cqw,32px) max(var(--gutter),calc((100% - 1600px)/2 + var(--gutter))) 64px}.top{display:flex;align-items:end;justify-content:space-between;gap:20px;flex-wrap:wrap;margin-bottom:22px}
h1,h2,h3,p{margin:0}h1{font-size:clamp(34px,3.6cqw,52px);font-weight:900;line-height:.95;letter-spacing:-.05em}h1 span{color:#fd6e6e}.subtitle,.muted{color:var(--muted)}.subtitle{margin-top:8px}
.mono{font-family:'Apex JetBrains',monospace;font-variant-numeric:tabular-nums}
.tools,.filters{display:flex;align-items:center;flex-wrap:wrap;min-width:0}
.tools{gap:10px}
.filters{gap:2px;padding:4px;border-radius:12px;background:#fff;box-shadow:inset 0 0 0 1px var(--hair)}
.search{display:flex;align-items:center;background:white;border:1px solid #82797d;border-radius:10px;min-width:0;width:260px}
.search:focus-within{outline:2px solid #9e122b;outline-offset:3px}
.search input{min-height:44px;min-width:0;flex:1;padding:0 12px 0 0;border:0;background:transparent;font:inherit;outline:none}
.search input:focus-visible{outline:none}
.search button,.filter,.action{display:inline-flex;align-items:center;justify-content:center;min-height:44px;font:inherit;font-weight:700;cursor:pointer}
.search button{flex:0 0 40px;border:0;background:none;color:#120709;border-radius:8px}
.filter{gap:7px;padding:0 12px;border:0;border-radius:8px;background:none;white-space:nowrap;color:#41373b;font-weight:600}
.filter:not([aria-pressed=true]):hover{background:#eef6fa;color:#120709}
.filter[aria-pressed=true],.action{background:var(--raven);color:white}
.filter-count{font-size:11.5px;color:var(--muted)}
.filter[aria-pressed=true] .filter-count{color:var(--powder)}
.week,.selected,.notice,.no-results{background:white;border:1px solid var(--hair);border-radius:16px;padding:15px}
.notice,.no-results{margin:0 0 24px}.week{padding:16px 18px 14px;margin:0 0 26px}
.week-head{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:12px}
.week h2,.selected h2{font-size:17px;letter-spacing:-.025em}
.week-range{color:var(--muted);font-size:12px;font-weight:600;margin-left:6px}
.legend{display:flex;gap:16px;flex-wrap:wrap;color:#393036;font-size:13px}
.legend span{display:flex;align-items:center;gap:5px}
.week-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));margin:0;padding:0;list-style:none}
.day{min-width:0;padding:4px 12px 6px;border-left:1px solid var(--hair)}
.day:first-child{border-left:0}.day.today{background:linear-gradient(180deg,#e7f4fb,transparent)}
.day-heading{display:flex;align-items:baseline;justify-content:space-between;gap:3px;font-size:13.5px}
.day-heading b{font-size:26px;font-weight:850;letter-spacing:-.04em}
.rail{display:block;height:2px;background:#fd6e6e;margin:16px -12px 0}
.day:first-child .rail{margin-left:0}.day:last-child .rail{margin-right:0}
.marks{display:flex;gap:3px;min-height:11px;margin:-6.5px 0 8px}
.mark{width:10px;height:10px;flex:0 1 10px;border-radius:2px;background:var(--raven);border:1px solid var(--raven)}
.mark.pending{background:white}
.day-copy,.van{font-size:13px;color:#393036;overflow-wrap:anywhere}
.day-count{min-height:18px}.day-events{min-height:20px;font-weight:700;margin-top:2px}
.van{display:flex;gap:7px;align-items:flex-start;min-height:46px;padding-top:8px;margin-top:8px;border-top:1px dashed var(--hair);font-size:12.5px;line-height:1.3}
.van svg{flex:0 0 24px;max-width:100%}
.run{display:grid;gap:24px;align-items:start}
.lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
.lane{min-width:0}
.lane header{display:flex;gap:8px;justify-content:space-between;align-items:baseline;margin-bottom:12px;border-bottom:2px solid #120709;padding-bottom:8px}
.lane h2{font-size:19px;font-weight:850}.lane-count{white-space:nowrap;font-size:13px;color:var(--muted)}
.lane-index{margin-right:4px;color:#694853;font-size:11px;font-weight:700}
.lane-cards{display:grid;gap:10px}
.stay{display:flex;gap:10px;align-items:flex-start;padding:12px;min-width:0;border:1px solid var(--hair);border-radius:14px;background:white;text-decoration:none;overflow-wrap:anywhere}
.stay:hover,.stay[aria-current]{border-color:#120709;box-shadow:inset 0 0 0 1px #120709}
.stay-bib{position:relative;display:grid;flex:0 0 74px;width:74px;height:60px;align-content:center;justify-items:center;gap:2px;padding:0;color:#120709;background:#fff;border:2px solid #120709;border-radius:9px;font-size:19px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.stay-bib small{font-size:9.5px;letter-spacing:.12em}
.stay[aria-current] .stay-bib{color:#120709;background:#fd6e6e}
.stay-body{flex:1;min-width:0}.stay-title{display:flex;justify-content:space-between;align-items:start;gap:3px 8px;flex-wrap:wrap}
.stay h3{font-size:18px;line-height:1.15;font-weight:850;letter-spacing:-.03em}
.stay-title h3.multi{white-space:nowrap}
.stay-roster{display:grid;gap:8px;list-style:none;margin:7px 0 3px;padding:0;min-width:0}
.stay-roster li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:start}
.stay-roster li>span{font-size:15px;font-weight:750;line-height:1.2;overflow-wrap:anywhere}
.stay-roster small{padding:2px 6px;border-radius:5px;background:#e9edf0;color:#443b42;font:700 9.5px/1.35 'Apex JetBrains',monospace;letter-spacing:.12em;text-transform:uppercase;white-space:nowrap}
.stay-roster .camera{background:#dceef8;color:#154e76}
.stay-roster.dark{margin-top:12px}
.stay-roster.dark li>span{font-size:19px;font-weight:850;color:white}
.stay-roster.dark small{background:#24161b;color:#c9d7de;box-shadow:inset 0 0 0 1px #bfe3f433}
.stay-roster.dark .camera{background:#1c262c;color:#bfe3f4}
.stay-meta,.stay-period{margin-top:3px;font-size:13px}.stay-period{font-weight:650}
.stay-period span,.stay-meta{color:var(--muted)}.stay-period span{font-weight:400}
.chip{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:6px;background:#e5edf2;font-size:12px;font-weight:750}
.chip svg,.fact svg{flex:none;width:13px;height:13px}
.chip.in{background:#d7f0e6;color:#174a3b}.chip.reviewing{background:#e0f0fb;color:#143e65}
.chip.requested{background:#edf0f2;color:#393036}.chip.approved{background:#dceade;color:#24452e}
.chip.declined,.chip.cancelled{background:#f5e1e9;color:#742b49}
.test{background:#fff0d0;color:#6f4610;margin-top:5px}
.fact{display:inline-flex;align-items:flex-start;gap:7px;margin-top:6px;padding:5px 9px;border-radius:7px;background:#e0f0fb;color:#143e65;font-size:13.5px;font-weight:600;line-height:1.3}
.fact.warn{background:#fff0d0;color:#795113}
.stay-next,.details-chevron{display:inline-block;flex:none;width:8px;height:8px;border:solid #743954;border-width:1px 1.6px 0 0;transform:rotate(45deg)}
.stay-next{align-self:center}.details-chevron{border-color:#fd6e6e}
.empty,.no-results{padding:18px 12px;border:1px dashed var(--hair);border-radius:12px;background:white;text-align:center}
.no-results a{display:inline-flex;align-items:center;min-height:44px;margin-top:4px}
.empty::before{content:"";display:block;margin:0 auto 8px;width:44px;height:52px;background:url('/site/v106/paw-trace-raven.webp') center/contain no-repeat;opacity:.2}
.lane summary{min-height:44px;padding:11px 12px;margin-bottom:8px;background:#e8f0f6;border-radius:10px;cursor:pointer;font-weight:700}
.selected{display:none;overflow-wrap:anywhere;scroll-margin-top:12px}
.selected .chip{margin:0 0 4px}.selected dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 12px;margin:12px 0}
.selected dt{color:var(--muted)}.selected dd{margin:0}.selected .selected-block{margin-top:12px;padding-top:10px;border-top:1px solid var(--hair)}
.selected-block h3{font-size:13px;margin-bottom:4px}.selected .action{display:flex;margin-top:15px}
.action{gap:10px;padding:8px 12px;border:1px solid transparent;border-radius:9px;text-decoration:none}
.stay-plaque{position:relative;isolation:isolate;min-height:118px;padding:24px 19px 18px;margin:-15px -15px 20px;color:#eef7ff;background:var(--raven) url('/site/v106/raven-plaque-texture.webp') center/cover;background-blend-mode:screen;border-radius:15px 15px 0 0;box-shadow:inset 0 1px #8e6673}
.stay-plaque::before{content:"";position:absolute;top:9px;left:calc(50% - 18px);width:36px;height:6px;border-radius:6px;background:#090305;box-shadow:inset 0 1px 2px #000,0 1px #7d6c73}
.stay-plaque::after{content:"";position:absolute;z-index:-1;width:65px;height:78px;right:9px;bottom:-15px;background:url('/site/v106/paw-deboss-raven.webp') center/contain no-repeat;transform:rotate(-12deg);pointer-events:none}
.stay-plaque .mono{font-size:11px;color:#bfe3f4}
.stay-plaque h2{font-size:25px;line-height:1.05;margin:6px 0}.stay-plaque h2::after{content:"";display:block;width:36px;height:2px;margin-top:6px;background:#fd6e6e}
.foot{margin-top:16px;font-size:13px;color:var(--muted)}
@media(min-width:1240px){.run{grid-template-columns:minmax(0,1fr) 344px}.selected{display:block;position:sticky;top:14px}.stay-next{display:none}}
@media(max-width:1023px){.lanes{grid-template-columns:minmax(0,1fr);gap:26px}.lane-cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:899px){.tools{width:100%}.search{flex:1 1 220px}}
@media(max-width:640px){
  .lane-cards{grid-template-columns:minmax(0,1fr)}
  .top{gap:14px}
  .filters{flex:1 1 100%;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
  .filter{min-height:44px;padding-inline:10px}
  .week{padding:12px 10px}.week .legend{display:none}
  .day{text-align:center;padding:2px 4px 4px}.day-heading{flex-direction:column;align-items:center;font-size:11.5px}
  .day-heading b{font-size:19px;line-height:30px}
  .day.today .day-heading{font-weight:800}
  .day.today .day-heading b{display:inline-grid;place-items:center;min-width:28px;height:30px;padding:0 4px;border-radius:9px;background:#120709;color:#fff}
  .rail{margin:10px -4px 0}.marks{justify-content:center}.mark{max-width:7px}
  .day-copy,.van span{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .van{justify-content:center;min-height:30px;padding-top:6px}
}

`;

function laneIndex(status:StaffBooking['status']):number{
  if(status==='requested'||status==='reviewing')return 0;
  if(status==='approved')return 1;
  return 2;
}
const laneLabels=['To review','Approved stays','Closed'];
export function staffDetailHref(id:string,filter:StaffFilter):string{
  return '/staff/booking?'+new URLSearchParams({id,from:'run',status:filter.status,q:filter.query});
}
export function staffDetailNavigation(rows:StaffBooking[],id:string,filter:StaffFilter){
  const current=rows.find(row=>row.id===id);
  const lane=current?rows.filter(row=>laneIndex(row.status)===laneIndex(current.status)).sort(byArrival):[];
  const at=lane.findIndex(row=>row.id===id);
  const link=(row:StaffBooking|undefined)=>row?{href:staffDetailHref(row.id,filter),name:row.petNames}:undefined;
  return {
    back:'/staff?'+new URLSearchParams({stay:id,status:filter.status,q:filter.query,focus:'stay'})+'#selected-stay',
    position:current?laneLabels[laneIndex(current.status)]+' · '+(at+1)+' of '+lane.length:undefined,
    previous:link(lane[at-1]),next:link(lane[at+1]),
    actionQuery:new URLSearchParams({id,from:'run',status:filter.status,q:filter.query}).toString()
  };
}

const icons = {
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  requested:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  check:'<path d="m5 12 4.5 4.5L19 7"/>',
  home:'<path d="M4 11.5 12 5l8 6.5V20h-5v-5H9v5H4z"/>',
  closed:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  warning:'<path d="M12 3 2 20h20L12 3ZM12 10v4m0 3h.01"/>',
};
function icon(name:keyof typeof icons):string{
  return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
    +' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
}
const routeIcon='<svg width="24" height="12" viewBox="0 0 34 12" aria-hidden="true">'
  +'<path d="M2 9C10 9 12 3 19 3s8 3 13 3" fill="none" stroke="#14465f" stroke-width="2" stroke-linecap="round"/>'
  +'<circle cx="32" cy="6" r="2.5" fill="#14465f"/></svg>';
const statusIcons={
  requested:'requested',reviewing:'info',approved:'check',declined:'closed',cancelled:'closed',completed:'check',
} as const;
function statusChip(row:StaffBooking):string{
  return checkedIn(row)?'<span class="chip in">'+icon('home')+'Checked in</span>'
    :'<span class="chip '+row.status+'">'+icon(statusIcons[row.status])+statusLabel[row.status]+'</span>';
}
function stayDetails(row:StaffBooking):{dates:string;days?:number}{
  try{
    const days=countBilledDays(row.startDate,row.endDate,'inclusive_days');
    return {dates:shortDate.formatRange(dateFromKey(row.startDate),dateFromKey(row.endDate)),days};
  }catch{
    return {dates:row.startDate+' → '+row.endDate};
  }
}
function stayPeriod(row:StaffBooking):string{
  const {dates,days}=stayDetails(row);
  return esc(dates)+(days===undefined?'':' <span>· '+days+(days===1?' billed day':' billed days')+'</span>');
}
function stayMeta(row:StaffBooking):string{
  return esc([row.petBreeds,row.petCount&&row.petCount>1?row.petCount+' dogs':undefined,row.customerName].filter(Boolean).join(' · '));
}
function stayFact(row:StaffBooking):string{
  if(checkedIn(row))return '<p class="fact">'+icon('check')+'With us now</p>';
  if(laneIndex(row.status)===2)return '';
  if(hasTransport(row)&&!row.savedTransportEstimate)return '<p class="fact warn">'+icon('warning')+'Transport estimate not saved</p>';
  if(stayDetails(row).days===30)return '<p class="fact">'+icon('info')+'30 days · package available</p>';
  return '';
}
function transportSummary(row:StaffBooking):string{
  if(!hasTransport(row))return row.transportRequested===false?'No transport requested':'No transport information recorded';
  const service=row.transportService==='pickup'?'Pickup':row.transportService==='dropoff'?'Drop-off'
    :row.transportService==='both'?'Pickup and drop-off':'Pickup or drop-off requested';
  return service+' · '+(row.savedTransportEstimate?'Estimate saved':'Estimate not saved');
}
function nextStep(row:StaffBooking):string{
  if(row.status==='requested')return 'Start the stay review.';
  if(row.status==='reviewing')return hasTransport(row)&&!row.savedTransportEstimate
    ?'Check the gate and Bawli access before saving transport.':'Review the stay details before deciding.';
  if(row.status==='approved')return checkedIn(row)?'Review collection details.':'Confirm arrival arrangements.';
  return 'Open the stay history.';
}
function selectedStay(row:StaffBooking,href:string):string{
  const estimate=row.savedEstimatePkr===undefined?'No saved estimate':'PKR '+row.savedEstimatePkr.toLocaleString('en-PK')+' · saved estimate';
  const space=row.accommodationType??(row.cameraCageRequested===true?'Camera cage requested'
    :row.cameraCageRequested===false?'Standard boarding requested':'Not recorded');
  return '<header class="stay-plaque"><p class="mono">Selected · REF-'+reference(row)+'</p>'+(row.dogs&&row.dogs.length>1?roster(row.dogs,true):'<h2>'+esc(dogName(row))+'</h2>')
    +'<p>'+stayMeta(row)+'</p></header>'+statusChip(row)
    +(row.isSynthetic?' <span class="chip test">TEST RECORD · DO NOT CONTACT</span>':'')
    +stayFact(row)+'<dl><dt>Stay</dt><dd>'+stayPeriod(row)+'</dd><dt>Space</dt><dd>'+esc(space)+'</dd>'
    +'<dt>Estimate</dt><dd>'+estimate+'</dd></dl>'
    +'<section class="selected-block"><h3>Transport</h3><p>'+transportSummary(row)+'</p></section>'
    +'<section class="selected-block"><h3>Next step</h3><p>'+nextStep(row)+'</p></section>'
    +'<a class="action" href="'+esc(href)+'">View details<span class="details-chevron" aria-hidden="true"></span></a>';
}

function weekStrip(rows:StaffBooking[],now:Date):string{
  const approved=rows.filter(row=>row.status==='approved'&&!row.isSynthetic);
  const pending=rows.filter(row=>laneIndex(row.status)===0&&!row.isSynthetic);
  const midnight=dateFromKey(dateKey.format(now)).getTime();
  const spansDay=(row:StaffBooking,key:string)=>row.startDate<=key&&row.endDate>=key;
  const days=Array.from({length:7},(_,offset)=>{
    const day=new Date(midnight+offset*86_400_000);
    const key=dateKey.format(day);
    const arriving=approved.filter(row=>row.startDate===key&&!checkedIn(row));
    const departing=approved.filter(row=>row.endDate===key);
    const recordedRuns=arriving.filter(row=>row.transportService==='pickup'||row.transportService==='both').length
      +departing.filter(row=>row.transportService==='dropoff'||row.transportService==='both').length;
    const requestedRuns=pending.filter(row=>row.startDate===key&&(row.transportService==='pickup'||row.transportService==='both')).length
      +pending.filter(row=>row.endDate===key&&(row.transportService==='dropoff'||row.transportService==='both')).length;
    const occupancy=approved.filter(row=>spansDay(row,key)).length;
    const requests=pending.filter(row=>spansDay(row,key)).length;
    const markers=(count:number,kind:string)=>('<i class="mark'+kind+'"></i>').repeat(Math.min(count,3));
    const runs=[recordedRuns?recordedRuns+' approved gate '+(recordedRuns===1?'request':'requests'):'',
      requestedRuns?requestedRuns+' pending gate '+(requestedRuns===1?'request':'requests'):''].filter(Boolean).join(' · ');
    return '<li class="day'+(offset===0?' today':'')+'"><time datetime="'+key+'" class="day-heading">'+weekday.format(day)
      +'<b class="mono">'+Number(key.slice(-2))+'</b></time><span class="rail" aria-hidden="true"></span>'
      +'<span class="marks" aria-hidden="true">'+markers(occupancy,'')+markers(requests,' pending')+'</span>'
      +'<div class="day-copy"><div class="day-count">'+occupancy+' approved · '+requests+' requested</div>'
      +'<div class="day-events">'+(arriving.length||departing.length?arriving.length+' arrivals · '+departing.length+' departures':'')+'</div></div>'
      +'<div class="van">'+(runs?routeIcon+'<span>'+runs+'</span>':'')+'</div></li>';
  }).join('');
  return '<section class="week" aria-labelledby="week-heading"><header class="week-head"><h2 id="week-heading">Coming week '
    +'<span class="week-range mono">'+shortDate.formatRange(new Date(midnight),new Date(midnight+6*86_400_000))+'</span></h2>'
    +'<p class="legend"><span><i class="mark" aria-hidden="true"></i>Approved stay</span>'
    +'<span><i class="mark pending" aria-hidden="true"></i>Requested</span><span>'+routeIcon+'Van run requested</span></p></header>'
    +'<ol class="week-grid">'+days+'</ol></section>';
}

export function renderStaffConsoleHtml(rows:StaffBooking[],page:StaffPage):string {
  const base=page.demo?'/demo/staff':'/staff';
  const now=page.now??new Date();
  const q=page.filter.query.toLowerCase();
  const visible=page.demo?rows.filter(row=>matchesStaffStatus(row.status,page.filter.status)
    &&(!q||(row.customerName+' '+row.petNames).toLowerCase().includes(q))):rows;
  const review=visible.filter(row=>laneIndex(row.status)===0);
  const approved=visible.filter(row=>laneIndex(row.status)===1).sort(byArrival);
  const closed=visible.filter(row=>laneIndex(row.status)===2);
  const selected=page.selectedId?visible.find(row=>row.id===page.selectedId):review[0]??approved[0]??closed[0];
  const href=(row:StaffBooking)=>page.demo?'/demo/draft':staffDetailHref(row.id,page.filter);
  const card=(row:StaffBooking)=>{
    const query=new URLSearchParams({status:page.filter.status,q:page.filter.query,stay:row.id});
    const target=page.demo?href(row):base+'?'+query.toString()+'#selected-stay';
    const multi=row.dogs&&row.dogs.length>1?row.dogs:undefined;
    const content='<span class="stay-bib mono" aria-hidden="true"><small>REF</small>'+reference(row)+'</span>'
      +'<div class="stay-body"><div class="stay-title"><h3'+(multi?' class="multi"':'')+'>'
      +(multi?multi.length+' dogs':esc(dogName(row)))+'</h3>'+statusChip(row)+'</div>'
      +(multi?roster(multi):'')
      +'<p class="stay-meta">'+stayMeta(row)+'</p><p class="stay-period">'+stayPeriod(row)+'</p>'
      +stayFact(row)+(row.isSynthetic?'<span class="chip test">TEST RECORD</span>':'')+'</div>';
    return '<a class="stay" href="'+esc(href(row))+'" data-staff-select="'+esc(target)+'"'
      +(selected?.id===row.id?' aria-current="true"':'')+'>'+content+'<span class="stay-next" aria-hidden="true"></span></a>';
  };
  const lane=(label:string,items:StaffBooking[],index:number)=>'<section class="lane"><header><h2>'
    +'<span class="lane-index mono" aria-hidden="true">0'+index+'</span> '+label+'</h2><span class="lane-count">'+stays(items.length)+'</span></header>'
    +(items.length?(index===3
      ?'<details'+(laneIndex(selected?.status??'requested')===2||page.filter.status!=='all'?' open':'')+'>'
        +'<summary>'+stays(items.length)+' closed</summary><div class="lane-cards">'+items.map(card).join('')+'</div></details>'
      :'<div class="lane-cards">'+items.map(card).join('')+'</div>'):'<p class="muted empty">Nothing here for this filter.</p>')+'</section>';
  const active=page.filter.status;
  const filterButton=(value:StaffFilter['status'],label:string)=>{
    const count=active==='all'||active===value
      ?'<span class="filter-count mono">'+visible.filter(row=>matchesStaffStatus(row.status,value)).length+'</span>':'';
    return '<button type="submit" class="filter" name="status" value="'+value+'" aria-pressed="'+(value===active)+'">'+label+count+'</button>';
  };
  const closedFilters=active==='closed'||CLOSED_BOOKING_STATUSES.some(status=>status===active)
    ?'<div class="filters" role="group" aria-label="Filter closed stays">'
      +CLOSED_BOOKING_STATUSES.map(status=>filterButton(status,statusLabel[status])).join('')+'</div>':'';
  const noResults=q&&!visible.length?'<section class="no-results"><strong>No stays match “'+esc(page.filter.query)+'”.</strong>'
    +'<p>Search looks at dog and owner names only.</p><a href="'+base+'?'+new URLSearchParams({status:active})+'">Clear search</a></section>':'';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<meta name="robots" content="noindex,nofollow"><title>Apex Kennels | Run sheet</title>'+staffNavAssets+'<style>'+styles+'</style></head><body><div class="shell">'
    +renderStaffNav('run',!!page.showToolLinks,page.email,page.demo)
    +'<main>'+(page.demo?'<p class="notice"><strong>SYNTHETIC DEMO.</strong> All bookings and names are fictional.</p>':'')
    +'<div class="top"><div><h1>'+review.length+(review.length===1?' request':' requests')+' to review<span>.</span></h1>'
    +'<p class="subtitle">'+fullDate.format(now)+' · front desk</p></div>'
    +'<form class="tools" action="'+base+'" method="get"><div class="search">'
    +'<button type="submit" aria-label="Search" name="status" value="'+active+'">'+icon('search')+'</button>'
    +'<input aria-label="Search dog or owner" name="q" type="search" maxlength="80" autocomplete="off" placeholder="Search dog or owner" value="'+esc(page.filter.query)+'"></div>'
    +'<div class="filters" role="group" aria-label="Filter stays">'+filters.map(([value,label])=>filterButton(value,label)).join('')+'</div>'
    +closedFilters+'</form></div>'
    +weekStrip(visible,now)+noResults+'<div class="run"><div class="lanes">'+lane('To review',review,1)+lane('Approved stays',approved,2)+lane('Closed',closed,3)
    +'</div><aside class="selected" id="selected-stay" tabindex="-1" aria-label="Selected stay">'
    +(selected?selectedStay(selected,href(selected))
      :'<h2>Selected stay</h2><p class="muted">Select a stay to see its details.</p>')
    +'</aside></div><p class="foot">'+visible.length+' matching bookings shown · latest 50 maximum. Week counts cover the bookings shown.</p></main></div></body></html>';
}
