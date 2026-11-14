#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
DIR=${FC_DIR:-/var/lib/admin-audit}
PATHS=${FC_PATHS:-/etc/ssh /etc/caddy /opt/nxd/dns /opt/nxd/core /opt/nxd/package.json /usr/local/sbin /usr/local/bin /etc/systemd/system /etc/sudoers /etc/sudoers.d /etc/ufw /etc/dnsdist /etc/unbound /etc/wireguard /var/spool/cron/crontabs /etc/logrotate.d/pihole /etc/logrotate.d/admin-audit /etc/ovh-dynhost.env}
BASE=$DIR/files.base
NOW=$DIR/files.now
mkdir -p "$DIR"

snapshot() {
  { find $PATHS -xdev -type f -print0 2>/dev/null | xargs -0 -r sha256sum \
      | awk '{h=$1; $1=""; sub(/^ /,""); print $0 "\t" h}'
    find $PATHS -xdev -type l -printf '%p\tlink:%l\n' 2>/dev/null
  } | sort
}

if [ "${1:-}" = accept ]; then
  snapshot > "$BASE"
  rm -f "$DIR/files.reported"
  echo "baseline saved: $(wc -l < "$BASE") entries"
  exit 0
fi

[ -f "$BASE" ] || { echo "no baseline yet. run: file-check accept"; exit 1; }
snapshot > "$NOW"
CH=$(awk -F'\t' 'FNR==NR{b[$1]=$2; next}
  {n[$1]=$2; if (!($1 in b)) print "added " $1; else if (b[$1]!=$2) print "changed " $1}
  END{for (k in b) if (!(k in n)) print "removed " k}' "$BASE" "$NOW" | sort)

if [ -z "$CH" ]; then
  rm -f "$DIR/files.reported"
  echo "Files · OK"
  exit 0
fi

N=$(echo "$CH" | wc -l)
echo "Files · $N changed"
echo "$CH" | sed 's/^/  /'
SUM=$(echo "$CH" | sha256sum)
if [ "$(cat "$DIR/files.reported" 2>/dev/null)" != "$SUM" ]; then
  echo "$CH" | sed "s/^/$(date -Is) /" >> "$DIR/files.log"
  echo "$SUM" > "$DIR/files.reported"
fi
