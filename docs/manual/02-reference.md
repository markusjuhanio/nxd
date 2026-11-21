# nxd.fi DNS – tarkempi kuvaus

nxd.fi DNS on salattu DNS-palvelu (DoH ja DoT), joka suodattaa mainoksia, seurantaa ja haitallisia sivustoja profiilikohtaisesti. Se pyörii yhdellä Debian-koneella (`mini`) kotiverkossa osoitteessa `dns.nxd.fi`. Tämä tiedosto kuvaa tarkemmin, mistä osista palvelu koostuu ja miten ne toimivat yhdessä. Lopussa on komentoviite ja tiedostoluettelo. Tekniikat on selitetty tiedostossa `06-technologies.md`.

Dokumentissa ei ole salaisia arvoja (DoH-polkuja, DoT-nimiä, latauslinkkejä, avaimia). Esimerkkiarvot kuten `a3f9c1_liisa` ovat keksittyjä.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).
## Arkkitehtuuri

Palvelu on ketju, jossa jokaisella osalla on yksi tehtävä: Caddy ottaa yhteydet vastaan, dnsdist tunnistaa kysyjän ja suodattaa CDB-paketin perusteella, unbound hakee vastauksen internetistä. Pi-hole on pysäytettynä (vaihe C1) — se jää asennettuna paluutien varalta, kunnes C2 poistaa sen. Vain Caddy ja WireGuard näkyvät internetiin.

```
laite ─DoH/DoT─> Caddy ─> dnsdist ─> unbound ─> juuripalvelimet
laite ─:53 (kotiverkko/VPN/loopback)───────────> dnsdist ─> unbound ─> …
```

DNS-kyselyn ketju · 6 kerrosta, 2 hylkäyskohtaa

| Osa | Rooli |
|---|---|
| Caddy | TLS ja varmenteet, päästää läpi vain oikeanmuotoiset DoH-polut, DoT-nimet ja latauslinkit, katkaisee muun, välittää asiakkaan IP:n (PROXY v2) |
| dnsdist | tunnistaa profiilin DoH-polusta, DoT-nimestä tai lähdeosoitteesta (:53 BINDS), nopeusrajat, suodatuspäätös CDB-paketista (omat sallinnat > omat estot > luokat), SafeSearch kids-profiilille, CNAME-tarkistus vastauksessa, tuntematon → REFUSED |
| Pi-hole (FTL) | pysäytetty C1-vaiheessa — asennettuna paluutien varalta kunnes C2 poistaa sen; sen DHCP korvautui reitittimen DHCP:llä |
| unbound | hakee vastaukset itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset |
| WireGuard (PiVPN) | VPN ylläpitoon (SSH ja Pi-holen hallinta vain sen tai kotiverkon kautta) |
| ufw | palomuuri: sallitut portit, yhteysrajat per IP, dnsdistin lähtevän liikenteen esto |
| OVH | domain nxd.fi, DNS-vyöhyke ja DynHost (kodin vaihtuva IP) |

**Portit internetiin:** TCP 80 (Caddy ohjaa HTTPS:ään), TCP 443 (DoH, profiilien lataus, julkinen sivu), UDP 443 (samat HTTP/3:lla), TCP 853 (DoT) ja UDP 51820 (WireGuard). Reititin ohjaa nämä miniin; muut portit päättyvät reitittimeen. Palomuuri (ufw) päästää kotiverkosta (192.168.0.0/24) ja VPN-liitännästä (wg0) kaikki portit, joten SSH (22) ja Pi-holen hallinta toimivat vain niistä eivätkä näy internetiin. Portti 53 on auki kotiverkon ja VPN:n liitännöissä (DNS laitteille) — dnsdist kuuntelee niissä C1-vaiheen jälkeen. UDP 67/68 ei enää tarvita minillä, koska reititin jakaa DHCP:n.

**Sisäiset portit:** dnsdist 8053 (DoH), 8853 (DoT) ja 53 (loopback) sekä unbound 5335.

**Laitteisto:** Samsung NF210 -kannettava, Debian 13 amd64 (BIOS legacy), Transcend SSD220S 120 GB, noin 2 GB muistia, kotiverkon osoite 192.168.0.99 (NetworkManager-profiili `wired`, staattinen IP, DNS 127.0.0.1). Reititin on taas kotiverkon DHCP-palvelin (C1:n jälkeen, koska Pi-holen DHCP sammui pysäytyksessä); se jakaa DNS:ksi `192.168.0.99` ja varaus pitää minin osoitteen paikallaan. Journald on muistissa (enintään 1 vrk) ja tlp hoitaa virranhallinnan.

## Kyselyn kulku

Kysely hylätään mahdollisimman aikaisin: Caddy katkaisee kaiken, mikä ei ole palvelun liikennettä, ja dnsdist hylkää tuntemattomat profiilit ja rajojen ylitykset ennen kuin unbound tekee mitään.

1. **Laite** kysyy salatusti: DoH (HTTPS, portti 443) tai DoT (TLS, portti 853). Osoitteessa on profiilin salainen osa: DoH:ssa polku `/dns-<hex>`, DoT:ssa palvelimen nimi `<hex>.dns.nxd.fi`.

1. **DNS ja reititin.** `dns.nxd.fi` osoittaa kodin julkiseen IP:hen (OVH DynHost). Reititin ohjaa portit miniin, ja ufw rajoittaa yhteyksien määrää per IP.

1. **Caddy.** DoH: Caddy purkaa TLS:n, tarkistaa polun muodon ja välittää pyynnön dnsdistille niin, että alkuperäinen polku kulkee otsakkeessa `X-Orig-Path`. DoT: Caddy ei pura salausta, vaan katsoo kättelyn SNI-nimen ja välittää yhteyden salattuna dnsdistille, jos nimi on muotoa `*.dns.nxd.fi`. Molemmissa yhteyden alkuun lisätään asiakkaan oikea IP (PROXY v2). Muu liikenne katkaistaan vastaamatta.

1. **dnsdist** (DoT:ssa purkaa ensin TLS:n) käy säännöt läpi järjestyksessä: IP-raja → profiilin tunnistus polusta, SNI:stä tai lähdeosoitteesta (BINDS) → suodatuspäätös CDB-paketista (omat sallinnat > omat estot > estoluokat) → kids-profiilille SafeSearch → käyttäjä- ja account-raja. Tuntematon profiili ja rajan ylitys saavat vastauksen REFUSED.



1. **unbound** vastaa välimuistista tai hakee nimen rekursiolla ja tarkistaa DNSSEC:n. Paikalliset nimet (`mini`, `pi.hole`, `*.lan`, PTR) vastataan suoraan `local-names.conf`:sta.

Vastaus kulkee samaa reittiä takaisin; dnsdist tarkistaa vastauksen CNAME-kohteet: jos kohde on estolistalla, koko vastaus korvataan estolla. Esimerkki: `a3f9c1_liisa`n default-profiili kysyy `ads.example.net`. dnsdist tunnistaa polusta profiilin, löytää nimen Hagezi PRO -luokasta (`ads`) `blocklist.cdb`:stä ja vastaa 0.0.0.0. unboundia ei kysytä lainkaan.

### Muut reitit

- **Kotiverkon laitteet** kysyvät dnsdistiltä suoraan portista 53 (reititin jakaa DHCP:llä osoitteen `192.168.0.99` DNS:ksi). Caddy ei ole mukana, ja suodatus tapahtuu `BINDS`-säännön määrittämällä pääprofiililla (`u/nxd_markus/default`) samojen luokkien perusteella.

  Jos kotiverkon laite tarvitsee omaa profiilia (esimerkiksi TV-boksi), tehdään käyttäjä (`add-user`) ja profiili, ja laitteen IP sidotaan dnsdistin `BINDS`-taulussa profiilin `u/<käyttäjä>/<profiili>`-tunnisteeseen (TV-boksi: `192.168.0.159/32` → `u/nxd_tv/default`, /24-sääntöä ennen). `del-profile` ja `del-user` kieltäytyvät poistamasta sidottua profiilia (`checkProfileBind` löytää tunnisteen asennetusta `dnsdist.conf`ista) — sidos poistetaan ensin asetuksesta. Asiakkaaksi sidotaan se laite, joka itse tekee DNS-kyselyt (esimerkiksi TV:hen kytketty boksi, ei TV).

- **Profiilin asennus:** iOS-profiili ladataan Caddyn kautta salaisesta polusta `/p-<hex>/nxd_doh.mobileconfig` (tiedostot kansiossa `/srv/profile`). Profiili toimii iOS:llä, iPadOS:llä ja macOS:llä. Profiilissa on PayloadScope = System, koska macOS 26 ja uudemmat hylkäävät DNS-profiilin muuten virheellä "VPN Service payload could not be installed" (-319); iOS ohittaa avaimen. Caddy lähettää latauksille otsikon Cache-Control: no-store, ettei selain tarjoa vanhaa profiilia välimuistista (profiilin päivityksen jälkeen lataa uusi ja tarkista, että tiedostossa on PayloadScope). Paikallinen nimi mini selviää kotiverkon osoitteeksi `192.168.0.99` (`local-names.conf`) DoH-profiilistakin huolimatta; Macin SSH-asetuksen HostName-IP on jäännös ennen tätä korjausta eikä sitä enää tarvita.

- **VPN:** WireGuard-tunneli (UDP 51820) tuo laitteen kotiverkkoon osoitteella 10.233.34.x.

## Komponentit

### Caddy

Caddy on verkkopalvelin ja käänteinen välityspalvelin (reverse proxy), joka hankkii ja uusii varmenteensa itse. Tämä Caddy on käännetty xcaddylla kahdella lisäosalla: **ovh** (DNS-haaste OVH:n API:lla wildcard-varmennetta varten) ja **layer4** (TCP-tason ohjaus DoT:lle). Siksi Caddy on apt:ssa pidossa (hold) ja päivitetään komennolla `update-caddy`, joka rakentaa uuden binäärin, validoi asetukset ja vaihtaa sen (minillä jopa 30 min).

Domain tulee ympäristömuuttujasta `DOMAIN` (`/opt/nxd/dns/config.env`, ladataan systemd-lisätiedostolla `caddy.service.d/domain.conf`). OVH:n API-avain ladataan samoin (`override.conf` → `/etc/caddy/ovh.env`). Caddy lukee nämä vain käynnistyessään.

```
{
    email markus@nxd.fi                  # Let's Encryptin yhteystieto
    admin unix//run/caddy/admin.sock    # hallinta vain soketissa
    servers {
        protocols h1 h2 h3               # HTTP/3 (QUIC) UDP 443:ssa
        timeouts {
            read_header 10s
            read_body 10s
            write 30s
            idle 2m
        }
    }
    layer4 {
        :853 {                           # DoT
            @dot tls sni *.{$DOMAIN}     # SNI on palvelun alinimi
            route @dot {
                proxy 127.0.0.1:8853 {
                    proxy_protocol v2    # + asiakkaan oikea IP
                }
            }
        }                                # muu SNI: yhteys katkeaa
    }
}

{$DOMAIN} {                              # dns.nxd.fi
    log { ... roll_keep_for 24h, roll_interval 1h }

    @doh path_regexp ^/dns-[0-9a-f]+$
    handle @doh {
        @dohother not method GET POST
        abort @dohother                  # DoH käyttää vain GET:iä ja POST:ia
        request_body {
            max_size 64KB                # DNS-viesti on enintään 64 kt
        }
        rewrite * /dns-query             # dnsdistin kuuntelema polku
        reverse_proxy 127.0.0.1:8053 {
            header_up X-Orig-Path {http.request.orig_uri.path}
            transport http {
                versions h2c             # HTTP/2 ilman TLS:ää
                proxy_protocol v2
            }
        }
    }

    @prof path_regexp ^/p-[0-9a-f]+/nxd_doh\.mobileconfig$
    handle @prof {
        root * /srv/profile
        @noprof not file
        abort @noprof                    # tuntematon latauspolku: ei 404:ää
        header Content-Type application/x-apple-aspen-config
        header Cache-Control "no-store"
        file_server
    }

    import /etc/caddy/public-root.caddy  # julkinen sivu, kun päällä
    handle {
        abort                            # kaikki muu katkaistaan
    }
}

*.{$DOMAIN} {
    tls {
        dns ovh { ... }                  # wildcard-varmenne DNS-haasteella
    }
    abort
}
```

