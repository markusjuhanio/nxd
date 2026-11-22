// core/pure/doh.ts — the DoH endpoint shape: the public URL is
// https://<sni>/dns-query on :443. Caddy terminates TLS there — Apple
// clients ignore any port in ServerURL — and proxies h2 to dnsdist's
// own listener; the profile SNI stays the credential on both paths.
// Pure: no node: imports.
export const DOH_PATH = '/dns-query';

export const dohUrl = (sni: string): string => {
  return `https://${sni}${DOH_PATH}`;
};
