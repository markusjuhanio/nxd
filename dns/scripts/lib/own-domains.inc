# Own allow/deny domains per profile, stored in Pi-hole's gravity.db.
# Each profile gets a group p_<user>_<profile>; the profile's client (ECS address) is in it
# besides its filter group. Rule rows are shared between profiles (UNIQUE(domain, type));
# rows created here carry the comment "own" and are deleted only when no group uses them.
# Rows made by hand (admin rules, e.g. the kids iCloud block) are never deleted here.
# Pi-hole types: 0 exact allow, 1 exact deny, 2 regex allow, 3 regex deny.
. /opt/nxd/dns/scripts/lib/resolve-user.inc
OWN_USERS=/opt/nxd/dns/data/users.lua
OWN_MAX=200
own_db() { pihole-FTL sqlite3 -noheader -list -bail -cmd ".timeout 10000" /etc/pihole/gravity.db "$@"; }

# own_args <usage> <user> <profile> [domain]: sets USR, PROF, IP, GROUP and, with a domain, OWN_DOMAIN and OWN_KIND
own_args() {
  local usage=$1 row
  USR=${2:?$usage}; PROF=${3:?$usage}
  USR=$(resolve_user "$USR") || return 1
  valid_name "$PROF" || return 1
  row=$(grep "user=\"$USR\", profile=\"$PROF\"" "$OWN_USERS" || true)
  [ -n "$row" ] || { echo "profile not found: $USR/$PROF" >&2; return 1; }
  IP=$(echo "$row" | grep -oP 'ecs="\K[0-9.]+')
  [ -n "$IP" ] || { echo "no ECS address for $USR/$PROF" >&2; return 1; }
  GROUP="p_${USR}_${PROF}"
  if [ $# -ge 4 ]; then own_parse "$4" || return 1; fi
}

# own_parse <domain>: example.com = exact name, *.example.com = the name and its subdomains (regex)
own_parse() {
  local d=${1,,}
  d=${d%.}
  OWN_KIND=exact
  if [[ "$d" == '*.'* ]]; then OWN_KIND=regex; d=${d#\*.}; fi
  [[ "$d" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$ ]] || { echo "invalid domain: $1" >&2; return 1; }
  if [ "$OWN_KIND" = regex ]; then OWN_DOMAIN="(\\.|^)${d//./\\.}\$"; else OWN_DOMAIN=$d; fi
}

# own_show_name <domain column>: regex rows made here are shown as *.example.com
own_show_name() { sed -E 's/ \(\\\.\|\^\)(.*)\$$/ *.\1/; s/\\\././g'; }

own_type() {
  case "$1/$OWN_KIND" in
    allow/exact) echo 0 ;; deny/exact) echo 1 ;; allow/regex) echo 2 ;; deny/regex) echo 3 ;;
  esac
}

# own_add allow|deny
own_add() {
  local t n
  t=$(own_type "$1")
  [ "$(own_db "select count(*) from client where ip = '$IP';")" = 1 ] \
    || { echo "no Pi-hole client for $USR/$PROF, run sync-pihole-clients" >&2; return 1; }
  n=$(own_db "select count(*) from domainlist_by_group dg join \"group\" g on g.id = dg.group_id where g.name = '$GROUP';")
  [ "$n" -lt "$OWN_MAX" ] || { echo "rule limit reached ($OWN_MAX) for $USR/$PROF" >&2; return 1; }
  own_db <<SQL
BEGIN;
INSERT OR IGNORE INTO "group" (name, enabled, description) VALUES ('$GROUP', 1, 'own domains: $USR/$PROF');
INSERT OR IGNORE INTO client_by_group (client_id, group_id)
  SELECT c.id, g.id FROM client c, "group" g WHERE c.ip = '$IP' AND g.name = '$GROUP';
INSERT INTO domainlist (type, domain, enabled, comment)
  SELECT $t, '$OWN_DOMAIN', 1, 'own'
  WHERE NOT EXISTS (SELECT 1 FROM domainlist WHERE type = $t AND domain = '$OWN_DOMAIN');
DELETE FROM domainlist_by_group WHERE group_id = 0
  AND domainlist_id IN (SELECT id FROM domainlist WHERE type = $t AND domain = '$OWN_DOMAIN' AND comment = 'own');
INSERT OR IGNORE INTO domainlist_by_group (domainlist_id, group_id)
  SELECT d.id, g.id FROM domainlist d, "group" g WHERE d.type = $t AND d.domain = '$OWN_DOMAIN' AND g.name = '$GROUP';
COMMIT;
SQL
}

# own_del: removes the profile's allow and deny for the domain; returns 1 if there was none
own_del() {
  local n
  n=$(own_db "select count(*) from domainlist_by_group dg join \"group\" g on g.id = dg.group_id join domainlist d on d.id = dg.domainlist_id where g.name = '$GROUP' and d.domain = '$OWN_DOMAIN';")
  [ "$n" -gt 0 ] || return 1
  own_db <<SQL
BEGIN;
DELETE FROM domainlist_by_group
  WHERE group_id = (SELECT id FROM "group" WHERE name = '$GROUP')
  AND domainlist_id IN (SELECT id FROM domainlist WHERE domain = '$OWN_DOMAIN');
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
COMMIT;
SQL
}

# own_list: "allow|deny <name>" lines
own_list() {
  own_db "select case when d.type in (0, 2) then 'allow' else 'deny' end, d.domain from domainlist d join domainlist_by_group dg on dg.domainlist_id = d.id join \"group\" g on g.id = dg.group_id where g.name = '$GROUP' order by d.type % 2, d.domain;" \
    | sed 's/|/ /' | own_show_name
}

# own_drop: removes the profile's group, its links and unused own rows (del-profile)
own_drop() {
  own_db <<SQL
BEGIN;
DELETE FROM domainlist_by_group WHERE group_id = (SELECT id FROM "group" WHERE name = '$GROUP');
DELETE FROM client_by_group WHERE group_id = (SELECT id FROM "group" WHERE name = '$GROUP');
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
DELETE FROM "group" WHERE name = '$GROUP';
COMMIT;
SQL
}
