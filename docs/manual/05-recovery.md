# nxd.fi DNS – varmuuskopiot, palautus ja siirto

Mitä varmuuskopioidaan, miten kopio puretaan ja miten palvelu siirretään uudelle koneelle.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

Varmuuskopioita on kaksi: automaattinen yöllinen kopio USB-levylle ja käsin otettu kopio, joka siirretään Macille. Molempien sisältö on sama: asetukset (`/etc`), `/opt/nxd/dns`, Pi-hole Teleporter -vienti, Caddyn varmenteet, ylläpitolokit ja DNS-datan tietokantakopio `state/data.sqlite` (tilit, käyttäjät, profiilit, rajat, debug-tilojen päättymisajat, omat domainit ja estolistojen kirjaus). Mukana ei ole gravityä (rakennetaan uudelleen), ladattuja estolistoja (`/var/lib/nxd/lists/`; `lists-update` hakee ne uudelleen), CDB-pakettia (`/var/lib/nxd/bundle/`; rakentuu itsestään — `users.cdb`+`config.cdb` seuraavasta tietokantakirjoituksesta ja `blocklist.cdb` seuraavasta `lists-update`-ajosta tai kaikki heti `sudo bundle-build`-komennolla) eikä kyselyhistoriaa. Pi-holen teleporter on edelleen tarpeen: sen `gravity.db`, ryhmät ja asiakasrivit tarvitaan C1-paluutiehen (ja lopullisesti vasta C2-vaiheen jälkeen ei enää).

|  | Automaattinen | Käsin |
|---|---|---|
| Komento | `backup-disk` (ajastin ~03:30) | `sudo backup-infra` |
| Salaus | age, julkinen avain | gpg, salasana |
| Tiedosto | `infra-backup-PVM.tgz.age` | `infra-backup-PVM.tgz.gpg` kotihakemistossa |
| Paikka | USB-levy (ext4, nimi `backup`) | Mac `~/infra-backup/` + toinen paikka |
| Säilytys | 7 vrk | poistetaan itse 30 vrk jälkeen |

- **Levy on irti, kun sitä ei käytetä.** `/etc/fstab`-rivillä on `noauto,nofail`, joten levy ei liity bootissa eikä puuttuva levy estä käynnistystä. `backup-disk` liittää levyn polkuun `/mnt/backup`, kirjoittaa kopion, peilaa ylläpitolokit kansioon `admin-audit` ja irrottaa levyn myös virhetilanteessa.

- **Palvelin osaa vain salata.** Palvelimella on vain age-julkinen avain (`/opt/nxd/dns/backup-recipient.txt`). Yksityinen avain on vain ylläpitäjällä, joten murtautuja ei saa vanhoja kopioita auki. Jos yksityinen avain katoaa, kopioita ei saa auki kukaan; se säilytetään salasananhallinnassa ja toisessa paikassa.

- **Seuranta:** onnistunut automaattinen ajo kirjoittaa tiedoston `/var/lib/admin-audit/backup.status`, ja onnistunut `sudo backup-infra` kirjoittaa `/var/lib/admin-audit/manual-backup.status`. `check` varoittaa `backup`, jos automaattisesta kopiosta on yli 36 h, ja `manual-backup`, jos käsin otetusta kopiosta on yli 14 vrk tai sellaista ei ole kirjattu. Jos teleporter-vienti epäonnistuu ajon aikana, kopio syntyy silti, mutta ajo päättyy virheeseen: tilatiedostoon tulee `TELEPORTER=missing` ja `check` varoittaa `teleporter` (kopiorivillä ` · teleporter missing`).

- **Kaksi paikkaa:** USB-levy suojaa SSD:n hajoamiselta mutta ei tulipalolta tai varkaudelta, siksi käsin otettu kopio siirretään muualle.

- **Palautusta ei ole vielä testattu** (tilanne 9.11.2026). Täysi palautus kokeillaan VPS-siirron yhteydessä, ja silloin kopiot siirtyvät myös pilvitallennukseen (työloki). Sen jälkeen purku testataan muutaman kuukauden välein.

Käsin otettu kopio haetaan Macille (ajetaan Macilla):

```
rsync -av <käyttäjä>@<palvelin>:infra-backup-PVM.tgz.gpg ~/infra-backup/
```

Purku (age-kopio koneella, jolla yksityinen avain on; gpg-kopio `gpg -d`):

