# Fatima: release decisions and unresolved items

## One final session

- **Booking email and staff access.** In your own Hotmail inbox, find the `[TEST] New Apex booking request #0DFF3DF5` email. Open its private link with your own staff account and confirm you can see both dogs, their care notes and the two transport pins. Confirm you will monitor new requests first, with Muaz as backup. Use the same sign-in to verify your owner controls in Business Settings from the [canonical staff console](https://apexkennels.pages.dev/staff).
- **Payment details.** Privately compare the intended HBL account title, account number and IBAN against an official bank record and the details intended for future invoices. Confirm a match or flag a correction through the private payment settings. Keep the actual numbers out of this checklist and GitHub.
- **Latest invoice number.** Check the current four-digit sequence in Canva or the invoice register. Privately confirm the highest number already used or reserved, including any voided number that should stay unavailable. Recheck at the later invoice activation if another invoice has been created.
- **Booking links you manage.** Flag where customers still receive the Google Form, including profile links, pinned posts, Google Business, QR cards or saved replies where used. Replace those targets with https://apexkennels.pages.dev/book after native bookings are confirmed live. Keep a private record of the former link placements for rollback.

The email, staff and queue checks close booking acceptance. Payment and invoice numbering evidence is for the separate financial release. Invoice issuance and WhatsApp stay disabled.

## Earlier decisions and background

The Google Form and staff booking review already exist. Pricing rules below are confirmed; the remaining business approvals and operational checks are release gates. Do not ask again for decisions already supplied. See [production release checklist](production-release-readiness-2026-11-15.md) for evidence requirements. Implementation status in this document is historical where it says a feature is still to be built.

## Invoice and approval

- **Resolved:** 30 billed-day package gives Rs. 10,000 off per dog: standard Rs. 65,000, camera Rs. 80,000. Different-length or calendar-month exceptions need review only if they arise.
- **Confirmed by Muaz on 2026-11-09:** Fatima's transport formula is fuel cost + **20% markup** (Rs. 1,000 fuel → Rs. 1,200 fee), not 20% gross margin. The fuel-only amount remains an internal estimate until Fatima reviews the actual route, local petrol price and any exceptions. Never invent tolls or driver time.
- **Reuse actual invoice examples:** founder-supplied 2026 invoices establish an existing simple four-digit invoice-number convention and a visual layout. Do not invent a new numbering format. Avoid collisions with invoices still created manually in Canva; verify the current latest number when activating issuance.
- **Payment recipient chosen:** Fatima's HBL account (not Zain's). Keep account number and IBAN in secure runtime settings, never GitHub. Use the established four-digit numbering sequence, checking the latest manual Canva invoice before enabling automatic issuance.
- **Implemented behind disabled gates:** Fatima can approve an invoice in staff UI and the approved invoice workflow can issue and send its PDF through WhatsApp. Release still requires exact owner identity, securely configured HBL details and manual-number floor, separate Meta onboarding/templates, and explicit purpose-specific customer opt-in. Until authorized and live-verified, no customer messages or invoice issuance are enabled.
- Confirm how multi-dog special cases or nonstandard stays should be priced.

## Transport and customer booking

- **Engineering verification:** compare the Geoapify route with the actual kennel entrance and Bawli approach before pricing. This is not a new customer-facing pricing decision.
- Review the six public boarding terms for legal/business accuracy. They are currently displayed in the customer website preview.
- Review the replacement booking page before launch. It supports different pickup and drop-off gates; no further approval is needed for that feature. Mobile Google Maps share-link testing is tracked in [issue #37](https://github.com/MuazShafiq/apex-kennels/issues/37).

## Already confirmed

Standard cage PKR 2,500/day/dog; camera cage PKR 3,000/day/dog; exactly 30 inclusive billed days may use staff-selected package pricing of Rs. 65,000 standard or Rs. 80,000 camera per dog; grooming free. Approval and WhatsApp sending are implemented behind separate release gates. [Source and remaining qualifications](approved-invoice-rules-2026-11-05.md).

Do not place private customer information, bank credentials or secrets into public GitHub issues.
