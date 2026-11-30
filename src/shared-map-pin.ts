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

function allowedGoogleMaps(url:URL):boolean{
  return url.protocol==='https:'&&HOSTS.has(url.hostname.toLowerCase())&&
    (url.port===''||url.port==='443')&&!url.username&&!url.password;
}
function pakistanPin(lat:number,lon:number):GeoPin|null{
  return Number.isFinite(lat)&&Number.isFinite(lon)&&
    lat>=23&&lat<=38&&lon>=60&&lon<=78 ? {lat,lon} : null;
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
      pins.push(pin);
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

/**
 * This is a location-preparation helper, NOT proof that a vehicle can reach
 * that pin. Staff must confirm the actual collection gate with the customer.
 * No persistence, geocoding, route calculation or payment action here.
 */
export async function resolveSharedGoogleMapsPin(
  raw:string,
  options:{fetcher?:typeof fetch;maxRedirects?:number}={}
):Promise<SharedPinResolution>{
  if(typeof raw!=='string'||raw.length>2048||raw.length<3||
     /[\u0000-\u001f\u007f]/.test(raw)) {
    return {ok:false,reason:'UNSUPPORTED_LINK'};
  }
  const immediate=fromExactUrl(raw.trim());
  if(immediate)return {
    ok:true,pin:immediate.pin,verifiedBy:immediate.type,
    customerConfirmationRequired:true,roadEntranceConfirmed:false
  };
  let url:URL;
  try{url=new URL(raw.trim());}
  catch{return {ok:false,reason:'NOT_EXACT_PIN'};}
  if(!allowedGoogleMaps(url))return {ok:false,reason:'UNSUPPORTED_LINK'};
  const limit=Math.min(Math.max(Math.floor(options.maxRedirects??4),0),6);
  const fetcher=options.fetcher??fetch;
  let current=url;
  // Only short Google Maps links may trigger HTTP. Standard Maps links without
  // an exact marker are rejected; no scraping of the map page/body occurs.
  if(current.hostname.toLowerCase()!==SHORT_HOST)return {
    ok:false,reason:'NOT_EXACT_PIN'
  };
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
    if(found)return {
      ok:true,pin:found.pin,verifiedBy:found.type,
      customerConfirmationRequired:true,roadEntranceConfirmed:false
    };
    // Android can share a named place using only its Google place ID. That
    // landing page adds no explicit gate signal, and directions are not gates.
    if(next.hostname.toLowerCase()!==SHORT_HOST&&/^\/maps\/(?:place|dir)(?:\/|$)/.test(next.pathname))
      return {ok:false,reason:'NOT_EXACT_PIN'};
    current=next;
  }
  return {ok:false,reason:'REDIRECT_UNAVAILABLE'};
}
