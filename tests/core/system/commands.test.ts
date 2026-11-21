// Tests for core/system/commands.ts — the golden literal pins LIST
// (conventions.md → Repo checklist: the commands list text and this
// literal change together).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIST } from '../../../core/system/commands.ts';

void test('commands LIST equals the bash heredoc', () => {
  // golden text = the commands.sh <<'LIST' heredoc at ed8b461 (the file was
  // deleted at S12; commands.ts LIST is the single source now)
  const expected = `USERS
 show-users
   accounts, users, profiles, limits
 show-user <user>
   account, limits, profiles, groups
 who-ecs <ip>[/32]
   owner of an ECS address: account, user, profile, groups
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
   new user: default profile, 50 qps (or: add-user <id> [qps])
 del-user <id>
   delete all profiles of user
 rate-limit [user|@account|ip] [qps]
   limit per user, @account or IP (0 = none)
 set-stats <user> on|off
   daily usage counts (off deletes them)

PROFILES
 show-profile <user> <profile>
   links, names, group
 add-profile <user> [profile] [account]
   profile defaults to "default" (default, ads, security, kids)
 del-profile <user> <profile>
   delete a profile
 sync-pihole-clients
   set Pi-hole client rows

OWN DOMAINS (*.name = with subdomains)
 target: <user> <profile> | <user> all | @<account>
 allow-domain <target> <domain>
   allow (user/account: default and ads only; kids/security profile asks first)
 deny-domain <target> <domain>
   block (all profiles)
 del-domain <target> <domain>
   remove own allow and block
 show-domains <target>
   list own rules of that level
 show-domains <user>
   all levels that affect the user

SECRETS (rotate)
 rotate-doh-path <user> <profile>
 rotate-dot-name <user> <profile>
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
   the user's users.cdb record dnsdist enforces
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

SYSTEM
 sudo backup-infra
   encrypted backup file
 backup-disk
   run the disk backup now
 file-check [accept]
   changed files; accept = new baseline
 update-caddy
   rebuild Caddy
 sync-dnsdist-cert
   copy cert, restart dnsdist
 build-public-page
   rebuild the public page
 public-page on|off
   show or hide the public page
 deploy [status|dry-run|<commit>]
   sync the repo to the server (status: differences, dry-run: preview, commit: roll back)
 commands
   this list
 data-import [apply|republish]
   import the data files into sqlite; republish regenerates them
 own-domains-import [apply]
   import own-domain rules from pihole into sqlite; apply writes
 lists-import [apply]
   import blocklist urls and categories from pihole into sqlite; apply writes
 lists-update
   download the blocklists to /var/lib/nxd/lists, then rebuild blocklist.cdb
 bundle-build
   rebuild the dnsdist cdb bundle (blocklist.cdb, users.cdb)
 bundle-compare [names-per-list]
   pihole vs cdb answers on sampled names; exit 1 on any difference
`;
  assert.equal(LIST, expected);
});
