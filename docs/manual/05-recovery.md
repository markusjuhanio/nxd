# nxd.fi DNS – varmuuskopiot, palautus ja siirto

Mitä varmuuskopioidaan, miten kopio puretaan ja miten palvelu siirretään uudelle koneelle.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

## Nopeat komennot

- Varmuuskopio käsin: `sudo backup`
- Uusimman kopion haku Macille (komennot liittävät levyn ja irrottavat sen):

```
ssh -t <käyttäjä>@<palvelin> 'sudo mount /mnt/backup'
rsync -av --rsync-path='sudo rsync' <käyttäjä>@<palvelin>:/mnt/backup/infra/infra-backup-PVM.tgz.age ~/infra-backup/
ssh -t <käyttäjä>@<palvelin> 'sudo umount /mnt/backup'
```

- Kopion tarkistus ilman palautusta:

```
fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts --key <avaintiedosto> ~/infra-backup/infra-backup-PVM.tgz.age
```

- Kopion purku (koneella, jolla on yksityinen avain):

```
age -d -i <avaintiedosto> infra-backup-PVM.tgz.age | tar xz
```

- Siirron tai korjauksen jälkeinen tarkistus: `check`

Varmuuskopioita on yksi: `backup`-komennolla otettu USB-levyarkisto (öisin ajastimella, tarvittaessa myös käsin). Sen sisältö on aina sama: asetukset (`/etc`), `/opt/nxd/dns`, `/srv/profile`, `/usr/local/bin` ja `/usr/local/sbin`, `root`-käyttäjän crontab (`var/spool/cron/crontabs/root`), kotikansion valitut tiedostot (`home/markus/`: `configs`, `test-dot.sh`, `.ssh`, `.bashrc`, `.hushlogin`, `.tmux.conf`), Caddyn varmenteet, ylläpitolokit ja DNS-datan tietokantakopio `state/data.sqlite` (tilit, käyttäjät, profiilit, rajat, virheenkorjaustilojen päättymisajat, omat domainit, SafeSearch-osoitteet ja estolistojen kirjaus). Mukana ei ole ladattuja estolistoja (`/var/lib/nxd/lists/`; `lists-update` hakee ne uudelleen), CDB-pakettia (`/var/lib/nxd/bundle/`; rakentuu itsestään — `users.cdb` ja `config.cdb` seuraavasta tietokantakirjoituksesta ja `blocklist.cdb` seuraavasta `lists-update`-ajosta tai kaikki heti `sudo bundle-build`-komennolla) eikä kyselyhistoriaa. Kansio `/var/lib/nxd-scan/` (skannausjono `queue.sqlite` ja skannausten todisteet) on operatiivista näyttöä, ei osa tilien tilaa, eikä se kuulu varmuuskopiointiin tai palautukseen. Pi-hole on poistettu C2-vaiheessa, joten sen tietoja ei ole kopiossa eikä niiden palautusta tarvita.

| | `backup` |
|---|---|
| Komento | `cron` (`/etc/cron.d/nxd`, noin klo 03.30); käsin `sudo backup` |
| Salaus | `age`, julkinen avain (`age1pq1…`-vastaanottaja) |
| Tiedosto | `infra-backup-PVM.tgz.age` |
| Paikka | USB-levy `/mnt/backup/infra` (ext4, nimi `backup`) |
| Säilytys | 7 vrk levyllä |

- **Levy on irti, kun sitä ei käytetä.** `/etc/fstab`-rivillä on `noauto,nofail`, joten levy ei liity käynnistyksessä eikä puuttuva levy estä käynnistystä. `backup` liittää levyn polkuun `/mnt/backup`, kirjoittaa kopion, peilaa ylläpitolokit kansioon `admin-audit` ja irrottaa levyn myös virhetilanteessa.

- **Palvelin osaa vain salata.** Palvelimella on vain `age`-ohjelman julkinen avain (`/opt/nxd/dns/backup-recipient.txt`). Yksityinen avain on vain ylläpitäjällä, joten murtautuja ei saa vanhoja kopioita auki. Jos yksityinen avain katoaa, kopioita ei saa auki kukaan; se säilytetään salasananhallinnassa ja toisessa paikassa. Yksityisiä avaimia on kaksi: vanhat `age1…`-kopiot avautuvat vain vanhalla avaimella ja uudet `age1pq1…`-kopiot vain uudella kvanttikestävällä avaimella — molemmat säilytetään samoin. Avainparin vaihto-ohje ja muut palautus- ja avaintenvaihto-ohjeet on koottu tiedoston `06-technologies.md` osioon *Avainten kierto ja palautus*.

