import {Client} from '@neondatabase/serverless';
import {timingSafeEqual} from 'node:crypto';
import {isSyntheticBooking} from './synthetic-booking.ts';

/**
 * Internal booking-notification feed for the owner email poller (Apps Script).
 *
 * The response deliberately carries no customer name, phone, address, health,
 * care or location data: only what an internal "new booking arrived" email
 * needs, plus the booking ID for the Access-protected staff detail link.
 * It is independent of WhatsApp messaging and invoice issuance.
 */
export type EmailFeedItem={
  id:string;reference:string;source:'website'|'google_form'|'staff';
  createdAt:string;startDate:string;endDate:string;dogs:number;
  transportRequested:boolean;cameraCage:boolean;synthetic:boolean;
};
export type EmailFeedCursor={after:string;afterId:string};
export type EmailFeedPage={items:EmailFeedItem[];cursor:EmailFeedCursor|null;more:boolean};
export type EmailFeedRow={
  id:string;source:string;created_at:string;start_date:string;end_date:string;
  dogs:string|number;transport:boolean|null;camera:boolean|null;
  customer_name:string|null;pet_names:string[]|null;external_submission_id:string|null;
};
export type EmailFeedDb=Pick<Client,'connect'|'end'|'query'>;
export type EmailFeedStore={
  latest(url:string):Promise<EmailFeedCursor|null>;
  after(url:string,cursor:EmailFeedCursor,limit:number):Promise<EmailFeedRow[]>;
};
export type EmailFeedEnv={
  APEX_OWNER_EMAIL_FEED_ENABLED?:string;OWNER_EMAIL_FEED_SECRET?:string;DATABASE_URL?:string;
};

export const EMAIL_FEED_PATH='/api/owner-email-feed';
export const EMAIL_FEED_PAGE_SIZE=20;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
// Postgres timestamptz text, as produced by created_at::text (microsecond precision kept).
const TIMESTAMP=/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:[+-]\d{2}(?::?\d{2})?|Z)$/;

const SELECT=`SELECT b.id::text AS id,b.source,b.created_at::text AS created_at,
  b.start_date::text AS start_date,b.end_date::text AS end_date,b.external_submission_id,
  (SELECT count(*) FROM public.booking_pets bp WHERE bp.booking_id=b.id) AS dogs,
  (EXISTS(SELECT 1 FROM public.booking_transport_locations t WHERE t.booking_id=b.id)
    OR coalesce(f.pickup_dropoff_requested,false)) AS transport,
  coalesce(f.camera_cage_requested,false) AS camera,
  c.full_name AS customer_name,
  ARRAY(SELECT p.name FROM public.booking_pets bp JOIN public.pets p ON p.id=bp.pet_id
        WHERE bp.booking_id=b.id ORDER BY p.name) AS pet_names
 FROM public.booking_requests b
 JOIN public.customers c ON c.id=b.customer_id
 LEFT JOIN public.booking_form_details f ON f.booking_id=b.id`;

async function connected<T>(url:string,fn:(db:EmailFeedDb)=>Promise<T>,make:(url:string)=>EmailFeedDb):Promise<T>{
  const db=make(url);await db.connect();try{return await fn(db);}finally{await db.end();}
}
export function emailFeedStore(make:(url:string)=>EmailFeedDb=url=>new Client(url)):EmailFeedStore{
  return {
    latest:url=>connected(url,async db=>{
      const r=await db.query('SELECT created_at::text AS created_at,id::text AS id FROM public.booking_requests ORDER BY created_at DESC,id DESC LIMIT 1');
      const row=r.rows[0] as {created_at:string;id:string}|undefined;
      return row?{after:row.created_at,afterId:row.id}:null;
    },make),
    after:(url,cursor,limit)=>connected(url,async db=>{
      const r=await db.query(`${SELECT} WHERE (b.created_at,b.id)>($1::timestamptz,$2::uuid)
        ORDER BY b.created_at,b.id LIMIT $3`,[cursor.after,cursor.afterId,limit]);
      return r.rows as EmailFeedRow[];
    },make),
  };
}

