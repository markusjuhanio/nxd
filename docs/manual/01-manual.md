# nxd.fi DNS – pikaopas

Nopea viite päivittäiseen ylläpitoon. Dokumentissa ei ole salaisia arvoja (DoH-polkuja, DoT-nimiä, latauslinkkejä, avaimia).

| Tiedosto | Milloin |
|---|---|
| `01-manual.md` | tämä pikaopas: arkkitehtuuri, osat, komennot, työnkulut |
| `02-reference.md` | tarkempi kuvaus: asetukset, tietomalli, suodatus, rajat, domain ja varmenteet, tietosuoja ja säilytysajat, ajastukset, julkinen sivu, repo ja deploy, tiedostoluettelo |
| `03-troubleshooting.md` | jokin ei toimi: `check`-varoitukset, `why`, debug-tila, kun jokin osa kaatuu |
| `04-incident.md` | epäilty murto: vaiheet, todisteiden keruu, salaisuuksien vaihto |
| `05-recovery.md` | varmuuskopiot, palautus ja siirto uudelle koneelle |
| `06-technologies.md` | taustalla olevat tekniikat (DNS, TLS, WireGuard, Linux) esimerkkien kanssa |

## 1. Arkkitehtuuri

```
DoH  :443  /dns-<polku>        → Caddy (purkaa TLS:n) --h2c + PROXY v2--→ dnsdist :8053 ┐
DoT  :853  <nimi>.dns.nxd.fi   → Caddy (SNI, ei pura) --TLS + PROXY v2--→ dnsdist :8853 ┤
                                                                                         └→ Pi-hole :53 → unbound :5335 → juuripalvelimet → .fi → domainin nimipalvelin
Kotiverkko :53                 → Pi-hole :53 → unbound :5335 → …
```

**Rajoitukset kerroksittain:**

1. ufw, IP-osoitetta kohden: enintään 200 samanaikaista yhteyttä ja 120 uutta yhteyttä minuutissa (ei koske kotiverkkoa).
2. Caddy, yhteyttä kohden: aikarajat (otsakkeet 10 s, käyttämätön yhteys 2 min).
3. dnsdist, kyselyjä sekunnissa: IP-osoite, profiili ja tilin yhteinen raja, tässä järjestyksessä.

## 2. Osat

### 2.1 Caddy (portsari ja välittäjä)

**Mitä:** ainoa internetiin näkyvä palvelu. Purkaa DoH:n TLS:n, välittää DoT:n, jakaa iOS-profiilit ja julkisen sivun.

**Miten toimii:**

- Portti 443 (DoH): hyväksyy vain polut `/dns-<hex>`, vaihtaa polun muotoon `/dns-query`, välittää alkuperäisen polun `X-Orig-Path`-otsakkeessa ja lähettää pyynnön dnsdistille (`127.0.0.1:8053`, h2c ja PROXY v2).
- Portti 443/UDP (DoH3): HTTP/3 (QUIC) samoilla poluilla; Caddy ilmoittaa siitä `alt-svc`-otsakkeella.
- Portti 853 (DoT): välittää TCP-yhteyden purkamatta TLS:ää. Hyväksyy vain SNI-nimet `*.dns.nxd.fi` ja ohjaa ne dnsdistille (`127.0.0.1:8853`, PROXY v2).
- iOS-profiilit polusta `/p-<hex>/nxd_doh.mobileconfig` (kansio `/srv/profile`, ei välimuistia).
- Julkinen sivu kansiosta `/srv/public-root`, kun `public-page on`.
- Kaikki muu: `abort`, eli yhteys katkaistaan vastaamatta.

**Tärkeimmät asetukset:**

- Hallinta-API Unix-soketissa `/run/caddy/admin.sock` (ei TCP-porttia).
- DoH-pyynnön enimmäiskoko 64 kt.
- `/etc/caddy/Caddyfile`.

