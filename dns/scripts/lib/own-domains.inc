# Own allow/deny domains, stored in Pi-hole's gravity.db, at three levels:
#   profile  <user> <profile>  group p_<user>_<profile> (kids/security allow asks first, in allow-domain)
#   user     <user> all        groups ud_<user> (deny, all the user's profiles)
#                              and ua_<user> (allow, only the user's default/ads profiles)
#   account  @<account>        groups ad_<account> / aa_<account>, same split
# A profile's client (ECS address) is linked to its filter group and to these groups.
# pihole-client.sh add recreates a client with only its filter group, so add-profile and
# sync-pihole-clients call own_link_profile afterwards.
# Rule rows are shared (domainlist is UNIQUE(domain, type)); rows created here carry the
# comment "own" and are deleted only when no group uses them. Rows made by hand (admin rules,
# e.g. the kids iCloud block) are never deleted here.
# Pi-hole types: 0 exact allow, 1 exact deny, 2 regex allow, 3 regex deny.
# Pi-hole: an allow wins over a deny in any group, at any level.
. /opt/nxd/dns/scripts/lib/resolve-user.inc
OWN_USERS=/opt/nxd/dns/data/users.lua
OWN_ACCOUNTS=/opt/nxd/dns/data/accounts.lua
OWN_MAX=200
own_db() { pihole-FTL sqlite3 -noheader -list -bail -cmd ".timeout 10000" /etc/pihole/gravity.db "$@"; }

