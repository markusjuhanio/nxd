// core/data/accounts.ts — accounts.lua field extraction.
// Rows look like `{ id="x", contact="y", max_users=5, max_profiles=20 },`
// (ab3a165:dns/scripts/users/add-account.sh:30). The bash scripts grep the
// raw text, so these helpers mirror that: substring line matching and
// grep -oP-style "all matches in order" extraction.

export interface AccountFields {
  contact: string; // all contact="..." values across matching lines, \n-joined
  maxProfiles: string; // all max_profiles=N values, \n-joined
  maxUsers: string; // all max_users=N values, \n-joined
}

// Every `{ id="..."` occurrence in file order — show-accounts.sh:10's
// `grep -oP '\{ id="\K[^"]+'` (duplicates preserved, like the bash loop).
export const accountIds = (text: string): string[] => {
  return [...text.matchAll(/\{ id="([^"]+)"/g)].map((m) => m[1]);
};

// The `row=$(grep "id=\"$ID\"" "$A")` + field greps of show-account.sh:9-14
// and show-accounts.sh:11-14: every line containing id="<id>", fields
// extracted as all matches joined by newline (empty string fields stay ''
// because grep -oP '[^"]+' requires at least one char — mirrored by +).
export const findAccount = (text: string, id: string): AccountFields | null => {
  const lines = text.split('\n').filter((l) => l.includes(`id="${id}"`));
  if (lines.length === 0) {
    return null;
  }
  const grab = (re: RegExp): string[] =>
    lines.flatMap((l) => [...l.matchAll(re)].map((m) => m[1]));
  return {
    contact: grab(/contact="([^"]+)"/g).join('\n'),
    maxProfiles: grab(/max_profiles=([0-9]+)/g).join('\n'),
    maxUsers: grab(/max_users=([0-9]+)/g).join('\n'),
  };
};