**Lokit:** `/var/log/caddy/` (pääsyloki, säilyy noin vuorokauden).

**Jos kaatuu:** DoH, DoT, julkinen sivu ja iOS-profiilit lakkaavat toimimasta. Kotiverkon DNS toimii.

### 2.2 dnsdist (tunnistus, rajat ja ECS)

**Mitä:** ottaa vastaan DoH- ja DoT-kyselyt, tunnistaa profiilin, tarkistaa rajat, liittää kyselyyn ECS-osoitteen ja vastaa lasten profiilin hakukonekyselyihin SafeSearch-osoitteella.

**Miten toimii:**

- Ajetaan käyttäjänä `_dnsdist`. ufw estää sitä ottamasta yhteyksiä koneen ulkopuolelle (owner-sääntö).
- Lukee tiedostot `users.lua`, `limits.lua`, `debug.lua` ja `safesearch.lua` uudelleen noin 3 sekunnin välein ilman uudelleenkäynnistystä.
- Kyselyn käsittely:
  1. Lukee PROXY v2 -otsakkeesta kysyjän oikean IP-osoitteen.
  2. Tunnistaa profiilin salaisesta polusta (`X-Orig-Path`, DoH) tai SNI-nimestä (DoT) tiedoston `users.lua` avulla.
  3. Tarkistaa rajat (token bucket, purske 2×): IP-osoite (koodin oletus 50, palvelimella 200), profiili (oletus 50) ja tili (oletus 150).
  4. Liittää kyselyyn profiilin ECS-osoitteen `10.X.Y.Z/32`.
  5. Lasten profiili: vastaa hakukoneiden kyselyihin itse SafeSearch-palvelimen osoitteella.
  6. Tuntematon profiili tai ylitetty raja: vastaus `REFUSED`.
- Välittää kyselyn Pi-holelle (`127.0.0.1:53`).

**Tärkeimmät asetukset:**

- `/etc/dnsdist/dnsdist.conf` (muutos vaatii uudelleenkäynnistyksen; deploy tekee sen).
- `data/users.lua`, `data/limits.lua`, `data/debug.lua`, `data/safesearch.lua` (luetaan uudelleen automaattisesti).
- IP-rajan muutos (`rate-limit ip`) vaatii uudelleenkäynnistyksen.

**Lokit:** `/run/dnsdist/ratelimit.stats` (rajan takia hylättyjen kyselyjen laskurit), kernel-loki `[DNSDIST-OUT]` (estetyt yhteysyritykset ulos).

**Jos kaatuu:** DoH antaa virheen 502 ja DoT-yhteys ei aukea. Kotiverkon DNS ja WireGuard toimivat.

### 2.3 Pi-hole (suodatus)

**Mitä:** päättää, estetäänkö nimi. Valitsee ryhmän ECS-osoitteen perusteella. Ei tallenna kyselyjä.

**Miten toimii:**

- Kuuntelee osoitteissa `127.0.0.1:53` ja `192.168.0.99:53` (kotiverkko).
- ECS-osoite on Pi-holessa asiakas, joka kuuluu profiilin ryhmään (`Default`, `ads`, `security`, `kids` tai `none`) sekä käyttäjän ja tilin omien sääntöjen ryhmiin.
- Sallinta voittaa aina eston. Muuten nimi estetään, jos se on estolistalla tai omissa estoissa. Myös CNAME-ketjun nimet tarkistetaan.
- Estetty vastaus: `0.0.0.0` (A) tai `::` (AAAA).
- ECS-osoitetta ei välitetä unboundille, joten se ei päädy internetiin.

**Tärkeimmät asetukset:**

- `/etc/pihole/`, estolistatietokanta `/etc/pihole/gravity.db`.
- Yksityisyystaso 3, tekstiloki pois, kyselytietokanta pois (`database.maxDBdays 0`).
- nxd:n hallitsemat asetukset: `/opt/nxd/dns/pihole/settings` (deploy ajaa `pihole-FTL --config`).

