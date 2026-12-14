export const SESSIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  email TEXT NOT NULL REFERENCES logins(email) ON DELETE CASCADE CHECK (email = lower(email)),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL
);
`;

export interface SessionRow {
  account_id: string;
  created_at: string;
  email: string;
  expires_at: string;
  token_hash: string;
}