Caddy käyttää ensimmäistä `handle`-lohkoa, jonka ehto (matcher) osuu; viimeinen `handle { abort }` ottaa kaiken muun. `abort` sulkee yhteyden vastaamatta mitään, joten skanneri ei näe edes HTTP-virhekoodia. Wildcard-lohko on olemassa vain, jotta Caddy hankkii varmenteen `*.dns.nxd.fi`; sama varmenne kopioidaan dnsdistille DoT:ta varten. Polkujen hex-osan pituutta ei ole rajattu. DoH-polussa muut metodit kuin GET ja POST katkaistaan, ja yli 64 kt:n runko saa vastauksen 413. Latauspolku, jota vastaavaa tiedostoa ei ole, katkaistaan samoin kuin muutkin tuntemattomat polut, joten 404-vastauksesta ei voi päätellä polkumuodon olemassaoloa.

### dnsdist

dnsdist on DNS-kuormantasaaja ja -suodatin (PowerDNS). Versio 2.1 asennetaan PowerDNS:n omasta reposta (`trixie-dnsdist-21`; lähde ja pinnaus repossa `server/apt/`, avain `/etc/apt/keyrings/dnsdist-21-pub.asc`), koska Debianin 1.9 on PowerDNS:n tuessa EOL 21.7.2026 alkaen. Asetukset ovat edelleen Luaa, ei YAMLia: logiikka (käyttäjät, rajat, tilastot, debug, SafeSearch) on Lua-funktioita. 2.1 etsii ensin `dnsdist.yml`:ää ja käyttää `dnsdist.conf`:ia, kun sitä ei ole; paketin mallitiedostot `*-dist` jäävät käyttämättä. Tietoturvapäivitykset tulevat unattended-upgradesilla (`/etc/apt/apt.conf.d/52unattended-dnsdist`, origin `PowerDNS`, codename `trixie-dnsdist-21`). Sen asetukset (`/etc/dnsdist/dnsdist.conf`) ovat Lua-ohjelmaa, joten profiilin tunnistus ja rajat ovat tavallista koodia. Se ajetaan käyttäjänä `_dnsdist` (systemd `override.conf`), ja palomuuri estää sitä ottamasta yhteyttä koneen ulkopuolelle.

**Tärkeimmät tehtävät:**
- **PROXY v2 -purkaminen:** Caddy lisää DoH- ja DoT-yhteyksiin PROXY v2 -otsakkeen, joka sisältää asiakkaan oikean IP-osoitteen. dnsdist purkaa tämän otsakkeen ensimmäisenä vaiheena.
- **Profiilin tunnistus:** DoH-kyselystä `X-Orig-Path`-otsakkeesta, DoT-kyselystä SNI-nimestä (pienillä kirjaimilla), pelkästä DNS:stä lähdeosoitteesta (`BINDS`-taulu täyttää `u/<käyttäjä>/<profiili>`-avaimen). Jos profiilia ei löydy, vastaus `REFUSED`.
- **Suodatuspäätös CDB:stä:** `blocklist.cdb` etsii nimen tarkasti ja sen ylemmät nimikkeet; `users.cdb` antaa profiilin luokkapeitteen ja omat säännöt. Järjestys: oma sallinta > oma esto > profiilin luokat. Estetty vastaus `0.0.0.0` (A) tai `::` (AAAA). CNAME-kohde tarkistetaan vastauksessa — estetty kohde muuttaa koko vastauksen estomuotoon.
- **Rajoitukset:** token bucket -rajat järjestyksessä IP-osoite (`config.cdb` `ip`), profiili ja tili. Profiilin raja asetetaan käyttäjälle ja koskee jokaista sen profiilia erikseen. Ylitys → `REFUSED`.
- **SafeSearch:** Kids-profiilissa vastaa hakukoneiden kyselyihin suoraan SafeSearch-palvelimen IP-osoitteella (`config.cdb` `safe/<kohde>`, dnsdistin `DNSAction.Spoof`).
- **Päiväsummat ja uhkaestot:** kyselyt ja estot kirjataan profiilikohtaisesti (`/var/lib/nxd-stats/`); threat-luokan osumat lisäksi tiedostoon `/var/lib/nxd-threats/<päivä>.log`.
- **Pakettivahti:** `maintenance()` vertaa `current/MANIFEST`:in versiota joka sekunti, lataa kaikki kolme CDB:tä uudelleen version vaihtuessa ja kirjoittaa version tiedostoon `/run/dnsdist/bundle.version` (`check` → `Bundle`).

```
addDOHLocal("127.0.0.1:8053", ...)              -- DoH Caddylta (h2c + PROXY v2)
addTLSLocal("127.0.0.1:8853", crt, key, ...)    -- DoT, dnsdist purkaa TLS:n
addLocal("127.0.0.1:53")                         -- loopback
addLocal("192.168.0.99:53")                      -- kotiverkko
addLocal("10.233.34.1:53")                       -- VPN

BINDS: 127.0.0.0/8 + 192.168.0.0/24 + 10.233.34.0/24 → u/nxd_markus/default
        192.168.0.159/32 (tv-boksi) → u/nxd_tv/default  -- ennen /24:ää

newServer({address="127.0.0.1:5335"})            -- unbound (ECS:iä ei enää lisätä)
```

- **Tiedostot ajon aikana:** dnsdist lukee kolmea `newCDBKVStore`-tiedostoa: `/var/lib/nxd/bundle/current/blocklist.cdb`, `users.cdb` ja `config.cdb` (päivitys version vaihtuessa, ei tiedoston ajankohdan perusteella). `.lua`-data-tiedostoja se ei enää lue — ne generoidaan edelleen tietokannasta paluutietä varten. Profiilien ja rajojen muutokset toimivat ilman uudelleenkäynnistystä paketin kautta. IP-rajan muutos ja varmenteen vaihto käynnistävät dnsdistin uudelleen.

- **DoT-varmenne:** dnsdist lukee kopion (`/etc/dnsdist/tls/`) vain käynnistyessä. `sync-dnsdist-cert` kopioi Caddyn uusimman varmenteen ja käynnistää dnsdistin uudelleen (cron sunnuntaisin).

- **Laskurit:** rajaylitykset kirjoitetaan noin 10 s välein tiedostoon `/run/dnsdist/ratelimit.stats` (ei kyselyjen sisältöä); ne nollautuvat uudelleenkäynnistyksessä.

- **Päiväsummat:** dnsdist laskee jokaisen kyselyn profiilin kyselyihin ja estopäätökset (pyyntöhetken esto tai vastauksen CNAME-kohde) estoiksi. Estetty on A-vastaus `0.0.0.0` tai AAAA-vastaus `::` (sama estomuoto kuin Pi-holen `NULL`-menetelmä); dnsdist lukee vastauksen tavut jäsentimellä (`getContent`, `newDNSPacketOverlay`). Luvut pidetään muistissa ja kirjoitetaan minuutin välein ja keskiyöllä tiedostoon `/var/lib/nxd-stats/VVVV-KK-PP.stats`, rivit muotoa `käyttäjä/profiili kyselyt estetyt`, sekä koko palvelun summa `_all`. Uudelleenkäynnistyksessä päivän luvut luetaan tiedostosta. SafeSearch-vastaukset ja rajan takia hylätyt kyselyt eivät ole mukana. Käyttäjä, jonka `stats=false` (`set-stats <user> off`), lasketaan vain summaan `_all`. Tiedostoissa ei ole domaineja, kellonaikoja eikä IP-osoitteita. Threat-luokan estot kirjataan erikseen `/var/lib/nxd-threats/<päivä>.log`-tiedostoon (`HH:MM:SS käyttäjä profiili nimi`) ja säilyvät 90 vrk.

  Esimerkki tiedostosta `2026-11-05.stats`:

  ```
  nxd_markus/default 4210 512
  nxd_public/ads 380 41
  _all 4590 553
  ```

- **CDB-käyttäytymistesti:** repo sisältää erillisen testauskonfiguraation `server/dnsdist/test-cdb.conf`, jota ei asenneta `/etc/dnsdist`:iin. Se sidotaan vain silmukkaan (`127.0.0.1:39553`) ja ajetaan käsin (`dnsdist --supervised`). Se todistaa ne CDB-käyttäytymiset, joihin tuleva estolistan generaattori (tiekartta 2b) nojaa: osuman etsintä tarkimmasta osumasta ylöspäin, `reload()`-kutsu vanhemman muokkausajan omaavalle tiedostolle ja rikkinäisen tiedoston vaikutus. Testitiedostot kirjoittaa `cdb-fixture.ts`.

### Pi-hole (pysäytettynä — C1)

**pihole-FTL** on pysäytetty (`systemctl disable --now pihole-FTL`): se ei ole enää kyselypolussa eikä sen DHCP jaa osoitteita — reititin hoitaa sen. Asennus, `gravity.db`, ryhmät ja asiakkaat jäävät paikalleen, jotta C1-vaiheen aikana voi palata vanhaan tilaan (dnsdist pysäytetään, Pi-hole käynnistetään, deploy vanhasta commitista). C2-vaiheessa osa poistetaan kokonaan.

- **Gravity** ei enää ajaudu (`pihole -g` poistettiin ajastuksesta); listojen ainoa lähde on `lists-update` → `blocklist.cdb`. Paluun yhteydessä gravity-rivi palautetaan deploylla.

- **Ryhmät** määräävät, mitkä listat ja omat säännöt ovat käytössä. **Asiakkaat** (clients) ovat IP-osoitteita, tässä profiilien ECS-osoitteita, ja jokainen kuuluu ryhmään. Skriptit luovat asiakasrivin jokaiselle profiilille (kommenttina käyttäjä/profiili); `sync-pihole-clients` korjaa rivit.

- **API:** skriptit käyttävät Pi-holen API:a sovellussalasanalla (`data/pihole-api.pass`, root 600; apuskripti `core/pihole/api.ts`). Sovellussalasana ohittaa 2FA:n tarkoituksella. Ryhmien ja listojen massamuutokset tehdään suoraan SQL:llä: `sudo pihole-FTL sqlite3 /etc/pihole/gravity.db "..."`.

- **Asetukset:** anonyymi tila (`misc.privacylevel 3`): kyselyjä ei tallenneta tietokantaan eikä näytetä kyselylokissa, vain nimettömät kokonaislaskurit pidetään muistissa. Tekstiloki pois (`dns.queryLogging false`). Kyselytietokanta kokonaan pois käytöstä (`database.maxDBdays 0`). Välimuisti 65 536 nimeä (`dns.cache.size`, oletus 10 000). Palvelimen oma nimi (`mini`, `pi.hole` ja `.lan`-muodot) vastataan aina LAN-osoitteella (`dns.reply.host.force4 true`, `dns.reply.host.IPv4 192.168.0.99`). Oletuksena Pi-hole vastaa sen liitännän osoitteella, josta kysely tuli, ja DoH- ja DoT-kyselyt tulevat dnsdistiltä loopbackin kautta, joten Mac sai osoitteen 127.0.0.1 eikä `ssh mini` toiminut. Pi-hole v6 lukee asetukset vain tiedostosta `pihole.toml`; vanhaa `pihole-FTL.conf`-tiedostoa ei lueta, joten asetukset ovat repossa tiedostossa `server/pihole/settings` (avain ja arvo riveittäin), ja deploy asettaa ne komennolla `pihole-FTL --config`. `pihole.toml` ei ole repossa, koska siinä on salasanatiivisteet ja Pi-hole kirjoittaa siihen itse. Varmuuden vuoksi myös tekstilokin tyhjennys keskiyöllä (`/etc/logrotate.d/pihole`: daily, rotate 0; tarkista Pi-holen päivityksen jälkeen). Pi-holen oma DNSSEC pois (unbound validoi). Koska historiaa ei ole, kyselyjen määrät lasketaan dnsdistissä (ks. dnsdist → Päiväsummat).

### unbound