**Lokit:** `/var/log/pihole/pihole.log` (kotiverkon DHCP-tapahtumat ja virheet, tyhjennetään keskiyöllä; kyselyjä ei kirjata).

**Jos kaatuu:** kaikki DNS lakkaa toimimasta (kotiverkko, VPN, DoH ja DoT).

### 2.4 unbound (oma rekursio)

**Mitä:** selvittää nimet itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset. Ei käytä ulkopuolisia resolvereita.

**Miten toimii:**

- Kuuntelee vain osoitteessa `127.0.0.1:5335`, ja vain Pi-hole käyttää sitä.
- Kysyy juuripalvelimelta, sitten esimerkiksi `.fi`:n palvelimelta ja lopuksi domainin omalta nimipalvelimelta.
- DNSSEC: virheellinen allekirjoitus → `SERVFAIL`.
- Kovennus: `hide-identity`, `hide-version`, `qname-minimisation`, `harden-below-nxdomain`.

**Tärkeimmät asetukset:** `/etc/unbound/unbound.conf.d/` (`hardening.conf`, `pi-hole.conf`, `performance.conf`).

**Lokit:** `journalctl -u unbound`.

**Jos kaatuu:** Pi-holen välimuistissa olevat nimet toimivat, uudet kyselyt saavat `SERVFAIL`. Estot toimivat edelleen, koska suodatus tehdään ennen unboundia.

### 2.5 ufw (palomuuri)

**Mitä:** sallii vain tarvittavat portit, rajoittaa yhteyksiä IP-osoitetta kohden ja estää dnsdistiä ottamasta yhteyksiä ulos.

**Miten toimii:**

- Avoimet portit internetiin: 80 ja 443 (TCP), 443 (UDP, DoH3), 853 (DoT) ja 51820 (UDP, WireGuard).
- Tarkemmat säännöt: `/etc/ufw/before.rules` ja `before6.rules`.
- Yhteysrajat: enintään 200 samanaikaista yhteyttä IP-osoitetta kohden (TCP 80, 443 ja 853 sekä UDP 443) ja 120 uutta yhteyttä minuutissa (443 ja 853).
- dnsdistin eristys: owner-sääntö estää käyttäjän `_dnsdist` yhteydet ulos, ja yritykset kirjataan merkinnällä `[DNSDIST-OUT]`.

**Komennot:** `sudo ufw status numbered` listaa säännöt.

**Lokit:** kernel-loki, esimerkiksi `journalctl -k | grep UFW`.

**Jos rikkoutuu:** jos säännöt eivät lataudu, deploy palauttaa edelliset säännöt. `check-ports` näyttää pudotetut yhteydet.

### 2.6 Node.js (TypeScript-ydin)

**Mitä:** Node.js 26 -ajoympäristö dns-kommennien TypeScript-uudistusta varten. Kaikki dns-komennot ajetaan TypeScript-tiedostoina Nodella; bash-versiot on poistettu (S12). `deploy` itsessään on TypeScript-tiedosto ja tarkistaa TypeScript-tiedostojen syntaksin ja Node-version ennen kopiointia.

**Miten toimii:**

- Asennus NodeSourcen omasta apt-reposta; lähde, avain, pinnaus ja automaattinen päivityslupa ovat repossa kansiossa server/apt/.
- Debianin oma nodejs ohitetaan: NodeSourcen paketille on asetettu prioriteetti 600.
- Päivitykset tulevat automaattisesti unattended-upgradesilla.

**Jos kaatuu:** `deploy` ei toimi, koska se vaatii Node 26:ta; TypeScript-komennot eivät myöskään toimi.

## 3. Komennot

### Tilit, käyttäjät ja profiilit

