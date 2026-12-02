import { Client } from '@neondatabase/serverless';
import {isSyntheticBooking} from './synthetic-booking.ts';

export const BOOKING_STATUSES = ['requested','reviewing','approved','declined','cancelled','completed'] as const;
export type BookingStatus = typeof BOOKING_STATUSES[number];
export const CLOSED_BOOKING_STATUSES = ['declined','cancelled','completed'] as const;
export type StaffFilter = { status: 'all' | 'closed' | BookingStatus; query: string };
export const matchesStaffStatus = (status: BookingStatus, filter: StaffFilter['status']) =>
  filter === 'all' || filter === status || (filter === 'closed' && CLOSED_BOOKING_STATUSES.some(closed => closed === status));
export type StaffRosterDog = {name:string;camera:boolean|null};
export type StaffBooking = {
  id: string;
  status: BookingStatus;
  customerName: string;
  petNames: string;
  dogs?: StaffRosterDog[];
  email: string | null;
  phone: string | null;
  startDate: string;
  endDate: string;
  accommodationType: string | null;
  createdAt: string;
  isSynthetic?: boolean;
  checkedInAt?: string;
  transportService?: string;
  petBreeds?: string;
  petCount?: number;
  cameraCageRequested?: boolean|null;
  transportRequested?: boolean|null;
  savedEstimatePkr?: number;
  savedTransportEstimate?: boolean;
};

export function parseStaffFilter(url: URL): StaffFilter {
  const status = url.searchParams.get('status') || 'all';
  if (status !== 'all' && status !== 'closed' && !BOOKING_STATUSES.includes(status as BookingStatus)) {
    throw new Error('Invalid status filter');
  }
  const query = (url.searchParams.get('q') || '').trim();
  if (query.length > 80 || /[\u0000-\u001f\u007f]/.test(query)) {
    throw new Error('Invalid search filter');
  }
  return {status: status as StaffFilter['status'], query};
}

type RawBooking = {
  id:string; status:BookingStatus; customer_name:string; pet_names:string; email:string|null; phone:string|null;
  pet_breeds:string|null; pet_count:number;
  dogs:{name:string;camera:boolean|null;hasCare:boolean}[];
  start_date:string; end_date:string; accommodation_type:string|null; created_at:string; external_submission_id:string|null;
};
type RequestDetails = { booking_id:string; pickup_dropoff_requested:boolean|null; camera_cage_requested:boolean|null };
type EstimateSummary = { booking_id:string; total:string|null; has_transport:boolean|null };

