# Apex WhatsApp rollout

## State

Durable owner notification, customer invoice delivery and signed status callbacks are implemented behind disabled-by-default send gates. Invoice approval and issuance have their own gates and can be released separately from WhatsApp. Production deployment and migration history are recorded in the [owner alert engineering handoff](agents/OWNER-ALERTS.md), [invoice operator guide](invoice-approval-delivery.md), and [shared thread](agents/THREAD.md). The existing Google Form remains the intake path while native booking is closed.

### Provider discovery on 2026-11-30

Read-only inspection reached the signed-in [Meta App Dashboard](https://developers.facebook.com/apps/) and the WhatsApp Accounts screen in [Meta Business Settings](https://business.facebook.com/latest/settings). The two visible developer apps and selected business context had no Apex Kennels label. The business picker was covered by a Meta Business Suite prompt. This does not establish whether Apex has assets under another portfolio or under a different name. Identify the intended business portfolio, app and WhatsApp Business Account (WABA) in the existing signed-in session or get the founder's approval to create missing assets under the correct business. No sender, permission, template, webhook subscription, or real send for Apex has been verified.

Once that identity is confirmed, inspect the app's WhatsApp use case, WABA, sender registration, display name and recipient test allowlist. Use the Meta test sender for an authorized internal `hello_world` check first. Then inspect whether the intended dedicated sender can be onboarded without affecting either existing regular WhatsApp number. Use Meta's role and asset-assignment checks for the named app/WABA. Verify `whatsapp_business_management` for account and template inspection and `whatsapp_business_messaging` for sending, along with any applicable portfolio discovery permission. Store system-user credentials privately and verify the explicitly selected API version in the actual app. [Meta Cloud API quickstart](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) · [WABA reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/)

## Desired workflow

New Google Form or website booking → saved successfully → WhatsApp alert to Fatima with only the booking reference → private staff review.

After staff booking and pricing checks and an authorized release, Fatima can click **Approve, issue & send** → freeze amount, customer, payment recipient, invoice number and explicit consent → generate customer-safe PDF → atomically persist issued PDF and outbox → send via approved WhatsApp utility/document template → record provider status. Approval-only and separate issuance remain available. Nothing automatically marks payments received.

## Direct Meta Cloud API setup

No WhatsApp Web browser automation or intermediary subscription. Configure the Cloudflare Worker only after proper Meta Business Account onboarding.

Worker variables:
- WHATSAPP_ALERTS_ENABLED: false until live acceptance.
- WHATSAPP_ACCESS_TOKEN: private long-lived Meta token (Secret).
- WHATSAPP_PHONE_NUMBER_ID: registered API sender phone ID.
- WHATSAPP_GRAPH_VERSION: an explicitly selected supported Graph API version, verified by the operator against the Meta app and current official documentation. No live version is verified here.
- WHATSAPP_OWNER_PHONE: Fatima's receiving WhatsApp number (Secret).
- WHATSAPP_OWNER_ALERT_TEMPLATE: approved en_US utility template name, one body parameter containing the booking reference only.
- WHATSAPP_OWNER_EMAIL: exact owner Access identity, also present in STAFF_ALLOWED_EMAILS. This is independent of the invoice owner setting.
- WHATSAPP_OWNER_CONSENT_AT: explicit owner booking-alert opt-in time (ISO timestamp, not a future date).
- WHATSAPP_OWNER_CONSENT_EVIDENCE: bounded consent evidence reference (protected configuration, no private contact/health data).
- WHATSAPP_WEBHOOK_SECRET: Meta app signing secret for the shared callback (Secret, at least 20 characters).
- WHATSAPP_WEBHOOK_VERIFY_TOKEN: separate unpredictable subscription verification token for the shared callback (Secret).
- WHATSAPP_ALERT_WEBHOOK_SECRET / WHATSAPP_ALERT_WEBHOOK_VERIFY_TOKEN: legacy owner-only callback configuration, needed only if retaining that separate callback.

Never put real numbers, identities, tokens or evidence in Git. Configured sender/recipient/template/consent are frozen in each enrolled alert; a later configuration change does not redirect old alerts.

**Documentation check, 2026-11-30:** Meta's [Graph API version table](https://developers.facebook.com/docs/graph-api/changelog/versions/) lists v26.0, v25.0 and v24.0, while the [WhatsApp Business Account reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/) presents v27.0. Confirm and explicitly pin a supported version in the signed-in Apex app before making authenticated API calls.

Prepare these two Utility templates in `en_US` for review. Each has one positional body variable. Submit only under the confirmed Apex WABA and verify the final category, language, components and approval in that WABA.

| Template | Body and components |
| --- | --- |
| `apex_boarding_request_v1` | New Apex Kennels boarding request #{{1}}. Open the secure staff dashboard to review it. Use a static **Open staff dashboard** button to the Access-protected Worker `/staff` URL. The example variable is a synthetic booking reference. |
| `apex_boarding_invoice_v1` | Apex Kennels invoice {{1}} is attached for your boarding booking. Please contact us if anything needs checking. Use a document header with an obviously synthetic non-payable PDF for Meta's example. The example variable is a synthetic invoice reference. |

Access protection must cover `/staff*`, including `/staff/owner-alerts*`. Keep customer messages free of pet-care and health details. [Meta Utility templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/utility-templates/utility-templates/) · [Meta template readback](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)

New eligible bookings enroll an immutable alert intent in the same transaction as the booking, only while sending is enabled and consent/configuration are valid. After commit the Worker dispatches without affecting booking success. The five-minute scheduled handler recovers undispatched intents. Unchanged submissions, existing bookings and synthetic canaries do not enroll; there is no activation backfill. Apply migration 006 before configuring enablement. With alerts disabled/absent, legacy intake has no dependency on the new tables.

Meta returning a message ID means accepted, **not delivered**. For one Meta app handling both lanes, configure its callback URL as `/api/whatsapp/webhook` with the dedicated shared signing secret/token above. The shared endpoint verifies GET subscription requests and exact-byte POST HMAC, bounds the body to 256 KiB, filters statuses by `WHATSAPP_PHONE_NUMBER_ID`, and invokes both existing status stores. No external fanout or outbound provider call occurs. It discards inbound message content and ignores other senders. Migrations 004–006 must be ready before subscription, including both stores and their dependencies; owner-only installations without invoice tables can retain the legacy owner endpoint. Database, valid sender, signing secret and verification token are required or receipt fails closed with 503. Legacy lane secrets are never an implicit fallback for shared configuration.

The stores commit independently. Any store failure returns retryable 503, including after the first lane committed. Replays safely deduplicate committed evidence/audits and complete the other lane. The callback works while every send/approval/issuance gate is off. Preserve callback configuration and tables during disable/recovery; disabling sending must not disable receipt for messages already accepted.

The existing `/api/owner-alerts/webhook` and `/api/invoice-delivery/webhook` remain supported with their independent secret/token settings for separate Meta apps/subscriptions. A single app's default callback can point directly to the shared route. Meta also supports a [per-WABA callback override](https://www.postman.com/meta/whatsapp-business-platform/request/13382743-1293399e-36eb-47a3-8b15-4a0fe8f2a9c4); this chooses a callback and does not fan out events to both lane URLs. Subscribe the intended app/WABA to message statuses according to [Meta's webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/), and verify approved templates against the [official template reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/). Live subscription and delivery remain separately authorized and unverified.

