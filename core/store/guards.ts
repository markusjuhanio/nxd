import { NxdError } from '../runtime/errors.ts';

export const requireText = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new NxdError('failed', 'store returned a non-text value');
  }
  return value;
};

export const requireNumber = (value: unknown): number => {
  if (typeof value !== 'number') {
    throw new NxdError('failed', 'store returned a non-number value');
  }
  return value;
};