- **Seuranta:** onnistunut ajo (ajastettu tai `sudo backup`) kirjoittaa tiedoston `/var/lib/admin-audit/backup.status`. `check` varoittaa `backup`-tilasta, jos viimeisestä kopioajosta on yli 36 tuntia tai tilatiedostoa ei ole.

- **Toinen paikka:** USB-levy suojaa SSD-levyn hajoamiselta mutta ei tulipalolta tai varkaudelta, joten `.age`-tiedosto kannattaa kopioida toisellekin paikalle (esim. Macille) — se avautuu yksityisellä avaimella missä tahansa.

- **Palautusta ei ole vielä testattu** (tilanne 9.11.2026). Täysi palautus kokeillaan VPS-siirron yhteydessä, ja silloin kopiot siirtyvät myös pilvitallennukseen (työloki). Sen jälkeen purku testataan muutaman kuukauden välein.

Toiseen paikkaan otettava `.age`-kopio haetaan USB-levyltä Macille (ajetaan Macilla; levy on irti, joten se liitetään ensin palvelimessa ja kopioinnin jälkeen irrotetaan):

```
ssh -t <käyttäjä>@<palvelin> 'sudo mount /mnt/backup'
rsync -av --rsync-path='sudo rsync' <käyttäjä>@<palvelin>:/mnt/backup/infra/infra-backup-PVM.tgz.age ~/infra-backup/
ssh -t <käyttäjä>@<palvelin> 'sudo umount /mnt/backup'
```

Purku (`age`-kopio koneella, jolla yksityinen avain on; vanhoissa `.gpg`-kopioissa `gpg -d`). Uusi `age1pq1`-kopio avautuu vain uudella avaintiedostolla ja vanha `age1`-kopio vain vanhalla. Purkavan koneen `age`-version on oltava vähintään `1.3.0` (`age --version`) — Debianin `age` 1.2.1 ei osaa avata `age1pq1`-kopioita:

```
age -d -i <avaintiedosto> infra-backup-PVM.tgz.age | tar xz
```

```
mkdir files && tar xzf files.tgz -C files
```

Kopioinnin voi tarkistaa ilman palautusta skriptillä `restore-test.ts` (ajetaan Macilla hakemistossa `~/nxd`, ei koske palvelinta). `age`-kopiossa (`.tgz.age`, esim. USB-levyn kopio) annetaan avaintiedoston polku — uusille `age1pq1`-kopioille uusi avaintiedosto, vanhoille `age1`-kopioille vanha:

```
fnm exec --using=.node-version -- node ~/nxd/commands/system/restore-test.ts --key <avaintiedosto> ~/infra-backup/infra-backup-PVM.tgz.age
```

Vanhoissa `gpg`-kopioissa (`.tgz.gpg`, ennen `backup`-komennon käyttöönottoa otetut) salasana kysytään `gpg`:n omassa kehotteessa, eikä avaintiedostoa tarvita.

Skripti purkaa kopion väliaikaishakemistoon ja tarkistaa, että kaikki palautusohjeen tarvitsema on mukana (purettava tiedosto, tietokantakopio `state/data.sqlite` ja sen taulut, asetukset, varmenteet, ajastimet). Jokaisesta kohdasta tulostuu `PASS`-, `FAIL`- tai `INFO`-rivi; `FAIL` tarkoittaa, että palautusohjeessa nimetty asia puuttuu. Skripti ei tulosta salasanoja, avaimia eikä salaisuuksia eikä poista mitään palvelimelta; väliaikaishakemisto poistetaan lopuksi. Jos puretussa kopiossa on symbolinen linkki tarkistettavan kohteen polulla, se merkitään `FAIL`- tai `INFO`-rivillä eikä sitä seurata. Ennen purkua skripti tarkistaa myös arkiston jäsenten nimet: absoluuttinen nimi tai `..`-osa nimessä merkitsee arkiston epäluotettavaksi, jolloin sitä ei pureta lainkaan. Skripti tarkistaa vain, että tiedostot ovat kopiossa; varsinaista palautusta palvelimelle se ei kokeile.

