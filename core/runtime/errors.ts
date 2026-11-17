// core/runtime/errors.ts — the typed error every core function throws on
// failure (docs/plans/decisions/2026-11-17-core-commands.md): commands and
// the API map `kind` to an exit code / JSON error; the message is the exact
// lowercase text printed today.
// errText is the shared `err instanceof Error ? err.message : String(err)`
// helper (workarounds report #13, 4th bullet).

export type NxdErrorKind =
  | 'conflict' // exists already
  | 'failed' // a step failed or was only partly done (message says what was done)
  | 'invalid' // a value does not pass validation
  | 'limit' // quota or rule limit reached
  | 'not-found'
  | 'usage'; // wrong argument shape — thrown only by commands/

export class NxdError extends Error {
  constructor(kind: NxdErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
  readonly kind: NxdErrorKind;
}

export const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