| Komento | Kuvaus |
|---|---|
| `add-account <sähköposti> [id]` | luo tilin (id luodaan, jos sitä ei anneta); oletuksena 5 käyttäjää, 20 profiilia ja yhteinen raja 150 kyselyä/s |
| `show-accounts` | listaa tilit |
| `show-account <tili>` | tilin tiedot |
| `set-quota <tili> <käyttäjiä> <profiileja>` | muuttaa tilin käyttäjä- ja profiilimäärän ylärajat |
| `del-account <tili>` | poistaa tilin (vain jos tilillä ei ole käyttäjiä) |
| `add-user <tili> <nimi> [qps]` tai `add-user <id> [qps]` | luo käyttäjän ja sille default-profiilin |
| `show-users` | listaa käyttäjät |
| `show-user <käyttäjä>` | käyttäjän tiedot |
| `who-ecs <ip>[/32]` | ECS-osoitteen omistaja: tili, käyttäjä, profiili ja ryhmät |
| `del-user <käyttäjä>` | poistaa käyttäjän |
| `add-profile <käyttäjä> [profiili] [account]` | lisää profiilin: `default`, `ads`, `security`, `kids` tai `none` (ei suodatusta, vain erikseen) |
| `del-profile <käyttäjä> <profiili>` | poistaa profiilin (kysyy vahvistuksen) |
| `show-profile <käyttäjä> <profiili>` | näyttää profiilin osoitteet (DoH, DoT, iOS-latauslinkki) |
| `rotate-doh-path <käyttäjä> <profiili>` | vaihtaa salaisen DoH-polun |
| `rotate-dot-name <käyttäjä> <profiili>` | vaihtaa salaisen DoT-nimen |
| `rotate-download-path <käyttäjä> <profiili>` | vaihtaa iOS-profiilin latauspolun |
| `update-profile <käyttäjä> <profiili>` | tekee iOS-profiilin uudelleen ja allekirjoittaa sen |
| `update-all-profiles` | tekee kaikki iOS-profiilit uudelleen |
| `set-stats <käyttäjä> on\|off` | profiilikohtaiset tilastot päälle tai pois |
| `sync-pihole-clients` | päivittää Pi-holen asiakkaiden kommentit (käyttäjä/profiili) tietokannan profiilien (`/var/lib/nxd/data.sqlite`) mukaan |

### Rajat

| Komento | Kuvaus |
|---|---|
| `rate-limit` | näyttää rajat ja hylättyjen kyselyjen määrät |
| `rate-limit <käyttäjä> <qps>` | käyttäjän jokaisen profiilin raja (0 = ei rajaa) |
| `rate-limit @<tili> <qps>` | tilin yhteinen raja |
| `rate-limit ip <qps>` | raja IP-osoitetta kohden (vaatii dnsdistin uudelleenkäynnistyksen) |

### Ylläpito

