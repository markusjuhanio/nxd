// core/dnsdist/doh.ts — the DoH client-path HTTP probe. dnsdist's DoH is
// HTTP/2-only (the nghttp2 backend answers HTTP/1.1 with 505): the probe
// negotiates h2 through ALPN on a TLS socket to loopback :443 — Caddy's
// wildcard DoH route forwards h2c to dnsdist :8053. the profile SNI stays
// the servername and authority because it is the credential; Caddy copies
// it into the x-nxd-sni header for dnsdist. timeoutMs <= 0 means no timer.
// shared by `check` (probeDohStatusCode in core/checks/probes.ts) and
// add-profile (core/profiles/lifecycle.ts).
import { connect as http2Connect } from 'node:http2';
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
  return new Promise((resolve, reject) => {
    const client = http2Connect('https://127.0.0.1:443', {
      createConnection: () => {
        const socket = tlsConnect({
          ALPNProtocols: ['h2'],
          host: '127.0.0.1',
          port: 443,
          servername: sni,
        });
        socket.on('error', (err) => {
          finish(() => {
            reject(err);
          });
        });
        return socket;
      },
    });

    // settle exactly once: the first outcome wins and the client always closes.
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      client.close();
      action();
    };

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        finish(() => {
          reject(new Error('timeout'));
        });
      }, timeoutMs);
    }

    client.on('error', (err) => {
      finish(() => {
        reject(err);
      });
    });

    const request = client.request({
      ':authority': sni,
      ':method': 'GET',
      ':path': path,
    });
    request.on('response', (headers) => {
      const status = headers[':status'] ?? 0;
      request.resume(); // drain the stream so it ends.
      request.on('end', () => {
        finish(() => {
          resolve(status);
        });
      });
      request.on('error', (err) => {
        finish(() => {
          reject(err);
        });
      });
    });
    request.on('error', (err) => {
      finish(() => {
        reject(err);
      });
    });
    request.end();
  });
};
