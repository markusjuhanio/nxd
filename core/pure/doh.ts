// core/pure/doh.ts — the DoH endpoint shape: the public URL is
// https://<sni>/dns-query on :443. Caddy terminates TLS there — Apple
// clients ignore any port in ServerURL — and proxies pooled h2c to
// dnsdist's loopback :8053 listener; the profile SNI stays the
// credential, passed to dnsdist in the x-nxd-sni request header.
// Pure: no node: imports.
export const DOH_PATH = '/dns-query';

export const dohUrl = (sni: string): string => {
  return `https://${sni}${DOH_PATH}`;
};

// the mobileconfig download name — one literal shared by every
// renderer and the Caddyfile route comment.
export const MOBILECONFIG_FILE = 'nxd_doh.mobileconfig';

// the absolute profile download URL — the page lives on the root
// domain but the file is served by the service domain's @prof route.
export const mobileconfigUrl = (domain: string, dlPath: string): string => {
  return `https://${domain}/${dlPath}/${MOBILECONFIG_FILE}`;
};
