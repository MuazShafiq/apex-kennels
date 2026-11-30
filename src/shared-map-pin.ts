import {parseExplicitCoordinatePin,type GeoPin} from './transport-route.ts';

/**
 * Accepts static, customer-shared Google Maps pins. NEVER uses an unstructured
 * street address or the @map-viewport coordinates as a billable destination.
 *
 * Network redirects are followed manually and ONLY between explicitly
 * allowlisted Google Maps domains. No arbitrary redirect URLs or private IPs.
 */
const HOSTS=new Set([
  'www.google.com','google.com','maps.google.com',
  'www.google.com.pk','google.com.pk','maps.app.goo.gl'
]);
const SHORT_HOST='maps.app.goo.gl';

export type SharedPinResolution=
  | {ok:true;pin:GeoPin;verifiedBy:'explicit_coordinates'|'google_maps_place';
      customerConfirmationRequired:true;roadEntranceConfirmed:false}
  | {ok:false;reason:'NOT_EXACT_PIN'|'UNSUPPORTED_LINK'|'REDIRECT_UNAVAILABLE'};
export type BookingPinResolution=SharedPinResolution|{ok:true;start:GeoPin};
type ResolveOptions={fetcher?:typeof fetch;maxRedirects?:number};

function allowedGoogleMaps(url:URL):boolean{
  return url.protocol==='https:'&&HOSTS.has(url.hostname.toLowerCase())&&
    (url.port===''||url.port==='443')&&!url.username&&!url.password;
}
function pakistanPin(lat:number,lon:number):GeoPin|null{
  return Number.isFinite(lat)&&Number.isFinite(lon)&&
    lat>=23&&lat<=38&&lon>=60&&lon<=78 ? {lat,lon} : null;
}

function matchesCoordinateTitle(title:string,coordinate:number):boolean{
  if(Number(title)===coordinate)return true;
  const digits=title.split('.')[1]?.length??0;
  return digits>=6&&digits<=100&&Number(coordinate.toFixed(digits))===Number(title);
}

/** Collect every explicit destination signal before selecting one. Viewports are ignored. */
function exactGooglePin(url:URL,includeQuery:boolean):{pin:GeoPin;type:'explicit_coordinates'|'google_maps_place'}|null{
  if(!allowedGoogleMaps(url)||url.hostname.toLowerCase()===SHORT_HOST)return null;
  try{
    const pathname=decodeURIComponent(url.pathname);
    if(/^\/maps\/dir(?:\/|$)/.test(pathname))return null;
    const pins:GeoPin[]=[];
    let queryPin=false;
    // Multiple data fields/markers can encode distinct destinations. Never choose
    // the first match or let q/query override a different selected-place marker.
    const exact=/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)(?=!|\/|$)/g;
    for(const source of [pathname,...url.searchParams.getAll('data')]){
      for(const marker of source.matchAll(exact)){
        const pin=pakistanPin(Number(marker[1]),Number(marker[2]));
        if(!pin)return null;
        pins.push(pin);
      }
    }
    const coordinatePlace=pathname.match(/^\/maps\/place\/(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)(?:\/|$)/);
    if(coordinatePlace){
      const pin=pakistanPin(Number(coordinatePlace[1]),Number(coordinatePlace[2]));
      if(!pin)return null;
      // Native Android shares can round the numeric title to six places while
      // keeping the selected pin at seven. Keep the precise marker and require
      // every marker to agree with the title at the title's stated precision.
      if(pins.length){
        if(pins.some(marker=>!matchesCoordinateTitle(coordinatePlace[1],marker.lat)||
          !matchesCoordinateTitle(coordinatePlace[2],marker.lon)))return null;
      }else pins.push(pin);
    }
    const hasPlacePin=pins.length>0;
    // Always detect conflicting coordinate queries, even for the place parser.
    for(const value of [...url.searchParams.getAll('q'),...url.searchParams.getAll('query')]){
      const coordinates=value.trim().match(/^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/);
      if(coordinates){
        const pin=pakistanPin(Number(coordinates[1]),Number(coordinates[2]));
        if(!pin)return null;
        pins.push(pin);queryPin=true;
      }
    }
    if(!pins.length||pins.some(pin=>pin.lat!==pins[0].lat||pin.lon!==pins[0].lon))return null;
    if(!includeQuery&&!hasPlacePin)return null;
    return {pin:pins[0],type:queryPin?'explicit_coordinates':'google_maps_place'};
  }catch{return null;}
}

