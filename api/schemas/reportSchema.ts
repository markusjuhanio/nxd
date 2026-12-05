import type { FastifySchema } from 'fastify';

export type ReportBody = {
  domain: string;
  website?: string;
};

// shape checks only — the real domain validation runs in
// canonicalScanHost on the api-ctl side, the single place that owns it.
// note: fastify's bundled ajv runs removeAdditional + coerceTypes
// (build-validation.js), so additionalProperties:false strips extras
// rather than 400ing them and scalars coerce to strings
export const reportSchema: FastifySchema = {
  body: {
    additionalProperties: false,
    properties: {
      domain: {
        maxLength: 2048,
        minLength: 1,
        pattern: '^[^\\u0000-\\u001f\\u007f]+$',
        type: 'string',
      },
      website: { maxLength: 2048, type: 'string' },
    },
    required: ['domain'],
    type: 'object',
  },
};
