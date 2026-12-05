# nxd.fi DNS – pikaopas

Nopea viite päivittäiseen ylläpitoon. Dokumentissa ei ole salaisia arvoja (DoH- tai DoT-nimiä, latauslinkkejä, avaimia).

| Tiedosto | Milloin | 
| ----- | ----- | 
| `01-manual.md` | tämä pikaopas: arkkitehtuuri, osat, komennot, työnkulut | 
| `02-reference.md` | tarkempi kuvaus: asetukset, tietomalli, suodatus, rajat, domain ja varmenteet, tietosuoja ja säilytysajat, ajastukset, julkinen sivu, repo ja `deploy`, tiedostoluettelo | 
| `03-troubleshooting.md` | jokin ei toimi: `check`-varoitukset, `why`, virheenkorjaustila, kun jokin osa kaatuu | 
| `04-incident.md` | epäilty murto: vaiheet, todisteiden keruu, salaisuuksien vaihto | 
| `05-recovery.md` | varmuuskopiot, palautus ja siirto uudelle koneelle | 
| `06-technologies.md` | taustalla olevat tekniikat (DNS, TLS, WireGuard, Linux) esimerkkien kanssa | 

## 1. Arkkitehtuuri

```
DoH  :443 *.dns /dns-query    → Caddy ──h2c + x-nxd-sni──→ dnsdist :8053 (profiiliosoite on portiton) ┐
DoT  :853  <nimi>.dns.nxd.fi  → Caddy (SNI, ei pura) --TLS + PROXY v2--→ dnsdist :8853 ────────┤
:443  sivu + profiilit + ACME → Caddy (HTTP/3)                                              │
Kotiverkko / VPN / loopback :53 ──────────────────────────────────────→ dnsdist :53  ┴→ unbound :5335 → juuripalvelimet → .fi → domainin nimipalvelin
                                                                                  └─ kun unbound ei vastaa → DNS4EU 86.54.11.1

dnsdist suodattaa itse CDB-paketista (/var/lib/nxd/bundle/); Pi-hole on poistettu
lopullisesti C2-vaiheessa.


```

**Rajoitukset kerroksittain:**

1. `ufw`, IP-osoitetta kohden (IPv6-protokollassa `/64`-lähdeverkkoa kohden): enintään `200` samanaikaista yhteyttä ja `120` uutta yhteyttä minuutissa (ei koske kotiverkkoa).

2. Caddy, yhteyttä kohden (web ja DoH:n `:443` `/dns-query`-polku): aikarajat (otsakkeet `10 s`, käyttämätön yhteys `2 min`).

3. `dnsdist`, kyselyjä sekunnissa: IP-osoite, profiili ja tilin yhteinen raja tässä järjestyksessä.

## 2. Osat

### 2.1 Caddy (web ja DoT-välittäjä)

**Mitä:** internetin HTTP-pää. Jakaa julkisen sivun ja iOS-profiilit, hoitaa ACME-toiminnot, välittää DoT-liikenteen `dnsdist`-palvelimelle SNI-nimen mukaan ja välittää profiilien DoH-liikenteen `dnsdist`-palvelimelle. DoH:n TLS päättyy Caddyyn — se välittää `/dns-query`-pyynnöt salaamattomana `h2c`-yhteytenä `dnsdist`-palvelimelle *loopback*-osoitteessa.

**Miten toimii:**