```
age -d -i <avaintiedosto> infra-backup-PVM.tgz.age | tar xz
```

```
mkdir files && tar xzf files.tgz -C files
```

Kopioinnin voi tarkistaa ilman palautusta skriptillä `restore-test.ts` (ajetaan Macilla hakemistossa `~/nxd`, ei koske palvelinta):

```
fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts ~/infra-backup/infra-backup-PVM.tgz.gpg
```

Gpg-kopiossa salasana kysytään gpg:n omassa kehotteessa. Age-kopiossa (`.tgz.age`, esim. USB-levyn kopio) annetaan avaintiedoston polku:

```
fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts --key <avaintiedosto> ~/infra-backup/infra-backup-PVM.tgz.age
```

Skripti purkaa kopion väliaikaishakemistoon ja tarkistaa, että kaikki palautusohjeen tarvitsema on mukana (purettava tiedosto, teleporter-vienti, tietokantakopio `state/data.sqlite` ja sen taulut, asetukset, varmenteet, ajastimet). Jokaisesta kohdasta tulostuu PASS-, FAIL- tai INFO-rivi; FAIL tarkoittaa, että palautusohjeessa nimetty asia puuttuu. Se ei tulosta salasanoja, avaimia eikä salaisuuksia, eikä poista mitään palvelimelta; väliaikaishakemisto tuhotaan lopuksi. Se tarkistaa vain, että tiedostot ovat kopiossa; varsinaista palautusta palvelimelle se ei kokeile.

## Siirto uudelle koneelle

1. Asenna Debian 13, SSH ja staattinen IP. Asenna paketit: unbound, ufw, tlp, rsyslog, lm-sensors, dnsdist, wireguard, Pi-hole, PiVPN, git, jq, tmux, age.

1. Pura kopio kansioon `~/restore`, aseta omistajaksi root (`chown -R root:root`) ja kopioi `/etc`, `/opt`, `/srv`, `/usr/local`, `/var/lib/caddy`, `/var/lib/admin-audit`, `/etc/cron.d` ja kotihakemisto komennolla `cp -a`. Sitten `systemctl daemon-reload`.

1. DNS-tietokanta: `sudo install -d -m 711 -o root -g root /var/lib/nxd` ja `sudo install -m 600 -o root -g root ~/restore/state/data.sqlite /var/lib/nxd/data.sqlite`. Tietokanta on ainoa auktoriteetti tileistä, käyttäjistä, profiileista, rajoista, debug-ajoista ja omista domaineista — `own_domains`-taulusta dnsdistin CDB-paketti nyt tekee päätöksensä. Jos `state/data.sqlite` puuttuu (vanha kopio tai `state/data-db.txt` sanoo `absent`/`failed`), `sudo data-import apply` rakentaa tietokannan `.lua`-tiedostoista deployn jälkeen (käyttäjät, profiilit, rajat ja debug-ajat palautuvat), mutta tilit eivät — luo ne uudelleen komennoilla `add-account` ja `set-quota`; omat domainit eivät palautu — C2-1 poisti `gravity.db`-tuontitien, joten service-tason estot kirjataan uudelleen käsin (`deny-domain service <nimi>`; vanhat säännöt näkee Teleporter-viennin `domainlist`-taulusta tarvittaessa); estolistojen kirjaus palautuu itsestään, koska `lists-update` synkronoi `lists`-taulun `LIST_SOURCES`-luetteloon ja lataa listat uudelleen.

1. Pi-hole: `pihole-FTL --teleporter <zip>`, `pihole -g`; asetukset (`server/pihole/settings`) tulevat deployn mukana. Jos API ei toimi, luo sovellussalasana uudelleen (Settings → Web interface / API, Expert → Configure app password) tiedostoon `data/pihole-api.pass`.

1. dnsdist 2.1: varmuuskopio tuo `etc/apt`:n (lähteen, pinnaustiedoston ja julkisen avaimen) mukanaan; jos `/etc/apt/keyrings/dnsdist-21-pub.asc` puuttuu (vanha kopio), hae se `curl -fsS https://repo.powerdns.com/FD380FBB-pub.asc | sudo tee /etc/apt/keyrings/dnsdist-21-pub.asc` (sormenjälki `9FAAA5577E8FCF62093D036C1B0C6205FD380FBB`), aja `deploy` (apt-lähde ja pinnaus), sitten `apt-get update` ja `apt-get install -o Dpkg::Options::=--force-confold dnsdist`.

