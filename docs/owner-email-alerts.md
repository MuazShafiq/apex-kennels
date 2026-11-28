# Internal booking email alerts

Automatic email to staff (Fatima) when a new booking request arrives, from the website or the Google Form. This lane is **independent** of customer WhatsApp messaging, owner WhatsApp alerts and invoice issuance. It sends nothing to customers and changes no booking or invoice state.

## Why the existing internal alerts are off

The existing owner alert lane (`src/owner-booking-alerts.ts`, issue #43) is WhatsApp-only through the Meta Cloud API. In production, every prerequisite is absent: `WHATSAPP_ALERTS_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, an approved `WHATSAPP_OWNER_ALERT_TEMPLATE`, `WHATSAPP_OWNER_PHONE`, recorded owner consent (`WHATSAPP_OWNER_CONSENT_AT` / `_EVIDENCE`), `WHATSAPP_OWNER_EMAIL` and the alert webhook secrets. Those need a Meta business sender, template approval and owner opt-in (see `docs/whatsapp-rollout.md`). Nothing in that lane can send email.

## Design (no recurring cost)

- **Worker feed:** `GET /api/owner-email-feed` (`src/owner-email-feed.ts`). It is closed (503) unless `APEX_OWNER_EMAIL_FEED_ENABLED=true`, `OWNER_EMAIL_FEED_SECRET` (≥32 characters) and `DATABASE_URL` are all set. It needs a constant-time bearer match and runs read-only keyset SQL. Each item returns only reference, source, stay dates, dog count, transport and camera flags, a synthetic flag and the booking ID for the staff link. It returns **no** customer name, phone, address, health, care or pin data. A call without a cursor returns only the newest cursor, so a new poller never emails historical bookings. The Pages gateway does not forward this path.
- **Sender:** the standalone Apps Script project **Apex Kennels booking email alerts** (`integrations/owner-email-alerts/`), owned by the existing Apex Google account. It is separate from the Google Form intake script. A 5-minute trigger polls the feed and sends with `MailApp` (free consumer quota, about 100 recipients a day). It advances its cursor only after each successful send. Feed or mail failures retry on the next run. A crash between sending and saving the cursor can at worst repeat one email. Synthetic bookings are emailed with a `[TEST]` subject prefix.
- **Rejected options:** Cloudflare Email Routing `send_email` needs Email Routing on a zone. The only zone, `tessaline.systems`, receives mail through Lark Suite MX records that Email Routing would replace. Paid providers would add recurring cost.

## Status (2026-11-29)

- **Implemented and verified locally:** Node 24 `cf:check` passed 367 tests, typecheck and Worker dry-run. The feed SQL ran read-only against the production Neon schema (`br-dry-lab-azyb3ewl`) and returned correct derived fields. The Apps Script logic is tested by running the real `.gs` file against mocked Google services.
- **Created:** the Apps Script project, with uploaded code matching the repository. Its script ID is in gitignored `.apex-owner-email-target.json`. A generated feed secret is in gitignored `.apex-owner-email-secret.txt`. It has no trigger, no properties and no authorization yet, so it sends nothing.
- **Not deployed:** the Worker feed code is not on production. Production keeps the serving booking-acceptance release. GitHub is restricted for PRs and Actions.

## Remaining steps, in order

1. **Human (founder):** in the project's Script properties, set `APEX_FEED_URL` (the Worker URL plus `/api/owner-email-feed`), `APEX_FEED_SECRET` (paste the contents of the local secret file), and `APEX_ALERT_RECIPIENT` (Fatima's email). Leave `APEX_EMAIL_ALERTS_ENABLED` unset for now.
2. **Human:** run `apexOwnerEmailSendTest` once in the editor and approve the Google permissions: send email as you, connect to external services, manage triggers. Confirm the test email reaches Fatima. Before the Worker deploy, the email reports feed HTTP 404, which is expected.
3. **Operator:** after booking activation completes, land `feat/owner-email-alerts` on main through the normal reviewed path. Then add the Worker secret: `wrangler secret put OWNER_EMAIL_FEED_SECRET`, piping the local file without echoing it. Then set plain variable `APEX_OWNER_EMAIL_FEED_ENABLED=true`. Verify an unauthenticated `GET` returns 401 and the Pages host returns 404.
4. **Human:** set `APEX_EMAIL_ALERTS_ENABLED=true`, then run `apexInstallOwnerEmailTrigger` once. The first poll only initializes the cursor.
5. **Acceptance:** submit one clearly synthetic booking (`TEST ONLY` name) through the Form or an open website gate. Within 5 to 10 minutes, Fatima receives a `[TEST]` email whose link opens the private staff detail after sign-in. Record the time only.

**Pause:** set `APEX_EMAIL_ALERTS_ENABLED` to anything else, which keeps the cursor. **Disable:** remove the Worker flag or secret (the feed returns 503). The Apps Script then logs HTTP 503 and changes nothing. Neither action affects bookings, the Form, WhatsApp or invoices.
