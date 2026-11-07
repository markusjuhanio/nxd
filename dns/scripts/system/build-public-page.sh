#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Builds the public info page for the "nxd_public" user.
# Usage: build-public-page.sh [user]   (default user: nxd_public)
# The built page is served only after: public-page on
. /opt/nxd/dns/config.env
U=/opt/nxd/dns/data/users.lua
TPL=/opt/nxd/dns/scripts/system/public-page.template.html
USR=${1:-nxd_public}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
OUT=/srv/public-built
LIVE=/srv/public-root
grep -q "user=\"$USR\"" "$U" || { echo "user not found: $USR" >&2; exit 1; }
CARDS=$(mktemp)
TABS=$(mktemp)
for P in default ads security kids; do
  ROW=$(grep "user=\"$USR\", profile=\"$P\"" "$U") || continue
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  DL=$(get dl); DPATH=$(get path); SNI=$(get sni)
  [ "$P" = default ] && REC=" rec" || REC=""
  case "$P" in
    default)
      T_EN="Recommended"; T_FI="Suositeltu"; S_EN="Recommended"; S_FI="Suositeltu"
      D_EN="Blocks ads, trackers, pop-ups, malware, phishing, scams and fake sites."; D_FI="Estää mainokset, seurannan, ponnahdusikkunat, haittaohjelmat, kalastelun, huijaukset ja valesivut.";;
    ads)
      T_EN="Ads and trackers"; T_FI="Mainokset ja seuranta"; S_EN="Ads"; S_FI="Mainokset"
      D_EN="Blocks ads, trackers and pop-ups only."; D_FI="Estää vain mainokset, seurannan ja ponnahdusikkunat.";;
    security)
      T_EN="Security"; T_FI="Tietoturva"; S_EN="Security"; S_FI="Tietoturva"
      D_EN="Blocks malware, phishing, scams and fake sites only. Ads are not blocked."; D_FI="Estää vain haittaohjelmat, kalastelun, huijaukset ja valesivut. Mainoksia ei estetä.";;
    kids)
      T_EN="Kids"; T_FI="Lapset"; S_EN="Kids"; S_FI="Lapset"
      D_EN="Everything in Recommended, plus adult content, gambling, drugs and piracy. Forces SafeSearch and YouTube restricted mode, and blocks search engines without a safe mode and VPN/DNS services that could bypass the filter."; D_FI="Kaikki Suositellun estot sekä aikuissisältö, uhkapelit, huumeet ja piraattisivut. Pakottaa SafeSearchin ja YouTuben rajoitetun tilan sekä estää hakukoneet, joissa ei ole turvallista tilaa, ja VPN-/DNS-palvelut, joilla suodatuksen voisi ohittaa.";;
  esac
  cat >> "$CARDS" <<EOF
<section class="card$REC" id="p-$P"><h2><span class="en">$T_EN</span><span class="fi">$T_FI</span></h2><p class="desc"><span class="en">$D_EN</span><span class="fi">$D_FI</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="/$DL/nxd_doh.mobileconfig"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en"><span class="step">iPhone, iPad: open Settings › Profile Downloaded › Install</span><span class="step">Mac: open System Settings › search for Profiles › Install</span></span><span class="fi"><span class="step">iPhone, iPad: avaa Asetukset › Profiili ladattu › Asenna</span><span class="step">Mac: avaa Järjestelmäasetukset › hae Profiilit › Asenna</span></span></p></div>
<div class="row"><span class="label">Android 9+ (Private DNS)</span><code>$SNI</code><button data-copy="$SNI"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the name, then open Settings › search for Private DNS › Private DNS provider hostname › paste.</span><span class="fi">Kopioi nimi ja avaa Asetukset › hae Yksityinen DNS › Yksityisen DNS:n palveluntarjoajan isäntänimi › liitä.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others (DoH)</span><span class="fi">Selaimet ja muut (DoH)</span></span><code>https://$DOMAIN$DPATH</code><button data-copy="https://$DOMAIN$DPATH"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the address, then in the browser settings › search for secure DNS › custom provider › paste.</span><span class="fi">Kopioi osoite ja avaa selaimen asetukset › hae Suojattu DNS › oma palveluntarjoaja › liitä.</span></p></div>
</section>
EOF
  echo "<button type=\"button\" role=\"tab\" data-tab=\"$P\"><span class=\"en\">$S_EN</span><span class=\"fi\">$S_FI</span></button>" >> "$TABS"
done
[ -s "$CARDS" ] || { echo "no profiles found for $USR" >&2; rm -f "$CARDS" "$TABS"; exit 1; }
mkdir -p "$OUT"
# fonts and their licence texts come from the repo; Caddy serves them from $LIVE/fonts
FONTS=/opt/nxd/dns/public/fonts
ls "$FONTS"/*.woff2 >/dev/null 2>&1 || { echo "no fonts in $FONTS, run deploy first" >&2; rm -f "$CARDS" "$TABS"; exit 1; }
rm -rf "$OUT/fonts"; cp -r "$FONTS" "$OUT/"
mkdir -p "$LIVE"; chmod 755 "$LIVE"
rm -rf "$LIVE/fonts"; cp -r "$FONTS" "$LIVE/"
chmod 755 "$OUT/fonts" "$LIVE/fonts"; chmod 644 "$OUT"/fonts/* "$LIVE"/fonts/*
awk -v f="$CARDS" -v t="$TABS" '
  /@@TABS@@/{tabs=""; while((getline l < t)>0) tabs=tabs l; sub(/@@TABS@@/, tabs); print; next}
  /@@CARDS@@/{while((getline l < f)>0) print l; next}1' "$TPL" > "$OUT/index.html"
rm -f "$CARDS" "$TABS"
chmod 755 "$OUT"
chmod 644 "$OUT/index.html"
if [ -f "$LIVE/index.html" ]; then
  install -m 644 "$OUT/index.html" "$LIVE/index.html"
  echo "built and updated the live page: https://$DOMAIN/"
else
  echo "built. publish with: public-page on"
fi