* Portti `443` (web ja DoH): julkinen sivu ja iOS-profiilit; ACME (Let's Encrypt, DNS-01); HTTP/3 (QUIC) — Caddy ilmoittaa siitä `alt-svc`-otsakkeella. *Wildcard*-nimissä `*.dns.nxd.fi` vain `/dns-query` (`GET`/`POST`, runko enintään `64 KB`) välitetään `dnsdist`-palvelimelle poolattuna `h2c`-yhteytenä (`127.0.0.1:8053`), ja asiakkaan SNI välittyy pyyntökohtaisena `x-nxd-sni`-otsakkeena tunnisteena — profiiliosoite `https://<nimi>/dns-query` on portiton, joten kaikki DoH-asiakkaat saapuvat tänne `:443`-porttiin. Muut *wildcard*-polut katkaistaan; tätä sivustoa ei lokiteta.

* Portti `853` (DoT): välittää TCP-yhteyden purkamatta TLS-salausta. Hyväksyy vain SNI-nimet `*.dns.nxd.fi` ja ohjaa ne `dnsdist`-palvelimelle (`127.0.0.1:8853`, `PROXY v2`).

* iOS-profiilit polusta `/p-<hex>/nxd_doh.mobileconfig` (kansio `/srv/profile`, ei välimuistia).

* Julkinen sivu osoitteessa `nxd.fi` kansiosta `/srv/public-root`, kun `public-page on` on käytössä. Sama sivusto välittää `POST /api/report` -pyynnöt API-palvelulle (`127.0.0.1:8080`) — ilmoituslomakkeen ainoa päätepiste.

* Kaikki muu: `abort`, eli yhteys katkaistaan vastaamatta.

* Ajetaan käyttäjänä `caddy`. Palomuuri sallii sille ulospäin TCP `443`- ja TCP `80`-yhteydet (ACME, OVH DNS-01 ja OCSP-kyselyt) sekä UDP- ja TCP-`53`-yhteydet nimipalvelimille (DNS-01-levitystarkistus); palveluporttien vastauspaketit hyväksytään, joten `[CADDY-OUT]`-merkintä tarkoittaa nyt aitoa uutta ulospäin suuntautuvaa yritystä.

**Tärkeimmät asetukset:**

* Hallinta-API Unix-soketissa `/run/caddy/admin.sock` (ei TCP-porttia).

* `/etc/caddy/Caddyfile`.

**Lokit:** `/var/log/caddy/` (pääsyloki, säilyy noin vuorokauden).

**Jos kaatuu:** DoT, julkinen sivu, iOS-profiilit ja profiilien DoH (`:443` `/dns-query`) eivät toimi (kotiverkon DNS toimii). `check` → `services`, `dot-test`.

### 2.2 `dnsdist` (tunnistus, suodatus ja rajat)

**Mitä:** ottaa vastaan kaikki kyselyt — DoH-liikenteen Caddyn `:443` `/dns-query`-välityksestä *loopback*-osoitteeseen `127.0.0.1:8053` `h2c`-yhteytenä (TLS päättyy Caddyyn; tunniste saapuu `x-nxd-sni`-otsakkeessa), DoT-liikenteen takapäässä `8853` (Caddy `:853` ohjaa tänne) ja pelkän DNS-liikenteen portissa `53` (*loopback*, kotiverkko `192.168.0.99`, VPN `10.233.34.1`). Tunnistaa profiilin, tarkistaa rajat, tekee suodatuspäätöksen CDB-paketista ja vastaa lasten profiilin hakukonekyselyihin SafeSearch-osoitteella. Pi-hole on poistettu.

**Miten toimii:**

* Ajetaan käyttäjänä `_dnsdist`. `ufw` estää sitä ottamasta yhteyksiä koneen ulkopuolelle (*owner*-sääntö); ainoa poikkeus on vararesolveri DNS4EU (`86.54.11.1`, UDP ja TCP portti `53`).

* Lukee versioidun CDB-paketin kansiosta `/var/lib/nxd/bundle/current/` (`blocklist.cdb`, `users.cdb`, `config.cdb`). Kun paketin versio vaihtuu, `dnsdist` lataa sen noin sekunnin sisällä ilman uudelleenkäynnistystä; ladattu versio kirjataan tiedostoon `/run/dnsdist/bundle.version`, jonka `check` vertaa levyn versioon (`Bundle`-rivi).

* DoH-kuuntelija (`127.0.0.1:8053`, vain *loopback*) puhuu salaamatonta HTTP/2-protokollaa (`h2c`) ja hyväksyy vain polun `/dns-query` — protokolla vain HTTP/2, HTTP/3 ei ole käytössä. Caddyn `:443` `/dns-query`-välitys saapuu tänne poolattuina yhteyksinä osoitteesta `127.0.0.1`; tunniste on pyyntökohtainen `x-nxd-sni`-otsake (asiakkaan SNI), ei yhteyskohtainen — siksi Caddy voi käyttää yhtä poolattua yhteyttä kaikille asiakkaille.

* *Wildcard*-varmenne (`/etc/dnsdist/tls/wildcard.{crt,key}` — `sync-dnsdist-cert` kopioi sen Caddyn varmenteesta) palvelee vain DoT-liikennettä `:8853`-portissa; DoH-polulla varmenne ei ole käytössä.

* Kyselyn käsittely:

  1. Lukee kysyjän IP-osoitteen — DoH-yhteydessä `X-Forwarded-For`-otsakkeesta, jonka Caddy asettaa `:443`-välityksessä (`dnsdist` luottaa siihen); pelkässä DNS-liikenteessä suoraan yhteydestä, DoT-yhteydessä Caddyn `PROXY v2` -otsakkeesta — ja tarkistaa IP-rajan.

  2. Tunnistaa profiilin DoH-yhteydessä `x-nxd-sni`-otsakkeesta ja DoT-yhteydessä TLS-SNI-nimestä — sama nimi on tunniste molemmille protokollille — tai pelkässä DNS-liikenteessä lähdeosoitteesta (`BINDS`-taulu: kotiverkko ja VPN → pääprofiili, TV-boksin `192.168.0.159/32` → oma profiili). Avain (pienillä kirjaimilla) löytyy `users.cdb`-tiedostosta.

  3. Tekee suodatuspäätöksen: omat sallinnat voittavat omat estot, ne voittavat estolistakategoriat; `blocklist.cdb` tarkistaa tarkan nimen ja ylemmät nimikkeet.

  4. Lasten profiili: vastaa hakukoneiden kyselyihin itse SafeSearch-osoitteella (`config.cdb` `safe/`).

  5. Tarkistaa rajat (*token bucket*): IP-osoite (koodin oletusarvo `50`, palvelimella `200`), profiili (oletusarvo `50`) ja tili (oletusarvo `150`).

  6. Tuntematon profiili tai ylitetty raja: vastaus on `REFUSED`.

* Välittää sallitun kyselyn suoraan `unbound`-palvelimelle (`127.0.0.1:5335`) — ECS-laajennusta ei enää käytetä. Jos `unbound` ei vastaa, kyselyt menevät vararesolverille DNS4EU (`86.54.11.1`). Vastauksessa tarkistetaan `CNAME`-kohteet: jos kohde on estolistalla, `dnsdist` muokkaa koko vastauksen estomuotoon (`0.0.0.0` tai `::`).

Estetty vastaus näyttää samalta kuin ennen: `0.0.0.0` (`A`) tai `::` (`AAAA`), joten `why` ja käyttäjät eivät huomaa eroa.

**Tärkeimmät asetukset:**

* `/etc/dnsdist/dnsdist.conf` (muutos vaatii uudelleenkäynnistyksen; `deploy` tekee sen).

* `/var/lib/nxd/bundle/current/` (luetaan automaattisesti version vaihtuessa).

* SafeSearch-osoitteet ovat tietokannan `safesearch`-taulussa ja päätyvät `config.cdb`-tiedostoon paketin rakenteen kautta — generoituja `.lua`-datatiedostoja ei enää ole (`C2-2` poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n; `safesearch.lua` poistui `4d D2`-vaiheessa).

* IP-rajan muutos (`rate-limit ip`) vaatii edelleen uudelleenkäynnistyksen (arvo luetaan `config.cdb`-tiedostosta käynnistyksessä).

* TCP- ja DoT-yhteyden joutilaraja on `30 s` (`setTCPRecvTimeout(30)`, oletusarvo `2 s`): tauolla oleva asiakas pitää yhteytensä eikä maksa uutta TCP- ja TLS-kättelyä.

**Lokit:** `/run/dnsdist/ratelimit.stats` (rajan takia hylättyjen kyselyjen laskurit), `/run/dnsdist/upstream` (resolverien tilat `unbound=up|down` ja `dns4eu=up|down` — `check` näyttää niistä `Resolver`-rivin ja `fallback`- sekä `fallback-down`-varoitukset), `/run/dnsdist/doh` (DoH-kyselymäärät minuuteittain — `check` näyttää niistä `DoH`-rivin), *kernel*-loki `[DNSDIST-OUT]` ja `[CADDY-OUT]` (estetyt yhteysyritykset ulos).

**Jos kaatuu:** kaikki DNS lakkaa — kotiverkko, VPN, DoH ja DoT. Tämä on nyt kaikkein kriittisin osa (ohjeet: `03-troubleshooting.md`).

### 2.3 `unbound` (oma rekursio)

**Mitä:** selvittää nimet itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset. Ei käytä ulkopuolisia resolvereita.

**Miten toimii:**

* Kuuntelee vain osoitetta `127.0.0.1:5335`, ja vain `dnsdist` käyttää sitä.

* Kysyy juuripalvelimelta, sitten esimerkiksi `.fi`-päätteen palvelimelta ja lopuksi domainin omalta nimipalvelimelta.

* DNSSEC: virheellinen allekirjoitus → `SERVFAIL`.

* Paikalliset nimet `mini`, `pi.hole` ja `*.lan` sekä `192.168.0.99`-osoitteen PTR-vastaus (käänteinen nimihaku) tulevat tiedostosta `local-names.conf` — ne vastataan paikallisena osoitteena `192.168.0.99` (Pi-holen `dns.reply.host` korvaantui tällä `C1`-vaiheessa).

* Kovennus: `hide-identity`, `hide-version`, `qname-minimisation`, `harden-below-nxdomain`, `use-caps-for-id`.

**Tärkeimmät asetukset:** `/etc/unbound/unbound.conf.d/` (`hardening.conf`, `resolver.conf`, `performance.conf`, `local-names.conf`; konekohtainen `host-threads.conf`, ei repossa — `num-threads` koneen ydinten määräksi).

**Lokit:** `journalctl -u unbound`.

**Jos kaatuu:** kyselyt siirtyvät vararesolverille DNS4EU (`86.54.11.1`) — palvelu jatkaa toimimassa, mutta paikalliset nimet (`mini`, `*.lan`, PTR) eivät ratkea, DNSSEC-tarkistus on DNS4EU-palvelimen varassa ja `check` varoittaa `fallback`-merkillä. Estot toimivat myös vararesolverin aikana, koska suodatus tehdään ennen välitystä. Jos molemmat taustapalvelut ovat alhaalla, kyselyt epäonnistuvat.

### 2.4 `ufw` (palomuuri)

**Mitä:** sallii vain tarvittavat portit, rajoittaa yhteyksiä IP-osoitetta kohden ja rajaa `dnsdist`- ja Caddy-palvelimien ulospäin suuntautuvaa liikennettä.

**Miten toimii:**

* Avoimet portit internetiin: `80` ja `443` (TCP), `443` (UDP, HTTP/3), `853` (TCP, DoT) ja `51820` (UDP, WireGuard).

* Tarkemmat säännöt: `/etc/ufw/before.rules` ja `before6.rules`.

* Yhteysrajat: enintään `200` samanaikaista yhteyttä IP-osoitetta kohden (TCP `80`, `443`, `853` ja UDP `443`; IPv6-protokollassa lasketaan `/64`-lähdeverkkoa kohden) ja `120` uutta yhteyttä minuutissa (TCP `443` ja `853` sekä UDP `443`).

* `dnsdist`- ja Caddy-palvelimien eristys: *owner*-säännöt estävät `_dnsdist`-käyttäjän ulospäin suuntautuvan liikenteen kokonaan lukuun ottamatta DNS4EU-vararesolveria (`86.54.11.1`, UDP ja TCP portti `53`) ja sallivat `caddy`-käyttäjälle TCP `443`- ja TCP `80`-yhteydet (ACME, OVH DNS-01 ja OCSP-kyselyt) sekä UDP- ja TCP-`53`-yhteydet nimipalvelimille (DNS-01-levitystarkistus); palveluporttien vastauspaketit hyväksytään, joten `[CADDY-OUT]`-merkintä tarkoittaa nyt aitoa uutta ulospäin suuntautuvaa yritystä. Estetyt yritykset kirjataan `[DNSDIST-OUT]`- ja `[CADDY-OUT]`-merkinnöillä.

**Komennot:** `sudo ufw status numbered` listaa säännöt.

**Lokit:** *kernel*-loki, esimerkiksi `journalctl -k | grep UFW`.

**Jos rikkoutuu:** jos säännöt eivät lataudu, `deploy` palauttaa edelliset säännöt. `check-ports` näyttää pudotetut yhteydet.

### 2.5 Node.js (TypeScript-ydin)

**Mitä:** Node.js `26` -ajoympäristö DNS-komentojen TypeScript-uudistusta varten. Kaikki DNS-komennot ajetaan TypeScript-tiedostoina Nodella; `bash`-versiot on poistettu (`S12`-vaiheessa). `deploy` itsessään on TypeScript-tiedosto ja tarkistaa TypeScript-tiedostojen syntaksin ja Node-version ennen kopiointia.

**Miten toimii:**

* Asennus NodeSourcen omasta `apt`-reposta; lähde, avain, pinnaus ja automaattinen päivityslupa ovat repossa kansiossa `server/apt/`.

* Debianin oma `nodejs` ohitetaan: NodeSourcen paketille on asetettu prioriteetti `600`.

* Päivitykset tulevat automaattisesti `unattended-upgrades`-palvelulla.

**Jos kaatuu:** `deploy` ei toimi, koska se vaatii Node `26`:n; TypeScript-komennot eivät myöskään toimi.

## 3. Komennot

### Tilit, käyttäjät ja profiilit

| Komento | Kuvaus | 
| ----- | ----- | 
| `add-account <sähköposti> [tunniste]` | luo tilin (tunniste luodaan, jos sitä ei anneta); oletusarvoisesti `5` käyttäjää, `20` profiilia ja yhteinen raja `150` kyselyä/s | 
| `show-accounts` | listaa tilit | 
| `show-account <tili>` | tilin tiedot | 
| `set-quota <tili> <käyttäjiä> <profiileja>` | muuttaa tilin käyttäjä- ja profiilimäärän ylärajat | 
| `del-account <tili>` | poistaa tilin (vain jos tilillä ei ole käyttäjiä) | 
| `add-user <tili> <nimi> [qps]` | luo käyttäjän ja sille `default`- ja `none`-profiilit (`none` ei suodata mitään) | 
| `show-users` | listaa käyttäjät | 
| `show-user <tili> <käyttäjä>` | käyttäjän tiedot | 
| `del-user <tili> <käyttäjä>` | poistaa käyttäjän; profiilien aiempien päivien uhkaestorivit poistuvat samalla | 
| `add-profile <tili> <käyttäjä> [profiili]` | lisää profiilin: `default`, `ads`, `threat`, `kids` tai `none` (ei suodatusta) | 
| `del-profile <tili> <käyttäjä> <profiili>` | poistaa profiilin (kysyy vahvistuksen); profiilin aiempien päivien uhkaestorivit poistuvat samalla; kieltäytyy, jos profiilin `u/<tili>/<käyttäjä>/<profiili>`-tunniste on sidottuna `dnsdist`-palvelimen asetuksissa (esim. TV-boksi) — poista ensin sidos `dnsdist.conf`-tiedostosta | 
| `show-profile <tili> <käyttäjä> <profiili>` | näyttää profiilin osoitteet (DoH, DoT, iOS-latauslinkki) | 
| `rotate-sni <tili> <käyttäjä> <profiili>` | vaihtaa jaetun DoT- ja DoH-tunnisteen (SNI) ja luo iOS-profiilin uudelleen — asenna se laitteelle uudelleen | 
| `rotate-download-path <tili> <käyttäjä> <profiili>` | vaihtaa iOS-profiilin latauspolun | 
| `update-profile <tili> <käyttäjä> <profiili>` | luo iOS-profiilin uudelleen ja allekirjoittaa sen | 
| `update-all-profiles` | luo kaikki iOS-profiilit uudelleen | 
| `set-stats <tili> <käyttäjä> on|off` | käyttäjän päiväsummat päälle tai pois päältä | 
| `set-threats <tili> <käyttäjä> on|off` | käyttäjän uhkaestojen kirjaus päälle tai pois päältä | 

### Omat domainit

| Komento | Kuvaus | 
| ----- | ----- | 
| `allow-domain <kohde> <domain>` | sallii nimen (`*.nimi` = alinimineen); kohde `<tili> <käyttäjä> <profiili>`, `<tili> <käyttäjä> all` tai `@<tili>`; `kids`- ja `threat`-profiili kysyy vahvistuksen `(y/n)` | 
| `deny-domain <kohde> <domain>` | estää nimen (kaikki profiilit) | 
| `del-domain <kohde> <domain>` | poistaa kohteen oman sallinnan ja eston | 
| `show-domains <kohde>` | näyttää kohteen omat säännöt (`<tili> <käyttäjä>` = kaikki tasot) | 

### Rajat

| Komento | Kuvaus | 
| ----- | ----- | 
| `rate-limit` | näyttää rajat ja hylättyjen kyselyjen määrät | 
| `rate-limit <kohde>` | näyttää yhden kohteen rajan | 
| `rate-limit <tili> <käyttäjä> <qps>` | käyttäjän jokaisen profiilin raja (`0` = ei rajaa) | 
| `rate-limit @<tili> <qps>` | tilin yhteinen raja | 
| `rate-limit ip <qps>` | raja IP-osoitetta kohden (`0` tallentuu `ip 0` -arvona = `1 000 000 qps` eli käytännössä ei rajaa; vaatii `dnsdist`-palvelimen uudelleenkäynnistyksen) | 

### Ylläpito

| Komento | Kuvaus | 
| ----- | ----- | 
| `deploy [status|dry-run|<commit>]` | vie repon muutokset palvelimelle; tarkistaa ja palauttaa vanhat tiedostot virheen sattuessa | 
| `file-check [accept]` | näyttää valvottujen tiedostojen muutokset tai hyväksyy nykytilan | 
| `sync-dnsdist-cert` | kopioi Let's Encrypt -varmenteen `dnsdist`-palvelimelle | 
| `wg-psk inventory` | näyttää jokaisen WireGuard-laitteen jaettavan avaimen (`PresharedKey`) tilan: konfiguraatiossa, avaintiedostossa ja laitteelle siirrettävässä asetuksessa — avaimia ei koskaan tulosteta | 
| `wg-psk rotate <laite>` | vaihtaa yhden WireGuard-laitteen jaettavan avaimen uuteen; vanha avain varastoidaan palautusta varten, ja laite saa uudet asetukset | 
| `wg-psk verify <laite>` | tarkistaa, että laitteen jaettu avain vastaa konfiguraatiota ja että laitteen kättely on tuore | 
| `wg-psk rollback <laite>` | palauttaa laitteen edellisen jaetun avaimen |
| `update-caddy [--build-only]` | kääntää Caddyn uudelleen (`xcaddy`) | 
| `build-public-page [tili käyttäjä]` | rakentaa julkisen sivun pohjasta (ilman argumentteja käyttäjälle `nxd/public`; muu käyttäjä vaatii ensin vahvistuksen `(y/n)`) | 
| `public-page on|off` | julkaisee julkisen sivun tai poistaa sen näkyvistä | 
| `sudo backup` | varmuuskopio USB-levylle (salattu); yöajastettu, käynnistettävissä myös käsin | 
| `commands` | listaa kaikki komennot | 
| `api-ctl <toiminto>` | API-palvelun käyttämä komento, joka tulostaa JSON-muodossa (`check`, `getAccount`, `getAccountUsers`, `getUser`, `getUsers`, `submitScan` — viimeinen on ilmoituslomakkeen taustalla); muut toiminnot kielletty | 
| `lists-update` | synkronoi `lists`-taulun `LIST_SOURCES`-luetteloon, lataa estolistat kansioon `/var/lib/nxd/lists/` ja päivittää `blocklist.cdb`-tiedoston (ajastettu neljästi päivässä) | 
| `bundle-build` | rakentaa käsin uuden CDB-versiopaketin kansioon `/var/lib/nxd/bundle/` (`blocklist.cdb` + `users.cdb` + `config.cdb`; `dnsdist` lukee tästä — manuaalinen ja korjauspolku, ajastukset ja tietokantakirjoitukset päivittävät jo) | 

### Valvonta

| Komento | Kuvaus | 
| ----- | ----- | 
| `check` | yleiskuva: palvelut, testikyselyt, varmenteet, varmuuskopiot, Caddy-päivitykset (`Updates`), kone | 
| `details` | tarkempi näkymä: päivän käyttö ja tietoturvatiedot | 
| `usage [päiviä]` | kyselyt ja estoprosentit tileittäin ja profiileittain (enintään `3 660` päivää) | 
| `why <tili> <käyttäjä> <profiili> <domain>` | kertoo, miksi nimi estetään tai sallitaan | 
| `inspect <tili> <käyttäjä> [profiili]` | näyttää käyttäjän CDB-tietueet (kategoriat, omat säännöt, `whitelist`-lohko, rajat) | 
| `debug-user <tili> <käyttäjä> [min|off]` | kirjaa käyttäjän kyselyt muistiin (oletusarvo `15 min`, enintään `60`) | 
| `debug-log <tili> <käyttäjä>` | näyttää virheenkorjauslokin reaaliajassa | 
| `live [sekuntia]` | reaaliaikainen liikenne ja tietoturvatapahtumat (oletusarvo `30 s`, vähintään `5 s`) | 
| `check-ports` | pudotetut yhteydet | 
| `scan-discover [ct|traficom|phishtank]` | hakee huijausnimiehdokkaita taustalla `crt.sh`-varmennetietokannasta, Traficomin RSS-syötteestä ja PhishTankin CSV-syötteestä ja lisää brändinimeä sisältävät nimet skannausjonoon (`background`-ryhmä); `cron` ajaa sitä tunneittain. Ei estä mitään automaattisesti | 
| `scan-domain <domain-tai-url>` | yksityinen, vain `root`-käyttäjän käyttämä huijausskannaus: hyväksyy pelkän isäntänimen tai koko URL-osoitteen, mutta tallentaa ja skannaa vain kanonisen isäntänimen pienillä kirjaimilla; URL-osoitteen käyttäjätieto (*userinfo*), polku, kyselymerkkijono ja fragmentti jätetään pois. Vahva `candidate`-arvio julkaisee automaattisesti `7` päivän pituisen eston `scan_entries`-tauluun; heikompi `review`-arvio merkitään vain tarkistettavaksi `scan-queue`-komennossa. Pysyvän eston saat `||nimi^`-rivillä tiedostossa `core/lists/custom/nxd-threat.txt` | 
| `scan-entries [add <domain> [brändiavain] [päivää] | remove <domain>]` | skannauksen määräaikaisten estojen hallinta, vain `root`-käyttäjälle: ilman argumentteja listaus, `add` lisää tai pidentää eston (oletusarvo `7 vrk`, sallittu `1–365`; virallisen brändidomainin tai sallitun listan nimen lisäys kielletään), `remove` poistaa — jokainen muutos rakentaa estolistan heti. Skannausputken automaattisesti lisäämät rivit (lähde `scan`) skannataan uudelleen ennen vanhenemista; käsin lisätyt (lähde `manual`) eivät. `add` merkitsee saman isäntänimen skannauksen käsitellyksi, joten se poistuu `scan-queue`-tarkistuslistalta | 
| `scan-queue [review <nimi>]` | näyttää yksityisen skannerin budjetin käytön, jonon tilan, mitatun ACU- ja dollarikulutuksen, tapausten määrän, joiden kulutus on tuntematon, aktiiviset `scan_entries`-estot sekä lähteistä löytyneet ehdokkaat ja arvioimattomat `candidate`- ja `review`-arviot — ei tulosta API-tunnisteita tai istuntojen täysiä URL-osoitteita; `review <nimi>` merkitsee arvion käsitellyksi | 
| `scan-reports [tunniste|latest]` | listaa skannaukset tai näyttää yhden raportin — lukee vain `/var/lib/nxd-scan/`-kansion tiedostoja eikä muuta mitään | 
| `reset-logs` | nollaa `check`-komennon laskurit | 

## 4. Vikatilanteet

| Osa | Kun se kaatuu | 
| ----- | ----- | 
| **Caddy** | DoT, julkinen sivu, iOS-profiilit ja profiilien DoH (`:443` `/dns-query`) eivät toimi (kotiverkon DNS toimii). `check` → `services`, `dot-test`, `doh-test`. | 
| **`dnsdist`** | Kaikki DNS lakkaa (kotiverkko, VPN, DoH ja DoT). `check` → `services`, `doh-test`, `dot-test`, `dns-test`. | 
| **`unbound`** | Kyselyt siirtyvät vararesolverille DNS4EU (`86.54.11.1`): paikalliset nimet (`mini`, `*.lan`, PTR) eivät ratkea ja `check` varoittaa `fallback`-merkillä (mahdollisesti myös `dnssec`). Estot toimivat. Jos molemmat taustapalvelut ovat alhaalla, kyselyt epäonnistuvat. | 
| **`ufw`** | Jos säännöt eivät lataudu, `deploy` palauttaa edelliset. `check-ports` näyttää pudotukset. | 

Huomautus: `check` testaa kaiken koneen sisältä. Se ei huomaa, jos julkinen IP-osoite on vaihtunut, reitittimen porttiohjaus on poikki tai vika on operaattorilla.

## 5. Tietosuoja

* **`dnsdist`:** ei pidä täyttä kyselylokia. Päiväsummat kyselyistä ja estoista profiileittain (`/var/lib/nxd-stats/VVVV-KK-PP.stats`). Profiilirivit säilyvät `90` päivää, koko palvelun summa (`_all`) pysyvästi. Jos uhkakirjaus on päällä, uhkaluokan (`threat`) estoista tallennetaan kellonaika, käyttäjä (muodossa `tili/käyttäjä`), profiili ja nimi tiedostoon `/var/lib/nxd-threats/<päivä>.log` (säilyvyys `90` päivää — sama siivous kuin tilastoissa). Kirjaus kytketään käyttäjäkohtaisesti komennolla `set-threats`; se on oletusarvoisesti pois päältä uusilla profiileilla. Muita nimiä tai IP-osoitteita ei tallenneta.

* **ECS:** ei käytössä enää — profiili tunnistetaan `dnsdist`-palvelimen sisällä, joten mikään keksitty tunniste ei lähde kyselyn mukana.

* **`unbound`:** `qname-minimisation` lähettää kullekin palvelimelle vain sen osan nimestä, jonka se tarvitsee.

* **`debug-user`:** ainoa tilanne, jossa haetut nimet tallennetaan. Ylläpitäjä käynnistää sen itse, enintään `60` minuutiksi, muistiin (`/run/nxd-debug`), enintään `5 000` riviä. Ei käytettävissä käyttäjälle `nxd/public`.

## 6. Työkalut ja toiminnot

### Varmuuskopiot

|  | `backup` (yöajastus ja käsin) | 
| ----- | ----- | 
| **Salaus** | `age` kvanttikestävälle `age1pq1`-vastaanottajalle; julkinen avain palvelimella, yksityinen avain vain koneen ulkopuolella | 
| **Kohde** | USB-levy `/mnt/backup/infra` | 
| **Ajastus** | joka yö noin klo `03.30` (`cron`); käynnistettävissä myös käsin | 
| **Säilytys** | `7` päivää levyllä | 

### `manifest` ja `links`

* **`server/manifest`:** kertoo, minne repon tiedostot menevät palvelimella. Rivi: `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Jälkitoimet: `none`, `reload:<palvelu>`, `restart:<palvelu>`, `ufw-reload`, `daemon-reload`, `apt-install:<paketti>` (esim. `nodejs` NodeSource-reposta).

* **`server/links`:** komentolinkit. Rivi: `/usr/local/bin/<komento>|<skriptin polku>`. `deploy` luo puuttuvat linkit. Rivin on oltava täsmällinen: linkin nimen on oltava suoraan `/usr/local/bin`- tai `/usr/local/sbin`-kansiossa ja kohteen `/opt/nxd/`-kansion alla — virheellinen rivi pysäyttää `deploy`-komennon ennen kopiointia. `deploy` listaa linkkimuutokset ennen vahvistuskysymystä.

### `file-check`

* `file-check` vertaa valvottujen tiedostojen tarkistussummia (`sha256`) hyväksyttyyn tilaan (`/var/lib/admin-audit/files.base`) ja näyttää lisätyt, muuttuneet ja poistetut tiedostot. Muutokset kirjataan tiedostoon `files.log`. Generoituja datatiedostoja ei enää ole valvotussa joukossa — `C2-2` poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n sekä niiden `lua-drift`-varmennuksen, ja `safesearch.lua` poistui `4d D2`-vaiheessa.

* `file-check accept` hyväksyy nykytilan. Aja se vasta, kun olet katsonut muutokset. Työnkulku: `deploy` → `file-check` → `file-check accept` → `check`.

### `collect-evidence.mts`

* Todisteiden keruu epäillyn murron jälkeen (koko ohje: `04-incident.md`). Skripti on repossa ja kulkee sen mukana myös palvelimelle, mutta hätätilanteessa käytetään Macilla olevaa kopiota, koska murtautuja on voinut muuttaa palvelimen kopiota.

* Käyttö: `scp` palvelimelle → `ssh -t … sudo node /tmp/collect-evidence.mts` → tulos `/dev/shm/evidence-*.tgz` ja `.sha256` → `rsync` Macille → tarkista tarkistussumma → poista palvelimelta.

* Tulos menee muistiin (`/dev/shm`), jotta tutkittavaa levyä ei muuteta. Palvelimen saa sammuttaa vasta, kun tarkistussumma täsmää Macilla.

### `deploy`: tarkistus ja palautus

1. Hakee uusimman `main`-haaran (tai annetun *commit*-tunnisteen).

2. Tarkistaa ennen kopiointia Node-version (sen on oltava `26`) ja TypeScript-tiedostot (`node --check`), `sudoers`-tiedostot (`visudo -cf`), estolistojen rivit.

3. Kopioi muuttuneet tiedostot, poistaa repossa poistettuja tiedostoja ja vanhoja linkkejä (poistot ja linkkimuutokset listataan ennen vahvistusta), asettaa oikeudet ja tallentaa korvatut ja poistetut tiedostot kansioon `/var/lib/nxd-deploy/prev`.

4. Tarkistaa asetukset: `caddy adapt`, `dnsdist --check-config`, `unbound-checkconf`, `sshd -t`.

5. Jos tarkistus epäonnistuu: palauttaa vanhat tiedostot, eikä mitään käynnistetä uudelleen.

6. Muuten: ajaa jälkitoimet (`apt-install` ajaa `apt-get update`- ja `apt-get install`-komennot), lataa tai käynnistää muuttuneet palvelut uudelleen, päivittää linkit ja kirjaa ajon. Jos jälkitoimi tai linkkivaihe epäonnistuu, se tallennetaan tiedostoon `/var/lib/nxd-deploy/pending`, ja seuraava `deploy` (sekä `deploy status`) listaa sen kohdassa `pending actions from the last failed deploy:` ja suorittaa sen uudelleen.

Palautus vanhaan versioon: `deploy <commit>`. Korjaa sen jälkeen `main`-haara komennolla `git revert` (historiaa ei saa muuttaa, koska `deploy` päivittää `main`-haaran vain eteenpäin).

### `dnsdist`: CDB-paketti ja pääasetukset

* `dnsdist` lukee datan versioidusta paketista `/var/lib/nxd/bundle/current/`: `blocklist.cdb` (estolistat), `users.cdb` (profiilit, omat säännöt, rajat, virheenkorjausajat) ja `config.cdb` (IP-raja `ip`, SafeSearch-osoitteet `safe/`, virheenkorjausajan avaimet `dbg/`, tilastotunnisteet `statkeys`).

* Kun versio vaihtuu (`current`-linkki osoittaa uuteen `v<n>`-kansioon), `dnsdist` lataa kaikki kolme tiedostoa uudelleen noin sekunnin sisällä ja kirjoittaa ladatun version tiedostoon `/run/dnsdist/bundle.version`. `check` näyttää `Bundle`-rivin ja varoittaa (`bundle`), jos ladattu ja levyllä oleva versio eroavat tai merkki puuttuu.

* Generoituja `.lua`-datatiedostoja ei enää ole — `C2-2` poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n, ja `safesearch.lua` korvautui tietokannan `safesearch`-taululla `4d D2`-vaiheessa (sen sisältö päätyy edelleen `config.cdb`-tiedostoon).

* `dnsdist.conf` vaatii uudelleenkäynnistyksen, siksi manifestissa on `restart:dnsdist`. Caddykin käynnistetään uudelleen (`restart:caddy`), koska `reload` ei lataa uusia `{env.*}`-arvoja.

### `ovh-dyn.ts` (`DynHost`)

* Seuraa kodin vaihtuvaa julkista IPv4-osoitetta ja päivittää OVH-palveluun `dns.nxd.fi`- ja `nxd.fi`-nimien `A`-tietueet (yhdellä jaetulla DynHost-tunnuksella, `/etc/ovh-dynhost.env`).

* Ajetaan `5` minuutin välein (`/etc/cron.d/nxd`).

* Viimeisin tulos: `/var/log/ovh-dyn.log` — yksi rivi kutakin nimeä kohden muodossa `<nimi> <vastaus>` (`good`/`nochg`); muutokset ja virheet: `journalctl -t ovh-dyn`. `check` varoittaa, jos viimeisin ajo on yli `15` minuuttia vanha tai jokin rivi epäonnistui.

### SafeSearch-päivitys

* `safesearch-update.ts` hakee `unbound`-palvelimelta SafeSearch-palvelimien osoitteet (Google, Bing, DuckDuckGo, YouTube).

* Ajetaan tunnin välein (minuutilla `17`) ja kirjoittaa osoitteet tietokannan `safesearch`-tauluun; muutos julkaisee samalla uuden `config.cdb`-version (`safe/`-avaimet) samassa pakettiversiossa, joka saapuu `dnsdist`-palvelimelle paketin kautta.

### Omat domainit (salli ja estä)

* Sallinta voittaa aina eston, millä tasolla tai listalla esto tahansa on.

* Tasot: profiili (`<tili> <käyttäjä> <profiili>`), käyttäjä (`<tili> <käyttäjä> all`) ja tili (`@<tili>`). Käyttäjä- ja tilitason sallinnat koskevat vain `default`- ja `ads`-profiileja, eivät `kids`- eivätkä `threat`-profiileja.

* Enintään `200` sääntöä kohdetta kohden (käyttäjä- ja tilitaso laskevat sallinnat ja estot erikseen, profiilitaso yhdessä).

* Komennot: `allow-domain`, `deny-domain`, `del-domain`, `show-domains`.

* `esimerkki.fi` = vain tämä nimi, `*.esimerkki.fi` = nimi ja kaikki alinimet.

* Säännöt elävät SQLite-tietokannan `own_domains`-taulussa, josta `dnsdist` tekee päätöksensä (kirjoitus tulee voimaan noin sekunnissa, kun `users.cdb` päivittyy).

### Estolistojen päivitys (`lists-update`)

* Neljästi päivässä: klo `05.50`, `11.50`, `17.50` ja `23.50` (`/etc/cron.d/nxd`). Pi-hole itsessään on poistettu `C2`-vaiheessa.

* `lists-update` lataa `lists`-taulun listat kansioon `/var/lib/nxd/lists/` (`<URL-osoitteen tiiviste>.txt`). Latausvirhe, yli `128 Mt` lataus (`list too large`), ei-`https`-uudelleenohjaus (`insecure redirect`), verkosta tyhjänä tullut lista tai edelliseen nimimäärään verrattuna alle kolmasosan kutistunut lista säilyttää edellisen toimivan tiedoston; omilla `file://`-listoilla ei ole kutistumisrajaa — repo hallitsee niiden sisällön. Latauksen jälkeen listat käännetään `blocklist.cdb`-tiedostoksi versioidusti kansioon `/var/lib/nxd/bundle/`; jokainen tietokantakirjoitus päivittää `users.cdb`- ja `config.cdb`-tiedostot samassa pakettiversiossa. `dnsdist` hakee uuden version sekunnin sisällä; `why` ja `inspect` lukevat samaa pakettia (`sudo bundle-build` tekee saman käsin).

* Ladattujen listojen kirjaus ja tila ovat tietokannan `lists`-taulussa: `lists-update` synkronoi taulun repon `LIST_SOURCES`-luetteloon joka ajolla (puuttuvat lisätään, poistuneet katoavat, kategoriat päivittyvät lataustilaa nollaamatta), joten uusi estolista lisätään vain `LIST_SOURCES`-luetteloon — seuraava ajo ottaa sen käyttöön.

* `check` varoittaa (`lists`), jos edellisestä päivityksestä on yli `12` tuntia, jonkun listan lataus on epäonnistunut tai lista on vanhentunut; `Lists`-rivillä näkyy `fetch onnistuneet/yhteensä`.

### Ylläpitäjän loki (*admin audit*)

* `rsyslog` kirjoittaa SSH-, `sudo`- ja kirjautumistapahtumat suoraan tiedostoon `/var/lib/admin-audit/auth.log` heti niiden tapahtuessa.

* Toimii parina `file-check`-komennon kanssa: `auth.log` kertoo, kuka teki, ja `files.log` kertoo, mitä muuttui.

## 7. Tärkeimmät polut

* Komennot: `/opt/nxd/commands/` (TypeScript-ydin `/opt/nxd/core/`)

* Asetukset ja data: `/opt/nxd/dns/`

* Data (käyttäjäprofiilien `uuid`-tilat): `/opt/nxd/dns/data/`

* Tietokanta (tilit, käyttäjät, profiilit, rajat, virheenkorjausajat, omat domainit, estolistat, SafeSearch-osoitteet): `/var/lib/nxd/data.sqlite`

* Ladatut estolistat: `/var/lib/nxd/lists/`

* Huijausskannausten jono, todisteet ja ehdotukset: `/var/lib/nxd-scan/` (vain `root`; operatiivista näyttöä, ei osa tilitilaa; ei kuulu varmuuskopiointiin tai palautukseen; jonossa odottavat rivit poistetaan `7 vrk` kuluttua, mutta skannaustuotoksilla ei ole automaattista siivousta tässä vaiheessa)

* `deploy`-komennon tila (viimeisin *commit*, edelliset tiedostot, kesken jääneet jälkitoimet `pending`): `/var/lib/nxd-deploy/`

* Ylläpitäjän loki: `/var/lib/admin-audit/`

* Tilastot: `/var/lib/nxd-stats/`, uhkaestot `/var/lib/nxd-threats/`

* Julkinen sivu: `/srv/public-root/`

* Caddy: `/etc/caddy/`, `/var/lib/caddy/`

* `dnsdist`: `/etc/dnsdist/`, `/run/dnsdist/`

* `unbound`: `/etc/unbound/`

* Devin API -tunnus ja yksityisen skannerin valinnaiset `SCAN_MAX_*`-budjettiavaimet: `/etc/devin-api.env` (`root`, oikeudet `600`, ei repossa eikä varmuuskopiossa)

### Lokit

* Caddy: `/var/log/caddy/` (pääsyloki, noin vuorokausi)

* `dnsdist`: `/run/dnsdist/ratelimit.stats` (hylätyt kyselyt), `/run/dnsdist/bundle.version` (ladattu paketti), `/run/dnsdist/doh` (DoH-määrät), *kernel*-loki `[DNSDIST-OUT]` ja `[CADDY-OUT]` (yhteysyritykset ulos)

* `unbound`: `journalctl -u unbound`

* Palomuuri: `journalctl -k | grep UFW`

* DynHost: `/var/log/ovh-dyn.log` (yksi `<nimi> <vastaus>` -rivi kutakin päivitettyä nimeä kohden), `journalctl -t ovh-dyn`