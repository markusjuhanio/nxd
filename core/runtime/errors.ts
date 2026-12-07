// The typed error every core function throws on failure: commands and the
// API map `kind` to an exit code / JSON error; the message is the exact
// lowercase text printed to the user.
// errorText is the shared helper that returns an Error message, or converts
// any other thrown value to a string.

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
