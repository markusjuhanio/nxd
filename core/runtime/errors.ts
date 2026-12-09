export type NxdErrorKind =
  | 'conflict'
  | 'failed'
  | 'forbidden'
  | 'invalid'
  | 'limit'
  | 'not-found'
  | 'unauthorized'
  | 'usage';
export class NxdError extends Error {
  constructor(kind: NxdErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
  readonly kind: NxdErrorKind;
}

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
