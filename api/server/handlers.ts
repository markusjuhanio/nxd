import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

import { NxdError } from '../../core/runtime/errors.ts';

// the error → status/body mapping, shared with the report route's own
// error handler (which must not log through request.log — that child
// logger carries the reporter IP)
export const sendError = (error: Error | NxdError, reply: FastifyReply) => {
  const statusCode = (error as FastifyError).statusCode || 500;

  if (error instanceof NxdError) {
    switch (error.kind) {
      case 'conflict':
        reply.code(409).send({ error: error.message });
        break;
      case 'failed':
        reply.code(500).send({ error: error.message });
        break;
      case 'invalid':
        reply.code(400).send({ error: error.message });
        break;
      case 'limit':
        reply.code(409).send({ error: error.message });
        break;
      case 'not-found':
        reply.code(404).send({ error: error.message });
        break;
      case 'usage':
        reply.code(400).send({ error: error.message });
        break;
      case 'unauthorized':
        reply.code(401).send({ error: error.message });
        break;
      case 'forbidden':
        reply.code(403).send({ error: error.message });
        break;
      default:
        reply.code(500).send({ error: 'unexpected nxd error' });
        break;
    }
    return;
  }

  reply.code(statusCode).send({
    error: statusCode < 500 ? error.message : 'unexpected error',
  });
};

export const errorHandler = (
  error: Error | NxdError,
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const statusCode = (error as FastifyError).statusCode || 500;
  const isNxdError = error instanceof NxdError;

  if (isNxdError || statusCode < 500) {
    request.log.error(error);
  } else {
    request.log.error({ code: statusCode, name: error.name });
  }

  sendError(error, reply);
};

export const notFoundHandler = (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  request.log.info(`${request.method}:${request.url} not found`);
  reply.code(404).send({
    error: 'not found',
  });
};
