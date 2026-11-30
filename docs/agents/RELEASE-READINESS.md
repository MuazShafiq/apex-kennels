# Technical release-readiness handoff

## Current assignment — Staff takeover and independent release readiness

**cdx-74 owns production.** Stage 2 is deployed with native booking closed. The existing Access application protects the [canonical Pages staff console](https://apexkennels.pages.dev/staff) and the original Worker links. The founder's verified identity has an additive operational owner role. Business Settings and the owner alert console were authenticated live. Fatima's owner binding remains in place. Finance and messaging gates stay closed. See [current verification and remaining checks](THREAD.md).

Carry forward native booking canary `0DFF3DF5` and prior Worker Access acceptance. Anonymous and invalid assertion requests were denied on both hosts. Signed synthetic tests verify Worker allowlist enforcement through Pages. A live authenticated Pages denial remains pending because there is no controlled outside identity. Do not change the live policy for that test.

The public booking and Form retirement branches remain draft releases. Verify [Fatima's one-session checklist](../fatima-handoff.md#one-final-session), the remaining device and network checks, and the agreed release authorization before any cutover. Preserve the existing Form and independent booking email feed. Treat standalone invoice readiness and WhatsApp onboarding as separate gates. The Meta test callback passed its provider verification challenge on an isolated preview. Signed sample delivery and template approval still require provider readback.

Previous assignments and evidence are in [historical briefs](RELEASE-READINESS-HISTORY.md) and the [shared log](THREAD.md).