Only explicit Graph client rejections retry automatically (five-minute delay, three attempts total). Unknown outcomes and claims stuck for two minutes become ambiguous and never automatically resend. `/staff/owner-alerts` lists unresolved records first, pages all results and supports full booking-ID lookup. For ambiguous outcomes, record either the verified provider ID or confirmed-not-sent evidence; only the latter permits a separate retry. For provider-accepted alerts missing status beyond 24 hours, inspect Meta and record a verified terminal status with evidence. Do not infer delivery from elapsed time. Exhausted attempts and provider-ID-bound failures require investigation; no new intent or resend bypass exists.

### Release and recovery checklist

1. Keep both WhatsApp send gates disabled during onboarding. The public booking and invoice approval/issuance gates have their own release decisions. Verify the installed schema needed by the callback on the target, and use isolated synthetic data to cover RLS, claim concurrency, replay and callback overlap.
2. Preserve BOTH existing regular Apex customer-chat and Fatima personal-receiving accounts. Prepare a separate Meta Cloud API sender; never migrate either existing account in this task. Confirm official onboarding, template approval/static private staff link, secret recipient, explicit owner purpose-specific opt-in, and exact owner Access identity.
3. Verify webhook subscription/signature rejection and disabled-send behavior. Confirm scheduled Worker trigger exists after authorized deployment; local config alone is not deployed trigger evidence.
4. Run provider acceptance without changing production gates. The application suppresses alerts and invoice sending for synthetic records. Use Meta's test sender with a consented internal recipient and a callback on an isolated staging target. Use signed synthetic fixtures on the staging Apex callback and observe one real provider acceptance and delivered callback on staging. For the document lane use a non-payable synthetic PDF and the approved document template after it is available. Never substitute an existing booking, expose real customer data or weaken synthetic suppression.
5. Record provider acceptance, delivered status and internal receipt separately. A `hello_world` test proves only basic provider transport. For the Apex templates and app path, cover the static private staff link, PDF upload and receive, verified sender and recipient, replay, definite rejection, and ambiguous recovery. Confirm the isolated run creates no production booking or invoice. Record account, branch and deployment evidence privately. No live Apex delivery is currently verified.
6. Disable `WHATSAPP_ALERTS_ENABLED` immediately after the scoped test, including on failure. Disabling stops enrollment and request/cron dispatch; it does not erase already accepted Meta messages or their callbacks. Queued intents are retained and may send when re-enabled with matching configuration; inspect/reconcile pending work before re-enabling. Do not silently backfill or redirect intents after consent/sender changes.
7. Verify production booking remains closed and the existing intake path remains available if production configuration was materially changed. Preserve the already accepted native booking and legacy intake evidence. Monitor low-volume costs and overdue, ambiguous and failed states before any subsequent launch approval.