| Komento | Kuvaus |
|---|---|
| `deploy [status\|dry-run\|<commit>]` | vie repon muutokset palvelimelle; tarkistaa ja palauttaa vanhat tiedostot virheen sattuessa |
| `file-check [accept]` | näyttää valvottujen tiedostojen muutokset / hyväksyy nykytilan |
| `sync-dnsdist-cert` | kopioi Let's Encrypt -varmenteen dnsdistille |
| `update-caddy` | kääntää Caddyn uudelleen (`xcaddy`) |
| `build-public-page [käyttäjä]` | rakentaa julkisen sivun pohjasta |
| `public-page on\|off` | julkaisee julkisen sivun tai poistaa sen näkyvistä |
| `sudo backup-infra` | käsin otettava varmuuskopio kotikansioon, salattu salasanalla (gpg) |
| `commands` | listaa kaikki komennot |
| `data-import [apply\|republish]` | tuo data-tiedostot SQLite-tietokantaan ja generoi dnsdistin `.lua`-tiedostot uudelleen (ilman `apply` vain vertailu; `republish` kirjoittaa `.lua`-tiedostot tietokannasta) |
| `own-domains-import [apply]` | tuo omat domainisäännöt Pi-holen `gravity.db`:stä `own_domains`-tauluun (ilman `apply` vain raportti; `apply` korvaa taulun) |
| `lists-import [apply]` | rakentaa `lists`-taulun Pi-holen käytössä olevista estolistaosoitteista (ilman `apply` vain raportti kategoriakytkennöistä; `apply` korvaa taulun) |
| `lists-update` | lataa `lists`-taulun estolistat kansioon `/var/lib/nxd/lists/` ja päivittää `blocklist.cdb`:n (ajastettu neljästi päivässä) |
| `bundle-build` | rakentaa käsin uuden CDB-versiopaketin kansioon `/var/lib/nxd/bundle/` (`blocklist.cdb` + `users.cdb`; estää edelleen Pi-hole, `why` ja `inspect` lukevat pakettia) |
| `bundle-compare [names-per-list]` | vertaa Pi-holen vastauksia CDB-päätökseen otosnimillä (oletus 150/lista + kaikki omat säännöt); erot ja virheet on selitettävä tai korjattava ennen kuin dnsdist siirtyy CDB:hen — lopetus 0 vain puhtaalla ajolla |

### Valvonta

| Komento | Kuvaus |
|---|---|
| `check` | yleiskuva: palvelut, testikyselyt, varmenteet, varmuuskopiot, kone |
| `details` | tarkempi näkymä: päivän käyttö ja tietoturvatiedot |
| `usage [päiviä]` | kyselyt ja estoprosentit tileittäin ja profiileittain |
| `why <käyttäjä> <profiili> <domain>` | kertoo, miksi nimi estetään tai sallitaan |
| `inspect <käyttäjä> [profiili]` | näyttää käyttäjän CDB-tietueet (kategoriat, omat säännöt, rajat) |
| `debug-user <käyttäjä> [min\|off]` | kirjaa käyttäjän kyselyt muistiin (oletus 15 min, enintään 60) |
| `debug-log <käyttäjä>` | näyttää debug-lokin reaaliajassa |
| `live [s]` | reaaliaikainen liikenne ja tietoturvatapahtumat |
| `check-ports` | pudotetut yhteydet |
| `reset-logs` | nollaa `check`-komennon laskurit |

## 4. Vikatilanteet

| Osa | Kun se kaatuu |
|---|---|
| **Caddy** | DoH, DoT, julkinen sivu ja iOS-profiilit eivät toimi. Kotiverkon DNS toimii. `check` → `services`, `doh-test`, `dot-test`. |
| **dnsdist** | DoH (502) ja DoT eivät toimi. Kotiverkon DNS ja WireGuard toimivat; Caddy jakaa yhä julkisen sivun. `check` → `services`, `doh-test`, `dot-test`. |
| **Pi-hole** | Kaikki DNS lakkaa toimimasta (kotiverkko, VPN, DoH ja DoT). `check` → `services`, `dns-test`. |
| **unbound** | Välimuistissa olevat nimet toimivat, uudet kyselyt saavat `SERVFAIL`. Estot toimivat. `check` → `dns-test`, `dnssec`. |
| **ufw** | Jos säännöt eivät lataudu, deploy palauttaa edelliset. `check-ports` näyttää pudotukset. |

Huom: `check` testaa kaiken koneen sisältä. Se ei huomaa, jos julkinen IP on vaihtunut, reitittimen porttiohjaus on poikki tai vika on operaattorilla.

## 5. Tietosuoja