/** A bounded staff read. The estimate summary excludes payment details and invoice snapshots. */
export async function listStaffBookings(dbUrl: string, filter: StaffFilter): Promise<StaffBooking[]> {
  const client = new Client(dbUrl);
  await client.connect();
  try {
    const result = await client.query<RawBooking>(`
      SELECT b.id::text AS id, b.status,
             c.full_name AS customer_name, c.email, c.phone,
             coalesce(string_agg(DISTINCT p.name, ', '), '') AS pet_names,
             string_agg(DISTINCT nullif(p.breed, ''), ', ') AS pet_breeds, count(p.id)::int AS pet_count,
             coalesce(jsonb_agg(jsonb_build_object(
               'name',p.name,'camera',to_jsonb(bp)->'care_details'->'cameraCageRequested',
               'hasCare',to_jsonb(bp)->>'care_details' IS NOT NULL
             ) ORDER BY (to_jsonb(bp)->>'care_details' IS NOT NULL),p.name,p.id)
               FILTER (WHERE p.id IS NOT NULL),'[]'::jsonb) AS dogs,
             b.start_date::text AS start_date, b.end_date::text AS end_date,
             b.accommodation_type, b.created_at::text AS created_at,
             b.external_submission_id
        FROM public.booking_requests b
        JOIN public.customers c ON c.id = b.customer_id
        LEFT JOIN public.booking_pets bp ON bp.booking_id = b.id
        LEFT JOIN public.pets p ON p.id = bp.pet_id
       WHERE ($1 = 'all' OR b.status = $1 OR ($1 = 'closed' AND b.status = ANY($3::text[])))
         AND ($2 = '' OR c.full_name ILIKE '%' || $2 || '%'
             OR EXISTS (SELECT 1 FROM public.booking_pets matched
               JOIN public.pets dog ON dog.id=matched.pet_id
               WHERE matched.booking_id=b.id AND dog.name ILIKE '%' || $2 || '%'))
       GROUP BY b.id, c.id
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT 50
    `,[filter.status,filter.query,CLOSED_BOOKING_STATUSES]);
    const ids=result.rows.map(row=>row.id);
    const checkIns=new Map<string,string>();
    const transport=new Map<string,string>();
    const details=new Map<string,RequestDetails>();
    const estimates=new Map<string,EstimateSummary>();
    if(ids.length){
      try{
        const events=await client.query<{booking_id:string;recorded_at:string}>(
          "SELECT booking_id::text,recorded_at::text FROM public.booking_stay_history WHERE booking_id=ANY($1::uuid[]) AND action='check_in'",[ids]);
        for(const row of events.rows)checkIns.set(row.booking_id,row.recorded_at);
      }catch(error){
        if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
      }
      try{
        const locations=await client.query<{booking_id:string;service:string}>(
          'SELECT booking_id::text,service FROM public.booking_transport_locations WHERE booking_id=ANY($1::uuid[]) AND customer_confirmed',[ids]);
        for(const row of locations.rows)transport.set(row.booking_id,row.service);
      }catch(error){
        if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
      }
      try{
        const requests=await client.query<RequestDetails>(
          'SELECT booking_id::text,pickup_dropoff_requested,camera_cage_requested FROM public.booking_form_details WHERE booking_id=ANY($1::uuid[])',[ids]);
        for(const row of requests.rows)details.set(row.booking_id,row);
      }catch(error){
        if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
      }
      try{
        const summaries=await client.query<EstimateSummary>(`
          SELECT booking_id::text,snapshot#>>'{quote,totalPkr}' AS total,
                 snapshot#>>'{transport,route,status}'='ROUTE_REVIEW_REQUIRED' AS has_transport
            FROM public.invoice_draft_reviews WHERE booking_id=ANY($1::uuid[])`,[ids]);
        for(const row of summaries.rows)estimates.set(row.booking_id,row);
      }catch(error){
        if(!error||typeof error!=='object'||!('code' in error)||error.code!=='42P01')throw error;
      }
    }
    return result.rows.map(row=>{
      const request=details.get(row.id);
      const estimate=estimates.get(row.id);
      const onePrimary=row.dogs?.filter(dog=>!dog.hasCare).length===1;
      const dogs=row.dogs?.map(({name,camera,hasCare})=>({
        name,camera:hasCare?camera:onePrimary?request?.camera_cage_requested??null:null
      }));
      const total=estimate?.total&&/^\d+$/.test(estimate.total)?Number(estimate.total):undefined;
      return {
        checkedInAt:checkIns.get(row.id),transportService:transport.get(row.id),
        id:row.id,status:row.status,customerName:row.customer_name,petNames:row.pet_names,dogs,
        petBreeds:row.pet_breeds??undefined,petCount:row.pet_count,
        cameraCageRequested:request?.camera_cage_requested,transportRequested:request?.pickup_dropoff_requested,
        savedEstimatePkr:typeof total==='number'&&Number.isSafeInteger(total)?total:undefined,
        savedTransportEstimate:estimate?.has_transport===true,
        email:row.email,phone:row.phone,startDate:row.start_date,endDate:row.end_date,
        accommodationType:row.accommodation_type,createdAt:row.created_at,isSynthetic:isSyntheticBooking({customerName:row.customer_name,petName:row.pet_names,externalResponseId:row.external_submission_id??undefined})
      };
    });
  } finally {
    await client.end();
  }
}

/** Hard-coded sample rows are used only by /demo/staff; never mixed with database data. */
export const syntheticBookings: StaffBooking[] = [
  {id:'DEMO-001',status:'requested',customerName:'Sample Owner A',petNames:'Dog 01',email:null,phone:null,startDate:'2026-12-10',endDate:'2026-12-12',accommodationType:'Unconfirmed',createdAt:'2026-11-04'},
  {id:'DEMO-002',status:'reviewing',customerName:'Sample Owner B',petNames:'Dog 02',email:null,phone:null,startDate:'2026-12-18',endDate:'2026-12-24',accommodationType:'Unconfirmed',createdAt:'2026-11-04'},
  {id:'DEMO-003',status:'requested',customerName:'Sample Owner C',petNames:'Dog 03',email:null,phone:null,startDate:'2026-12-21',endDate:'2026-12-28',accommodationType:'Unconfirmed',createdAt:'2026-11-04'},
  {id:'DEMO-004',status:'approved',customerName:'Sample Owner D',petNames:'Dog 04',email:null,phone:null,startDate:'2026-12-02',endDate:'2026-12-05',accommodationType:'Unconfirmed',createdAt:'2026-11-04'},
];