unbound on rekursiivinen resolveri, joka kuuntelee vain osoitetta 127.0.0.1:5335 ja jota käyttää vain dnsdist. Se validoi DNSSECin. Välimuisti ja suorituskyky (`/etc/unbound/unbound.conf.d/performance.conf`): välimuistit 100 Mt (viestit) ja 200 Mt (tietueet), vanhentuneen vastauksen tarjoaminen enintään vuorokauden (`serve-expired`), TTL vähintään 5 min, DNSSEC-avainten ennakkohaku (`prefetch-key`). Mitattu 9.11.2026: välimuistista noin 3 ms, täysi rekursio noin 100 ms. Kovennukset (`/etc/unbound/unbound.conf.d/hardening.conf`): `hide-identity` ja `hide-version` (ei paljasta itseään), `qname-minimisation` (kertoo kullekin nimipalvelimelle vain sen osan nimestä, jonka se tarvitsee) ja `harden-below-nxdomain` (olemattoman nimen alinimetäkin pidetään olemattomina). Paikalliset nimet (`mini`, `pi.hole`, `*.lan` ja `192.168.0.99`:n PTR) vastataan tiedostosta `local-names.conf` (`local-zone`/`local-data` + `local-ptr`), joka korvasi Pi-holen `dns.reply.host`-asetuksen C1-vaiheessa. ECS:ää ei enää käytetä — profiili tunnistetaan dnsdistin sisällä.

## Tietomalli

Malli on kolmitasoinen: **account → käyttäjä → profiili**. Suodatus ja tunnistus tapahtuvat profiilin tasolla; käyttäjä ja account kokoavat profiileja rajoja ja hallintaa varten.

| Taso | Mikä | Tunniste | Säilytys |
|---|---|---|---|
| Account | asiakas, esim. perhe; yhteyssähköposti, enimmäismäärät (oletus 5 käyttäjää, 20 profiilia), yhteinen nopeusraja (oletus 150 qps) | lyhyt id, esim. `a3f9c1` | `accounts`-taulu tietokannassa `/var/lib/nxd/data.sqlite` (yhteinen nopeusraja `limits`-taulussa) |
| Käyttäjä | henkilö accountin alla; nopeusraja per profiili (oletus 50 qps) | `<account>_<nimi>`, esim. `a3f9c1_liisa` | `users`-taulu tietokannassa `/var/lib/nxd/data.sqlite` (nopeusraja `limits`-taulussa; `data/users.lua` ja `data/limits.lua` generoidaan) |
| Profiili | yksi suodatusasetus: `default`, `ads`, `security`, `kids` tai `none` (vain erikseen) | käyttäjä + profiilin nimi | `profiles`-taulu tietokannassa `/var/lib/nxd/data.sqlite` (`data/users.lua` generoidaan) |

Tietokanta `/var/lib/nxd/data.sqlite` (vain root) on ainoa auktoriteetti. Jokainen muutos on yksi transaktio: se kirjaa rivin ylläpitolokiin `data.log` ja generoi dnsdistin lukemat `.lua`-tiedostot (`users.lua`, `limits.lua`, `debug.lua`) uudelleen — komennot eivät koskaan kirjoita niitä suoraan (omat domainit `own_domains`-taulussa ovat poikkeus: ne eivät generoi `.lua`-tiedostoa, vaan dnsdist päättää niistä `users.cdb`-tietueen omista säännöistä — `gravity.db` säilyy vain paluutietä varten). `check` varoittaa (`lua-drift`), jos jokin tiedosto eroaa tietokannasta, ja `sudo data-import republish` kirjoittaa ne uudelleen. `data-import` rakentaa tietokannan `.lua`-tiedostoista, tilit lukuun ottamatta — ne ovat vain tietokannassa; omat domainitkaan eivät tule `.lua`-tiedostoista, vaan niiden lähde on `gravity.db` (`own-domains-import`). Estolistojen kirjaus (`lists`-taulu: url, kategoria, latausaika, nimimäärä, virhe) täydennetään `lists-import`-komennolla `gravity.db`:n adlist-osoitteista ja `lists-update` ylläpitää sen lataustilaa; se ei generoi `.lua`-tiedostoja. Samasta datasta rakennetaan CDB-tiedostot versioituun pakettiin `/var/lib/nxd/bundle/` (roadmap 2b A4 + C1): `blocklist.cdb` (nimi → luokkapeite) jokaisen `lists-update`-ajon jälkeen ja `users.cdb` + `config.cdb` samassa pakettiversiossa jokaisen tietokantakirjoituksen jälkeen — `users.cdb`:n avaimet ovat DoH-polku, DoT-SNI ja `u/<käyttäjä>/<profiili>`-tunniste (BINDS-lähdeosoitteet), ja `config.cdb` kantaa `ip`-, `safe/<kohde>`-, `dbg/<käyttäjä>`- ja `statkeys`-avaimet. dnsdist tekee päätöksensä suoraan paketista; `why` ja `inspect` lukevat samaa.

- Alaviiva on varattu erottimeksi, joten se ei ole sallittu account- eikä käyttäjänimissä. Komennot hyväksyvät pelkän nimen (`liisa`), jos se on yksikäsitteinen — myös `del-user`.

- `add-user` luo automaattisesti profiilin `default`. Muut lisätään komennolla `add-profile`. Määrärajan täytyttyä luonti kieltäytyy. Accountia ei voi poistaa ennen sen käyttäjiä.

- Julkisen sivun profiilit kuuluvat käyttäjälle `nxd_public` (account `nxd`).

### Mitä profiilille luodaan

| Osa | Muoto | Käyttö |
|---|---|---|
| DoH-polku | /dns-<16 hex> | iPhone-profiili, selaimet |
| DoT-nimi | <16 hex>.dns.nxd.fi | Androidin Yksityinen DNS |
| Latauspolku | /p-<16 hex>/nxd_doh.mobileconfig | iOS-profiilin asennus |
| ECS-osoite | 10.X.Y.Z | Pi-holen asiakas, joka kuuluu profiilin ryhmään |
| Pi-hole-asiakasrivi | ECS-osoite + kommentti käyttäjä/profiili | ryhmän valinta, tilastot |
| iOS-profiilin UUID | data/profiles/<käyttäjä>-<profiili>.uuid | sama tunniste uusissa versioissa |
| PayloadScope | System | macOS 26+ vaatii tämän, jotta DoH-profiili asentuu; iOS ohittaa avaimen |
| AllowFailover | kids: avain jätetty pois, muut: true | iOS/macOS 26+ ("Salli vaihto varajärjestelmään"): kun palvelin ei vastaa, laite saa käyttää verkon tavallista DNS:ää (ei suodatusta). Kids ei, jotta suodatus ei putoa pois huomaamatta (avain jätetään pois, koska iOS 26 näytti eksplisiittisen `false`-arvon kohdalla "Kyllä", puuttuvan avaimen kohdalla "Ei"). Vanhemmat versiot ohittavat avaimen. Muutos tulee laitteelle vasta, kun profiili asennetaan uudelleen |

`users.lua` generoidaan tietokannasta jokaisen muutoksen jälkeen (paluutien varalta). dnsdist rakentaa hakunsa `users.cdb`:n tietueista: avaimina DoH-polku, DoT-SNI ja `u/`-tunniste.

### Salaiset tunnisteet

DoH-polku, DoT-nimi ja latauspolku ovat profiilin ainoa "salasana": kuka tahansa, jolla on arvo, voi käyttää profiilia. Ne luodaan `crypto.randomBytes`-funktiolla (8 satunnaista tavua = 16 heksamerkkiä = 2^64 vaihtoehtoa). Arvaaminen ei ole realistista, koska IP-raja päästää läpi vain 200 yritystä sekunnissa. Todellinen riski on vuoto (kuvakaappaus, jaettu linkki, lokit), joten vuotanut arvo vaihdetaan `rotate-*`-komennolla ja profiili asennetaan uudelleen.

DoT-nimi on heikompi salaisuus kuin DoH-polku: se kulkee TLS-kättelyssä salaamattomana (SNI), joten esimerkiksi vieraan wifin ylläpitäjä voi nähdä sen. DoH-polku kulkee salatun yhteyden sisällä. Caddyn pääsyloki sisältää polut (enintään 24 h, vain root).

### Profiilinumerointi (entinen ECS-osoitteisto `10.X.Y.Z`)

Ennen C1:tä dnsdist lisäsi kyselyyn profiilin ECS-osoitteen (`10.X.Y.Z/32`), josta Pi-hole valitsi ryhmän — sitä ei enää tehdä, koska päätös tehdään dnsdistin sisällä. Numerointi säilyy `users.cdb`:n `profileNo`-kentässä: X (200–232) ja Y (1–254) yksilöivät käyttäjän, Z (1–254) profiilin. Alue riittää noin 8 000 käyttäjälle (33 × 254), joilla kullakin enintään 254 profiilia. VPN käyttää aluetta 10.233.34.x, joten se ei törmää. `who-ecs`-komento kertoo yhä, mihin käyttäjään numero kuuluu.

### Profiilin jakelu laitteille

`show-profile <käyttäjä> <profiili>` tulostaa kolme asennustapaa: iPhonen latauslinkin, Androidin DoT-nimen ja selaimen DoH-osoitteen. iOS-profiili (`nxd_doh.mobileconfig`) sisältää DoH-osoitteen valmiina. Sen nimi iPhonessa on `nxd.fi – <Nimi> (<Profiili>)` (esimerkiksi nxd.fi – Liisa (Kids); nimet isolla alkukirjaimella, default näkyy nimellä Recommended, account-tunnus ei näy; muodostetaan update-profile.ts:ssa), ja tunniste `fi.nxd.dns.<account>.<käyttäjä>.<profiili>` pysyy samana, joten uuden version asennus päivittää vanhan eikä tee kaksoiskappaletta. `update-all-profiles` rakentaa kaikki profiilit uudelleen sunnuntaisin.

## Suodatus

Profiili määrää estoluokkien joukon (`PROFILE_CATEGORY_SETS`), ja CDB-päätös käyttää vain niitä luokkia. Ennen C1:tä sama asetus oli Pi-hole-ryhmänä; profiilin vaihto on edelleen pelkkä asetusmuutos — palvelimiin ei tarvitse koskea.

| Profiili | Pi-hole-ryhmä (historiaa) | Luokat | Estää |
|---|---|---|---|
| default | Default | ads, threat | mainokset, seuranta, ponnahdusmainokset, haittaohjelmat, kalastelu, huijaukset |
| ads | ads | ads | mainokset ja seuranta |
| security | security | dyndns, threat | haittaohjelmat, kalastelu, huijaukset, dynaamisen DNS:n väärinkäyttö |
| kids | kids | kaikki kahdeksan | kuten default + aikuissisältö, uhkapelit, piraattisivut, DNS/VPN-ohitukset; lisäksi SafeSearch |
| none (ja tuntematon) | none | — | ei mitään |

`default`-profiilia vastaava joukko (`ads` + `threat`) koskee myös kotiverkon ja VPN:n laitteita `BINDS`-säännön kautta.

### Estolistat

| Lista | Estää | Ryhmät |
|---|---|---|
| Hagezi PRO | mainokset, seuranta | Default, ads, kids |
| OISD Big | mainokset, seuranta (toinen lähde) | Default, ads, kids |
| Hagezi Pop-Up Ads | ponnahdusmainokset | Default, ads, kids |
| Hagezi TIF | haittaohjelmat, kalastelu (uhkatieto) | Default, security, kids |
| Hagezi Fake | valekaupat, huijaukset | Default, security, kids |
| xRuffKez CTI | uhkatieto: phishing, haittaohjelmat, huijaukset (DNSBunker) | Default, security, kids |
| Hagezi DynDNS | kalastelussa käytetyt dynaamisen DNS:n palvelut | security, kids |
| Hagezi NSFW | aikuissisältö | kids |
| Hagezi Gambling | uhkapelit | kids |
| Hagezi nosafesearch | hakukoneet ilman SafeSearchia | kids |
| Hagezi DoH/VPN/Proxy Bypass | DNS-, VPN-, Tor- ja proxypalvelut | kids |
| Hagezi Anti Piracy | piraattisivut | kids |