- **Pi-hole:** ei tallenna haettuja nimiä (yksityisyystaso 3, tekstiloki pois, kyselytietokanta pois). `pihole.log`issa on vain kotiverkon DHCP-tapahtumat ja virheet, ja se tyhjennetään keskiyöllä.
- **dnsdist:** päiväsummat kyselyistä ja estoista profiileittain (`/var/lib/nxd-stats/VVVV-KK-PP.stats`). Profiilirivit säilyvät 90 päivää, koko palvelun summa (`_all`) pysyvästi. Ei nimiä, kellonaikoja eikä IP-osoitteita.
- **ECS:** `10.X.Y.Z` on keksitty tunniste, joka kertoo Pi-holelle profiilin. Pi-hole ei välitä sitä unboundille, joten domainien nimipalvelimet eivät näe sitä. Jos se näkyisi niille, ne voisivat yhdistää saman profiilin kyselyt toisiinsa.
- **unbound:** `qname-minimisation` lähettää kullekin palvelimelle vain sen osan nimestä, jonka se tarvitsee.
- **debug-user:** ainoa tilanne, jossa haetut nimet tallennetaan. Ylläpitäjä käynnistää sen itse, enintään 60 minuutiksi, muistiin (`/run/nxd-debug`), enintään 5000 riviä. Ei käytettävissä profiilille `nxd_public`.

## 6. Työkalut ja toiminnot

### Varmuuskopiot

| | Automaattinen (`backup-disk`) | Käsin (`sudo backup-infra`) |
|---|---|---|
| **Salaus** | age, julkinen avain palvelimella, yksityinen avain vain koneen ulkopuolella | gpg, salasana |
| **Kohde** | USB-levy `/mnt/backup/infra` | kotikansio, josta kopio siirretään Macille |
| **Ajastus** | joka yö noin klo 03.30 (systemd-ajastin) | käsin |
| **Säilytys** | 7 päivää | 30 päivää Macilla (käsin) |

### manifest ja links

