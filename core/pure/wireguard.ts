// Shared WireGuard display parsing and health limits. Pure: no node: imports.

export const WIREGUARD_ACTIVE_SECONDS = 300;

export interface WireGuardShowRow {
  key: string;
  value: string;
}

// `wg show wg0 <what>` script output is one whitespace-separated key/value
// row per peer. Keep one-field rows with an empty value so callers that count
// lines keep their existing behavior.
export const parseWireGuardShowRows = (text: string): WireGuardShowRow[] => {
  const rows: WireGuardShowRow[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    const fields = trimmed.split(/\s+/);
    rows.push({ key: fields[0] ?? '', value: fields[1] ?? '' });
  }
  return rows;
};
