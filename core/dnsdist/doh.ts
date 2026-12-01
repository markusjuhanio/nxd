// core/dnsdist/doh.ts — the DoH client-path HTTP probe: dnsdist's DoH is
// HTTP/2-only — the nghttp2 backend answers HTTP/1.1 with 505 — so the
// probe negotiates h2 via ALPN on a TLS socket to loopback :443 (Caddy's
// wildcard DoH route → h2c to dnsdist :8053) while the profile's SNI
// stays the servername/authority (the credential — Caddy copies it into
// the x-nxd-sni header for dnsdist). timeoutMs <= 0 means no timer.
// Shared by `check` (dohProbe in core/checks/probes.ts) and add-profile
// (core/profiles/lifecycle.ts).
import { connect as http2Connect } from 'node:http2';
import { connect as tlsConnect } from 'node:tls';

export const dohHttpStatus = (opts: {
  path: string;
  sni: string;
  timeoutMs: number;
}): Promise<number> => {
  return new Promise((resolve, reject) => {
    const client = http2Connect('https://127.0.0.1:443', {
      createConnection: () => {
        const sock = tlsConnect({
          ALPNProtocols: ['h2'],
          host: '127.0.0.1',
          port: 443,
          servername: opts.sni,
        });
        sock.on('error', (err) => {
          done(() => {
            reject(err);
          });
        });
        return sock;
      },
    });

    // settle exactly once: first outcome wins, the client always closes
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const done = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      client.close();
      fn();
    };

    if (opts.timeoutMs > 0) {
      timer = setTimeout(() => {
        done(() => {
          reject(new Error('timeout'));
        });
      }, opts.timeoutMs);
    }

    client.on('error', (err) => {
      done(() => {
        reject(err);
      });
    });

    const req = client.request({
      ':authority': opts.sni,
      ':method': 'GET',
      ':path': opts.path,
    });
    req.on('response', (headers) => {
      const status = headers[':status'] ?? 0;
      req.resume(); // drain so the stream ends
      req.on('end', () => {
        done(() => {
          resolve(status);
        });
      });
      req.on('error', (err) => {
        done(() => {
          reject(err);
        });
      });
    });
    req.on('error', (err) => {
      done(() => {
        reject(err);
      });
    });
    req.end();
  });
};
