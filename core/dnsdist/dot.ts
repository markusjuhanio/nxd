// core/dnsdist/dot.ts — an in-process DoT A query against dnsdist's
// loopback :853 listener. In-process so the profile's DoT name never
// reaches a child's argv. Wire shape mirrors DOT_QUERY in
// core/checks/probes.ts: id 0x1234, RD, one A question, an EDNS OPT
// trailer (the DNS4EU fallback drops EDNS-less TCP queries).
import { connect as tlsConnect } from 'node:tls';

import { encodeDnsWireName } from '../cdb/names.ts';

export type DotQuery = (opts: {
  name: string;
  servername: string;
  timeoutMs: number;
}) => Promise<string[]>;

// <2-byte length><12-byte header><qname><qtype><qclass><OPT rr>
// exported for tests — the socket side cannot run in-process (853 is
// privileged), so tests exercise the wire layout and parser directly.
export const dotFrame = (name: string): Buffer => {
  const qname = encodeDnsWireName(name);
  const msg = Buffer.alloc(12 + qname.length + 4 + 11);
  msg.writeUInt16BE(0x1234, 0); // id — same probe marker as DOT_QUERY
  msg.writeUInt16BE(0x0100, 2); // flags: RD
  msg.writeUInt16BE(1, 4); // qd
  msg.writeUInt16BE(0, 6); // an
  msg.writeUInt16BE(0, 8); // ns
  msg.writeUInt16BE(1, 10); // ar — the EDNS OPT pseudo-RR counts
  qname.copy(msg, 12);
  let off = 12 + qname.length;
  msg.writeUInt16BE(1, off); // qtype A
  msg.writeUInt16BE(1, off + 2); // qclass IN
  off += 4;

  // OPT rr: root name, type 41, udp size 1232, ttl 0, rdlen 0
  msg.writeUInt8(0, off);
  msg.writeUInt16BE(41, off + 1);
  msg.writeUInt16BE(1232, off + 3);
  msg.writeUInt32BE(0, off + 5);
  msg.writeUInt16BE(0, off + 9);

  // the two-byte length prefix TCP DNS framing needs
  const framed = Buffer.alloc(2 + msg.length);
  framed.writeUInt16BE(msg.length, 0);
  msg.copy(framed, 2);
  return framed;
};

// Walk one wire name; returns the offset just past it or -1 on any
// truncation/compression oddity. Pointers count as 2 bytes.
const skipWireName = (msg: Buffer, off: number): number => {
  for (;;) {
    if (off >= msg.length) {
      return -1;
    }
    const len = msg[off++];
    if (len === 0) {
      return off;
    }
    if ((len & 0xc0) === 0xc0) {
      return off + 1 <= msg.length ? off + 1 : -1;
    }
    if (len & 0xc0) {
      return -1; // 0x40/0x80 label flags never appear in a name
    }
    off += len;
    if (off > msg.length) {
      return -1;
    }
  }
};

// The A records in a DNS reply: header → questions → answers, each
// answer's name skipped (usually one compression pointer), the RR
// header read, type 1 with rdlen 4 → a dotted IPv4. Anything that does
// not parse cleanly returns [] — a malformed answer is no answer.
// Exported for tests (same reason as dotFrame).
export const parseARecords = (msg: Buffer): string[] => {
  if (msg.length < 12) {
    return [];
  }
  const qd = msg.readUInt16BE(4);
  const an = msg.readUInt16BE(6);
  let off = 12;

  for (let i = 0; i < qd; i++) {
    off = skipWireName(msg, off);
    if (off < 0 || off + 4 > msg.length) {
      return [];
    }
    off += 4;
  }

  const ips: string[] = [];
  for (let i = 0; i < an; i++) {
    off = skipWireName(msg, off);
    if (off < 0 || off + 10 > msg.length) {
      return [];
    }
    const type = msg.readUInt16BE(off);
    const rdlen = msg.readUInt16BE(off + 8);
    off += 10;
    if (off + rdlen > msg.length) {
      return [];
    }
    if (type === 1 && rdlen === 4) {
      ips.push(`${msg[off]}.${msg[off + 1]}.${msg[off + 2]}.${msg[off + 3]}`);
    }
    off += rdlen;
  }
  return ips;
};

// One A query for `name` over TLS to 127.0.0.1:853 with `servername`
// as SNI; resolves the answer's A records ([] on any failure — connect
// error, timeout, short or malformed reply). The cert is not verified —
// the check is the DNS answer, not the chain.
export const dotQuery: DotQuery = ({ name, servername, timeoutMs }) => {
  return new Promise((resolve) => {
    // built up front: if encodeDnsWireName rejects the name, the promise rejects
    // here (callers resolve '') instead of the throw landing inside a
    // listener
    const frame = dotFrame(name);
    let done = false;
    let buf = Buffer.alloc(0);

    const sock = tlsConnect({
      host: '127.0.0.1',
      port: 853,
      rejectUnauthorized: false,
      servername,
    });
    const finish = (ips: string[]) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(ips);
    };

    const timer = setTimeout(() => {
      finish([]);
    }, timeoutMs);

    sock.once('secureConnect', () => {
      sock.write(frame);
    });

    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
        finish(parseARecords(buf.subarray(2, 2 + buf.readUInt16BE(0))));
      }
    });

    sock.once('error', () => {
      finish([]);
    });

    sock.once('close', () => {
      finish([]);
    });
  });
};
