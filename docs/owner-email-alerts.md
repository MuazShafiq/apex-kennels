# Internal booking email alerts

The standalone Apps Script polls an authenticated Worker feed every five minutes. It emails new website and Google Form booking requests to Fatima, with the founder copied as backup. The message contains stay dates, dog count, transport and camera flags, a reference and a link to the Access-protected staff detail. Customer names, contact data, health details and exact pins stay out of the email. The email lane has separate configuration from WhatsApp and invoicing.

## Production checkpoint

On November 29, the serving Worker returned 401 without credentials and 200 with the configured feed secret. Its cursor-only bootstrap returned no historical items. The Pages hostname returned 404 for the feed. The standalone script was updated and read back. Its settings show Fatima as primary and the founder as backup, with one enabled scheduled poll trigger and the existing cursor. A synthetic Google Form submission saved one booking with one intake event and zero invoices. At 00:59:31 UTC the poller sent a matching [TEST] alert, addressed to Fatima with the founder copied. The founder's copy reached Gmail. The existing authorized founder session opened the protected booking detail. Fatima's inbox receipt and her own Access session still require confirmation.

## Configuration and acceptance before booking cutover

1. Confirm the standalone Apps Script project and preserve its current properties and cursor. Set `APEX_ALERT_RECIPIENT` to Fatima's verified staff mailbox and `APEX_ALERT_BACKUP` to the founder's mailbox. Keep the existing `APEX_FEED_URL` and `APEX_FEED_SECRET`. Store addresses and the secret privately.
2. Run `apexOwnerEmailSendTest` and confirm inbox receipt and the To and Cc fields with both recipients. Google may require the trigger owner to approve MailApp and UrlFetch authorization.
3. Verify `APEX_EMAIL_ALERTS_ENABLED=true` and exactly one `apexOwnerEmailPoll` trigger under the intended account. If absent, use `apexInstallOwnerEmailTrigger`. Verify the initial cursor via `apexOwnerEmailStatus` before the canary. An existing cursor remains in place. A new installation starts at the newest booking without replaying historical bookings.
4. Use a clearly marked synthetic booking through an authorized Form or bounded booking canary. Match the private staff booking to the `[TEST]` message in Fatima's mailbox and the founder's copy. Record sanitized delivery timestamps, source and whether the protected link opened for staff. MailApp execution success alone is insufficient. Verify receipt before opening permanent public bookings.

The poller saves the cursor after each MailApp call succeeds. Feed or send failures preserve the cursor for retry. A crash between sending and saving can repeat one email. When both mailboxes are configured, each alert needs two recipients' worth of daily Google quota.

To pause polling, set `APEX_EMAIL_ALERTS_ENABLED` to a value other than `true`. The cursor is retained. The Worker feed is separately gated by `APEX_OWNER_EMAIL_FEED_ENABLED` and `OWNER_EMAIL_FEED_SECRET`.
