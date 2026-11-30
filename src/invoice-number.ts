const firstInvoiceNumber=2300;
export const lastInvoiceNumber=9999;
export const lockInvoiceNumberSql='SELECT pg_advisory_xact_lock(617340024)';
export const highestReservedInvoiceNumberSql=`SELECT max(n) FROM (
  SELECT invoice_number::integer AS n FROM public.invoices WHERE invoice_number ~ '^[0-9]{4}$'
  UNION ALL SELECT invoice_number::integer FROM public.approved_invoices
  UNION ALL SELECT replacement_number::integer FROM public.invoice_corrections
) AS reserved`;

export function nextInvoiceNumber(highestReserved:number):number{
  return Math.max(firstInvoiceNumber,highestReserved+1);
}
