// Tests for core/dnsdist/dot.ts — the wire query layout and the
// A-record reply parser. The socket side cannot run in-process (853
// is privileged), so the exported buildDotQueryFrame/parseARecords carry the
// coverage; the reply fixtures follow the real DNS answer format
// (header + question + RRs, 0xC0 compression pointers — the shape
// DOT_PROBE_QUERY/queryDotWireWithNode already exchange in
// core/checks/probes.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodeDnsWireName } from '../../../core/cdb/names.ts';
import {
  buildDotQueryFrame,
  parseARecords,
} from '../../../core/dnsdist/dot.ts';

// a reply: 12-byte header (id 0x1234, qr+rd+ra, qd=1, an=answers.length)
// + the example.com question + the answer RRs
const reply = (answers: Buffer[]): Buffer => {
  const q = Buffer.concat([
    encodeDnsWireName('example.com'),
    Buffer.from([0, 1, 0, 1]),
  ]);
  const hdr = Buffer.alloc(12);
  hdr.writeUInt16BE(0x1234, 0); // id
  hdr.writeUInt16BE(0x8180, 2); // qr | rd | ra
  hdr.writeUInt16BE(1, 4); // qd
  hdr.writeUInt16BE(answers.length, 6); // an
  return Buffer.concat([hdr, q, ...answers]);
};

// an A answer whose name is the usual compression pointer to the
// question's qname at offset 0x0c
const aRec = (ip: [number, number, number, number]): Buffer => {
  const rr = Buffer.alloc(12);
  rr.writeUInt16BE(0xc00c, 0); // name → pointer
  rr.writeUInt16BE(1, 2); // type A
  rr.writeUInt16BE(1, 4); // class IN
  rr.writeUInt32BE(60, 6); // ttl
  rr.writeUInt16BE(4, 10); // rdlen
  return Buffer.concat([rr, Buffer.from(ip)]);
};

// same RR header for a non-A type (CNAME → wire-format target)
const cnameRec = (target: string): Buffer => {
  const t = encodeDnsWireName(target);
  const rr = Buffer.alloc(12);
  rr.writeUInt16BE(0xc00c, 0); // name → pointer
  rr.writeUInt16BE(5, 2); // type CNAME
  rr.writeUInt16BE(1, 4); // class IN
  rr.writeUInt32BE(60, 6); // ttl
  rr.writeUInt16BE(t.length, 10); // rdlen
  return Buffer.concat([rr, t]);
};

void test('buildDotQueryFrame is len-prefixed header + question + OPT trailer', () => {
  const name = 'example.com';
  const qname = encodeDnsWireName(name);
  // the message: 12-byte header + qname + qtype/qclass + 11-byte OPT rr
  const msg = Buffer.alloc(12 + qname.length + 4 + 11);
  msg.writeUInt16BE(0x1234, 0); // id — the probe marker
  msg.writeUInt16BE(0x0100, 2); // flags: RD
  msg.writeUInt16BE(1, 4); // qd
  msg.writeUInt16BE(0, 6); // an
  msg.writeUInt16BE(0, 8); // ns
  msg.writeUInt16BE(1, 10); // ar — the OPT rr counts
  qname.copy(msg, 12);
  msg.writeUInt16BE(1, 12 + qname.length); // qtype A
  msg.writeUInt16BE(1, 12 + qname.length + 2); // qclass IN
  const optOff = 12 + qname.length + 4;
  msg.writeUInt8(0, optOff); // root name
  msg.writeUInt16BE(41, optOff + 1); // type OPT
  msg.writeUInt16BE(1232, optOff + 3); // udp size
  msg.writeUInt32BE(0, optOff + 5); // ttl
  msg.writeUInt16BE(0, optOff + 9); // rdlen
  assert.deepEqual(
    buildDotQueryFrame(name),
    Buffer.concat([Buffer.from([0, msg.length]), msg]),
  );
});

void test('parseARecords reads compression-pointer answer names', () => {
  assert.deepEqual(parseARecords(reply([aRec([192, 0, 2, 1])])), ['192.0.2.1']);
});

void test('parseARecords returns every A answer in order', () => {
  const msg = reply([aRec([192, 0, 2, 1]), aRec([198, 51, 100, 7])]);
  assert.deepEqual(parseARecords(msg), ['192.0.2.1', '198.51.100.7']);
});

void test('parseARecords skips a CNAME, keeps the A tail', () => {
  const msg = reply([cnameRec('cdn.example.net'), aRec([203, 0, 113, 9])]);
  assert.deepEqual(parseARecords(msg), ['203.0.113.9']);
  // a CNAME-only answer is no answer — not the alias text
  assert.deepEqual(parseARecords(reply([cnameRec('cdn.example.net')])), []);
});

void test('parseARecords on an answerless reply reads []', () => {
  assert.deepEqual(parseARecords(reply([])), []);
  assert.deepEqual(parseARecords(Buffer.alloc(0)), []);
  assert.deepEqual(parseARecords(Buffer.alloc(12)), []); // qd=0 an=0
});

void test('parseARecords on truncated/malformed replies reads []', () => {
  const good = reply([aRec([192, 0, 2, 1])]);
  // every strict prefix is malformed
  for (const n of [0, 5, 12, 20, good.length - 3]) {
    assert.deepEqual(parseARecords(good.subarray(0, n)), []);
  }
  // a declared rdlen past the message end
  const bad = reply([aRec([192, 0, 2, 1])]);
  bad.writeUInt16BE(40, bad.length - 6); // rdlen lies past the buffer
  assert.deepEqual(parseARecords(bad), []);
  // an answer count the message cannot hold
  const many = reply([aRec([192, 0, 2, 1])]);
  many.writeUInt16BE(9, 6); // an=9, only one present
  assert.deepEqual(parseARecords(many), []);
});