/** Google place data coordinates identify the place pin, unlike a /@ viewport. */
export function parseGooglePlacePin(urlString:string):GeoPin|null{
  try{return exactGooglePin(new URL(urlString),false)?.pin??null;}
  catch{return null;}
}

function fromExactUrl(value:string):{pin:GeoPin;type:'explicit_coordinates'|'google_maps_place'}|null{
  // Only plain coordinates bypass URL validation; the shared route parser's URL
  // convenience parsing must not bypass credentials/port/directions checks here.
  if(/^[-0-9.,\s]+$/.test(value)){
    const pin=parseExplicitCoordinatePin(value);
    return pin?{pin,type:'explicit_coordinates'}:null;
  }
  try{return exactGooglePin(new URL(value),true);}
  catch{return null;}
}

function placeIdentity(url:URL):{cid:string;feature?:string}|null{
  if(!allowedGoogleMaps(url)||url.hostname===SHORT_HOST||!/^\/maps(?:\/place\/[^/]+(?:\/.*)?|\/)?$/.test(url.pathname))return null;
  const ids=[...url.pathname.matchAll(/!1s(0x[a-f\d]{1,16}:0x[a-f\d]{1,16})(?=!|\/|$)/gi)].map(match=>match[1].toLowerCase());
  const feature=ids[0];
  if(ids.some(id=>id!==feature))return null;
  const cids=url.searchParams.getAll('cid');
  if(cids.length>1||(cids[0]&&!/^\d{1,20}$/.test(cids[0])))return null;
  const featureCid=feature?String(BigInt(feature.split(':')[1])):null;
  if(featureCid&&cids[0]&&featureCid!==cids[0])return null;
  const cid=featureCid??cids[0];
  return cid?{cid,feature}:null;
}

async function namedMapStart(url:URL,fetcher:typeof fetch):Promise<GeoPin|null>{
  const place=placeIdentity(url);
  if(!place)return null;
  try{
    // Use Google's public place embed for the same stable ID. The viewport
    // and arbitrary text on the page are never considered location evidence.
    const embed=new URL('https://www.google.com/maps');
    embed.searchParams.set('output','embed');embed.searchParams.set('cid',place.cid);
    const request:RequestInit={redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(4500)};
    let response=await fetcher(embed,request);
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get('location');if(!location)return null;
      const target=new URL(location,embed);
      if(!allowedGoogleMaps(target)||target.origin!==embed.origin||target.pathname!=='/maps/embed')return null;
      response=await fetcher(target,request);
    }
    if(!response.ok||!response.body||!response.headers.get('content-type')?.startsWith('text/html'))return null;
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let html='',bytes=0;
    try{
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        bytes+=value.byteLength;if(bytes>65536){await reader.cancel();return null;}
        html+=decoder.decode(value,{stream:true});
      }
      html+=decoder.decode();
    }finally{reader.releaseLock();}
    const payload=html.match(/(?:^|\n)\s*initEmbed\((\[[^\r\n]+\])\);/)?.[1];
    if(!payload)return null;
    const pending:unknown[]=[JSON.parse(payload)];
    let selected:GeoPin|null=null;
    while(pending.length){
      const node=pending.pop();if(!Array.isArray(node))continue;
      const [id,label,coordinates,cid]=node;
      if(cid===place.cid&&typeof id==='string'&&/^0x[a-f\d]{1,16}:0x[a-f\d]{1,16}$/i.test(id)&&
          String(BigInt(id.split(':')[1]))===place.cid&&(!place.feature||id.toLowerCase()===place.feature)&&typeof label==='string'&&
          Array.isArray(coordinates)&&coordinates.length===2&&coordinates.every(n=>typeof n==='number')){
        const pin=pakistanPin(coordinates[0],coordinates[1]);
        if(!pin||(selected&&(pin.lat!==selected.lat||pin.lon!==selected.lon)))return null;
        selected=pin;
      }else for(const value of node)if(Array.isArray(value))pending.push(value);
    }
    return selected;
  }catch{return null;}
}

function sharedTextLink(value:string):string{
  const links=value.match(/https?:\/\/[^\s<>]+/gi);
  return links?.length===1?links[0]:value;
}

