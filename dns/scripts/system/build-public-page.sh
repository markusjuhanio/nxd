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
for P in default ads security kids; do
  ROW=$(grep "user=\"$USR\", profile=\"$P\"" "$U") || continue
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  DL=$(get dl); DPATH=$(get path); SNI=$(get sni)
  [ "$P" = default ] && REC=" rec" || REC=""
  case "$P" in
    default)
      T_EN="Recommended"; T_FI="Suositeltu"
      D_EN="Blocks ads, trackers, pop-ups, malware, phishing, scams and fake sites."; D_FI="Estää mainokset, seurannan, ponnahdusikkunat, haittaohjelmat, kalastelun, huijaukset ja valesivut.";;
    ads)
      T_EN="Ads and trackers"; T_FI="Mainokset ja seuranta"
      D_EN="Blocks ads, trackers and pop-ups only."; D_FI="Estää vain mainokset, seurannan ja ponnahdusikkunat.";;
    security)
      T_EN="Security"; T_FI="Tietoturva"
      D_EN="Blocks malware, phishing, scams and fake sites only. Ads are not blocked."; D_FI="Estää vain haittaohjelmat, kalastelun, huijaukset ja valesivut. Mainoksia ei estetä.";;
    kids)
      T_EN="Kids"; T_FI="Lapset"
      D_EN="Everything in Recommended, plus adult content, gambling, drugs and piracy. Forces SafeSearch and YouTube restricted mode, and blocks search engines without a safe mode and VPN/DNS services that could bypass the filter."; D_FI="Kaikki Suositellun estot sekä aikuissisältö, uhkapelit, huumeet ja piraattisivut. Pakottaa SafeSearchin ja YouTuben rajoitetun tilan sekä estää hakukoneet, joissa ei ole turvallista tilaa, ja VPN-/DNS-palvelut, joilla suodatuksen voisi ohittaa.";;
  esac
  cat >> "$CARDS" <<EOF
<section class="card$REC"><h2><span class="en">$T_EN</span><span class="fi">$T_FI</span></h2><p class="desc"><span class="en">$D_EN</span><span class="fi">$D_FI</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="/$DL/nxd_doh.mobileconfig"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en">iPhone/iPad: download -> Settings -> Profile Downloaded -> Install. Mac: download -> System Settings -> search for Profiles -> install.</span><span class="fi">iPhone/iPad: lataa -> Asetukset -> Profiili ladattu -> Asenna. Mac: lataa -> Järjestelmäasetukset -> hae Profiilit -> asenna.</span></p></div>
<div class="row"><span class="label">Android 9+ (Private DNS)</span><code>$SNI</code><button data-copy="$SNI"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Settings -> search for Private DNS -> paste the name.</span><span class="fi">Asetukset -> hae Yksityinen DNS -> liitä nimi.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others (DoH)</span><span class="fi">Selaimet ja muut (DoH)</span></span><code>https://$DOMAIN$DPATH</code><button data-copy="https://$DOMAIN$DPATH"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Paste into the secure DNS (custom provider) setting of your browser.</span><span class="fi">Liitä selaimen suojatun DNS:n (oma palveluntarjoaja) asetukseen.</span></p></div>
</section>
EOF
done
[ -s "$CARDS" ] || { echo "no profiles found for $USR" >&2; rm -f "$CARDS"; exit 1; }
mkdir -p "$OUT"
cp -r /srv/public-root/fonts "$OUT/"
awk -v f="$CARDS" '/@@CARDS@@/{while((getline l < f)>0) print l; next}1' "$TPL" > "$OUT/index.html"
rm -f "$CARDS"
chmod 755 "$OUT"
chmod 644 "$OUT/index.html"
if [ -f "$LIVE/index.html" ]; then
  install -m 644 "$OUT/index.html" "$LIVE/index.html"
  echo "built and updated the live page: https://$DOMAIN/"
else
  echo "built. publish with: public-page on"
fi