- **`server/manifest`:** kertoo, minne repon tiedostot menevät palvelimella. Rivi: `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Jälkitoimet: `none`, `reload:<palvelu>`, `restart:<palvelu>`, `ufw-reload`, `daemon-reload`, `gravity`, `pihole-config`, `apt-install:<paketti>` (esim. nodejs NodeSource-reposta).
- **`server/links`:** komentolinkit. Rivi: `/usr/local/bin/<komento>|<skriptin polku>`. Deploy luo puuttuvat linkit.

### file-check

- `file-check` vertaa valvottujen tiedostojen tarkistussummia (sha256) hyväksyttyyn tilaan (`/var/lib/admin-audit/files.base`) ja näyttää lisätyt, muuttuneet ja poistetut tiedostot. Muutokset kirjataan tiedostoon `files.log`. Tietokannasta generoidut `data/users.lua`, `data/limits.lua` ja `data/debug.lua` eivät ole mukana — `check` varmistaa ne tietokantaa vastaan (`lua-drift`-varoitus); `data/safesearch.lua` sen sijaan pysyy valvottuna.
- `file-check accept` hyväksyy nykytilan. Aja se vasta, kun olet katsonut muutokset. Työnkulku: `deploy` → `file-check` → `file-check accept` → `check`.

### collect-evidence.mts

- Todisteiden keruu epäillyn murron jälkeen (koko ohje: `04-incident.md`). Skripti on repossa ja kulkee sen mukana myös palvelimelle, mutta hätätilanteessa käytetään Macilla olevaa kopiota, koska murtautuja on voinut muuttaa palvelimen kopiota.
- Käyttö: `scp` palvelimelle → `ssh -t … sudo node /tmp/collect-evidence.mts` → tulos `/dev/shm/evidence-*.tgz` ja `.sha256` → `rsync` Macille → tarkista tarkistussumma → poista palvelimelta.
- Tulos menee muistiin (`/dev/shm`), jotta tutkittavaa levyä ei muuteta. Palvelimen saa sammuttaa vasta, kun tarkistussumma täsmää Macilla.

### deploy: tarkistus ja palautus

1. Hakee uusimman `main`-haaran (tai annetun commitin).
2. Tarkistaa ennen kopiointia Node-version (sen on oltava 26) ja TypeScript-tiedostot (`node --check`), sudoers-tiedostot (`visudo -cf`), estolistojen rivit ja Pi-holen asetustiedoston.
3. Kopioi muuttuneet tiedostot, poistaa repossa poistettuja tiedostoja ja vanhoja linkkejiä (poistot listataan ennen vahvistusta), asettaa oikeudet ja tallentaa korvatut ja poistetut tiedostot kansioon `/var/lib/nxd-deploy/prev`.
4. Tarkistaa asetukset: `caddy adapt`, `dnsdist --check-config`, `unbound-checkconf`, `sshd -t`.
5. Jos tarkistus epäonnistuu: palauttaa vanhat tiedostot, eikä mitään käynnistetä uudelleen.
6. Muuten: ajaa jälkitoimet (apt-install ajaa apt-get updaten ja apt-get installin), lataa tai käynnistää muuttuneet palvelut uudelleen, päivittää linkit ja kirjaa ajon.

Palautus vanhaan versioon: `deploy <commit>`. Korjaa sen jälkeen `main` komennolla `git revert` (historiaa ei saa muuttaa, koska deploy päivittää `main`-haaran vain eteenpäin).

### dnsdist: data-tiedostot ja pääasetukset

- `users.lua`, `limits.lua`, `debug.lua` ja `safesearch.lua` luetaan uudelleen noin 3 sekunnin välein ilman uudelleenkäynnistystä.
- `dnsdist.conf` vaatii uudelleenkäynnistyksen, siksi manifestissa on `restart:dnsdist`. Caddy osaa ladata asetukset lennossa (`reload:caddy`).

### ovh-dyn.ts (DynHost)

- Seuraa kodin vaihtuvaa julkista IPv4-osoitetta ja päivittää OVH:lle `dns.nxd.fi`:n A-tietueen.
- Ajetaan 5 minuutin välein (`/etc/cron.d/nxd`).
- Viimeisin tulos: `/var/log/ovh-dyn.log`; muutokset ja virheet: `journalctl -t ovh-dyn`. `check` varoittaa, jos viimeisin ajo on yli 15 minuuttia vanha tai epäonnistui.

### SafeSearch-päivitys

- `safesearch-update.ts` hakee unboundilta SafeSearch-palvelimien osoitteet (Google, Bing, DuckDuckGo, YouTube).
- Ajetaan tunnin välein (minuutilla 17) ja kirjoittaa tiedoston `data/safesearch.lua`.
- dnsdist lukee tiedoston noin 3 sekunnin välein.

### Omat domainit (salli ja estä)

- Sallinta voittaa aina eston, millä tasolla tai listalla esto tahansa on.
- Tasot: profiili (`<käyttäjä> <profiili>`), käyttäjä (`<käyttäjä> all`) ja tili (`@<tili>`). Käyttäjä- ja tilitason sallinnat koskevat vain default- ja ads-profiileja, eivät kids- eikä security-profiileja.
- Ryhmät: `p_<käyttäjä>_<profiili>` (profiili), `ud_<käyttäjä>` ja `ua_<käyttäjä>` (käyttäjän estot ja sallinnat), `ad_<tili>` ja `aa_<tili>` (tilin estot ja sallinnat).
- Enintään 200 sääntöä ryhmää kohden.
- Komennot: `allow-domain`, `deny-domain`, `del-domain`, `show-domains`.
- `esimerkki.fi` = vain tämä nimi, `*.esimerkki.fi` = nimi ja kaikki alinimet.
- Säännöt elävät myös SQLite-tietokannan `own_domains`-taulussa: `allow-domain`, `deny-domain` ja `del-domain` kirjoittavat sekä Pi-holeen että tietokantaan (Pi-hole estää edelleen). `own-domains-import` kokoaa `gravity.db`:n uudelleen tietokantaan; Pi-holen hallinnassa tehdyt ylläpitäjän säännöt tulevat `service`-tason riveiksi syykirjoituksineen.

### Estolistojen päivitys (pihole -g)

- Neljästi päivässä: klo 05.40, 11.40, 17.40 ja 23.40 (`/etc/cron.d/nxd`).
- Lataa listat uudelleen (Hagezi, OISD, xRuffKez CTI sekä omat fi-scam, fi-ads ja fi-kids).
- Kymmenen minuuttia gravityn jälkeen (klo 05.50 jne.) `lists-update` lataa samat listat erikseen kansioon `/var/lib/nxd/lists/` (`<urlin tiiviste>.txt`) tulevaa CDB-suodatusta varten — Pi-hole hoitaa eston edelleen, tämä ei muuta sitä. Latausvirhe, verkosta tyhjänä tullut lista tai yli 50 % pienentynyt tulos säilyttää edellisen toimivan tiedoston (tyhjä oma lista on sallittu — repo hallitsee sen sisällön). Latauksen jälkeen listat käännetään `blocklist.cdb`-tiedostoksi versioidusti kansioon `/var/lib/nxd/bundle/`; jokainen tietokantakirjoitus päivittää vastaavasti `users.cdb`:n. Pi-hole estää edelleen; `why` ja `inspect` lukevat pakettia (`sudo bundle-build` tekee saman käsin).
- Ladattujen listojen kirjaus ja tila ovat tietokannan `lists`-taulussa: `lists-import` rakentaa taulun Pi-holen adlist-osoitteista, joten uusi estolista lisätään repossa `LIST_SOURCES`-luetteloon ja otetaan käyttöön `lists-import apply`-komennolla — pelkkä lisäys Pi-holen hallinnassa ei riitä.
- `check` varoittaa (`lists`), jos edellisestä päivityksestä on yli 12 tuntia, jonkun listan lataus on epäonnistunut tai lista on vanhentunut; `Lists`-rivillä näkyy `fetch onnistuneet/yhteensä`.

### Ylläpitäjän loki (admin audit)

- `rsyslog` kirjoittaa SSH-, sudo- ja kirjautumistapahtumat suoraan tiedostoon `/var/lib/admin-audit/auth.log` heti niiden tapahtuessa.
- Toimii parina `file-check`in kanssa: `auth.log` kertoo, kuka teki, ja `files.log` kertoo, mitä muuttui.

## 7. Tärkeimmät polut

- Skriptit ja asetukset: `/opt/nxd/dns/`
- Data (`users.lua`, `limits.lua`, `debug.lua`, `safesearch.lua`): `/opt/nxd/dns/data/`
- Tietokanta (tilit, käyttäjät, profiilit, rajat, debug-ajat, omat domainit, estolistat): `/var/lib/nxd/data.sqlite`
- Ladatut estolistat: `/var/lib/nxd/lists/`
- Deployn tila: `/var/lib/nxd-deploy/`
- Ylläpitäjän loki: `/var/lib/admin-audit/`
- Tilastot: `/var/lib/nxd-stats/`
- Julkinen sivu: `/srv/public-root/`
- Pi-hole: `/etc/pihole/`, `/etc/pihole/gravity.db`
- Caddy: `/etc/caddy/`, `/var/lib/caddy/`
- dnsdist: `/etc/dnsdist/`, `/run/dnsdist/`
- unbound: `/etc/unbound/`

### Lokit

- Pi-hole: `/var/log/pihole/pihole.log` (DHCP-tapahtumat ja virheet)
- Caddy: `/var/log/caddy/` (pääsyloki, noin vuorokausi)
- dnsdist: `/run/dnsdist/ratelimit.stats` (hylätyt kyselyt), kernel-loki `[DNSDIST-OUT]` (yhteysyritykset ulos)
- unbound: `journalctl -u unbound`
- Palomuuri: `journalctl -k | grep UFW`
- DynHost: `/var/log/ovh-dyn.log`, `journalctl -t ovh-dyn`