`lists-update` päivittää listat neljästi päivässä (Pi-holen gravity pysähtyi C1:ssä). Yhteensä noin 2,8 miljoonaa riviä (noin 2,5 miljoonaa eri nimeä, 7.11.2026). Lisenssit (tarkistettu 7.11.2026): Hagezi ja OISD GPL-3.0; molemmat sallivat kaupallisen käytön (GPL:n ehdot koskevat vain listan jakamista eteenpäin). URLhaus poistettiin 7.11.2026, koska abuse.ch:n ehdot (2025) rajoittavat kaupallista käyttöä; siinä oli noin 1 900 nimeä (57 % jo Hagezin TIF- tai Fake-listalla) ja 16 000 IP-osoitetta, joihin DNS-esto ei vaikuta. Uutta listaa lisättäessä tarkistetaan ensin, että sen lisenssi sallii maksullisen käytön.

Uusi lista lisätään `LIST_SOURCES`-luetteloon repossa ja `lists-import apply` kytkee sen luokkaansa. `lists-update` rakentaa `blocklist.cdb`:n.

**Omat listat.** `fi-scam` sisältää suomalaisiin kohdistuvia huijaus- ja kalastelusivuja (pankit, Posti, Kela, Traficom; ryhmät Default, security ja kids). `fi-ads` sisältää suomalaisten sivujen mainos- ja seurantapalvelimia, joita muut listat eivät kata (ryhmät Default, ads ja kids); siihen lisätään vain mainos- ja seurantanimiä, ei koskaan sivuston päädomainia. `fi-kids` sisältää suomalaisia aikuis-, treffi- ja seuralaissivuja, joita muut listat eivät kata, sekä mask.icloud.com- ja mask-h2.icloud.com-estot iCloud Private Relayn kiertämisen varalta (vain ryhmä kids). Listat ovat repossa kansiossa `server/lists/` adblock-muodossa: `||nimi.fi^` estää nimen ja sen alidomainit (|| = alidomainit mukaan, ^ = nimen loppu), pelkkä nimi ilman merkkejä estää vain täsmälleen sen nimen, ja `!` aloittaa kommentin. Jokaisen merkinnän yläpuolelle kirjataan päivämäärä ja lähde. `deploy` tarkistaa, että jokainen rivi on kommentti, tyhjä, pelkkä nimi tai muotoa `||nimi.tld^` pienillä kirjaimilla (kirjoitusvirhe `||fi^` estäisi koko .fi:n) ja kopioi listat polkuun `/opt/nxd/dns/lists/` (gravity-ajoa ei enää ole — `lists-update` lukee ne `file://`-osoitteista).

**Yksittäiset estot** (Pi-holen domain-lista) ovat vain nimiä, jotka eivät sovi omille listoille: kansainväliset mainosverkot, joita muut listat eivät kata, Twitch-estot ja henkilökohtaiset estot. Pi-holessa ne ovat ryhmäkohtaisia (useimmat Default, ads ja kids -ryhmissä, consent-estot Default ja ads); store-näkymässä ne ovat service-tasolla, joten dnsdist estää ne jokaiselle profiilille. Uusi suomalainen mainos- tai huijausnimi lisätään listalle, ei yksittäiseksi estoksi. Poikkeus: `mask.icloud.com` ja `mask-h2.icloud.com` estetään `fi-kids`-listalla, joten ne koskevat vain lapsia — aikuinen voi halutessaan käyttää iCloud Private Relaytä (se kierrättää Safarin DNS-kyselyt Applen kautta). Pi-holen oma Private Relay -esto koskisi kaikkia, joten se on pois päältä (`sudo pihole-FTL --config dns.specialDomains.iCloudPrivateRelay false`); muuten iPhonen Mail valittaa, että verkkoasetukset estävät sisällön lataamisen suojatusti. Asetus on pihole.tomlissa eikä gitissä, joten se tehdään uudella koneella käsin.

### Miten dnsdist päättää (C1)

Mukana ovat vain profiilin luokkiin kuuluvat listat ja sen omat säännöt. Ensimmäinen osuma ratkaisee:

1. Oma sallittu nimi (tarkka tai alinimipeite `*.`) → läpi.

1. Oma estetty nimi → estetään.

1. Nimi `blocklist.cdb`:n profiilin luokissa → estetään.

1. Muuten kysytään unboundilta; vastauksen CNAME-kohde tarkistetaan vielä samalla päätöksellä.

- **Alinimet** riippuvat listan muodosta: adblock-muoto (`||example.com^`, Hagezi, OISD ja CTI) estää myös kaikki alinimet, hosts-muoto (`0.0.0.0 example.com`) vain tarkan nimen.

- **CNAME-tarkistus:** jos sallittu nimi osoittaa CNAME:lla estettyyn nimeen, koko vastaus estetään. Näin mainosverkko ei pääse läpi naamioitumalla sivuston alinimeksi.

- **Ylläpitäjän omat sallinnat ja estot** tehdään Pi-holen hallinnassa (Domains), ja jokaiselle kirjoitetaan kommentiksi syy (esimerkiksi `twitch ads`, `consent popup`). Ne kulkevat varmuuskopiossa Teleporter-viennin mukana ja tietokannan `own_domains`-taulussa `service`-tasolla — CDB-päätös soveltaa ne kaikkiin profiileihin. Yksittäisen kids- tai security-profiilin väärän eston voi korjata profiilikohtaisella `allow-domain`-sallinnalla (kysyy vahvistuksen).

- **Omat domainit.** Nimiä voi sallia tai estää kolmella tasolla komennoilla `allow-domain`, `deny-domain`, `del-domain` ja `show-domains`:

  | Kohde | Taso | Pi-hole-ryhmät |
  |---|---|---|
  | `<user> <profile>` | yksi profiili | `p_<user>_<profile>` |
  | `<user> all` | käyttäjän kaikki profiilit | `ud_<user>` (estot), `ua_<user>` (sallinnat) |
  | `@<account>` | accountin kaikki käyttäjät | `ad_<account>`, `aa_<account>` |

  `example.com` tarkoittaa tarkkaa nimeä ja `*.example.com` nimeä ja kaikkia alinimiä (regex `(\.|^)example\.com$`). Kullakin kohteella (profiili, käyttäjä tai account) voi olla enintään 200 sääntöä. Kids- ja security-profiilissa sallinta ohittaa suojan, joten käyttäjä- ja account-tasolla sallintaryhmään (`ua_`, `aa_`) liitetään vain default- ja ads-profiilit; laaja sallinta ei siis avaa nimeä vahingossa kaikille lapsille. Profiilitasolla kids- ja security-profiilin sallinta onnistuu vahvistuksen jälkeen (`(y/n)`); se on tarkoitettu väärien estojen korjaamiseen. Komentoja ajaa vain ylläpitäjä; tulevassa paneelissa sallinnan saa tehdä accountin omistaja, ei lapsi. SafeSearchia (kids) sallinta ei ohita, koska dnsdist vastaa hakukoneiden nimiin ennen omien sääntöjen tarkistusta. Esto koskee kaikkia profiileja. Enintään 200 sääntöä ryhmää kohden. Profiilin nimi `all` on varattu.

  Toteutus: ensimmäinen sääntö luo ryhmän ja liittää tason profiilien asiakkaat (ECS-osoitteet) siihen suodatusryhmän lisäksi. `add-profile` ja `sync-pihole-clients` liittävät profiilin käyttäjänsä ja accountinsa olemassa oleviin ryhmiin, koska Pi-holen asiakas luodaan niissä uudelleen pelkällä suodatusryhmällä. Pi-holessa sama nimi ja tyyppi on vain yhdellä rivillä, joten tasot ja profiilit jakavat rivin ja eroavat ryhmiltään. Skriptien luomilla riveillä on kommentti `own`; rivi poistetaan vasta, kun mikään ryhmä ei käytä sitä. Käsin tehtyihin riveihin (ylläpitäjän säännöt) skriptit lisäävät tai poistavat vain ryhmän. Muutokset tehdään suoraan `gravity.db`:hen yhdessä transaktiossa, ja `pihole reloadlists` ottaa ne käyttöön. `del-profile`, `del-user` ja `del-account` poistavat tasonsa ryhmät ja käyttämättömät rivit. Säännöt elävät myös SQLite-tietokannan `own_domains`-taulussa (tasot `profile`, `user`, `account`, `service`; `comment` = syy): `allow-domain`, `deny-domain` ja `del-domain` kirjoittavat Pi-holeen ja tietokantaan samassa komennossa — tietokantakirjoitus tapahtuu vasta `reloadlists`-onnistumisen jälkeen, joten Pi-hole-virhe jättää tietokannan koskemattomaksi ja tietokantavirhe päättyy komennon virheeseen (`own-domains-import apply` korjaa). Poistot koskevat nimen ja tyypin molempia toimintoja (salli ja esto); `del-profile`/`del-user`/`del-account` poistavat tasonsa rivit. `own-domains-import` kokoaa `gravity.db`:n uudelleen: omat ryhmät (`p_`, `ua_`, `ud_`, `aa_`, `ad_`) muuttuvat tason riveiksi, ja jos rivillä on vähintään yksi ei-oma ryhmälinkitys, se tuottaa yhden `service`-rivin — ylläpitäjän säännöt tasautuvat siten koko palvelulle ja säilyttävät kirjoitetun syyn kommenttina. Ilman `apply`-argumenttia komento vain tulostaa raportin (rivien määrät tasoittain, service-säännöt ryhmineen, ohitettujen rivien summat) kirjoittamatta mitään; `apply` korvaa `own_domains`-taulun yhdessä transaktiossa ja kirjaa `own-domains-import apply` -rivin `data.log`-lokiin. `own_domains` on elävä kopio, josta dnsdist päättää; `gravity.db` on peilikuva paluutietä varten C2:een asti.

  Huomio: sallinta voittaa aina eston riippumatta tasosta (sama sääntö kuin Pi-holessa oli). Oma sallinta ohittaa siis estolistat, ja accountin esto ei estä nimeä, jonka käyttäjä tai profiili on sallinut.

  Esimerkki: TV-boksin profiili on default, mutta yksi suoratoistopalvelun nimi on estolistalla.

  ```
  allow-domain nxd_tv default '*.esimerkki-tv.fi'
  why nxd_tv default api.esimerkki-tv.fi     → own allow · *.esimerkki-tv.fi
  show-domains nxd_tv default
  show-domains nxd_tv                       → käyttäjä-, profiili- ja account-tason säännöt kerralla
  deny-domain nxd_markus all uhkapeli.fi    → estetty kaikissa profiileissa
  deny-domain @nxd '*.huijaus.fi'           → estetty accountin kaikilla käyttäjillä
  ```

- **Mistä esto tulee:** `why <käyttäjä> <profiili> <nimi>` näyttää päätöksen (own allow / own deny / <luokka> / allowed) samasta CDB-tietueesta, josta dnsdist päättää.

### SafeSearch (kids)

Kids-profiilissa dnsdist vastaa hakukoneiden nimiin suoraan niiden SafeSearch-palvelimien IP-osoitteilla (`DNSAction.Spoof`, osoitteet `config.cdb`:n `safe/<kohde>`-avaimista), eikä kysely mene unboundille. Muihin profiileihin tämä ei vaikuta.

| Kysytty nimi | Vastataan osoitteilla |
|---|---|
| Google (www.google.* ja google.*, kaikki maat) | forcesafesearch.google.com |
| www.bing.com | strict.bing.com |
| duckduckgo.com | safe.duckduckgo.com |
| YouTube (www, m, youtubei-API, nocookie) | restrict.youtube.com |

`safesearch-update.ts` hakee osoitteet (A ja AAAA) unboundilta tunnin välein tiedostoon `data/safesearch.lua` ja julkaisee muutoksen `config.cdb`:ssä. Jos jokin haku epäonnistuu, vanha tiedosto jää voimaan. Osoitteet järjestetään, ja tiedosto vaihdetaan vain, kun ne muuttuvat, joten tiedostovalvonta (`file-check`) ei hälytä joka tunti pelkästä järjestyksen vaihtumisesta. IP-vastaus valittiin CNAME-vastauksen sijaan, koska osa asiakkaista ei seuraa pelkkää CNAME:a. HTTPS-tietueet (tyyppi 65) menevät läpi muuttamattomina, mutta niissä ei ole IP-vihjeitä, joten ne eivät ohita SafeSearchia.