1. Node.js 26: varmuuskopio tuo `etc/apt`:n (NodeSourcen lähteen, pinnaustiedoston ja julkisen avaimen) mukanaan; jos `/etc/apt/keyrings/nodesource-pub.asc` puuttuu (vanha kopio), kopioi reposta `server/apt/nodejs.list` → `/etc/apt/sources.list.d/nodejs.list`, `server/apt/nodejs.pref` → `/etc/apt/preferences.d/nodejs`, `server/apt/nodesource-pub.asc` → `/etc/apt/keyrings/nodesource-pub.asc` ja `server/apt/53unattended-nodejs` → `/etc/apt/apt.conf.d/53unattended-nodejs` (avaimen sormenjälki `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`). Sitten `sudo apt-get update && sudo apt-get install -y nodejs` ja tarkista `node --version` (v26.x).

1. Asenna Go ja xcaddy ja aja `update-caddy`.

1. dnsdist: `override.conf` (`User=_dnsdist`), ryhmä `_dnsdist` ja oikeudet (`/var/lib/nxd/bundle` luettavissa `_dnsdist`-käyttäjälle; `data`-kansio 750 ja `.lua`-tiedostot 640 jäävät paluutien varalta), sitten `sync-dnsdist-cert` ja `sudo bundle-build` paketin rakentamiseksi.

1. Tarkista palomuurisäännöt (`/etc/ufw/before.rules`), sallitut portit (`sudo ufw status`: 80/tcp, 443/tcp, 443/udp, 853/tcp, 51820/udp; puuttuvat `sudo ufw allow <portti>/<tcp|udp>`), ajastukset (/etc/cron.d/nxd) ja `resolv.conf` (127.0.0.1).

1. USB-levy: luo `/mnt/backup`, lisää fstab-rivi UUID:llä (`lsblk -f`, `noauto,nofail,noatime`) ja testaa `backup-disk`.

1. Tarvittaessa `build-public-page` ja `public-page on`. Lopuksi `check` (`ALL OK`; jos `lua-drift` varoittaa, `sudo data-import republish` kirjoittaa generoidut `.lua`-tiedostot tietokannasta) ja profiilit laitteille, jos polut muuttuivat.

Repoon kuuluvat tiedostot voi palauttaa myös gitistä: luo uudelle koneelle deploy-avain (julkinen avain GitHubin Deploy keys -kohtaan, ilman kirjoitusoikeutta), kirjoita `/root/.ssh/config`, kloonaa repo kansioon `/opt/nxd/repo`, luo linkki `/usr/local/bin/deploy` → `/opt/nxd/repo/server/deploy.ts` ja aja `deploy` (se vaatii Node 26:ta, katso kohta Node.js 26). Data, salaisuudet ja Pi-holen tila tulevat edelleen varmuuskopiosta.

## C1-paluutie (Pi-hole takaisin käyttöön)

Jos dnsdist-polussa ilmenee vika C1-vaiheen aikana, vanha tila palautuu näin (Pi-hole on edelleen asennettuna):

1. `sudo systemctl stop dnsdist`
1. `sudo systemctl enable --now pihole-FTL` — Pi-hole kuuntelee taas portissa 53 (loopback + kotiverkko)
1. `sudo deploy <commit>` — vanha `dnsdist.conf` ja cron `pihole -g` -rivi palautuvat; `dnsdist` käynnistyy tyhjällä portilla
1. Reitittimen DHCP:n voi jättää päälle tai palauttaa Pi-holen DHCP:n — osoitteet eivät katkea kummallakaan
1. `check`: `dns-test` ja `adblock` varmistavat, että esto toimii jälleen Pi-holen kautta

C2-vaiheessa Pi-hole ja vanhat tiedostot poistetaan lopullisesti — paluutietä ei enää ole.

Jos `pivpn`-komento puuttuu palautuksen jälkeen, PiVPN:n skriptit kloonataan uudelleen (`git clone --depth 1 https://github.com/pivpn/pivpn.git /usr/local/src/pivpn`) ja linkit `/opt/pivpn`, `/usr/local/bin/pivpn` ja `/etc/bash_completion.d/pivpn` osoittavat sinne. WireGuard itse toimii ilman niitä. Ennen 27.10.2026 otetuissa kopioissa skriptit ovat polussa `/opt/maatus_dns`, joka siirretään polkuun `/opt/nxd/dns`.
