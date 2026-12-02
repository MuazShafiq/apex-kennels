# Address and landmark search on /book (Google Places UI Kit)

Owner decision, 2 Dec 2026: Google Places UI Kit is the location search. Address and landmark
autocomplete is the primary way to find a gate; GPS, a shared Google Maps link and typed or pasted
coordinates remain alternatives. The rest of the transport workflow is unchanged.

## Behaviour

- Each gate panel ("Pickup gate", "Drop-off gate") starts with **Search your address or a nearby
  landmark**, rendered by Google's `gmp-basic-place-autocomplete` (Basic Place Autocomplete),
  restricted with `includedRegionCodes: ['pk']` and `locationRestriction` set to the transport
  service envelope (33.43–33.84 N, 72.81–73.30 E).
- Choosing a suggestion shows Google's `gmp-place-details-compact` card (with its own Google Maps
  attribution) and opens **our** MapLibre map near the place. The map says "This map is near the
  place you chose. Move the map or tap the exact gate." Confirm stays disabled until the customer
  selects the exact vehicle entrance; the place is never used as the gate.
- A place outside the envelope shows "That place is outside Islamabad and Rawalpindi…" and does not
  open the map. "Search again" and "Change" reset the search.
- Choose on map, Use my current location and the paste field sit under "Or set it another way".
- If Google's script fails, times out or rejects the key, the search hides, Choose on map becomes the
  primary method again and the status line reads "Address search isn't available right now…".
- Canonical states: the canvas boards "/book · Transport · canonical states" (S1–S5 and M8).

## Google requirements we follow

- Google renders the field, the suggestion list and the place card. We set only width, position and
  `color-scheme: light`. Their Google Maps attribution is never hidden, moved out of the same
  container, recoloured or restyled.
- Places UI Kit content may be shown with a non-Google map. The place name and address appear only
  inside Google's card, not in our map dialog. The [service-specific terms](https://cloud.google.com/maps-platform/terms/maps-service-terms)
  explicitly allow the UI Kit alongside a non-Google map.
- Nothing from Google is stored or submitted. The booking carries only the customer's own confirmed
  pin, as before. Place coordinates are used once, client-side, to position the map.

## Production activation requires owner authorisation

1. In Google Cloud, enable **Maps JavaScript API** and **Places UI Kit** on a project with billing.
   Usage bills under "Places UI Kit – Autocomplete per Session" and the Place Details Compact SKU.
2. Create a **browser key** restricted to HTTP referrers for the booking origins only and to those
   two APIs. Never use a server key.
3. Set Worker variables: `APEX_PLACES_SEARCH_ENABLED=true` and secret `GOOGLE_MAPS_BROWSER_KEY`.
   `/api/book/config` then adds `places.key` (the booking gate is unaffected) and `/book`'s CSP adds
   Google's documented Maps allowlist, including `'unsafe-eval'`, only while search is on.
4. Verify on a real device: search, suggestion, place card attribution, map near the place, pin and
   confirm, outside-area guard, and fallback with the key removed.

Turning it off is removing either variable; the page falls back to the previous methods.

## Evidence

- `src/places-search-config.test.ts`: off without both variables, key-only exposure, gate stays
  closed, CSP widened only while on.
- `scripts/check-booking-e2e.mjs`: stubbed Google elements; PK and envelope restriction, out-of-area
  guard, map opens near the place, gate still tapped and confirmed, fallback when Google fails.
- The [Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key) is for
  no-cost prototyping. The local loopback test used a Demo Key with real Islamabad suggestions,
  Google Maps attribution on the suggestions and compact card, and real MapLibre/OpenFreeMap.
  Keyboard selection opened the map near the place. The synthetic submission carried the explicitly
  confirmed entrance and scoped agreement. It did not write to Neon or call a messaging provider.
- Production search stays closed. The Demo Key does not belong in a production Worker.