## Siirto uudelle koneelle

1. Asenna Debian 13, SSH ja staattinen IP-osoite. Asenna paketit: `unbound`, `ufw`, `tlp`, `rsyslog`, `lm-sensors`, `dnsdist`, `wireguard`, `PiVPN`, `git`, `jq`, `tmux`, `age`. `backup` käyttää polkua `/usr/local/bin/age`, jonne upstream-julkaisu v1.3.2 on asennettu käsin — Debianin `age` 1.2.1 ei tue `age1pq1`-kopioita. Jos `/usr/local/bin/age` puuttuu (esim. vanha kopio, jossa `/usr/local` ei tuo sitä mukanaan), asenna se näin:

   ```
   cd ~
   curl -fLO https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-linux-amd64.tar.gz
   echo "cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10  age-v1.3.2-linux-amd64.tar.gz" | sha256sum -c -
   tar xzf age-v1.3.2-linux-amd64.tar.gz
   sudo install -m 755 -o root -g root age/age /usr/local/bin/age
   sudo install -m 755 -o root -g root age/age-inspect /usr/local/bin/age-inspect
   /usr/local/bin/age --version
   ```

2. Pura kopio kansioon `~/restore`, aseta omistajaksi `root` (`chown -R root:root`) ja kopioi `/etc`, `/opt`, `/srv`, `/usr/local`, `/var/lib/caddy`, `/var/lib/admin-audit`, `/etc/cron.d` ja kotihakemisto komennolla `cp -a`. Aja lopuksi `systemctl daemon-reload`.

3. DNS-tietokanta: aja `sudo install -d -m 711 -o root -g root /var/lib/nxd` ja `sudo install -m 600 -o root -g root ~/restore/state/data.sqlite /var/lib/nxd/data.sqlite`. Tietokanta on ainoa auktoriteetti tileistä, käyttäjistä, profiileista, rajoista, virheenkorjausajoista, SafeSearch-osoitteista ja omista domaineista — `own_domains`-taulusta dnsdistin CDB-paketti tekee nyt päätöksensä. Jos `state/data.sqlite` puuttuu (vanha kopio tai `state/data-db.txt` ilmoittaa `absent`/`failed`), datan palautuspolkua ei enää ole — C2-2 poisti `data-import`-komennon, joten tilit, käyttäjät, profiilit, rajat ja virheenkorjausajat luodaan uudelleen komennoilla (`add-account`, `set-quota`, `add-user`, `add-profile`, `rate-limit`, `debug-user`); omat domainit eivät palaudu — C2-1 poisti `gravity.db`-tuontitien, joten ne kirjataan tarvittaessa uudelleen (`deny-domain <kohde> <nimi>`); estolistojen kirjaus palautuu itsestään, koska `lists-update` synkronoi `lists`-taulun `LIST_SOURCES`-luetteloon ja lataa listat uudelleen.

4. dnsdist 2.1: varmuuskopio tuo `etc/apt`:n (lähteen, pinnaustiedoston ja julkisen avaimen) mukanaan; jos `/etc/apt/keyrings/dnsdist-21-pub.asc` puuttuu (vanha kopio), kopioi reposta `server/apt/dnsdist-21-pub.asc` → `/etc/apt/keyrings/dnsdist-21-pub.asc` (sormenjälki `9FAAA5577E8FCF62093D036C1B0C6205FD380FBB`), aja `deploy` (apt-lähde ja pinnaus), sitten `apt-get update` ja `apt-get install -o Dpkg::Options::=--force-confold dnsdist`.

