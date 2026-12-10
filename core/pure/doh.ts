// shared DNS-over-HTTPS URL helpers.
// this file must not import node: modules.

// Apple clients ignore a port in ServerURL, so the public DoH URL uses the
// normal HTTPS port. the profile SNI remains the credential in x-nxd-sni.
export const DOH_PATH = '/dns-query';

export const buildDohUrl = (sniHost: string): string => {
  return `https://${sniHost}${DOH_PATH}`;
};

// the fixed 'example.com A' wire query, base64url'd — appended to ?dns= verbatim
export const DOH_PROBE_QUERY = 'AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE';

// the mobileconfig file name shared by every renderer and the Caddy route.
export const MOBILECONFIG_FILE_NAME = 'nxd_doh.mobileconfig';

// builds the absolute profile download URL on the service domain's profile route.
export const buildMobileconfigUrl = (
  domainName: string,
  downloadPath: string,
): string => {
  return `https://${domainName}/${downloadPath}/${MOBILECONFIG_FILE_NAME}`;
};
