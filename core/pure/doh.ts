// core/pure/doh.ts — the DoH endpoint shape, defined once (roadmap 4f):
// dnsdist terminates DoH TLS itself on DOH_HTTPS_PORT with the profile's
// DoT SNI as the credential, so the URL is https://<sni>:<port><path>.
// Pure: no node: imports.
export const DOH_HTTPS_PORT = 8443;
export const DOH_PATH = '/dns-query';

export const dohUrl = (sni: string): string => {
  return `https://${sni}:${DOH_HTTPS_PORT}${DOH_PATH}`;
};