**DNS-suodatuksen rajat:** DNS ei pysäytä sovellusta, joka käyttää kiinteitä IP-osoitteita, omaa salattua DNS:ää tai tuntematonta VPN:ää, eikä se suodata sisältöä sovelluksen sisällä. Lapsilla tarvitaan lisäksi laitteen oma lapsilukko (iOS Screen Time, Android Family Link).

## Rajat

Kuormaa rajoitetaan kolmessa kerroksessa: palomuuri rajoittaa yhteyksiä, Caddy katkaisee hitaat yhteydet ja dnsdist rajoittaa kyselyjä. Kyselyn pitää mahtua kaikkiin voimassa oleviin rajoihin, muuten dnsdist vastaa REFUSED.

### Kyselyrajat (dnsdist)

| Taso | Mitä rajoittaa | Oletus | Asetus |
|---|---|---|---|
| IP | yhden IP-osoitteen kyselyt sekunnissa, DoH ja DoT yhteensä, kaikki profiilit | 50 qps, jos ei asetettu (nykyinen arvo: `rate-limit`) | `rate-limit ip <qps>` (käynnistää dnsdistin uudelleen) |
| Käyttäjä | jokainen käyttäjän profiili erikseen; julkisilla profiileilla (`nxd_public`, kaikki käyttäjät yhdessä) korkeampi raja, joka erottaa julkisen kuorman omista profiileista | 50 qps (add-user) | `rate-limit <user> <qps>` |
| Account | accountin kaikki profiilit yhteensä | 150 qps (add-account) | `rate-limit @<account> <qps>` |

Rajat ovat *token bucket* -rajoja: kiintiö täyttyy qps-määrällä sekunnissa ja siihen mahtuu kaksinkertainen määrä, joten lyhyt ryöppä (2 × qps) pääsee läpi mutta jatkuva ylitys ei. Arvo `0` poistaa rajan. Rajat ovat tietokannassa `/var/lib/nxd/data.sqlite`: käyttäjä- ja account-rajat matkaavat `users.cdb`-tietueissa ja IP-raja `config.cdb`:n `ip`-avaimessa (`data/limits.lua` generoidaan edelleen paluutien varalta). Käyttäjät ja profiilit ovat nekin tietokannassa, ja `users.cdb` kantaa ne.

Esimerkki: käyttäjän raja on 40 ja accountin 60. Kumpikin käyttäjän kahdesta profiilista saa 40 qps, mutta yhteensä enintään 60. Sivun latautuessa puhelin voi lähettää 120 kyselyä sekunnissa: 80 ensimmäistä menee kiintiöstä läpi ja loput saavat REFUSED.

- DoH ja DoT jakavat profiilin kiintiön. Saman IP:n takana olevat laitteet (esim. kotiverkko) jakavat IP-rajan. IP on asiakkaan oikea osoite, koska Caddy välittää sen PROXY v2:lla.

- Liian pieni account-raja koskee kaikkia accountin laitteita: testissä 2 qps hylkäsi kymmeniä kotiverkon kyselyjä muutamassa sekunnissa.

- Ylitykset näkyvät `check`-, `details`- ja `usage`-näkymissä rivillä `Limits` (esim. `ip 0 · users 58`) ja `live`-näkymässä riveinä `LIMIT`. Laskurit kerääntyvät dnsdistin käynnistyksestä.

- **Pi-holen oma raja** (`dns.rateLimit`, 3000 kyselyä / 60 s) oli varmistus ennen C1:tä; pysäytettynä se ei enää vaikuta — nyt dnsdistin `BINDS`-tunnistettuja profiileja rajoittavat samat käyttäjä- ja account-rajat kuin DoH/DoT-kin. Asetus on pihole.tomlissa paluutietä varten.

### Yhteysrajat (ufw)

Yhdeltä IP:ltä enintään 200 rinnakkaista yhteyttä portteihin 80, 443 ja 853 ja enintään 120 uutta yhteyttä minuutissa portteihin 443 ja 853. HTTP/3:lle (UDP 443) samat rajat: yhteysseuranta käsittelee jokaista QUIC-yhteyttä omana yhteytenään, ja uusi yhteys tunnistetaan tilasta `NEW` (TCP:ssä `--syn`). Kotiverkko on poikkeus. Säännöt ovat tiedostoissa `/etc/ufw/before.rules` ja `before6.rules`; portin sallinta on ufw-sääntö (`sudo ufw allow 443/udp`).

### Aikarajat (Caddy)

Otsakkeiden ja rungon luku 10 s, kirjoitus 30 s, tyhjä yhteys 2 min. Hitaasti dataa tiputtava hyökkäys (slowloris) ei siis pysty pitämään yhteyksiä auki.

## Domain ja varmenteet

Palvelu on alinimessä `dns.nxd.fi`; juuri `nxd.fi` on varattu kotisivulle ja sähköpostille. Domain on OVH:lla, ja myös sen DNS-vyöhyke on OVH:lla (DNSSEC päällä).

| Nimi | Tyyppi | Kohde | Tarkoitus |
|---|---|---|---|
| dns.nxd.fi | A (DynHost) | kodin julkinen IP | palvelu |
| *.dns.nxd.fi | CNAME | dns.nxd.fi | DoT-nimet |
| nxd.fi | MX, SPF | OVH:n postipalvelin | sähköpostin edelleenlähetys |

Palvelun osoite on asetettu yhteen paikkaan, `/opt/nxd/dns/config.env` (`DOMAIN=dns.nxd.fi`), josta skriptit ja Caddy lukevat sen. Domainin vaihto koskee lisäksi DNS-tietueita, `users.lua`:n DoT-nimiä, WireGuardin Endpointia (`/etc/pivpn/wireguard/setupVars.conf` ja asiakkaat) ja `ovh-dyn.ts`:n nimeä; sen jälkeen Caddy käynnistetään uudelleen, ajetaan `sync-dnsdist-cert` ja `update-all-profiles` ja profiilit asennetaan laitteille.

### DynHost

Kodin julkinen IP voi vaihtua ilman ilmoitusta. `ovh-dyn.ts` tarkistaa sen 5 minuutin välein ja päivittää OVH:n DynHost-tietueen `dns`, jos osoite on muuttunut (vastaus `good` = päivitetty, `nochg` = ennallaan). DynHost-tunnus osaa päivittää vain alinimiä, minkä vuoksi palvelu on alinimessä eikä juuressa. `check` varoittaa (`ovh-dyn`), jos päivitysloki on yli 15 min vanha tai vastaus on virhe. `/var/log/ovh-dyn.log` sisältää vain viimeisimmän vastauksen; IP:n vaihdot (`good`) ja epäonnistumiset kirjataan lisäksi järjestelmälokiin, josta ne näkee komennolla `journalctl -t ovh-dyn` (`good` = IP vaihtui). Journald säilyttää rivit vain nykyisen käynnistyksen ajan (enintään vuorokauden), joten vanhemmat rivit puuttuvat.

Epäonnistuessaan skripti tekee pikatestit ja kirjaa ne samalle riville, jotta operaattorin katkoksen erottaa minin omasta viasta:

```
no response · fetch timeout · router ok · internet fail · dns fail
```

| Kenttä | Merkitys |
|---|---|
| `fetch` | pyynnön tulos: `ok` vastaus vastaanotettu, `timeout` aikakatkaisu, muu arvo järjestelmän virhekoodi (esim. `ENOTFOUND`) tai `error` |
| `router` | vastaako reititin (ping oletusyhdyskäytävään) |
| `internet` | vastaako internet IP-osoitteella (ping 1.1.1.1), eli ilman nimihakua |
| `dns` | löytyykö `www.ovh.com` koneen omalla nimihaulla (dnsdist → unbound) |

Tulkinta: `router fail` = vika minin ja reitittimen välillä; `router ok · internet fail` = operaattorin katkos; `internet ok · dns fail` = vika minin DNS:ssä (dnsdist tai unbound); kaikki `ok` = vika OVH:n päässä.

### Varmenne

Caddy hankkii Let's Encryptiltä kaksi varmennetta: `dns.nxd.fi` ja wildcard `*.dns.nxd.fi`. Wildcard kattaa kaikki DoT-nimet, joten uusi profiili ei tarvitse uutta varmennetta. Wildcard myönnetään vain DNS-haasteella: Caddy lisää OVH:n API:lla hetkeksi TXT-tietueen `_acme-challenge.dns.nxd.fi` ja poistaa sen tarkistuksen jälkeen. Varmenteet ovat voimassa 90 vrk, ja Caddy uusii ne noin 30 vrk ennen loppua (tallessa `/var/lib/caddy/`).

DoT:n TLS:n purkaa dnsdist, joten se tarvitsee wildcard-varmenteesta oman kopion. Miksi näin: DoT-profiili tunnistetaan SNI-nimestä, joka näkyy salaamattomana, joten Caddyn ei tarvitse avata yhteyttä (DoH:ssa profiili on salatun polun sisällä, joten Caddyn on pakko purkaa TLS). DoT on DNS:ää TCP:n yli, ja dnsdist on tehty hoitamaan sen kehystys, useat kyselyt samassa yhteydessä ja yhteyksien uudelleenkäyttö; Caddy-l4 vain välittää tavuja. Vaihtoehto olisi purkaa TLS Caddy-l4:ssä ja välittää salaamaton DNS dnsdistille, jolloin kopiota ei tarvittaisi, mutta väliin tulisi DNS:ää ymmärtämätön kerros. Syytä ei kirjattu rakennusvaiheessa; tämä on jälkikäteen kirjattu perustelu (9.11.2026). `sync-dnsdist-cert` kopioi sen viikoittain; `check` varoittaa (`dot-cert`), jos kopio on alle 21 vrk:n päässä vanhenemisesta.

### OVH-tunnukset

| Tiedosto | Mikä | Oikeus |
|---|---|---|
| `/etc/caddy/ovh.env` | API-avain, oikeus vain vyöhykkeeseen nxd.fi (GET, POST, DELETE poluille `/domain/zone/nxd.fi` ja `/domain/zone/nxd.fi/*`); uusi avain: eu.api.ovh.com/createToken | DNS-haaste |
| `/etc/ovh-dynhost.env` | DynHost-tunnus | alinimien IP:n päivitys |

Molemmat ovat root 600 ja tallessa salasananhallinnassa. OVH-tilillä on kaksivaiheinen tunnistautuminen.

**VPS-siirrossa:** kiinteä IP, joten DynHostia ei tarvita. Juurelle `nxd.fi` tulee oma A-tietue, ja julkinen sivu siirtyy sinne (Caddyn `public-root.caddy` omaan `nxd.fi`-lohkoonsa). DNS pysyy omassa alinimessään `dns.nxd.fi`: DoH, DoT-nimet `*.dns.nxd.fi` ja profiilien lataus. Julkisen sivun latauslinkit muutetaan silloin absoluuttisiksi (`https://dns.nxd.fi/p-...`); tavallinen linkki toiseen osoitteeseen ei vaadi CSP-muutosta.

## Tietoturva

Palvelu on rakennettu niin, ettei yksi pettävä kohta avaa kaikkea.

- **Pieni hyökkäyspinta.** Internetiin näkyvät vain Caddy (80, 443, 853) ja WireGuard (51820/udp). Caddy katkaisee kaiken, mikä ei ole oikea DoH-polku, DoT-nimi tai latauslinkki, ja WireGuard ei vastaa tuntemattomiin paketteihin lainkaan.

- **Hallinta erillään.** SSH ja Pi-holen hallinta toimivat vain kotiverkosta ja VPN:stä. SSH vain avaimella, root-kirjautuminen kielletty (`/etc/ssh/sshd_config.d/00-hardening.conf`). Rootiksi pääsee sudolla ja omalla salasanalla, joka muistetaan 15 min (`/etc/sudoers.d/10-timeout`). Pi-holen hallinnassa on salasana.

- **Vahingon rajaus.** dnsdist ajetaan omana käyttäjänään, ja palomuuri estää sen lähtevän liikenteen koneen ulkopuolelle (owner-match-sääntö). Estetyt yritykset kirjataan merkinnällä `[DNSDIST-OUT]`, ja `check` hälyttää niistä, koska dnsdistillä ei ole syytä ottaa yhteyttä ulos.