export function parseEmailFeedCursor(url:URL):EmailFeedCursor|null|'invalid'{
  const keys=[...url.searchParams.keys()];
  if(keys.some(k=>k!=='after'&&k!=='afterId')||new Set(keys).size!==keys.length)return 'invalid';
  const after=url.searchParams.get('after'),afterId=url.searchParams.get('afterId');
  if(after===null&&afterId===null)return null;
  // Postgres renders whole-hour offsets as "+00"; normalise only for validation.
  if(!after||!afterId||after.length>40||!TIMESTAMP.test(after)||!UUID.test(afterId))return 'invalid';
  if(Number.isNaN(Date.parse(after.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00'))))return 'invalid';
  return {after,afterId:afterId.toLowerCase()};
}

export function toEmailFeedItem(row:EmailFeedRow):EmailFeedItem{
  const source=row.source==='website'||row.source==='google_form'||row.source==='staff'?row.source:'staff';
  const pets=row.pet_names??[];
  return {
    id:row.id,reference:row.id.slice(0,8).toUpperCase(),source,createdAt:row.created_at,
    startDate:row.start_date,endDate:row.end_date,dogs:Number(row.dogs),
    transportRequested:row.transport===true,cameraCage:row.camera===true,
    synthetic:isSyntheticBooking({customerName:row.customer_name??'',petName:pets[0]??'',
      externalResponseId:row.external_submission_id??undefined,
      additionalDogs:pets.slice(1).map(petName=>({petName}))}),
  };
}

function authorized(header:string|null,secret:string):boolean{
  if(!header?.startsWith('Bearer '))return false;
  const provided=Buffer.from(header.slice(7),'utf8'),expected=Buffer.from(secret,'utf8');
  return expected.length>=32&&provided.length===expected.length&&timingSafeEqual(provided,expected);
}
function reply(body:unknown,status=200,extra:Record<string,string>={}):Response{
  return new Response(JSON.stringify(body),{status,headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',...extra}});
}

/**
 * GET /api/owner-email-feed[?after=<created_at>&afterId=<uuid>]
 * Without a cursor it returns only the newest cursor, never a backlog, so a new
 * poller cannot email historical bookings.
 */
export async function emailFeedRoute(request:Request,env:EmailFeedEnv,
  store:EmailFeedStore=emailFeedStore()):Promise<Response>{
  if(env.APEX_OWNER_EMAIL_FEED_ENABLED!=='true'||!env.DATABASE_URL||
     !env.OWNER_EMAIL_FEED_SECRET||env.OWNER_EMAIL_FEED_SECRET.length<32)
    return reply({error:'Owner email feed unavailable'},503);
  if(request.method!=='GET')return reply({error:'Method not allowed'},405,{Allow:'GET'});
  if(!authorized(request.headers.get('authorization'),env.OWNER_EMAIL_FEED_SECRET))
    return reply({error:'Unauthorized'},401);
  const cursor=parseEmailFeedCursor(new URL(request.url));
  if(cursor==='invalid')return reply({error:'Invalid cursor'},400);
  try{
    if(cursor===null)return reply({items:[],cursor:await store.latest(env.DATABASE_URL),more:false} satisfies EmailFeedPage);
    const rows=await store.after(env.DATABASE_URL,cursor,EMAIL_FEED_PAGE_SIZE+1);
    const page=rows.slice(0,EMAIL_FEED_PAGE_SIZE).map(toEmailFeedItem);
    const last=page.at(-1);
    return reply({items:page,cursor:last?{after:last.createdAt,afterId:last.id}:cursor,
      more:rows.length>EMAIL_FEED_PAGE_SIZE} satisfies EmailFeedPage);
  }catch{
    console.warn('Owner email feed query failed');
    return reply({error:'Owner email feed temporarily unavailable'},503);
  }
}
