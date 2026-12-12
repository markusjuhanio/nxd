// DoH client-path HTTP probe. dnsdist's DoH is
// HTTP/2-only (the nghttp2 backend answers HTTP/1.1 with 505): the probe
// negotiates h2 through ALPN on a TLS socket to loopback :443 — Caddy's
// wildcard DoH route forwards h2c to dnsdist :8053. the profile SNI stays
// the servername and authority because it is the credential; Caddy copies
// it into the x-nxd-sni header for dnsdist. timeoutMs <= 0 means no timer.
// shared by `check` (probeDohStatusCode in core/checks/probes.ts) and
// add-profile (core/profiles/lifecycle.ts).
import { type ClientHttp2Session, connect as http2Connect } from 'node:http2';
import { connect as tlsConnect } from 'node:tls';

export const probeDohHttpStatus = ({
  path,
  sni,
  timeoutMs,
}: {
  path: string;
  sni: string;
  timeoutMs: number;
}): Promise<number> => {
  const { promise, reject, resolve } = Promise.withResolvers<number>();

  // settle exactly once: the first outcome wins and the client always closes.
  let settled = false;
  let timer: NodeJS.Timeout | null = null;
  let client: ClientHttp2Session | null = null;

  const finish = (outcome: { error: unknown } | { status: number }): void => {
    if (settled) {
      return;
    }
    settled = true;
    if (timer !== null) {
      clearTimeout(timer);
    }
    client?.close();
    if ('error' in outcome) {
      reject(outcome.error);
      return;
    }
    resolve(outcome.status);
  };

  const onError = (error: unknown): void => {
    finish({ error });
  };

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      finish({ error: new Error('timeout') });
    }, timeoutMs);
  }

  client = http2Connect('https://127.0.0.1:443', {
    createConnection: () => {
      const socket = tlsConnect({
        ALPNProtocols: ['h2'],
        host: '127.0.0.1',
        port: 443,
        servername: sni,
      });
      socket.on('error', onError);
      return socket;
    },
  });
  client.on('error', onError);

  let responseStatus: number | null = null;
  const request = client.request({
    ':authority': sni,
    ':method': 'GET',
    ':path': path,
  });
  request.on('response', (headers) => {
    responseStatus = headers[':status'] ?? 0;
    request.resume(); // drain the stream so it ends.
  });
  request.on('end', () => {
    if (responseStatus !== null) {
      finish({ status: responseStatus });
    }
  });
  request.on('error', onError);
  request.end();

  return promise;
};
