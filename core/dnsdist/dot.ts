// core/dnsdist/dot.ts — an in-process DoT A query against dnsdist's
// loopback :853 listener. It runs in-process so the profile's DoT name
// never reaches a child's argv. The wire shape mirrors DOT_PROBE_QUERY in
// core/checks/probes.ts: id 0x1234, RD, one A question, and an EDNS OPT
// trailer because the DNS4EU fallback drops EDNS-less TCP queries.
import { connect as tlsConnect } from 'node:tls';

import { encodeDnsWireName } from '../cdb/names.ts';

export type DotQuery = (options: {
  name: string;
  servername: string;
  timeoutMs: number;
}) => Promise<string[]>;

// Builds the DNS message: 12-byte header, encoded name, one A question,
// and one OPT pseudo-record. The two-byte length prefix is the TCP DNS
// frame length. Exported for tests because the socket side cannot run
// in-process on the privileged port 853; tests exercise the wire layout
// and parser directly.
export const buildDotQueryFrame = (name: string): Buffer => {
  const encodedName = encodeDnsWireName(name);
  const message = Buffer.alloc(12 + encodedName.length + 4 + 11);
  message.writeUInt16BE(0x1234, 0); // Query id, the same probe marker as DOT_PROBE_QUERY.
  message.writeUInt16BE(0x0100, 2); // Flags: recursion desired.
  message.writeUInt16BE(1, 4); // Question count.
  message.writeUInt16BE(0, 6); // Answer count.
  message.writeUInt16BE(0, 8); // Authority count.
  message.writeUInt16BE(1, 10); // Additional count: the EDNS OPT record.
  encodedName.copy(message, 12);
  let offset = 12 + encodedName.length;
  message.writeUInt16BE(1, offset); // Question type A.
  message.writeUInt16BE(1, offset + 2); // Question class IN.
  offset += 4;

  // OPT record: root name, type 41, UDP size 1232, TTL 0, data length 0.
  message.writeUInt8(0, offset);
  message.writeUInt16BE(41, offset + 1);
  message.writeUInt16BE(1232, offset + 3);
  message.writeUInt32BE(0, offset + 5);
  message.writeUInt16BE(0, offset + 9);

  // The two-byte length prefix that TCP DNS framing needs.
  const framedQuery = Buffer.alloc(2 + message.length);
  framedQuery.writeUInt16BE(message.length, 0);
  message.copy(framedQuery, 2);
  return framedQuery;
};

// Walk one DNS wire name and return the offset just after it, or -1 on a
// truncated or malformed name. Compression pointers count as two bytes.
const skipDnsWireName = (message: Buffer, offset: number): number => {
  for (;;) {
    if (offset >= message.length) {
      return -1;
    }
    const labelLength = message[offset++];
    if (labelLength === 0) {
      return offset;
    }
    if ((labelLength & 0xc0) === 0xc0) {
      return offset + 1 <= message.length ? offset + 1 : -1;
    }
    if (labelLength & 0xc0) {
      return -1; // The 0x40 and 0x80 label flags never appear in a name.
    }
    offset += labelLength;
    if (offset > message.length) {
      return -1;
    }
  }
};

// Return the A records in a DNS reply: read the header, skip the questions,
// then read each answer's name and record header. A type-1 record with four
// data bytes becomes a dotted IPv4 address. Anything that does not parse
// cleanly returns [] because a malformed answer is no answer. Exported for
// tests for the same reason as buildDotQueryFrame.
export const parseARecords = (message: Buffer): string[] => {
  if (message.length < 12) {
    return [];
  }
  const questionCount = message.readUInt16BE(4);
  const answerCount = message.readUInt16BE(6);
  let offset = 12;

  for (let questionIndex = 0; questionIndex < questionCount; questionIndex++) {
    offset = skipDnsWireName(message, offset);
    if (offset < 0 || offset + 4 > message.length) {
      return [];
    }
    offset += 4;
  }

  const addresses: string[] = [];
  for (let answerIndex = 0; answerIndex < answerCount; answerIndex++) {
    offset = skipDnsWireName(message, offset);
    if (offset < 0 || offset + 10 > message.length) {
      return [];
    }
    const recordType = message.readUInt16BE(offset);
    const recordDataLength = message.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + recordDataLength > message.length) {
      return [];
    }
    if (recordType === 1 && recordDataLength === 4) {
      addresses.push(
        `${message[offset]}.${message[offset + 1]}.${message[offset + 2]}.${message[offset + 3]}`,
      );
    }
    offset += recordDataLength;
  }
  return addresses;
};

// Send one A query for `name` over TLS to 127.0.0.1:853 with `servername`
// as SNI. Resolve the answer's A records, or [] on any failure: connect
// error, timeout, short reply or malformed reply. The certificate is not
// verified because the check is the DNS answer, not the chain.
export const dotQuery: DotQuery = ({ name, servername, timeoutMs }) => {
  return new Promise((resolve) => {
    // Build the frame first: if encodeDnsWireName rejects the name, the
    // promise rejects here and callers resolve '' instead of throwing inside
    // a listener.
    const queryFrame = buildDotQueryFrame(name);
    let finished = false;
    let receivedBytes = Buffer.alloc(0);

    const socket = tlsConnect({
      host: '127.0.0.1',
      port: 853,
      rejectUnauthorized: false,
      servername,
    });
    const finish = (addresses: string[]) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(addresses);
    };

    const timer = setTimeout(() => {
      finish([]);
    }, timeoutMs);

    socket.once('secureConnect', () => {
      socket.write(queryFrame);
    });

    socket.on('data', (chunk: Buffer) => {
      receivedBytes = Buffer.concat([receivedBytes, chunk]);
      if (
        receivedBytes.length >= 2 &&
        receivedBytes.length >= 2 + receivedBytes.readUInt16BE(0)
      ) {
        finish(
          parseARecords(
            receivedBytes.subarray(2, 2 + receivedBytes.readUInt16BE(0)),
          ),
        );
      }
    });

    socket.once('error', () => {
      finish([]);
    });

    socket.once('close', () => {
      finish([]);
    });
  });
};