# own_args <usage> <target> [domain]: target is "<user> <profile>", "<user> all" or "@<account>".
# Sets LEVEL (profile|user|account), USR, PROF, ACCT, LABEL; with a domain also OWN_DOMAIN and
# OWN_KIND; OWN_HAS_DOMAIN = 1 and OWN_ARG = the domain as given. Extra arguments are refused.
# shellcheck disable=SC2034  # these variables are read by the calling scripts
own_args() {
  local usage=$1
  shift
  [ $# -ge 1 ] || { echo "$usage" >&2; return 1; }
  USR=''; PROF=''; ACCT=''; OWN_HAS_DOMAIN=0; OWN_ARG=''
  if [[ "$1" == @* ]]; then
    ACCT=${1#@}
    valid_name "$ACCT" || return 1
    grep -q "id=\"$ACCT\"" "$OWN_ACCOUNTS" 2>/dev/null || { echo "unknown account: $ACCT" >&2; return 1; }
    LEVEL=account; LABEL="@$ACCT"
    shift
  else
    [ $# -ge 2 ] || { echo "$usage" >&2; return 1; }
    USR=$(resolve_user "$1") || return 1
    PROF=$2
    shift 2
    grep -q "user=\"$USR\"" "$OWN_USERS" || { echo "user not found: $USR" >&2; return 1; }
    if [ "$PROF" = all ]; then
      LEVEL=user; LABEL="$USR (all profiles)"
    else
      valid_name "$PROF" || return 1
      grep -q "user=\"$USR\", profile=\"$PROF\"" "$OWN_USERS" || { echo "profile not found: $USR/$PROF" >&2; return 1; }
      LEVEL=profile; LABEL="$USR/$PROF"
    fi
  fi
  [ $# -le 1 ] || { echo "$usage" >&2; return 1; }
  if [ $# -eq 1 ]; then own_parse "$1" || return 1; OWN_HAS_DOMAIN=1; OWN_ARG=$1; fi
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

# own_show_name: regex rows made here are shown as *.example.com
own_show_name() { sed -E 's/ \(\\\.\|\^\)(.*)\$$/ *.\1/; s/\\\././g'; }

own_type() {
  case "$1/$OWN_KIND" in
    allow/exact) echo 0 ;; deny/exact) echo 1 ;; allow/regex) echo 2 ;; deny/regex) echo 3 ;;
  esac
}

# own_group allow|deny: the group of the current level for that action
own_group() {
  case "$LEVEL/$1" in
    profile/*) echo "p_${USR}_${PROF}" ;;
    user/allow) echo "ua_$USR" ;; user/deny) echo "ud_$USR" ;;
    account/allow) echo "aa_$ACCT" ;; account/deny) echo "ad_$ACCT" ;;
  esac
}

# own_groups: all groups of the current level, as an SQL list
own_groups() {
  case "$LEVEL" in
    profile) echo "'p_${USR}_${PROF}'" ;;
    user) echo "'ua_$USR', 'ud_$USR'" ;;
    account) echo "'aa_$ACCT', 'ad_$ACCT'" ;;
  esac
}

# own_ips allow|deny: the ECS addresses the rule applies to, as an SQL list (allow: default/ads only)
own_ips() {
  local rows
  case "$LEVEL" in
    profile) rows=$(grep "user=\"$USR\", profile=\"$PROF\"" "$OWN_USERS") ;;
    user) rows=$(grep "user=\"$USR\"" "$OWN_USERS") ;;
    account) rows=$(grep "acct=\"$ACCT\"" "$OWN_USERS" || true) ;;
  esac
  [ "$1" = allow ] && [ "$LEVEL" != profile ] && rows=$(echo "$rows" | grep -E 'profile="(default|ads)"' || true)
  echo "$rows" | grep -oP 'ecs="\K[0-9.]+' | sed "s/.*/'&'/" | paste -sd, -
}

# own_add allow|deny
own_add() {
  local t g ips n
  t=$(own_type "$1"); g=$(own_group "$1"); ips=$(own_ips "$1")
  n=$(own_db "select count(*) from domainlist_by_group dg join \"group\" g on g.id = dg.group_id where g.name = '$g';")
  [ "$n" -lt "$OWN_MAX" ] || { echo "rule limit reached ($OWN_MAX) for $LABEL" >&2; return 1; }
  own_db <<SQL
BEGIN;
INSERT OR IGNORE INTO "group" (name, enabled, description) VALUES ('$g', 1, 'own domains: $LABEL');
INSERT OR IGNORE INTO client_by_group (client_id, group_id)
  SELECT c.id, g.id FROM client c, "group" g WHERE c.ip IN (${ips:-''}) AND g.name = '$g';
INSERT INTO domainlist (type, domain, enabled, comment)
  SELECT $t, '$OWN_DOMAIN', 1, 'own'
  WHERE NOT EXISTS (SELECT 1 FROM domainlist WHERE type = $t AND domain = '$OWN_DOMAIN');
DELETE FROM domainlist_by_group WHERE group_id = 0
  AND domainlist_id IN (SELECT id FROM domainlist WHERE type = $t AND domain = '$OWN_DOMAIN' AND comment = 'own');
INSERT OR IGNORE INTO domainlist_by_group (domainlist_id, group_id)
  SELECT d.id, g.id FROM domainlist d, "group" g WHERE d.type = $t AND d.domain = '$OWN_DOMAIN' AND g.name = '$g';
COMMIT;
SQL
}

# own_del: removes the level's allow and deny for the domain; returns 1 if there was none
own_del() {
  local n gs
  gs=$(own_groups)
  n=$(own_db "select count(*) from domainlist_by_group dg join \"group\" g on g.id = dg.group_id join domainlist d on d.id = dg.domainlist_id where g.name in ($gs) and d.domain = '$OWN_DOMAIN';")
  [ "$n" -gt 0 ] || return 1
  own_db <<SQL
BEGIN;
DELETE FROM domainlist_by_group
  WHERE group_id IN (SELECT id FROM "group" WHERE name IN ($gs))
  AND domainlist_id IN (SELECT id FROM domainlist WHERE domain = '$OWN_DOMAIN');
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
COMMIT;
SQL
}

# own_list: "allow|deny <name>" lines of the level
own_list() {
  own_db "select case when d.type in (0, 2) then 'allow' else 'deny' end, d.domain from domainlist d join domainlist_by_group dg on dg.domainlist_id = d.id join \"group\" g on g.id = dg.group_id where g.name in ($(own_groups)) group by d.id order by d.type % 2, d.domain;" \
    | sed 's/|/ /' | own_show_name
}

# own_drop: removes the level's groups, their links and unused own rows (del-profile, del-user, del-account)
own_drop() {
  local gs
  gs=$(own_groups)
  own_db <<SQL
BEGIN;
DELETE FROM domainlist_by_group WHERE group_id IN (SELECT id FROM "group" WHERE name IN ($gs));
DELETE FROM client_by_group WHERE group_id IN (SELECT id FROM "group" WHERE name IN ($gs));
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
DELETE FROM "group" WHERE name IN ($gs);
COMMIT;
SQL
}

# own_has_groups: 0 if the level has any group (so a reload is needed after own_drop)
own_has_groups() {
  [ "$(own_db "select count(*) from \"group\" where name in ($(own_groups));")" -gt 0 ]
}

# own_link_profile <user> <profile>: links the profile's client to its existing own groups
# (profile, user and account level); prints the number of links added
own_link_profile() {
  local row ip acct gs
  row=$(grep "user=\"$1\", profile=\"$2\"" "$OWN_USERS" || true)
  ip=$(echo "$row" | grep -oP 'ecs="\K[0-9.]+' || true)
  acct=$(echo "$row" | grep -oP 'acct="\K[^"]+' || true)
  [ -n "$ip" ] || { echo 0; return 0; }
  gs="'p_$1_$2', 'ud_$1', 'ad_$acct'"
  case "$2" in default|ads) gs="$gs, 'ua_$1', 'aa_$acct'" ;; esac
  own_db "INSERT OR IGNORE INTO client_by_group (client_id, group_id) SELECT c.id, g.id FROM client c, \"group\" g WHERE c.ip = '$ip' AND g.name IN ($gs); SELECT changes();"
}
