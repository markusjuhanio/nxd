// The typed error every core function throws on failure: commands and the
// API map `kind` to an exit code / JSON error; the message is the exact
// lowercase text printed to the user.
// errText is the shared `err instanceof Error ? err.message : String(err)`
// helper.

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

export const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