The owner clarified in issue #43: use a **separate API sending number** and keep both existing regular WhatsApp accounts intact. Account conversion evaluation is a separate, low-priority issue #46.

## Customer invoice sending release gates

1. A durable invoice snapshot and accurate staff approval; prevent duplicate invoice numbers against manually issued Canva invoices.
2. Exact Fatima approver identity through Cloudflare Access and owner authorization. Duplicate click/idempotency protection and failed/ambiguous send handling.
3. Explicit, purpose-specific customer consent for sending an invoice PDF over WhatsApp. Collect a separately approved consent choice or supported evidence in the staff flow. A historical Form phone number, existing service consent and deciding to keep the Form active confer no permission to send an invoice. Keep the customer send gate off until the consent path is approved and verified.
4. A Meta-approved utility template with invoice PDF document header, document generation from approved snapshot, delivery-status webhook, and a manual retry/repair action. Never send sensitive pet-health notes.
5. Securely configure Fatima's HBL account; do not hardcode private account numbers. Confirm the latest manually issued four-digit invoice number before enabling automated numbering.
6. Exactly 30 inclusive billed days may use the staff-selected Rs. 10,000 per-dog package discount: standard 75K → 65K; camera 90K → 80K. Unusual durations require review. Transport uses verified driven fuel cost + the fixed confirmed 20% markup, with actual road access and current local fuel reviewed by the owner.

## Costs and tests

Meta charges for delivered messages by category and market under its current terms. The published rate card effective October 1, 2026 includes a Pakistan Utility rate change. Compare the approved template category, recipient calling code, actual WABA currency, and current rate card before any billable test. The founder owns billing and the authorized spend limit. No Apex WABA billing configuration is verified. [Official Meta pricing and rate cards](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/)

Test Fatima's alert consent and a controlled synthetic submission, provider acceptance/delivery status, duplicate submission, and failures. Test customer invoice to a consented test recipient with a real PDF, including double clicks, before enabling production. Do not claim live sending until observed.

Related backlog: #37 mobile Google Maps check and #39 saved approval/invoice sending.
