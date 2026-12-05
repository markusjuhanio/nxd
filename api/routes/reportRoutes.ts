import type { FastifyInstance } from 'fastify';

import { type ReportBody, reportSchema } from '../schemas/reportSchema.ts';
import { ctl } from '../server/ctl.ts';
import { sendError } from '../server/handlers.ts';
import { createRateLimiter } from '../server/ratelimit.ts';

// in-memory only — a restart resets both windows (ratelimit.ts)
const perIp = createRateLimiter({ max: 10, windowMs: 60 * 60 * 1000 });
const all = createRateLimiter({ max: 200, windowMs: 24 * 60 * 60 * 1000 });

const submitReport = (fastify: FastifyInstance) => {
  fastify.post<{ Body: ReportBody }>(
    '/report',
    {
      errorHandler: (error, _request, reply) => {
        // the instance logger has no request bindings — request.log
        // would carry the reporter IP into the log stream
        fastify.log.error(error);
        sendError(error, reply);
      },
      schema: reportSchema,
    },
    async (request, reply) => {
      const { domain, website } = request.body;

      // honeypot: invisible to visitors, bots fill it — answer like a
      // real submit but do nothing
      if (website) {
        return reply.code(200).send({ host: domain, status: 'received' });
      }

      const nowMs = Date.now();
      if (!perIp.allow(request.ip, nowMs) || !all.allow('all', nowMs)) {
        return reply.code(429).send({ error: 'rate limited' });
      }

      const result = await ctl('submitScan', [domain]);
      return reply.code(200).send(result);
    },
  );
};

export const reportRoutes = [submitReport];
