import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

import { NxdError, type NxdErrorKind } from '../../core/runtime/errors.ts';

const NXD_ERROR_STATUS: Record<NxdErrorKind, number> = {
  conflict: 409,
  failed: 500,
  forbidden: 403,
  invalid: 400,
  limit: 409,
  'not-found': 404,
  unauthorized: 401,
  usage: 400,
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

  if (!isNxdError) {
    reply.code(statusCode).send({
      error: statusCode < 500 ? error.message : 'unexpected error',
    });
    return;
  }

  if (!Object.hasOwn(NXD_ERROR_STATUS, error.kind)) {
    reply.code(500).send({ error: 'unexpected nxd error' });
    return;
  }

  reply.code(NXD_ERROR_STATUS[error.kind]).send({ error: error.message });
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
