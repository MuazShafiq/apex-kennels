/** The public Pages host uses the existing Apex Staff Access application. */
export function assertPagesStaffAccess(response, path) {
  const location=response.headers.get('location');
  if (![302,303].includes(response.status) || !location ||
      !location.startsWith('https://old-breeze-2e2d.cloudflareaccess.com/cdn-cgi/access/login/apexkennels.pages.dev?')) {
    throw new Error('Pages staff Access redirect missing for '+path+' (HTTP '+response.status+')');
  }
}
