# Customer transport locations

The booking preview offers four ways to choose a pickup or drop-off location.

- **Choose on map** opens the local MapLibre picker with the OpenFreeMap basemap. Pan or tap the exact location, then confirm the pin.
- **Use my location** asks the device for its position and opens the map at that point.
- **Paste Maps link** accepts an exact dropped-pin Google Maps link or latitude and longitude. It opens the map at the resolved point. A named place, map viewport or directions link cannot supply a pin.
- **Open Google Maps** opens the consumer map separately. Drop a pin at the intended pickup or drop-off point, share and copy its link, then return to Apex and paste it.

Pickup and drop-off can be selected independently. When both are selected, **Drop off at the same place** starts checked. Clear it to confirm a separate drop-off location. **No transport** clears both choices. Staff review vehicle access and approve any transport pricing.

**Adjust pin** opens the map at the confirmed point. **Choose another location** returns to the four options and preserves the current location until a replacement is confirmed. If tiles are unavailable at entrance-level zoom, a selected point can still be confirmed. If the map cannot initialize, an exact link, coordinates or device position can be reviewed in the pending card. The exact-pin link opens that point in Google Maps for checking before confirmation. Only points inside the Islamabad and Rawalpindi service envelope are accepted.

The Worker location endpoint requires a same-origin request. It parses exact coordinates or bounded HTTPS redirects from Google Maps short links. The public picker uses no Places SDK, autocomplete or paid map API. The staff location checker remains protected by Cloudflare Access. Staff routing uses the existing Geoapify integration and the verified kennel entrance and Bawli approach.

The original Google Form and authenticated intake remain the live booking path until cutover is authorized. Desktop and emulated mobile checks use synthetic data. Physical iPhone/Safari and affected-network acceptance are tracked in [release acceptance](release-acceptance.md). The [retirement inventory](location-search.md) records the previous search paths.