- **Kovennetut palvelut.** unbound ei paljasta versiotaan eikä identiteettiään. Julkisen sivun reitillä on tiukat HTTP-otsakkeet (HSTS, CSP, nosniff, referrer, frame, permissions). Debianin tietoturvapäivitykset asentuvat automaattisesti (unattended-upgrades).

- **Hallintarajapinnat suljettu.** Caddyn hallintarajapinta on vain Unix-soketissa (/run/caddy/admin.sock), jota voivat käyttää vain Caddyn käyttäjä ja root. Paikallinen prosessi ei siis pääse muuttamaan Caddyn asetuksia eikä lukemaan OVH-avainta. Profiilitiedostot (/srv/profile) kuuluvat rootille, ja käyttäjä- ja tilinimet tarkistetaan ennen kuin ne viedään sed- tai grep-komentoon.

- **Käyttäjädata minimissä.** Kyselyt ja IP-osoitteet säilyvät enintään 24 h eivätkä päädy varmuuskopioihin.

- **Muutokset näkyvät.** Tiedostovalvonta ja ylläpitolokit kertovat, mitä muuttui ja kuka sen teki.

- **Salatut varmuuskopiot.** Automaattinen kopio salataan julkisella avaimella, jota palvelin ei itse pysty avaamaan.

### Tiedostovalvonta ja ylläpitolokit

`file-check` (tunneittain) vertaa valvottujen kansioiden tiedostojen tarkistussummia tallennettuun vertailukohtaan — tietokannasta generoituja `data/users.lua`/`limits.lua`/`debug.lua`-tiedostoja lukuun ottamatta, koska `check` vertaa ne tietokantaan suoraan (`lua-drift`). Muutos kirjataan tiedostoon `files.log`, ja `check` näyttää `CHECK files`, kunnes muutos hyväksytään komennolla `file-check accept`. Samaan aikaan `rsyslog` kirjoittaa SSH-, sudo- ja kirjautumistapahtumat suoraan tiedostoon `auth.log`. Kolmas loki, `data.log`, kirjaa jokaisen SQLite-tietokantaan tehdyn data-muutoksen yhdeksi riviksi: aika, tekijä (sudo-käyttäjä) ja mitä tehtiin — esimerkiksi `rate-limit @a1x 200`, `data-import apply` tai `own-domain allow profile a1x_liisa/default example.com`. Yhdessä ne kertovat, mikä muuttui (`files.log`, `data.log`) ja kuka sen teki (sudo-rivit `auth.log`issa, tekijä `data.log`issa).

Lokit ovat kansiossa `/var/lib/admin-audit/` (vain root), kiertyvät päivittäin ja säilyvät palvelimella 23 vrk ja varmuuskopioissa 7 vrk lisää (yhteensä noin 30 vrk). Koska ne kulkevat varmuuskopioiden mukana pois koneelta, murtautuja ei voi poistaa kaikkia jälkiä. Sudo kirjaa koko komentorivin, joten salasanoja tai tokeneita ei anneta komentojen argumentteina.

## Data, lokit ja ajastukset

DNS-kyselyjä ei tallenneta lainkaan; IP-osoitteet ja DoH-polut (Caddyn loki) säilyvät enintään 24 tuntia; ylläpitolokit noin 30 vrk; asetukset ja profiilit pysyvästi.

| Data | Paikka | Säilyy | Miten |
|---|---|---|---|
| DNS-kyselyt | ei tallenneta | – | `misc.privacylevel 3` (Pi-holen anonyymi tila) |
| Pi-holen tekstiloki: kyselyt | ei kirjoiteta | – | `dns.queryLogging false` |
| Pi-holen tekstiloki: kotiverkon DHCP-tapahtumat (laitenimi, MAC, IP) ja dnsmasqin virheet | `/var/log/pihole/pihole.log` | keskiyöhön | logrotate daily, rotate 0 |
| julkisen sivun tilastot (koko palvelu: tänään, 7 pv, 30 pv, kaikki) | `/run/nxd-public/stats.json` (muisti) | korvataan minuutin välein | `public-stats.ts` (cron) |
| debug-tilan loki (vain pyydettäessä) | `/run/nxd-debug/` (muisti) | enintään 60 min | dnsdist poistaa ajan umpeuduttua; `debug-user <user> off` heti |
| Caddyn pääsyloki (IP, polku; DoH-kyselyn `dns`-parametri poistetaan ennen kirjausta) | `/var/log/caddy/` | noin 24 h (enintään 25 h) | Caddy kierrättää lokin tunnin välein (`roll_interval 1h`) ja poistaa yli 24 h vanhat kierretyt tiedostot itse (`roll_keep_for 24h`) |
| järjestelmä- ja palomuuriloki | journald (muistissa) | nykyinen käynnistys, enintään 1 vrk | `journald.conf.d/size.conf` |
| ylläpitolokit | `/var/lib/admin-audit/` | 23 vrk + 7 vrk kopioissa | logrotate, rotate 22 |
| automaattiset varmuuskopiot | USB-levy `/mnt/backup` | 7 vrk | `backup-disk` |
| accountit, käyttäjät, profiilit, rajat, debug-tilojen päättymisajat, omat domainit | tietokanta `/var/lib/nxd/data.sqlite`; generoidut `.lua`-tiedostot `/opt/nxd/dns/data/` | pysyvä |  |
| rajaylitysten laskurit | `/run/dnsdist/` | uudelleenkäynnistykseen | muistissa |
| kyselyjen päiväsummat profiileittain (vain numerot) | `/var/lib/nxd-stats/` | 90 vrk | `trim-stats` päivittäin 00:20 |
| koko palvelun päiväsumma `_all` (anonyymi) | `/var/lib/nxd-stats/` | pysyvä (julkisen sivun "Kaikki") | – |

### Ajastetut tehtävät

| Milloin | Mitä | Mekanismi |
|---|---|---|
| ~3 s | profiilit, rajat ja SafeSearch-IP:t luetaan, jos muuttuneet | dnsdist |
| 5 min | kodin IP päivitetään OVH:lle | cron: `ovh-dyn.ts` |
| tunneittain | Caddy kierrättää pääsylokin | Caddy (`roll_interval 1h`) |
| tunneittain :00 | tiedostovalvonta | cron: `file-check` |
| minuutin välein | julkisen sivun tilastot `/run/nxd-public/stats.json` (vain kun sivu on päällä) | cron: `public-stats.ts` |
| tunneittain :17 | SafeSearch-osoitteet | cron: `safesearch-update.ts` |
| jatkuvasti | ylläpitolokit (SSH, sudo, kirjautuminen) tiedostoon | rsyslog |
| ~1 min ja 00:00 | kyselyjen päiväsummat tiedostoon | dnsdist |
| 00:00 | Pi-holen tekstiloki tyhjenee | Pi-hole (logrotate) |
| 00:20 | päiväsummat: profiilirivit yli 90 vrk pois (`_all` jää) | cron: `trim-stats.ts` |
| ~00–01 | ylläpitolokit kiertyvät | systemd: `logrotate.timer` |
| ~03:30 | salattu varmuuskopio USB-levylle | systemd: `backup-disk.timer` |
| 05:50, 11:50, 17:50 ja 23:50 | estolistojen erillislataus kansioon `/var/lib/nxd/lists/` + `blocklist.cdb`:n rakentaminen | cron: `lists-update.ts` |
| ~06–07 | tietoturvapäivitykset (Debianin omat sekä dnsdistin ja nodejsin omat repot) | unattended-upgrades |
| 07:15 | Caddyn ja Pi-holen uusimmat versiot (`/var/lib/nxd-updates/status`, `check` näyttää ja päivittää tilanteen myös itse, jos se puuttuu tai on vanhempi kuin `/etc/pihole/versions` tai caddy-binääri) | cron: `update-check.ts` |
| su 04:00 | varmenteen kopio dnsdistille | cron: `sync-dnsdist-cert` |
| su 04:30 | iOS-profiilit rakennetaan uudelleen | cron: `update-all-profiles` |
| su 04:36 | estolistat päivittyvät myös Pi-holen omalla ajolla | Pi-hole (cron) |
| ~30 vrk ennen vanhenemista | varmenne uusiutuu | Caddy |

Omat cron-tehtävät ovat repon tiedostossa server/cron/nxd, joka asennetaan tiedostoksi /etc/cron.d/nxd (`cat /etc/cron.d/nxd`).

## Julkinen sivu

Julkinen sivu esittelee palvelun ja jakaa käyttäjän `nxd_public` profiilit (default suositeltuna, ads, security ja kids) asennusohjeineen iPhonelle, Androidille ja selaimelle. Sivu on staattinen HTML-tiedosto, joka näkyy osoitteen `dns.nxd.fi` juuressa vain, kun se on julkaistu.

1. `build-public-page [käyttäjä]` lukee profiilit tietokannasta (`/var/lib/nxd/data.sqlite`), täyttää pohjan `/opt/nxd/dns/public/public-page.template.html` ja kirjoittaa tuloksen kansioon `/srv/public-built/` (fontit mukaan). Kortit ja tekstit ovat skriptissä, ulkoasu pohjassa. Esittelytekstin alla on väliotsikko Profiilit (alaotsikko "Valitse profiili ja asenna se laitteellesi.") ja välilehdet (Suositeltu, Mainokset, Tietoturva, Lapset), joista näkyy yksi kortti kerrallaan (kortin otsikossa profiilin koko nimi); valinta näkyy osoitteen lopussa (esimerkiksi `#kids`), joten suoran linkin voi jakaa. Ilman JavaScriptiä kaikki kortit näkyvät allekkain. Profiilikorttien alla on väliotsikon Tilastot alla koko palvelun luvut 2×2-ruudukossa: tänään, 7 päivää, 30 päivää ja kaikki, kussakin kyselyt, estoprosentti ja palkki; alarivillä ensimmäinen tilastopäivä ("4.11.2026 alkaen") ja päivitysaika. `public-stats.ts` kirjoittaa ne minuutin välein tiedostoon `/run/nxd-public/stats.json` (muistissa) dnsdistin `_all`-riveistä, vain kun sivu on päällä; Caddy tarjoaa sen polussa `/stats.json` (`Cache-Control: no-store`), ja sivu hakee sen minuutin välein (CSP `connect-src 'self'`). Luvut ovat koko palvelun summia, eivät käyttäjä- tai profiilikohtaisia. Ilman JavaScriptiä tai tiedostoa osio on piilossa. Väriteema seuraa laitteen tumma- tai vaaleatilaa (`prefers-color-scheme`); värit ovat CSS-muuttujina pohjan alussa. Jos sivu on päällä, myös julkinen kopio päivittyy.

1. `public-page on` kopioi sivun kansioon `/srv/public-root/`; `public-page off` poistaa sen.

1. Caddyn reitti `/etc/caddy/public-root.caddy` vastaa poluista `/` ja `/fonts/*` vain, jos `/srv/public-root/index.html` on olemassa, ja polusta `/stats.json` vain, jos `/run/nxd-public/stats.json` on olemassa. Kun sivu on pois, reitti ei osu ja yhteys katkaistaan kuten muukin ylimääräinen liikenne.

```
@rootpage {
    path / /fonts/*
    file {
        root /srv/public-root
        try_files /index.html            # osuu vain, kun sivu on julkaistu
    }
}
handle @rootpage {
    root * /srv/public-root
    header {
        Content-Security-Policy "default-src 'none'; font-src 'self'; ..."
        -Server
    }
    file_server
}
```

Fontit (Roboto Condensed otsikoissa, Open Sans leipätekstissä, osoitteet laitteen monospace-fontilla; jokaisella painolla oma `@font-face`) ovat palvelimella itsellään (repossa `server/public/fonts/`, @fontsource-paketeista; `build-public-page` kopioi ne kansioon `/srv/public-root/fonts/`), ja niiden lisenssitekstit ovat samassa kansiossa (`/fonts/LICENSE-*.txt`; Open Sans = SIL OFL 1.1, Roboto Condensed = Apache 2.0, molemmat sallivat kaupallisen käytön, kunhan lisenssiteksti seuraa tiedostoja), joten sivu ei lataa mitään ulkopuolelta eikä kävijöiden IP-osoitteet päädy kolmansille. CSP sallii vain sivun omat inline-tyylit ja -skriptit sekä omat fontit, joten ulkoisen resurssin lisääminen vaatii säännön muutoksen. Sivu on toistaiseksi `noindex` sekä pohjassa (meta) että Caddyn otsakkeessa. Otsikon `nxd<omain>.fi` pieni ja himmeä osa on sanaleikki DNS-vastauksesta NXDOMAIN ("nimeä ei ole"); palvelun nimi on `nxd.fi`.

