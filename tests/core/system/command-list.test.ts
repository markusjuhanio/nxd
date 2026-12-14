// Tests for core/system/command-list.ts — the golden literal pins COMMAND_LIST_TEXT
// (conventions.md → Repo checklist: the commands list text and this
// literal change together).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COMMAND_LIST_TEXT } from '../../../core/system/command-list.ts';

void test('commands COMMAND_LIST_TEXT golden text', () => {
  const expected = `ACCOUNTS
  add-account <email> [id] [partner] · new account, id generated, 150 qps
  del-account <account> · delete account without users
  set-partner <account> <partner|direct> · link the account to a partner or back to direct
  set-quota <account> <users> <profiles> · change user and profile limits
  show-account <account> · one account: users, profiles, limits, partner
  show-accounts · accounts: use, limits, contact, partner

PARTNERS
  add-partner <id> <name> <email> · new partner (IT company)
  del-partner <partner> · delete partner without accounts
  show-partners [partner] · partners and their accounts

USERS
  add-user <account> <name> [qps] · new user: default profile, 50 qps
  del-user <account> <user> · delete the user, its profiles and limits
  rate-limit [ip|@account|account user] [qps] · limit per IP, account or user (0 = none)
  set-stats <account> <user> on|off · daily usage counts (off deletes them)
  set-threats <account> <user> on|off · threat-hit logging (off deletes them)
  show-user <account> <user> · account, limits, profiles
  show-users · accounts, users, profiles, limits

PROFILES
  add-profile <account> <user> [profile] · profile defaults to "default" (default, ads, threat, kids)
  del-profile <account> <user> <profile> · delete a profile
  rotate-download-path <account> <user> <profile> · new download path; the old link dies
  rotate-sni <account> <user> <profile> · new SNI; install the iOS profile again
  show-profile <account> <user> <profile> · links, names
  update-all-profiles · rebuild all iOS profile files
  update-profile <account> <user> <profile> · rebuild the iOS profile file

DOMAIN RULES (*.name = with subdomains)
  target: <account> <user> <profile|all> | @<account>
  allow-domain <target> <domain> · allow (user/account: default and ads only; kids/threat profile asks first)
  del-domain <target> <domain> · remove own allow and block
  deny-domain <target> <domain> · block (all profiles)
  show-domains <target> · list own rules of that level
  show-domains <account> <user> · all levels that affect the user

CHECKS
  check · status overview
  check-ports · dropped connections
  details · usage (today) and security details
  inspect <account> <user> [profile] · the user's users.cdb record dnsdist enforces, whitelist split out
  reset-logs · reset check counters
  usage [days] [account] · queries per account and profile (default today, all accounts)
  why <account> <user> <profile> <domain> · block/allow reason and source list URLs

DEBUG
  debug-log <account> <user> · show the debug log live
  debug-user <account> <user> [minutes|off] · log the user's queries to RAM (default 15, max 60 min)
  live [seconds] · real-time traffic and security events

SYSTEM
  backup · encrypted backup to the USB disk
  build-public-page [account user] · rebuild the public page (nxd public needs no args)
  bundle-build · rebuild the dnsdist cdb bundle (blocklist.cdb, users.cdb, config.cdb)
  deploy [status|dry-run|<commit>] · sync the repo to the server (status: differences, dry-run: preview, commit: roll back)
  file-check [accept] · changed files; accept = new baseline
  lists-update · sync the list catalog, download the blocklists to /var/lib/nxd/lists, rebuild blocklist.cdb
  public-page on|off · show or hide the public page
  sync-dnsdist-cert · copy cert, restart dnsdist (verifies the pair first)
  update-caddy · rebuild Caddy
  wg-psk inventory|rotate|verify|rollback · inspect or rotate WireGuard shared keys

AUTH-CTL
  add-login <account id> <email> [role] · create a new login
  list-logins · lists all logins
`;
  assert.equal(COMMAND_LIST_TEXT, expected);
});
