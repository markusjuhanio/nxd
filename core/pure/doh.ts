// DNS-over-HTTPS URL helpers shared by the server and browser-safe code.
// This file must not import node: modules.

// Apple clients ignore a port in ServerURL, so the public DoH URL uses the
// normal HTTPS port. Caddy terminates TLS and forwards the request to
// dnsdist; the profile SNI remains the credential in the x-nxd-sni header.
export const DOH_PATH = '/dns-query';

export const buildDohUrl = (sniHost: string): string => {
  return `https://${sniHost}${DOH_PATH}`;
};

// One mobileconfig file name shared by every renderer and the Caddy route.
export const MOBILECONFIG_FILE_NAME = 'nxd_doh.mobileconfig';

// Build the absolute profile download URL. The page lives on the root
// domain, but the service domain's profile route serves the file.
export const buildMobileconfigUrl = (
  domainName: string,
  downloadPath: string,
): string => {
  return `https://${domainName}/${downloadPath}/${MOBILECONFIG_FILE_NAME}`;
};
