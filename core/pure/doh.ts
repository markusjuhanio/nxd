// Shared DNS-over-HTTPS URL helpers.
// This file must not import node: modules.

// Apple clients ignore a port in ServerURL, so the public DoH URL uses the
// normal HTTPS port. The profile SNI remains the credential in x-nxd-sni.
export const DOH_PATH = '/dns-query';

export const buildDohUrl = (sniHost: string): string => {
  return `https://${sniHost}${DOH_PATH}`;
};

// The mobileconfig file name shared by every renderer and the Caddy route.
export const MOBILECONFIG_FILE_NAME = 'nxd_doh.mobileconfig';

// Builds the absolute profile download URL on the service domain's profile route.
export const buildMobileconfigUrl = (
  domainName: string,
  downloadPath: string,
): string => {
  return `https://${domainName}/${downloadPath}/${MOBILECONFIG_FILE_NAME}`;
};