function namedPlaceUrl(url:URL):boolean{
  if(placeIdentity(url)||url.searchParams.has('query_place_id'))return true;
  const slug=url.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
  if(!slug)return false;
  try{
    const title=decodeURIComponent(slug).replace(/\+/g,' ');
    return !/^-?\d{1,2}(?:\.\d+)?,\s*-?\d{1,3}(?:\.\d+)?$/.test(title)&&
      !/^\d{1,2}°[^NS]*[NS]\s+\d{1,3}°[^EW]*[EW]$/i.test(title);
  }catch{return false;}
}

/**
 * This is a location-preparation helper, NOT proof that a vehicle can reach
 * that pin. Staff must confirm the actual collection gate with the customer.
 * No persistence, geocoding, route calculation or payment action here.
 */
export function resolveSharedGoogleMapsPin(raw:string,options:ResolveOptions&{allowMapStart:true}):Promise<BookingPinResolution>;
export function resolveSharedGoogleMapsPin(raw:string,options?:ResolveOptions):Promise<SharedPinResolution>;
export async function resolveSharedGoogleMapsPin(
  raw:string,
  options:ResolveOptions&{allowMapStart?:true}={}
):Promise<BookingPinResolution>{
  if(options.allowMapStart&&typeof raw==='string'&&raw.length<=2048&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))raw=sharedTextLink(raw);
  if(typeof raw!=='string'||raw.length>2048||raw.length<3||
     /[\u0000-\u001f\u007f]/.test(raw)) {
    return {ok:false,reason:'UNSUPPORTED_LINK'};
  }
  const value=raw.trim();
  const exact=(found:NonNullable<ReturnType<typeof fromExactUrl>>,url?:URL):BookingPinResolution=>
    options.allowMapStart&&url&&namedPlaceUrl(url)?{ok:true,start:found.pin}:{
      ok:true,pin:found.pin,verifiedBy:found.type,customerConfirmationRequired:true,roadEntranceConfirmed:false
    };
  let url:URL;
  try{url=new URL(value);}
  catch{const plain=fromExactUrl(value);return plain?exact(plain):{ok:false,reason:'NOT_EXACT_PIN'};}
  if(!allowedGoogleMaps(url))return {ok:false,reason:'UNSUPPORTED_LINK'};
  const immediate=fromExactUrl(value);
  if(immediate)return exact(immediate,url);
  const limit=Math.min(Math.max(Math.floor(options.maxRedirects??4),0),6);
  const fetcher=options.fetcher??fetch;
  const unresolved=async(target:URL):Promise<BookingPinResolution>=>{
    const start=options.allowMapStart?await namedMapStart(target,fetcher):null;
    return start?{ok:true,start}:{ok:false,reason:'NOT_EXACT_PIN'};
  };
  let current=url;
  // Only short Google Maps links may trigger HTTP. Standard Maps links without
  // an exact marker are rejected; no scraping of the map page/body occurs.
  if(current.hostname.toLowerCase()!==SHORT_HOST)return unresolved(current);
  for(let i=0;i<limit;i++){
    let response:Response;
    try{
      response=await fetcher(current.toString(),{
        method:'GET',redirect:'manual',cache:'no-store',
        headers:{Accept:'text/html'},
        signal:AbortSignal.timeout(4500)
      });
    }catch{return {ok:false,reason:'REDIRECT_UNAVAILABLE'};}
    if(![301,302,303,307,308].includes(response.status))return {
      ok:false,reason:response.ok?'NOT_EXACT_PIN':'REDIRECT_UNAVAILABLE'
    };
    const location=response.headers.get('location');
    if(!location)return {ok:false,reason:'REDIRECT_UNAVAILABLE'};
    let next:URL;
    try{next=new URL(location,current);}
    catch{return {ok:false,reason:'REDIRECT_UNAVAILABLE'};}
    // Reject redirect to localhost, private IPs, data:, attacker domains, etc.
    if(!allowedGoogleMaps(next))return {ok:false,reason:'UNSUPPORTED_LINK'};
    const found=fromExactUrl(next.toString());
    if(found)return exact(found,next);
    // Android can share a named place using only its Google place ID. That
    // landing page adds no explicit gate signal, and directions are not gates.
    if(next.hostname.toLowerCase()!==SHORT_HOST&&(/^\/maps\/(?:place|dir)(?:\/|$)/.test(next.pathname)||placeIdentity(next)))
      return unresolved(next);
    current=next;
  }
  return {ok:false,reason:'REDIRECT_UNAVAILABLE'};
}