**Miten se toimii** -osio on sivun alaosassa ennen tietosuojaa (`<details>`, suomeksi ja englanniksi): esto, salaus (DoH/DoT), oma nimipalvelin, lasten SafeSearch, käytetyt listat kiitoksineen, ohjelmat lisensseineen ja lähdekoodilinkkeineen (Pi-hole EUPL-1.2, dnsdist GPL-2.0, Unbound BSD, Caddy Apache-2.0) sekä fonttien lisenssit (`/fonts/LICENSE-*.txt`), nimen alkuperä (NXDOMAIN; otsikossa pelkkä `nxd.fi`), DNS-eston rajat ja ohje, jos sivu ei aukea (estosivua ei ole, koska HTTPS-varmenne ei kelpaisi estetylle nimelle), ja huijaussivujen ilmoitus sähköpostilla (tarkistetaan käsin ennen estoa). Ohjelmat nimetään, koska Pi-holen EUPL-1.2 pitää myös verkkopalvelua levittämisenä ja vaatii lisenssin ja lähdekoodin sijainnin mainitsemisen; versioita ei kerrota. Kun estolistoja lisätään tai poistetaan, listaus päivitetään samalla.

**Tietosuojateksti** on sivun alaosassa (suomeksi ja englanniksi, `<details>`). Se lupaa: IP-osoite, aika ja profiili kirjataan väärinkäytön estämiseksi ja poistetaan 24 tunnissa; haettuja verkkotunnuksia ei tallenneta; profiileista säilytetään vain päiväkohtaiset kyselyjen ja estojen määrät 90 päivää, ja julkisia profiileja käyttävät kaikki yhdessä, joten luvut eivät liity yksittäiseen käyttäjään; nimet selvittää oma unbound suoraan nimipalvelimilta ilman ulkopuolista DNS-palvelua, eikä käyttäjän IP-osoitetta välitetä; ei evästeitä eikä analytiikkaa. Ylläpitäjäksi on kirjattu nimi (GDPR art. 13). Lupaus perustuu näihin asetuksiin: Caddyn lokisuodatin (`dns`-parametri pois), Pi-holen anonyymi tila, dnsdistin päiväsummat, `debug-user`, joka ei salli käyttäjää `nxd_public`, ja unboundin asetukset (ei `forward-zone`a eikä ECS-moduulia, `qname-minimisation`). Jos jokin näistä muuttuu, teksti päivitetään samalla. Muutos tulee voimaan komennoilla `build-public-page` ja `public-page on`.

## Repo ja deploy

Palvelimen asetukset ja skriptit versioidaan yksityisessä GitHub-repossa `nxd`. Muokkaukset tehdään Macilla, ja palvelimen tiedostot päivitetään repon sisällöstä komennolla `deploy`. Jokainen muutos jää historiaan, ja vanhan version voi palauttaa.

### Rakenne

- `commands/` → `/opt/nxd/commands` (komentoskriptit)

- `core/` → `/opt/nxd/core` ja `package.json` → `/opt/nxd/package.json` (TypeScript-ydin; `package.json` kertoo moduulityypin ja Node-pääversion)

- `server/caddy/`, `server/dnsdist/`, `server/unbound/`, `server/ufw/`, `server/ssh/` → vastaavat asetukset kansiossa `/etc`

- `server/systemd/` → `/etc/systemd/system` (palvelujen ja ajastimien omat tiedostot)

- `server/system/` → sudoers-, logrotate- ja tmpfiles-tiedostot

- `server/apt/` → `/etc/apt` (ulkoiset repot: dnsdistin PowerDNS- ja nodejsin NodeSource-lähde, avain, pinnaus ja unattended-sallinta)

- `server/cron/nxd` → `/etc/cron.d/nxd` (ajastukset; ne eivät ole enää rootin crontabissa)

- `server/config.env`, `server/backup-recipient.txt`, `server/deploy.ts` → `/opt/nxd/dns/` (domain, varmuuskopion julkinen avain ja deploy-komennon lähde)

- `server/manifest` ja `server/links` kertovat, minne tiedostot menevät ja mitkä komentolinkit luodaan

- `server/deploy.ts` on `deploy`-komennon lähde (bash-versio `dns/deploy.sh` on poistettu; se on vain vanhojen commitien checkouteissa palautusta varten)

### Manifest ja linkit