5. Node.js 26: varmuuskopio tuo `etc/apt`:n (NodeSourcen lähteen, pinnaustiedoston ja julkisen avaimen) mukanaan; jos `/etc/apt/keyrings/nodesource-pub.asc` puuttuu (vanha kopio), kopioi reposta `server/apt/nodejs.list` → `/etc/apt/sources.list.d/nodejs.list`, `server/apt/nodejs.pref` → `/etc/apt/preferences.d/nodejs`, `server/apt/nodesource-pub.asc` → `/etc/apt/keyrings/nodesource-pub.asc` ja `server/apt/53unattended-nodejs` → `/etc/apt/apt.conf.d/53unattended-nodejs` (avaimen sormenjälki `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4`). Aja sitten `sudo apt-get update && sudo apt-get install -y nodejs` ja tarkista `node --version` (`v26.x`).

6. Asenna Go ja `xcaddy` ja aja `update-caddy`.

7. dnsdist: tarkista `override.conf` (`User=_dnsdist`), ryhmä `_dnsdist` ja oikeudet (`/var/lib/nxd/bundle` luettavissa `_dnsdist`-käyttäjälle; `data`-kansio `750` — generoidut `.lua`-tiedostot on poistettu, viimeisenä `safesearch.lua` 4d D2 -vaiheessa), aja sitten `sync-dnsdist-cert` ja `sudo bundle-build` paketin rakentamiseksi.

8. Tarkista palomuurisäännöt (`/etc/ufw/before.rules`), sallitut portit (`sudo ufw status`: `80/tcp`, `443/tcp`, `443/udp`, `853/tcp`, `51820/udp`; puuttuvat `sudo ufw allow <portti>/<tcp|udp>`), ajastukset (`/etc/cron.d/nxd`) ja `resolv.conf` (`127.0.0.1`). Aseta unboundin `num-threads` uuden koneen ydinten määräksi tiedostossa `/etc/unbound/unbound.conf.d/host-threads.conf` (`nproc` näyttää määrän) — varmuuskopio toi mukanaan vanhan koneen arvon.

9. USB-levy: luo `/mnt/backup`, lisää `fstab`-rivi UUID:llä (`lsblk -f`, `noauto,nofail,noatime`) ja testaa `sudo backup`.

10. Aja tarvittaessa `build-public-page` ja `public-page on`. Lopuksi tarkista `check` (`network OK · machine OK`) ja päivitä profiilit laitteille, jos polut muuttuivat.

Repoon kuuluvat tiedostot voi palauttaa myös gitistä: luo uudelle koneelle deploy-avain (julkinen avain GitHubin *Deploy keys* -kohtaan ilman kirjoitusoikeutta), kirjoita `/root/.ssh/config`, kloonaa repo kansioon `/opt/nxd/repo`, luo linkki `/usr/local/bin/deploy` → `/opt/nxd/dns/deploy.ts` (asennettu kopio — linkki klooniin katkeaisi, kun vanha commit on käytössä) ja aja `deploy` (se vaatii Node.js 26:n, katso kohta 5). Jos palautettu `deploy` on niin vanha, ettei se tunne `server/deploy.ts`-polkua, aja sen sijaan `sudo node /opt/nxd/repo/server/deploy.ts` suoraan. Data ja salaisuudet tulevat edelleen varmuuskopiosta. Poikkeus: `/etc/devin-api.env` ei ole repossa eikä varmuuskopiossa, joten luo se tarvittaessa käsin (`root`, oikeudet `600`). Pakolliset rivit ovat `DEVIN_API_KEY` ja `DEVIN_ORG_ID`; `DEVIN_MODE` on valinnainen (oletusarvo `lite`). Yksityisen skannerin käytön yhteydessä tiedostossa voi olla myös valinnaiset budjettiavaimet `SCAN_MAX_SCANS_PER_DAY`, `SCAN_MAX_SCANS_PER_MONTH`, `SCAN_MAX_ACU_PER_MONTH` ja `SCAN_MAX_DOMAIN_SCANS_PER_DAY`.

Jos `pivpn`-komento puuttuu palautuksen jälkeen, PiVPN:n skriptit kloonataan uudelleen (`git clone --depth 1 https://github.com/pivpn/pivpn.git /usr/local/src/pivpn`) ja linkit `/opt/pivpn`, `/usr/local/bin/pivpn` ja `/etc/bash_completion.d/pivpn` osoittavat sinne. WireGuard itse toimii ilman niitä. Ennen 27.10.2026 otetuissa kopioissa skriptit ovat polussa `/opt/maatus_dns`, joka siirretään polkuun `/opt/nxd/dns`.