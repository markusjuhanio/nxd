#!/bin/bash
# ip-tag.sh <ip>: short name for an IP address (home, operator or host)
. /opt/nxd/dns/config.env
HOMEIP=$(dig +short "$DOMAIN" @127.0.0.1 -p 5335 +time=1 +tries=1 2>/dev/null | head -n1)
ip="$1"
if [ -n "$HOMEIP" ] && [ "$ip" = "$HOMEIP" ]; then echo home; exit 0; fi
h=$(timeout 2 dig -x "$ip" +short +time=1 +tries=1 2>/dev/null | grep -v '^;' | head -n1 | sed 's/\.$//' | tr 'A-Z' 'a-z')
case "$h" in
  "") echo "-";;
  *.inet.fi) echo Telia;;
  *dnainternet.fi|*.dna.fi) echo DNA;;
  *elisa*) echo Elisa;;
  *googleusercontent.com|*.google.com) echo Google;;
  *amazonaws.com) echo AWS;;
  *hetzner*) echo Hetzner;;
  *censys*) echo Censys;;
  *shodan*) echo Shodan;;
  *) echo "$h" | awk -F. '{ if (NF>=2) print $(NF-1)"."$NF; else print $0 }' | cut -c1-10;;
esac