Jokainen manifestin rivi on muotoa `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Kansion oikeuksina on `dir`. Jälkitoimi on `none`, `daemon-reload`, `ufw-reload`, `reload:<palvelu>` tai `restart:<palvelu>`; muita ovat `gravity`, `pihole-config` ja `apt-install:<paketti>` (`apt-get update` ja `apt-get install -y <paketti>`). Jälkitoimi gravity ajaa pihole -g (omat estolistat). Jälkitoimi `pihole-config` ajaa jokaiselle tiedoston `server/pihole/settings` riville `pihole-FTL --config <avain> <arvo>`; deploy tarkistaa ensin rivien muodon. Systemd-tiedostoille `deploy` päättelee itse lataus- ja uudelleenkäynnistystoimet.

Tiedosto `server/links` listaa komentolinkit (`/usr/local/bin/<komento>|<kohde>`). `deploy` luo puuttuvat linkit ja poistaa linkit, joita ei ole listassa mutta jotka osoittavat kansioon `/opt/nxd/` (muut linkit säilyvät). Uusi komento tarvitsee siis skriptin lisäksi rivin linkkilistaan; uusi hallittu tiedosto tarvitsee rivin manifestiin.

### Mitä repossa ei ole

Salaisuudet ja palvelimella syntyvä data pidetään repon ulkopuolella (`.gitignore`): `data/` (`users.lua`, `limits.lua`, `debug.lua`, `safesearch.lua`, profiilit), OVH:n tunnukset (`ovh*.env`), TLS-avaimet, Pi-holen asetukset ja salasana, WireGuard-avaimet, generoitu julkinen sivu ja tietokanta `/var/lib/nxd/data.sqlite`. Ne kuuluvat varmuuskopioon, ei gitiin.

### Työnkulku

1. Muokkaa tiedostoa Macilla kansiossa `~/nxd`, tee commit ja `git push`.

1. Aja minillä `deploy`. Se hakee muutokset, näyttää eroavat tiedostot ja kysyy vahvistuksen.

1. Aja `file-check accept`, jotta tiedostovalvonta hyväksyy uuden tilan, ja sen jälkeen `check`.

Palvelimella ei muokata hallittuja tiedostoja suoraan. Jos niin käy, `deploy status` näyttää eron repoon, ja muutos viedään jälkikäteen repoon (tai palvelimen tiedosto ylikirjoitetaan `deploy`:llä).

### deploy-komento

| Komento | Toiminta |
|---|---|
| `deploy` | hakee uusimman `main`-haaran, käynnistää itsensä kerran uudelleen (jotta mahdollisesti päivittynyt deploy-skripti on heti käytössä) ja ottaa muutokset käyttöön vahvistuksen jälkeen |
| `deploy status` | näyttää, mitkä tiedostot poikkeavat repon versiosta |
| `deploy dry-run` | hakee uusimman version ja näyttää muutokset, mutta ei muuta palvelinta |
| `deploy <commit>` | ottaa käyttöön vanhan version (palautus); seuraava `deploy` palaa takaisin `main`-haaraan |

Käyttöönotossa `deploy` toimii näin: se vertaa jokaista manifestin tiedostoa palvelimen vastaavaan (sisältö, oikeudet ja omistaja; kansioiden sisällä myös pelkät oikeusmuutokset), tarkistaa Node-version (`package.json`:n `engines`-kentän mukaan), TypeScript-tiedostojen syntaksin (`node --check`) ja sudoers-tiedostot (`visudo -cf`), ennen kuin mitään kopioidaan, ja tallentaa ylikirjoitettavat ja poistetut tiedostot kansioon `/var/lib/nxd-deploy/prev`. Jos repo on poistanut tiedoston tai linkin, `deploy` poistaa sen palvelimelta (tiedostot varmuuskopioidaan `prev`-kansioon) ja listaa kaikki poistot ennen vahvistuskysymystä. Kopioinnin jälkeen se tarkistaa asetukset: Caddy `caddy adapt`, dnsdist `--check-config`, unbound `unbound-checkconf`, sshd `sshd -t`. Jos jokin tarkistus epäonnistuu, deploy pysähtyy, palauttaa tiedostot automaattisesti `/var/lib/nxd-deploy/prev` -kansiosta eikä käynnistä mitään uudelleen. Muuten se ajaa jälkitoimet: `apt-install:<paketti>` suorittaa `apt-get update` ja `apt-get install -y <paketti>` (käytössä nodejsin NodeSource-asennuksessa), minkä lisäksi systemd ladataan uudelleen ja vain muuttuneet palvelut käynnistetään tai ladataan uudelleen. Lopuksi se luo puuttuvat komentolinkit, kirjaa ajon tiedostoon `/var/log/nxd-deploy.log` ja tallentaa käyttöönotetun commitin (`/var/lib/nxd-deploy/last`).

Palomuurisääntöjen (`ufw`) muutokset ladataan komennolla `ufw reload`. Jos lataus epäonnistuu, edelliset säännöt palautetaan.

### Pääsy repoon

Minillä repo on kloonattuna kansioon `/opt/nxd/repo` vain luku -oikeudella. Yhteys GitHubiin käyttää deploy-avainta `/root/.ssh/nxd-deploy` (asetettu tiedostossa `/root/.ssh/config`), jolla ei voi kirjoittaa repoon. Macilla `git push` käyttää henkilökohtaista käyttöoikeustunnusta (fine-grained token, vain tähän repoon, oikeus Contents: Read and write), joka on tallennettu macOS:n avainnippuun.

## Komennot

Komennot ovat linkkejä kansiossa `/usr/local/bin` ja nostavat itsensä tarvittaessa sudolla. `commands` listaa ne palvelimella. Skriptejä muokataan repossa Macilla, ja ne otetaan käyttöön komennolla `deploy`; palvelimella niitä ei muokata suoraan.

| Komento | Tehtävä |
|---|---|
| `add-account <email> [id]` | uusi account (id luodaan, jos ei annettu) |
| `show-accounts`, `show-account <account>` | accountit: käyttö, rajat, käyttäjät |
| `set-quota <account> <users> <profiles>` | enimmäismäärät (ei alle nykyisen käytön) |
| `set-stats <user> on\|off` | käyttäjän päiväsummat päälle tai pois; `off` poistaa myös tallennetut summat |
| `del-account <account>` | poisto, kun käyttäjät on poistettu |
| `add-user <account> <nimi> [qps]` tai `add-user <id> [qps]` | uusi käyttäjä + profiili default (muut profiilit `add-profile`-komennolla) |
| `show-users`, `show-user <user>` | käyttäjät, rajat, profiilit ja ECS-osoitteet |
| `who-ecs <ip>[/32]` | ECS-osoitteen omistaja: tili, käyttäjä, profiili ja Pi-holen ryhmät |
| `del-user <id>` | poistaa käyttäjän, profiilit ja rajan |
| `add-profile <user> [profiili] [account]` | uusi profiili (oletus default; `account` vain jos käyttäjällä ei ole vielä profiilia) |
| `del-profile <user> <profiili>` | poistaa profiilin (myös viimeisen) |
| `allow-domain <kohde> <domain>` | oma sallinta (`*.nimi` = alinimineen); kohde `<user> <profiili>`, `<user> all` tai `@<account>`; käyttäjä- ja account-tasolla vain default- ja ads-profiilit, kids- ja security-profiili kysyy vahvistuksen |
| `deny-domain <kohde> <domain>` | oma esto (kaikki profiilit) |
| `del-domain <kohde> <domain>` | poistaa tason oman sallinnan ja eston |
| `show-domains <kohde>` | tason omat säännöt; pelkkä `<user>` näyttää kaikki käyttäjään vaikuttavat tasot (käyttäjä, jokainen profiili, account) |
| `show-profile <user> <profiili>` | asennuslinkit (salaisia) |
| `rotate-doh-path`, `rotate-dot-name`, `rotate-download-path <user> <profiili>` | uusi salainen arvo, profiili asennetaan uudelleen |
| `update-profile <user> <profiili>`, `update-all-profiles` | iOS-profiilien uudelleenrakennus |
| `sync-pihole-clients` | korjaa Pi-holen asiakasrivit tietokannan profiilien (`/var/lib/nxd/data.sqlite`) mukaisiksi; jos jokin rivi epäonnistuu, päättyy virheeseen (`N of M clients failed`) |
| `rate-limit` | näyttää rajat; `rate-limit <user>\|@<account>\|ip <qps>` asettaa, `0` poistaa |
| `check`, `details`, `usage [päiviä]`, `live [s]` | valvonta |
| `why <user> <profile> <domain>` | miksi nimi estetään tai sallitaan profiililla (päätös CDB-bundleista, vastaus live-kyselystä) |
| `inspect <user> [profiili]` | käyttäjän `users.cdb`-tietueet: kategoriat, omat säännöt, tili, qps-rajat, debug-aika, tilastolippu ja profiilin numero — kaikki profiilit tai vain annettu |
| `debug-user <user> [min\|off]`, `debug-log <user>` | käyttäjän kyselyt muistiin rajatuksi ajaksi (oletus 15, enintään 60 min); näkymä reaaliajassa |
| `check-ports`, `reset-logs` | avoimet portit; laskurien nollaus |
| `file-check [accept]` | muuttuneet tiedostot; hyväksy nykytila |
| `backup-disk`, `sudo backup-infra` | varmuuskopio levylle; salasanalla salattu kopio |
| `sync-dnsdist-cert` | varmenteen kopio dnsdistille + uudelleenkäynnistys |
| `update-caddy [--build-only]` | Caddyn rakennus ja vaihto |
| `build-public-page [user]`, `public-page on\|off` | julkinen sivu |
| `commands` | komentolista |
| `data-import [apply\|republish]` | data-tiedostot SQLite-tietokantaan `/var/lib/nxd/data.sqlite`; generoidut `.lua`-tiedostot dnsdistille — ilman `apply` vain vertailu (ei kirjoita mitään); `republish` kirjoittaa `.lua`-tiedostot tietokannasta (`lua-drift`-varoituksen korjaus) |
| `own-domains-import [apply]` | omat domainisäännöt Pi-holen `gravity.db`:stä `own_domains`-tauluun — ilman `apply` vain raportti (ei kirjoita mitään); `apply` korvaa taulun ja kirjaa `data.log`-lokiin |
| `lists-import [apply]` | `lists`-taulun rakentaminen Pi-holen käytössä olevista adlist-osoitteista — ilman `apply` vain raportti (url, ehdotettu kategoria, Pi-holen ryhmät, ohitukset); `apply` korvaa taulun ja kirjaa `data.log`-lokiin |
| `lists-update` | lataa `lists`-taulun estolistat kansioon `/var/lib/nxd/lists/` (`<urlin tiiviste>.txt`); virhe, verkosta tyhjänä tullut tai yli 50 % pienentynyt lista säilyttää edellisen toimivan tiedoston (tyhjä oma lista on sallittu); ei-tyhjän ajon lopuksi listat käännetään `blocklist.cdb`:ksi ja julkaistaan uusi pakettiversio |
| `bundle-build` | rakentaa `blocklist.cdb`:n ladatuista listoista, `users.cdb`:n ja `config.cdb`:n tietokannasta ja julkaisee ne uutena versiona kansiossa `/var/lib/nxd/bundle/v<n>/` (`current`-linkki vaihtuu atomisesti, 3 uusinta versiota säilyy, muuttumattomat lähteet eivät tuota uutta versiota; dnsdist päättää paketista, `why` ja `inspect` lukevat sitä) |
| `bundle-compare [names-per-list]` | CDB-vaihetta edeltävä vertailu Pi-hole ↔ paketti: otosnimet (oletus 150/lista, kaikki omat säännöt; jokainen sekä itsenään että `nxdcmp.`-etuliitteellä) kysytään suoraan Pi-holelta profiilin ECS-osoitteella ja tulokset verrataan elävän paketin `domainDecision`-päätökseen; `differ`/`drift`/`error`-rivit, puuttuvat `users.cdb`-tietueet ja puuttuvat listatiedostot lasketaan — lopetus 1 jos niitä on, 0 vain puhtaalla ajolla; vain luku, ei kirjoita mitään |
| `deploy [status\|dry-run\|<commit>]` | repon muutosten käyttöönotto palvelimelle (ks. Repo ja deploy) |

Suoraan ajettavat skriptit: `sudo /opt/nxd/commands/system/ovh-dyn.ts` (DynHost heti), `sudo /opt/nxd/commands/system/safesearch-update.ts` (SafeSearch-IP:t heti) ja `node /opt/nxd/commands/system/cdb-fixture.ts /tmp/<hakemisto> <variantti>` (CDB-testin testitiedostot; ei ole komentolistalla).

**Kuukausihuolto:** `sudo apt update && sudo apt upgrade`, `update-caddy` (Caddy on pidossa), `sudo pihole -up` (Pi-holen päivitykset, kunnes C2 poistaa sen), lopuksi `check`. SSD:n kunto: `sudo smartctl -A /dev/sda` (Remaining laskee hitaasti, Reallocated pysyy 0:ssa).

## Tiedostot

### Skriptit ja data (/opt/nxd/)

Komennot (`/opt/nxd/commands/`):

| Polku | Sisältö |
|---|---|
| `users/` | account-, käyttäjä-, profiili-, rate-limit-, rotate-, update- ja sync-skriptit, who-ecs, usage |
| `checks/` | check, details, check-ports, reset-logs, why, inspect |
| `system/` | varmuuskopiot, update-caddy, sync-dnsdist-cert, ovh-dyn.ts, file-check, live, ip-tag, commands, julkisen sivun skriptit (build-public-page, public-page, public-stats), safesearch-update, cdb-fixture |

Asetukset ja data (`/opt/nxd/dns/`):

| Polku | Sisältö |
|---|---|
| `config.env` | `DOMAIN` |
| `public/public-page.template.html` | julkisen sivun pohja |
| `data/users.lua` | profiilit — generoidaan tietokannasta (root:_dnsdist 640) |
| `data/limits.lua` | rajat — generoidaan tietokannasta (root:_dnsdist 640) |
| `data/debug.lua` | debug-tilojen päättymisajat — generoidaan tietokannasta (root:_dnsdist 640) |
| `data/safesearch.lua` | SafeSearch-IP:t (root 644) |
| `data/pihole-api.pass` | Pi-holen sovellussalasana (root 600) |
| `data/profiles/` | iOS-profiilien UUIDt |
| `backup-recipient.txt` | age-julkinen avain |
| `deploy.ts` | deploy-komennon lähde (`/usr/local/bin/deploy` osoittaa tähän) |

Kaikki skriptit on siirretty TypeScriptiin ja bash-versiot on poistettu (S12); `/usr/local/bin/<komento>` -linkit osoittavat `.ts`-tiedostoihin.

### Asetukset

| Polku | Mitä |
|---|---|
| `/etc/caddy/Caddyfile`, `public-root.caddy`, `ovh.env` | Caddy, julkisen sivun reitti, OVH API -avain (root 600) |
| `/etc/systemd/system/caddy.service.d/` | `domain.conf` (DOMAIN), `override.conf` (ovh.env), admin.conf (admin-soketti) |
| `/etc/dnsdist/dnsdist.conf`, `tls/` | dnsdist, DoT-varmenteen kopio |
| `/etc/systemd/system/dnsdist.service.d/override.conf` | dnsdist käyttäjänä `_dnsdist` |
| `/etc/pihole/` | Pi-holen asetukset, `gravity.db`, `pihole-FTL.db` |
| `/etc/unbound/unbound.conf.d/` | unbound, `hardening.conf`, `performance.conf` |
| `/etc/ufw/before.rules`, `before6.rules` | yhteysrajat, dnsdistin lähtevän liikenteen esto |
| `/etc/wireguard/`, `/etc/pivpn/` | VPN |
| `/etc/ovh-dynhost.env` | DynHost-tunnus (root 600) |
| `/etc/ssh/sshd_config.d/00-hardening.conf` | SSH vain avaimella, ei rootia |
| `/etc/sudoers.d/10-timeout` | sudo muistaa salasanan 15 min (muokkaus `visudo -f`) |
| `/etc/systemd/journald.conf.d/size.conf` | journal vain muistissa, enintään 1 vrk |
| `/etc/logrotate.d/pihole`, `admin-audit` | lokien kierto |
| `/etc/rsyslog.d/00-nxd.conf` | ylläpitoloki suoraan levylle (auth,authpriv) |
| `/etc/tmpfiles.d/dnsdist-stats.conf` | luo `/run/dnsdist` ja `/var/lib/nxd-stats` (`_dnsdist`, 0750) |
| `/etc/apt/` (sources.list.d, preferences.d, keyrings, apt.conf.d) | ulkoiset repot: dnsdist (PowerDNS) ja nodejs (NodeSource); lähteet, avaimet, pinnaus ja automaattiset päivitykset |

### Muut

| Polku | Mitä |
|---|---|
| `/usr/local/bin` | komennot (linkit skripteihin) |
| `/usr/local/sbin` | ei enää käytössä — `*.sh`-linkit poistettiin S12:ssa; kansio voi säilyä vieraille linkeille |
| `/srv/profile/<p-...>/` | ladattavat iOS-profiilit |
| `/srv/public-built/`, `/srv/public-root/` | julkinen sivu: rakennettu ja julkaistu |
| `/var/lib/caddy/` | varmenteet |
| `/var/lib/admin-audit/` | `auth.log`, `files.log`, `data.log`, `backup.status`, `manual-backup.status` |
| `/var/log/caddy/`, `/var/log/ovh-dyn.log` | Caddyn pääsyloki, DynHost-loki |
| `/run/dnsdist/ratelimit.stats` | rajaylitysten laskurit |
| `/var/lib/nxd-stats/*.stats` | kyselyjen päiväsummat (dnsdist kirjoittaa, `trim-stats` siivoaa) |
| `/var/lib/nxd/data.sqlite` | DNS-datan SQLite-tietokanta (`data-import`; vain root, 600 — tilit, käyttäjät, profiilit, rajat, debug-tilojen päättymisajat, omat domainit ja estolistojen kirjaus ovat tietokannan hallussa ja `.lua`-tiedostot generoidaan niistä) |
| `/var/lib/nxd/lists/` | `lists-update`:n lataamat estolistat (`<urlin tiiviste>.txt`; uudelleenladattavissa, ei varmuuskopiossa) |
| `/var/lib/nxd/bundle/` | CDB-paketti: `v<n>/`-kansiot (`blocklist.cdb`, `users.cdb`, `MANIFEST`-tarkistussummat) + `current`-linkki; 3 uusinta versiota säilyy, ei varmuuskopiossa — `sudo bundle-build` tai seuraava tallennus rakentaa uudelleen |
| `/run/nxd-public/stats.json` | julkisen sivun tilastot (`public-stats.ts` minuutin välein, muistissa) |
| `/usr/local/src/pivpn` | PiVPN:n skriptit (git-klooni; `/opt/pivpn` ja `/usr/local/bin/pivpn` ovat linkkejä tänne) |
| `/mnt/backup` | USB-levyn liitoskohta varmuuskopion ajaksi |
| `/opt/nxd/core/`, `/opt/nxd/package.json` | TypeScript-ydin ja sen `package.json` (deploy kopioi reposta) |
| `/opt/nxd/repo` | git-repon klooni (vain luku), josta deploy kopioi tiedostot |
| `/etc/cron.d/nxd` | omat ajastukset (repossa server/cron/nxd) |
| `/var/lib/nxd-deploy/, /var/log/nxd-deploy.log` | deployn tila (viimeisin commit, edelliset tiedostot) ja loki |
| `/root/.ssh/nxd-deploy, /root/.ssh/config` | GitHubin deploy-avain (vain luku) ja sen käyttö |
