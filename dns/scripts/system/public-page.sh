#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: public-page.sh on|off
#   on  : publish the built public page at the domain root
#   off : remove it; the domain root then aborts again
. /opt/nxd/dns/config.env
BUILT=/srv/public-built/index.html
DIR=/srv/public-root
case "$1" in
  on)
    [ -f "$BUILT" ] || { echo "build the page first: build-public-page" >&2; exit 1; }
    mkdir -p "$DIR"
    install -m 644 "$BUILT" "$DIR/index.html"
    chmod 755 "$DIR"
    echo "public page on: https://$DOMAIN/";;
  off)
    rm -f "$DIR/index.html"
    echo "public page off: https://$DOMAIN/ now aborts";;
  *)
    echo "usage: public-page.sh on|off" >&2; exit 1;;
esac
