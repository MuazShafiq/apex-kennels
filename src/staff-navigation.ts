const destinations = [
  ['run', '/staff', 'Run sheet'],
  ['alerts', '/staff/owner-alerts', 'Owner alerts'],
  ['studio', '/staff/studio', 'Stay Log Studio'],
  ['settings', '/staff/settings', 'Business settings'],
] as const;
type Destination = typeof destinations[number][0];
const mobileNavIcons: Record<Destination,string> = {
  run: '<path d="M9 6h11M9 12h11M9 18h11"></path><circle cx="4.5" cy="6" r="1.2"></circle><circle cx="4.5" cy="12" r="1.2"></circle><circle cx="4.5" cy="18" r="1.2"></circle>',
  alerts: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"></path><path d="M10 20.5a2.2 2.2 0 0 0 4 0"></path>',
  studio: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="m4 17 5-5 4 4 2.5-2.5L20 17"></path><circle cx="15.5" cy="9" r="1.6"></circle>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"></path><circle cx="15" cy="7" r="2"></circle><circle cx="9" cy="17" r="2"></circle>',
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]!);

export const staffNavAssets = '<link rel="stylesheet" href="/site/staff-nav.css"><script defer src="/site/staff-nav.js"></script>';

export function renderStaffNav(active: Destination, showToolLinks: boolean, email?: string, demo = false): string {
  const home = demo ? '/demo/staff' : '/staff';
  const available = destinations.filter(([name]) => demo ? name === 'run' : showToolLinks || name === 'run' || name === 'alerts');
  const sectionName = available.find(([name]) => name === active)?.[2] ?? 'Menu';
  const links = (mobile = false) => available.map(([name, path, text]) => '<a href="' + (name === 'run' ? home : path) + '"'
      + (name === active ? ' aria-current="page"' : '') + '>'
      + (mobile ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + mobileNavIcons[name] + '</svg>' : '') + text + '</a>').join('');
  const account = email?.split('@')[0];
  const identity = email && account ? '<span class="ak-st-who" title="' + escapeHtml(email) + '">'
    + '<span class="ak-st-avatar" aria-hidden="true">' + escapeHtml(account[0].toUpperCase()) + '</span>'
    + '<span class="ak-st-sr">Signed in: ' + escapeHtml(email) + '</span>'
    + '<span aria-hidden="true">' + escapeHtml(account) + '</span></span>' : '';
  return '<header class="ak-st-header"><a class="ak-st-logo" href="' + home + '" aria-label="Apex Kennels run sheet">'
    + '<span class="ak-st-badge" aria-hidden="true"></span><span class="ak-st-wordmark">APEX<span>KENNELS</span></span></a>'
    + '<span class="ak-st-separator" aria-hidden="true"></span>'
    + '<nav class="ak-st-tabs" aria-label="Staff sections">' + links() + '</nav>' + identity
    + '<details class="ak-st-menu"><summary aria-controls="ak-st-mobile" aria-expanded="false"><span class="ak-st-menu-label">' + sectionName + '</span><svg class="ak-st-menu-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 4.5 3 3 3-3"></path></svg></summary>'
    + '<nav id="ak-st-mobile" aria-label="Staff sections">' + links(true) + identity + '</nav></details></header>';
}
