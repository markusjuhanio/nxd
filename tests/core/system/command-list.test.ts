// Tests for core/system/command-list.ts — the golden literal pins LIST
// (conventions.md → Repo checklist: the commands list text and this
// literal change together).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIST } from '../../../core/system/command-list.ts';

void test('commands LIST equals the bash heredoc', () => {
  // golden text = the commands <<'LIST' heredoc at ed8b461 (the file was
  // deleted at S12; commands.ts LIST is the single source now)
  const expected = `USERS
 show-users
   accounts, users, profiles, limits
 show-user <user>
   account, limits, profiles
 add-account <email> [id]
   new account, id generated, 150 qps
 del-account <account>
   delete account without users
 show-accounts
   accounts: use, limits, contact
 show-account <account>
   one account: users, profiles, limits
 set-quota <account> <users> <profiles>
   change user and profile limits
 add-user <account> <name> [qps]
   new user: default+none profiles, 50 qps (or: add-user <id> [qps])
 del-user <id>
   delete all profiles of user
 rate-limit [user|@account|ip] [qps]
   limit per user, @account or IP (0 = none)
 set-stats <user> on|off
   daily usage counts (off deletes them)
 set-threats <user> on|off
   threat-hit logging (off deletes them)

PROFILES
 show-profile <user> <profile>
   links, names
 add-profile <user> [profile] [account]
   profile defaults to "default" (default, ads, threat, kids)
 del-profile <user> <profile>
   delete a profile

OWN DOMAINS (*.name = with subdomains)
 target: <user> <profile> | <user> all | @<account>
 allow-domain <target> <domain>
   allow (user/account: default and ads only; kids/threat profile asks first)
 deny-domain <target> <domain>
   block (all profiles)
 del-domain <target> <domain>
   remove own allow and block
 show-domains <target>
   list own rules of that level
 show-domains <user>
   all levels that affect the user

SECRETS (rotate)
 rotate-sni <user> <profile>
 rotate-download-path <user> <profile>

IOS FILES
 update-profile <user> <profile>
 update-all-profiles

CHECKS
 check
   status overview
 details
   usage (today) and security details
 usage [days]
   queries per account and profile (default today)
 why <user> <profile> <domain>
   why a domain is blocked or allowed
 inspect <user> [profile]
   the user's users.cdb record dnsdist enforces, whitelist split out
 debug-user <user> [minutes|off]
   log the user's queries to RAM (default 15, max 60 min)
 debug-log <user>
   show the debug log live
 live [seconds]
   real-time traffic and security events
 check-ports
   dropped connections
 reset-logs
   reset check counters
 scan-domain <domain-or-url>
   queue one link host for a private scam scan; writes review evidence only
 scan-queue
   show private scan queue, cache and cost use
 scan-reports [id|latest]
   list scan reports or show one
 scan-worker
   process one queued scan; cron runs this every minute

SYSTEM
 sudo backup
   encrypted backup to the USB disk
 file-check [accept]
   changed files; accept = new baseline
 update-caddy
   rebuild Caddy
 sync-dnsdist-cert
   copy cert, restart dnsdist (verifies the pair first)
 build-public-page
   rebuild the public page (user other than nxd_public asks first)
 public-page on|off
   show or hide the public page
 deploy [status|dry-run|<commit>]
   sync the repo to the server (status: differences, dry-run: preview, commit: roll back)
 lists-update
   sync the list catalog, download the blocklists to /var/lib/nxd/lists, rebuild blocklist.cdb
 bundle-build
   rebuild the dnsdist cdb bundle (blocklist.cdb, users.cdb, config.cdb)
`;
  assert.equal(LIST, expected);
});
