# nxd.fi DNS – tarkempi kuvaus

`nxd.fi` DNS on salattu DNS-palvelu (DoH ja DoT), joka suodattaa mainoksia, seurantaa ja haitallisia sivustoja profiilikohtaisesti. Se pyörii yhdellä Debian-koneella (`mini`) kotiverkossa osoitteessa `dns.nxd.fi`. Tämä tiedosto kuvaa tarkemmin, mistä osista palvelu koostuu ja miten ne toimivat yhdessä. Lopussa on komentoviite ja tiedostoluettelo. Tekniikat on selitetty tiedostossa `06-technologies.md`.

Dokumentissa ei ole salaisia arvoja (DoH- tai DoT-nimiä, latauslinkkejä, avaimia). Esimerkkiarvot kuten `a3f9c1` ja `liisa` ovat keksittyjä.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

## Arkkitehtuuri

Palvelu on ketju, jossa jokaisella osalla on yksi tehtävä: Caddy ja `dnsdist` ottavat yhteydet vastaan, `dnsdist` tunnistaa kysyjän ja suodattaa CDB-paketin perusteella, ja `unbound` hakee vastauksen internetistä. Pi-hole on poistettu (`C2-3`-vaiheessa). Internetiin näkyvät Caddy ja WireGuard.

```
laite ─DoH :443 *.dns /dns-query─> Caddy ─h2c+x-nxd-sni─> dnsdist :8053 ─> unbound ─> juuripalvelimet
laite ─DoT :853─> Caddy ─> dnsdist ────────────> unbound ─> juuripalvelimet
laite ─:53 (kotiverkko/VPN/loopback)───────────> dnsdist ─> unbound ─> …
```

DNS-kyselyn ketju · 6 kerrosta, 2 hylkäyskohtaa

| Osa | Rooli | 
| ----- | ----- | 
| Caddy | TLS ja varmenteet webissä (`:443`), DoT-välitys SNI:n mukaan (`:853` → `dnsdist` `:8853`), latauslinkit ja julkinen sivu, katkaisee muun, välittää DoT-asiakkaan IP-osoitteen (`PROXY v2`); profiilien DoH:n portiton osoite (`:443` `/dns-query`) välitetään `dnsdist`-palvelimelle poolatulla `h2c`-yhteydellä `:8053`-porttiin (asiakkaan SNI `x-nxd-sni`-otsakkeessa); DoH:n TLS päättyy Caddyyn | 
| `dnsdist` | DoH *loopback*-osoitteessa `:8053` `h2c`-yhteytenä (yksi reitti: Caddyn `:443` `/dns-query`-välitys; tunniste `x-nxd-sni`-otsakkeesta), DoT:n takapäässä `:8853`, tunnistaa profiilin DoH- tai DoT-tunnisteesta (`x-nxd-sni`-otsake tai SNI) tai lähdeosoitteesta (`:53` `BINDS`), nopeusrajat, suodatuspäätös CDB-paketista (omat sallinnat > omat estot > luokat), SafeSearch `kids`-profiilille, CNAME-tarkistus vastauksessa, tuntematon → `REFUSED` | 
| `unbound` | hakee vastaukset itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset | 
| WireGuard (PiVPN) | VPN ylläpitoon (SSH vain sen tai kotiverkon kautta) | 
| `ufw` | palomuuri: sallitut portit, yhteysrajat IP-osoitetta kohden sekä `dnsdist`- ja Caddy-palvelimien lähtevän liikenteen rajoitus | 
| OVH | domain `nxd.fi`, DNS-vyöhyke ja DynHost (kodin vaihtuva IP-osoite) | 

**Portit internetiin:** TCP `80` (Caddy ohjaa HTTPS:ään), TCP `443` (profiilien lataus, julkinen sivu, ACME, DoH `/dns-query` *wildcard*-nimissä — profiiliasiakkaat yhdistävät tähän), UDP `443` (HTTP/3), TCP `853` (DoT — Caddy välittää `dnsdist`-palvelimelle) ja UDP `51820` (WireGuard). Reititin ohjaa nämä `mini`-koneelle; muut portit päättyvät reitittimeen. Palomuuri (`ufw`) päästää kotiverkosta (`192.168.0.0/24`) ja VPN-liitännästä (`wg0`) kaikki portit, joten SSH (`22`) toimii vain niistä eikä näy internetiin. Portti `53` on auki kotiverkon ja VPN:n liitännöissä (DNS laitteille) — `dnsdist` kuuntelee niissä `C1`-vaiheen jälkeen. UDP `67`/`68` ei enää tarvita `mini`-koneella, koska reititin jakaa DHCP:n.

**Sisäiset portit:** `dnsdist` `8053` (DoH `h2c`, Caddyn takana), `8853` (DoT, Caddyn takana) ja `53` (*loopback*) sekä `unbound` `5335`. `dnsdist`-palvelimella ei ole julkista porttia.

**Laitteisto:** Samsung NF210 -kannettava, Debian 13 `amd64` (BIOS *legacy*), Transcend SSD220S `120 GB`, noin `2 GB` muistia, kotiverkon osoite `192.168.0.99` (NetworkManager-profiili `wired`, staattinen IP-osoite, DNS `127.0.0.1`). Reititin on taas kotiverkon DHCP-palvelin (`C1`-vaiheen jälkeen, koska `pihole-FTL`-palvelun DHCP päättyi sen poistuessa); se jakaa DNS-osoitteeksi `192.168.0.99`, ja varaus pitää `mini`-koneen osoitteen paikallaan. `journald` on muistissa (enintään `1 vrk`), ja `tlp` hoitaa virranhallinnan.

## Kyselyn kulku

Kysely hylätään mahdollisimman aikaisin: Caddy katkaisee kaiken muun web-liikenteen, ja `dnsdist` hylkää tuntemattomat profiilit ja rajojen ylitykset ennen kuin `unbound` tekee mitään.

 1. **Laite** kysyy salatusti: DoH (HTTPS, osoite `https://<nimi>/dns-query` — portiton, joten `:443`) tai DoT (TLS, portti `853`). Molemmissa tunniste on sama: palvelimen nimi `<16 hex>.dns.nxd.fi` (`F4`-aikana luodut profiilit käyttävät `32` heksamerkkiä — molemmat muodot kelpaavat).

 2. **DNS ja reititin.** `dns.nxd.fi` osoittaa kodin julkiseen IP-osoitteeseen (OVH DynHost). Reititin ohjaa portit `mini`-koneelle, ja `ufw` rajoittaa yhteyksien määrää IP-osoitetta kohden.

 3. **Caddy (DoT, web ja DoH).** DoH saapuu yhtä reittiä: profiiliasiakkailta portittomalla osoitteella `https://<nimi>/dns-query` porttiin `443`, jossa Caddy purkaa TLS:n ja välittää `/dns-query`-pyynnöt `dnsdist`-palvelimelle poolatulla `h2c`-yhteydellä `127.0.0.1:8053`-osoitteeseen — asiakkaan SNI välittyy pyyntökohtaisena `x-nxd-sni`-otsakkeena, joten tunniste ei muutu ja yksi poolattu yhteys palvelee kaikkia asiakkaita. DoT: Caddy ei pura salausta, vaan katsoo kättelyn SNI-nimen ja välittää yhteyden salattuna `dnsdist`-palvelimelle, jos nimi on muotoa `*.dns.nxd.fi`. DoT-yhteyden alkuun lisätään asiakkaan oikea IP-osoite (`PROXY v2`); DoH-yhteydessä asiakkaan IP-osoite saapuu `X-Forwarded-For`-otsakkeessa, johon `dnsdist` luottaa (`trustForwardedForHeader`). Muu web-liikenne: julkinen sivu ja profiilien lataukset; kaikki muu katkaistaan vastaamatta.

 4. **`dnsdist`** (DoT-yhteydessä purkaa ensin TLS:n; DoH-yhteydessä tunniste on `x-nxd-sni`-otsake) käy säännöt läpi järjestyksessä: IP-raja → profiilin tunnistus `x-nxd-sni`-otsakkeesta (DoH) tai SNI:stä (DoT) tai lähdeosoitteesta (`BINDS`) → suodatuspäätös CDB-paketista (omat sallinnat > omat estot > estoluokat) → `kids`-profiilille SafeSearch → käyttäjä- ja tiliraja. Tuntematon profiili ja rajan ylitys saavat vastauksen `REFUSED`.

 5. **`unbound`** vastaa välimuistista tai hakee nimen rekursiolla ja tarkistaa DNSSEC-allekirjoitukset. Paikalliset nimet (`mini`, `pi.hole`, `*.lan`, PTR) ratkaistaan suoraan `local-names.conf`-tiedostosta.

Vastaus kulkee samaa reittiä takaisin; `dnsdist` tarkistaa vastauksen CNAME-kohteet: jos kohde on estolistalla, koko vastaus korvataan estolla. Esimerkki: käyttäjän `a3f9c1/liisa` `default`-profiili kysyy `ads.example.net`-nimeä. `dnsdist` tunnistaa SNI:stä profiilin, löytää nimen Hagezi PRO -luokasta (`ads`) `blocklist.cdb`-tiedostosta ja vastaa `0.0.0.0`-osoitteella. `unbound`-palvelinta ei kysytä lainkaan.

### Muut reitit

* **Kotiverkon laitteet** kysyvät `dnsdist`-palvelimelta suoraan portista `53` (reititin jakaa DHCP:llä osoitteen `192.168.0.99` DNS-palvelimeksi). Caddy ei ole mukana, ja suodatus tapahtuu `BINDS`-säännön määrittämällä pääprofiililla (`u/nxd/markus/default`) samojen luokkien perusteella.

  Jos kotiverkon laite tarvitsee omaa profiilia (esimerkiksi TV-boksi), luodaan käyttäjä (`add-user`) ja profiili, ja laitteen IP-osoite sidotaan `dnsdist`-palvelimen `BINDS`-taulussa profiilin `u/<tili>/<käyttäjä>/<profiili>`-tunnisteeseen (TV-boksi: `192.168.0.159/32` → `u/nxd/tv/default`, `/24`-sääntöä ennen). `del-profile` ja `del-user` kieltäytyvät poistamasta sidottua profiilia (`checkProfileBind` löytää tunnisteen asennetusta `dnsdist.conf`-tiedostosta) — sidos poistetaan ensin asetuksesta. Asiakkaaksi sidotaan se laite, joka itse tekee DNS-kyselyt (esimerkiksi TV:hen kytketty boksi, ei itse televisio).

* **Profiilin asennus:** iOS-profiili ladataan Caddyn kautta salaisesta polusta `/p-<hex>/nxd_doh.mobileconfig` (tiedostot kansiossa `/srv/profile`). Profiili toimii iOS-, iPadOS- ja macOS-laitteilla. Profiilissa on `PayloadScope = System`, koska macOS 26 ja uudemmat versiot hylkäävät DNS-profiilin muuten virheellä `"VPN Service payload could not be installed"` (`-319`); iOS ohittaa avaimen. Caddy lähettää latauksille otsikon `Cache-Control: no-store`, ettei selain tarjoa vanhaa profiilia välimuistista (profiilin päivityksen jälkeen lataa uusi profiili ja tarkista, että tiedostossa on `PayloadScope`). Paikallinen nimi `mini` selviää kotiverkon osoitteeksi `192.168.0.99` (`local-names.conf`) DoH-profiilistakin huolimatta; Macin SSH-asetuksen `HostName`-IP-osoite on jäännös ennen tätä korjausta eikä sitä enää tarvita.

* **VPN:** WireGuard-tunneli (UDP `51820`) tuo laitteen kotiverkkoon osoitteella `10.233.34.x`. WireGuardin tavallinen kättely ei ole kvanttikestävä; laitekohtaisen `PresharedKey`-lisäsuojan hallinta on selitetty tiedostossa `06-technologies.md`.

## Komponentit

### Caddy

Caddy on verkkopalvelin, joka hankkii ja uusii varmenteensa itse. Se ei tee DNS-päätöksiä (DoH päättyy `dnsdist`-palvelimeen); sen tehtävät ovat julkinen sivu, iOS-profiilien lataus, DoT:n TCP-välitys ja profiilien DoH:n portiton `:443` `/dns-query`-välitys `dnsdist`-palvelimelle poolatulla `h2c`-yhteydellä (asiakkaan SNI `x-nxd-sni`-otsakkeessa). Tämä Caddy on käännetty `xcaddy`-työkalulla kahdella lisäosalla: **ovh** (DNS-haaste OVH:n API:lla *wildcard*-varmennetta varten) ja **layer4** (TCP-tason ohjaus DoT:lle). Siksi Caddy on `apt`-paketinhallinnassa pidossa (*hold*) ja päivitetään komennolla `update-caddy`, joka rakentaa uuden binäärin, validoi asetukset ja vaihtaa sen (`mini`-koneella jopa `30 min`).

Domainit tulevat ympäristömuuttujista `DOMAIN` ja `ROOT_DOMAIN` (`/opt/nxd/dns/config.env`, ladataan `systemd`-lisätiedostolla `caddy.service.d/domain.conf`). OVH:n API-avain ladataan samoin (`override.conf` → `/etc/caddy/ovh.env`). Caddy lukee nämä vain käynnistyessään.

```
{
    email {env.CADDY_EMAIL}              # Let's Encryptin yhteystieto (/etc/caddy/ovh.env)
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

(tls_hybrid) {                          # yhteinen TLS-lohko:
    protocols tls1.3                    # vähintään TLS 1.3
    curves x25519mlkem768               # vain hybridiavainvaihto
}
(access_log) {                          # yhteinen pääsyloki
    log { ... roll_keep_for 24h, roll_interval 1h }
}

{$DOMAIN} {                              # dns.nxd.fi
    tls {
        import tls_hybrid
    }
    import access_log

    @prof path_regexp ^/p-[0-9a-f]{16,32}/nxd_doh\.mobileconfig$
    handle @prof {
        root * /srv/profile
        @noprof not file
        abort @noprof                    # tuntematon latauspolku: ei 404:ää
        header Content-Type application/x-apple-aspen-config
        header Cache-Control "no-store"
        header {                         # sama otsakejoukko kuin public-root.caddy:ssä
            X-Robots-Tag "noindex, nofollow"
            Strict-Transport-Security "max-age=15552000"
            X-Content-Type-Options "nosniff"
            Referrer-Policy "no-referrer"
            X-Frame-Options "DENY"
            Permissions-Policy "geolocation=(), microphone=(), camera=()"
            Content-Security-Policy "default-src 'none'; ..."
            -Server
        }
        file_server
    }

    handle {
        abort                            # kaikki muu katkaistaan
    }
}

{$ROOT_DOMAIN} {                         # nxd.fi — julkinen sivu
    tls {
        import tls_hybrid
    }
    import access_log
    import /etc/caddy/public-root.caddy  # julkinen sivu, kun päällä
    @report {
        path /api/report
        method POST
    }
    handle @report {                     # ilmoituslomakkeen ainoa päätepiste
        reverse_proxy 127.0.0.1:8080     # API-palvelu
    }
    handle {
        abort
    }
}

*.{$DOMAIN} {
    tls {
        import tls_hybrid
        dns ovh { ... }                  # wildcard-varmenne DNS-haasteella
    }
    @doh path /dns-query                # profiiliosoite on portiton — kaikki DoH :443:een
    handle @doh {                       # (ei porttia ServerURL:ssä)
        @dohother not method GET POST
        abort @dohother
        request_body {
            max_size 64KB
        }
        reverse_proxy 127.0.0.1:8053 {
            # tunniste pyyntökohtaisena x-nxd-sni-otsakkeena — yksi
            # poolattu yhteys palvelee kaikkia asiakkaita
            header_up X-NXD-SNI {http.request.tls.server_name}
            transport http {
                versions h2c
            }
        }
    }
    handle {
        abort                            # muu kuin /dns-query katkaistaan
    }
}


```

Caddy käyttää ensimmäistä `handle`-lohkoa, jonka ehto (*matcher*) osuu; viimeinen `handle { abort }` ottaa kaiken muun. `abort` sulkee yhteyden vastaamatta mitään, joten skanneri ei näe edes HTTP-virhekoodia. *Wildcard*-lohko hankkii varmenteen `*.dns.nxd.fi` ja palvelee DoH:n `:443`-reittiä: vain `/dns-query` (`GET`/`POST`, runko enintään `64 KB`) välitetään `dnsdist`-palvelimelle poolatulla `h2c`-yhteydellä `127.0.0.1:8053`-osoitteeseen, ja asiakkaan SNI välittyy pyyntökohtaisena `x-nxd-sni`-otsakkeena — profiiliosoite `https://<nimi>/dns-query` on portiton, joten kaikki DoH-asiakkaat saapuvat `:443`-porttiin ja reitti on välttämätön (osoitteeseen ei kirjoiteta porttia, koska Apple-asiakkaat — iOS-profiilit ja macOS-`.mobileconfig`-tiedostot — jättävät `ServerURL`-osoitteen portin huomiotta ja ottaisivat silti yhteyden `:443`-porttiin). Muut *wildcard*-polut katkaistaan `abort`-toiminnolla. Sama varmenne palvelee DoT:n `:8853`-päätöstä; DoH:n polulla varmenne ei ole käytössä. Latauspolun heksadesimaaliosan pituus on rajattu `16–32` merkkiin (`p-[0-9a-f]{16,32}` — nykyiset `16`-merkkiset ja `F4`-ajan `32`-merkkiset polut reitittyvät). Latauspolku, jota vastaavaa tiedostoa ei ole, katkaistaan samoin kuin muutkin tuntemattomat polut, joten `404`-vastauksesta ei voi päätellä polkumuodon olemassaoloa. DoH-kyselyjä ei kirjata mihinkään: Caddyn `:443` `/dns-query`-pyynnöt menevät *wildcard*-sivustolle, jolla ei ole `log`-lohkoa. Julkisen sivun tarjoaa `{$ROOT_DOMAIN}`-lohko (`nxd.fi`), joka tuo reitin `/etc/caddy/public-root.caddy`, välittää `POST /api/report` -pyynnöt API-palvelulle (`127.0.0.1:8080` — ainoa `/api/*`-polku, jonka Caddy päästää läpi) ja katkaisee muun liikenteen; `{$DOMAIN}`-lohko (`dns.nxd.fi`) vastaa enää vain profiilien latauspoluista. TLS-asetukset (`protocols tls1.3`, `curves x25519mlkem768`) ja pääsyloki on määritetty kerran jaetuissa snippet-lohkoissa `(tls_hybrid)` ja `(access_log)`, joita kaikki kolme sivustoa käyttävät.

### `dnsdist`

`dnsdist` on DNS-kuormantasaaja ja -suodatin (PowerDNS). Versio `2.1` asennetaan PowerDNS:n omasta reposta (`trixie-dnsdist-21`; lähde ja pinnaus repossa `server/apt/`, avain `/etc/apt/keyrings/dnsdist-21-pub.asc`), koska Debianin `1.9` on PowerDNS:n tuessa EOL `21.7.2026` alkaen. Asetukset ovat edelleen Luaa, ei YAMLia: logiikka (käyttäjät, rajat, tilastot, virheenkorjaus, SafeSearch) on Lua-funktioita. `2.1` etsii ensin `dnsdist.yml`-tiedostoa ja käyttää `dnsdist.conf`-tiedostoa, kun sitä ei ole; paketin mallitiedostot `*-dist` jäävät käyttämättä. Tietoturvapäivitykset tulevat `unattended-upgrades`-palvelulla (`/etc/apt/apt.conf.d/52unattended-dnsdist`, *origin* `PowerDNS`, *codename* `trixie-dnsdist-21`). Sen asetukset (`/etc/dnsdist/dnsdist.conf`) ovat Lua-ohjelmaa, joten profiilin tunnistus ja rajat ovat tavallista koodia. Se ajetaan käyttäjänä `_dnsdist` (`systemd` `override.conf`), ja palomuuri estää sitä ottamasta yhteyttä koneen ulkopuolelle — ainoa poikkeus on DNS4EU-vararesolveri `86.54.11.1` (UDP ja TCP `53`).

**Tärkeimmät tehtävät:**

* **`PROXY v2` -purkaminen:** Caddy lisää DoT-yhteyksiin `PROXY v2` -otsakkeen, joka sisältää asiakkaan oikean IP-osoitteen. DoH-yhteydessä `PROXY`-otsaketta ei ole — yhteys tulee `127.0.0.1`-osoitteesta, mutta asiakkaan oikea IP-osoite saapuu `X-Forwarded-For`-otsakkeessa, johon `dnsdist` luottaa (Caddy asettaa sen ja hylkää asiakkaan lähettämät arvot). `dnsdist` purkaa `PROXY`-otsakkeen ensimmäisenä vaiheena.

* **Profiilin tunnistus:** DoH-kyselyistä `x-nxd-sni`-otsakkeesta (Caddyn välittämä SNI) ja DoT-kyselyistä TLS-SNI-nimestä (pienillä kirjaimilla) — sama nimi on tunniste molemmille protokollille — pelkästä DNS:stä lähdeosoitteesta (`BINDS`-taulu täyttää `u/<tili>/<käyttäjä>/<profiili>`-avaimen). Jos profiilia ei löydy, vastaus on `REFUSED`.

* **Suodatuspäätös CDB-paketista:** `blocklist.cdb` etsii nimen tarkasti ja sen ylemmät nimikkeet; `users.cdb` antaa profiilin luokkapeitteen ja omat säännöt. Järjestys: oma sallinta > oma esto > profiilin luokat. Estetty vastaus on `0.0.0.0` (A) tai `::` (AAAA). `CNAME`-kohde tarkistetaan vastauksessa — estetty kohde muuttaa koko vastauksen estomuotoon.

* **Rajoitukset:** *token bucket* -rajat järjestyksessä IP-osoite (`config.cdb` `ip`), profiili ja tili. Profiilin raja asetetaan käyttäjälle ja koskee jokaista sen profiilia erikseen. Ylitys → `REFUSED`.

* **SafeSearch:** `kids`-profiilissa vastaa hakukoneiden kyselyihin suoraan SafeSearch-palvelimen IP-osoitteella (`config.cdb` `safe/<kohde>`, `dnsdist`-palvelimen `DNSAction.Spoof`).

* **Päiväsummat ja uhkaestot:** kyselyt ja estot kirjataan profiilikohtaisesti (`/var/lib/nxd-stats/`); `threat`-luokan osumat lisäksi tiedostoon `/var/lib/nxd-threats/<päivä>.log`. Uhkakirjaus kytketään käyttäjäkohtaisesti komennolla `set-threats`, ja se on oletusarvoisesti pois päältä uusilla profiileilla, kun taas päiväsummat ovat oletuksena päällä.

* **Pakettivahti:** `maintenance()` vertaa `current/MANIFEST`-tiedoston versiota joka sekunti, lataa kaikki kolme CDB-tiedostoa uudelleen version vaihtuessa ja kirjoittaa version tiedostoon `/run/dnsdist/bundle.version` (`check` → `Bundle`).

```
addDOHLocal("127.0.0.1:8053", nil, nil, {"/dns-query"},
  {enableProxyProtocol=false, keepIncomingHeaders=true,
   trustForwardedForHeader=true})
                                                 -- DoH vain loopbackissa, h2c, ei varmentetta
                                                 -- (Caddy :443 /dns-query on ainoa reitti;
                                                 -- tunniste x-nxd-sni-otsakkeessa,
                                                 -- asiakas-IP X-Forwarded-For:ssa)
addTLSLocal("127.0.0.1:8853", crt, key, {..., minTLSVersion="tls1.3"})
                                                 -- DoT, dnsdist purkaa TLS:n,
                                                 -- vähintään TLS 1.3
addLocal("127.0.0.1:53")                         -- loopback
addLocal("192.168.0.99:53")                      -- kotiverkko
addLocal("10.233.34.1:53")                       -- VPN

BINDS: 127.0.0.0/8 + 192.168.0.0/24 + 10.233.34.0/24 → u/nxd/markus/default
        192.168.0.159/32 (tv-boksi) → u/nxd/tv/default  -- ennen /24:ää

setTCPRecvTimeout(30)                          -- TCP/DoT-yhteys saa olla joutilana
                                                 -- 30 s (oletus 2 s)
newServer({address="127.0.0.1:5335", name="unbound", order=1})
                                                 -- unbound (ECS:iä ei enää lisätä)
newServer({address="86.54.11.1", name="dns4eu", order=2,
           checkInterval=10, maxCheckFailures=2, rise=2, mustResolve=true})
                                                 -- DNS4EU-vararesolveri
setServerPolicy(firstAvailable)                 -- kaikki kyselyt alimmanumeroiselle
                                                 -- toimivalle backendille


```

**Vararesolveri (DNS4EU).** `dnsdist` ohjaa kaikki kyselyt `unbound`-palvelimelle niin kauan kuin se vastaa; kun `unbound`-palvelimen terveystarkistukset merkitsevät sen alas (DNS4EU-palvelinta kysytään `10` sekunnin välein), kyselyt menevät sen sijaan DNS4EU-palvelimelle (`86.54.11.1`, vain kun `unbound` on alhaalla). `dnsdist`-palvelimen suodatus, rajat ja SafeSearch tehdään ennen välitystä, joten estot toimivat myös vararesolverin aikana. Varalla ollessa paikalliset nimet (`mini`, `*.lan`, PTR) eivät ratkea, DNSSEC-tarkistus on DNS4EU-palvelimen varassa ja kyselyt ovat näkyvissä sen operaattorille. `check` näyttää `Resolver`-rivin (tilatiedosto `/run/dnsdist/upstream`, jonka `maintenance()` kirjoittaa) ja varoittaa `fallback`-merkillä, kun vararesolveri on käytössä, ja `fallback-down`-merkillä, jos vararesolveri itse ei vastaa.

* **Tiedostot ajon aikana:** `dnsdist` lukee kolmea `newCDBKVStore`-tiedostoa: `/var/lib/nxd/bundle/current/blocklist.cdb`, `users.cdb` ja `config.cdb` (päivitys version vaihtuessa, ei tiedoston ajankohdan perusteella). `.lua`-datatiedostoja se ei enää lue — `C2-2` poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n kokonaan, ja `safesearch.lua` poistui `4d D2`-vaiheessa, kun osoitteet siirtyivät tietokannan `safesearch`-tauluun. Profiilien ja rajojen muutokset toimivat ilman uudelleenkäynnistystä paketin kautta. IP-rajan muutos ja varmenteen vaihto käynnistävät `dnsdist`-palvelimen uudelleen.

* **DoT-varmenne:** `dnsdist` lukee kopion (`/etc/dnsdist/tls/`) vain käynnistyessä — *wildcard*-varmenne palvelee DoT:n `:8853` TLS-päätöstä (DoH:n polulla varmenne ei ole käytössä). `sync-dnsdist-cert` tarkistaa lähdeparin ensin `openssl`-työkalulla (varmenne ja avain jäsentyvät ja niiden julkiset avaimet täsmäävät — viallinen pari keskeyttää komennon ennen kopiointia ja uudelleenkäynnistystä), kopioi sitten Caddyn uusimman varmenteen ja käynnistää `dnsdist`-palvelimen uudelleen (`cron` sunnuntaisin).

* **Laskurit:** rajaylitykset kirjoitetaan noin `10 s` välein tiedostoon `/run/dnsdist/ratelimit.stats` (ei kyselyjen sisältöä); ne nollautuvat uudelleenkäynnistyksessä.

* **Päiväsummat:** `dnsdist` laskee jokaisen kyselyn profiilin kyselyihin ja estopäätökset (pyyntöhetken esto tai vastauksen `CNAME`-kohde) estoiksi. Estetty on `A`-vastaus `0.0.0.0` tai `AAAA`-vastaus `::` (sama estomuoto kuin Pi-holen `NULL`-menetelmä); `dnsdist` lukee vastauksen tavut jäsentimellä (`getContent`, `newDNSPacketOverlay`). Luvut pidetään muistissa ja kirjoitetaan minuutin välein ja keskiyöllä tiedostoon `/var/lib/nxd-stats/VVVV-KK-PP.stats`, rivit muotoa `tili/käyttäjä/profiili kyselyt estetyt`, sekä koko palvelun summa `_all`. Uudelleenkäynnistyksessä päivän luvut luetaan tiedostosta. SafeSearch-vastaukset ja rajan takia hylätyt kyselyt eivät ole mukana. Käyttäjä, jonka `stats=false` (`set-stats <tili> <käyttäjä> off`), lasketaan vain summaan `_all`. Tiedostoissa ei ole domaineja, kellonaikoja eikä IP-osoitteita. `threat`-luokan estot kirjataan erikseen `/var/lib/nxd-threats/<päivä>.log`-tiedostoon (`HH:MM:SS tili/käyttäjä profiili nimi`) ja säilyvät `90 vrk`. Kirjaus kytketään käyttäjäkohtaisesti komennolla `set-threats`: se on oletusarvoisesti pois päältä uusilla profiileilla (päiväsummat ovat oletuksena päällä), ja `off` poistaa käyttäjän rivit aiempien päivien tiedostoista.

  Esimerkki tiedostosta `2026-11-05.stats`:

  ```
  nxd/markus/default 4210 512
  nxd/public/ads 380 41
  _all 4590 553
  
  ```

* **CDB-käyttäytymistesti:** repo sisältää erillisen testauskonfiguraation `server/dnsdist/test-cdb.conf`, jota ei asenneta `/etc/dnsdist`-kansioon. Se sidotaan vain silmukkaan (`127.0.0.1:39553`) ja ajetaan käsin (`dnsdist --supervised`). Se todistaa ne CDB-käyttäytymiset, joihin tuleva estolistan generaattori (tiekartta `2b`) nojaa: osuman etsintä tarkimmasta osumasta ylöspäin, `reload()`-kutsu vanhemman muokkausajan omaavalle tiedostolle ja rikkinäisen tiedoston vaikutus. Testitiedostot kirjoittaa `cdb-fixture.ts`.

### `unbound`

`unbound` on rekursiivinen resolveri, joka kuuntelee vain osoitetta `127.0.0.1:5335` ja jota käyttää vain `dnsdist`. Se validoi DNSSEC-allekirjoitukset. Välimuisti ja suorituskyky (`/etc/unbound/unbound.conf.d/performance.conf`): välimuistit `100 Mt` (viestit) ja `200 Mt` (tietueet), vanhentuneen vastauksen tarjoaminen enintään vuorokauden (`serve-expired`), TTL vähintään `5 min`, DNSSEC-avainten ennakkohaku (`prefetch-key`). Mitattu `9.11.2026`: välimuistista noin `3 ms`, täysi rekursio noin `100 ms`. Kovennukset (`/etc/unbound/unbound.conf.d/hardening.conf`): `hide-identity` ja `hide-version` (ei paljasta itseään), `qname-minimisation` (kertoo kullekin nimipalvelimelle vain sen osan nimestä, jonka se tarvitsee), `harden-below-nxdomain` (olemattoman nimen alinimienkin oletetaan olevan olemattomia) ja `use-caps-for-id` (`resolver.conf` — satunnaistaa kyselyiden nimien kirjainkoon, mikä lisää entropiaa väärennettyjä vastauksia vastaan; pieni osa nimipalvelimista voi vastata huonosti, joten tilannetta seurataan). `private-address`-lista (`resolver.conf`) suodattaa vastaukset, jotka osoittavat paikallisverkkoihin tai silmukkaosoitteisiin `127.0.0.0/8` tai `::1/128` — suoja DNS-rebinding-hyökkäyksiä vastaan. Paikalliset nimet (`mini`, `pi.hole`, `*.lan` ja `192.168.0.99`-osoitteen PTR) ratkaistaan tiedostosta `local-names.conf` (`local-zone`/`local-data` + `local-data-ptr`), joka korvasi Pi-holen `dns.reply.host`-asetuksen `C1`-vaiheessa. ECS-laajennusta ei enää käytetä — profiili tunnistetaan `dnsdist`-palvelimen sisällä. Työskentelysäikeiden määrä (`num-threads`) on konekohtainen ja luetaan tiedostosta `host-threads.conf` (koneen ydinten määrä, ei repossa — `resolver.conf` ei aseta sitä). Vanhentunut vastaus annetaan heti ja päivitetään taustalla (`serve-expired-client-timeout: 0`; `unbound` `1.23`-versiosta alkaen oletus olisi `1800 ms`:n odotus).

## Tietomalli

Malli on kolmitasoinen: **tili → käyttäjä → profiili**. Suodatus ja tunnistus tapahtuvat profiilin tasolla; käyttäjä ja tili kokoavat profiileja rajoja ja hallintaa varten.

| Taso | Mikä | Tunniste | Säilytys | 
| ----- | ----- | ----- | ----- | 
| Tili (*account*) | asiakas, esim. perhe; yhteyssähköposti, enimmäismäärät (oletusarvo `5` käyttäjää, `20` profiilia), yhteinen nopeusraja (oletusarvo `150 qps`) | lyhyt tunniste, esim. `a3f9c1` | `accounts`-taulu tietokannassa `/var/lib/nxd/data.sqlite` (yhteinen nopeusraja `limits`-taulussa) | 
| Käyttäjä | henkilö tilin alla; nopeusraja profiilia kohden (oletusarvo `50 qps`) | tili- ja nimipari, esim. `a3f9c1` `liisa`; tulosteissa ja avaimissa muodossa `<tili>/<nimi>`, esim. `a3f9c1/liisa` | `users`-taulu tietokannassa `/var/lib/nxd/data.sqlite` (nopeusraja `limits`-taulussa) | 
| Profiili | yksi suodatusasetus: `default`, `ads`, `threat`, `kids` tai `none` (ei suodatusta) | käyttäjä + profiilin nimi | `profiles`-taulu tietokannassa `/var/lib/nxd/data.sqlite` | 

Tietokanta `/var/lib/nxd/data.sqlite` (vain `root`) on ainoa auktoriteetti. Jokainen muutos on yksi transaktio: se kirjaa rivin ylläpitolokiin `data.log` ja julkaisee `users.cdb`- ja `config.cdb`-tiedostot uudelleen — `C2-2` poisti generoidut `.lua`-tiedostot (`users.lua`, `limits.lua`, `debug.lua`) ja `data-import`-komennon, joten tietokanta on ainoa datalähde (omat domainit `own_domains`-taulussa: `dnsdist` päättää niistä `users.cdb`-tietueen omista säännöistä). Estolistojen kirjaus (`lists`-taulu: `url`, kategoria, latausaika, nimimäärä, virhe) elää `lists`-taulussa, jonka `lists-update` synkronoi `LIST_SOURCES`-luetteloon joka ajolla ja ylläpitää sen lataustilaa; se ei generoi `.lua`-tiedostoja. Skannauksen määräaikaiset estot ovat omassa `scan_entries`-taulussaan (isäntänimi, brändiavain, tila, lähde ja vanhenemisaika; ks. komento `scan-entries`) ja päätyvät `blocklist.cdb`-tiedostoon `threat`-kategoriana. Vahva `candidate`-skannaustuomio luo rivin automaattisesti (lähde `scan`, `7 vrk`). Samasta datasta rakennetaan CDB-tiedostot versioituun pakettiin `/var/lib/nxd/bundle/` (tiekartta `2b A4` + `C1`): `blocklist.cdb` (nimi → luokkapeite) jokaisen `lists-update`-ajon jälkeen ja `users.cdb` + `config.cdb` samassa pakettiversiossa jokaisen tietokantakirjoituksen jälkeen — `users.cdb`-tiedoston avaimet ovat profiilin DoH- tai DoT-SNI (pienillä kirjaimilla; DoH-polku on poistunut — `profiles.path`-sarake poistettiin kokonaan) ja `u/<tili>/<käyttäjä>/<profiili>`-tunniste (`BINDS`-lähdeosoitteet), ja `config.cdb` kantaa `ip`-, `safe/<kohde>`-, `dbg/<tili>/<käyttäjä>`- ja `statkeys`-avaimet. `dnsdist` tekee päätöksensä suoraan paketista; `why` ja `inspect` lukevat samaa.

* Tilitunniste ja käyttäjänimi ovat erillisiä tunnisteita: tili alkaa kirjaimella ja on `2–16` merkkiä pitkä, käyttäjänimi alkaa kirjaimella ja on enintään `16` merkkiä — molemmat vain kirjaimia `a–z` ja numeroita. Komennot ottavat ne aina kahtena erillisenä argumenttina (esim. `show-user a3f9c1 liisa`).

* `add-user` luo automaattisesti profiilit `default` ja `none` (`none` ei suodata mitään). Muut lisätään komennolla `add-profile`. Määrärajan täytyttyä luonti kieltäytyy. Tiliä ei voi poistaa ennen sen käyttäjiä.

* Julkisen sivun profiilit kuuluvat käyttäjälle `nxd/public` (tili `nxd`, käyttäjä `public`).

### Mitä profiilille luodaan

| Osa | Muoto | Käyttö | 
| ----- | ----- | ----- | 
| DoH-osoite | `https://<16 hex>.dns.nxd.fi/dns-query` | iPhone-profiili, selaimet (SNI on tunniste; portiton osoite → `:443`, Caddy välittää `/dns-query`-polun `dnsdist`-palvelimelle) | 
| DoT-nimi | `<16 hex>.dns.nxd.fi` | Androidin Yksityinen DNS (sama SNI on DoH-tunniste) | 
| Latauspolku | `/p-<16 hex>/nxd_doh.mobileconfig` | iOS-profiilin asennus | 
| iOS-profiilin UUID | `data/profiles/<tili>-<käyttäjä>-<profiili>.uuid` | sama tunniste uusissa versioissa | 
| `PayloadScope` | `System` | `macOS 26+` vaatii tämän, jotta DoH-profiili asentuu; iOS ohittaa avaimen | 
| `AllowFailover` | `kids`: avain jätetty pois, muut: `true` | `iOS`/`macOS 26+` (*"Salli vaihto varajärjestelmään"*): kun palvelin ei vastaa, laite saa käyttää verkon tavallista DNS-palvelinta (ei suodatusta). `kids`-profiilissa ei, jotta suodatus ei putoa pois huomaamatta (avain jätetään pois, koska `iOS 26` näytti eksplisiittisen `false`-arvon kohdalla *"Kyllä"*, puuttuvan avaimen kohdalla *"Ei"*). Vanhemmat versiot ohittavat avaimen. Muutos tulee laitteelle vasta, kun profiili asennetaan uudelleen | 

`dnsdist` rakentaa hakunsa `users.cdb`-tiedoston tietueista (rakennetaan tietokannasta jokaisen muutoksen jälkeen): avaimina DoH- tai DoT-SNI (pienillä kirjaimilla) ja `u/`-tunniste.

### Salaiset tunnisteet

DoH- tai DoT-nimi (SNI) ja latauspolku ovat profiilin ainoa *"salasana"*: kuka tahansa, jolla on arvo, voi käyttää profiilia. Ne luodaan `crypto.randomBytes`-funktiolla (`8` satunnaista tavua = `16` heksamerkkiä = $2^{64}$ vaihtoehtoa; `F4`-aikana luodut profiilit käyttävät edelleen `32` heksamerkin tunnisteita, jotka ovat edelleen kelvollisia). Arvaaminen ei ole realistista, koska IP-raja päästää läpi vain `200` yritystä sekunnissa (palvelimen nykyinen `ip`-arvo; `rate-limit` näyttää sen). Todellinen riski on vuoto (kuvakaappaus, jaettu linkki, lokit), joten vuotanut arvo vaihdetaan `rotate-*`-komennoilla ja profiili asennetaan uudelleen.

DoH- tai DoT-nimi on heikompi salaisuus kuin DoH-polku ennen oli: se kulkee TLS-kättelyssä salaamattomana (SNI), joten esimerkiksi vieraan Wi-Fi-verkon ylläpitäjä tai reitittimen varrella oleva taho voi nähdä sen — sama pätee nyt molemmille protokollille, koska DoH:n tunniste on myös SNI. Latauspolku kulkee salatun yhteyden sisällä. Caddyn pääsyloki sisältää vain web-polut (enintään `24 h`, vain `root`); DoH-kyselyjä ei enää kirjata mihinkään.

### Profiilinumerointi (poistettu `C2-2`-vaiheessa)

Ennen `C1`-vaihetta `dnsdist` lisäsi kyselyyn profiilin ECS-osoitteen (`10.X.Y.Z/32`), josta Pi-hole valitsi ryhmän — `C1` lopetti välityksen ja `C2-2` poisti numeroinnin kokonaan (tietokannan `ecs`-sarake poistetaan avautuessa; `users.cdb`-tiedoston entinen `profileNo`-kenttä on varattu nollatavu). Historiaksi: `X` (`200–232`) ja `Y` (`1–254`) yksilöivät käyttäjän, `Z` (`1–254`) profiilin; alue riitti noin `8 000` käyttäjälle (`33 × 254`), joilla kullakin enintään `254` profiilia. VPN käyttää aluetta `10.233.34.x`, joten se ei törmännyt.

### Profiilin jakelu laitteille

`show-profile <tili> <käyttäjä> <profiili>` tulostaa kolme asennustapaa: iPhonen latauslinkin, Androidin DoT-nimen ja selaimen DoH-osoitteen. iOS-profiili (`nxd_doh.mobileconfig`) sisältää DoH-osoitteen valmiina. Sen nimi iPhonessa on `nxd.fi – <Nimi> (<Profiili>)` (esimerkiksi `nxd.fi – Liisa (Kids)`; nimet isolla alkukirjaimella, `default` näkyy nimellä `Recommended`, tilitunnus ei näy; muodostetaan `update-profile.ts`-tiedostossa), ja tunniste `fi.nxd.dns.<tili>.<käyttäjä>.<profiili>` pysyy samana, joten uuden version asennus päivittää vanhan eikä tee kaksoiskappaletta. `update-all-profiles` rakentaa kaikki profiilit uudelleen sunnuntaisin. Jos varmenteen avaintyyppi tai allekirjoitusmuoto muuttuu, profiilit pitää rakentaa uudelleen ja testata yhdellä laitteella ennen jakelua (taustaa: `06-technologies.md`).

## Suodatus

Profiili määrää estoluokkien joukon (`PROFILE_CATEGORY_SETS`), ja CDB-päätös käyttää vain niitä luokkia. Ennen `C1`-vaihetta sama asetus oli Pi-hole-ryhmänä; profiilin vaihto on edelleen pelkkä asetusmuutos — palvelimiin ei tarvitse koskea.

| Profiili | Pi-hole-ryhmä (historiaa) | Luokat | Estää | 
| ----- | ----- | ----- | ----- | 
| `default` | `Default` | `ads`, `threat` | mainokset, seuranta, ponnahdusmainokset, haittaohjelmat, kalastelu, huijaukset | 
| `ads` | `ads` | `ads` | mainokset ja seuranta | 
| `threat` | `security` | `dyndns`, `threat` | haittaohjelmat, kalastelu, huijaukset, dynaamisen DNS:n väärinkäyttö | 
| `kids` | `kids` | kaikki kahdeksan | kuten `default` + aikuissisältö, uhkapelit, piraattisivut, DNS- tai VPN-ohitukset; lisäksi SafeSearch | 
| `none` (ja tuntematon) | `none` | — | ei mitään | 

`default`-profiilia vastaava joukko (`ads` + `threat`) koskee myös kotiverkon ja VPN:n laitteita `BINDS`-säännön kautta.

### Estolistat

| Lista | Estää | Ryhmät | 
| ----- | ----- | ----- | 
| Hagezi PRO | mainokset, seuranta | `Default`, `ads`, `kids` | 
| OISD Big | mainokset, seuranta (toinen lähde) | `Default`, `ads`, `kids` | 
| Hagezi Pop-Up Ads | ponnahdusmainokset | `Default`, `ads`, `kids` | 
| Hagezi TIF | haittaohjelmat, kalastelu (uhkatieto) | `Default`, `threat`, `kids` | 
| Hagezi Fake | valekaupat, huijaukset | `Default`, `threat`, `kids` | 
| xRuffKez CTI | uhkatieto: tietojenkalastelu, haittaohjelmat, huijaukset (DNSBunker) | `Default`, `threat`, `kids` | 
| Hagezi DynDNS | kalastelussa käytetyt dynaamisen DNS:n palvelut | `threat`, `kids` | 
| Hagezi NSFW | aikuissisältö | `kids` | 
| Hagezi Gambling | uhkapelit | `kids` | 
| Hagezi `nosafesearch` | hakukoneet ilman SafeSearchia | `kids` | 
| Hagezi DoH/VPN/Proxy Bypass | DNS-, VPN-, Tor- ja *proxy*-palvelut | `kids` | 
| Hagezi Anti Piracy | piraattisivut | `kids` | 

`lists-update` päivittää listat neljästi päivässä (Pi-hole itsessään on poistettu `C2`-vaiheessa). Yhteensä noin `2,8` miljoonaa riviä (noin `2,5` miljoonaa eri nimeä, `7.11.2026`). Lisenssit (tarkistettu `7.11.2026`): Hagezi ja OISD `GPL-3.0`; molemmat sallivat kaupallisen käytön (`GPL`-lisenssin ehdot koskevat vain listan jakamista eteenpäin). URLhaus poistettiin `7.11.2026`, koska `abuse.ch`-palvelun ehdot (`2025`) rajoittavat kaupallista käyttöä; siinä oli noin `1 900` nimeä (`57 %` jo Hagezin TIF- tai Fake-listalla) ja `16 000` IP-osoitetta, joihin DNS-esto ei vaikuta. DNSBunkerin CTI-lista (`xRuffKez`) palautettiin `25.11.2026` — se oli poistettu `23.11.2026` omistajan päätöksestä, ja uusi `adblock.txt`-syöte ilmoittaa lisenssikseen `CC0-1.0`. Uutta listaa lisättäessä tarkistetaan ensin, että sen lisenssi sallii maksullisen käytön.

`LIST_SOURCES` sisältää nyt `15` lähdettä. Uusi lista lisätään luetteloon repossa ja seuraava `lists-update`-ajo kytkee sen luokkaansa (taulukko synkronoidaan luetteloon). `lists-update` rakentaa `blocklist.cdb`-tiedoston.

**Omat listat.** `nxd-threat` sisältää suomalaisiin kohdistuvia huijaus- ja kalastelusivuja (pankit, Posti, Kela, Traficom; ryhmät `Default`, `threat` ja `kids`). `scan-domain`-skannauksen hyväksytyt pysyvät `threat`-nimet lisätään tähän listaan, kun eston halutaan pysyvän voimassa. Skannauksen määräaikaiset estot elävät tietokannan `scan_entries`-taulussa (`scan-entries`-komento): jokainen merkintä vanhenee aina, ja voimassa oleva merkintä estää nimen ja sen alidomainit `threat`-kategoriassa samoin kuin `||nimi^`-rivi. `nxd-ads` sisältää suomalaisten sivujen mainos- ja seurantapalvelimia, joita muut listat eivät kata (ryhmät `Default`, `ads` ja `kids`); siihen lisätään vain mainos- ja seurantanimiä, ei koskaan sivuston päädomainia. `nxd-kids` sisältää suomalaisia aikuis-, treffi- ja seuralaissivuja, joita muut listat eivät kata, sekä `mask.icloud.com`- ja `mask-h2.icloud.com`-estot iCloud Private Relayn kiertämisen varalta (vain ryhmä `kids`). `nxd-whitelist` on globaali sallintalista: sen nimet sallitaan jokaisen käyttäjän jokaiselle profiilille — myös `kids`- ja `threat`-profiileille, joihin tavalliset `allow-domain`-sallinnat eivät yllä. Se ei ole estolista: sitä ei haeta verkosta eikä se näy `check`-komennon listalaskennassa, vaan sen nimet yhdistetään jokaisen profiilin sallintasääntöihin `users.cdb`-tiedostoa rakennettaessa. Sallitun listan nimi voittaa saman nimen `deny-domain`-eston kaikilla (sallinta voittaa aina eston), mutta ei koskaan ohita `kids`-profiilin SafeSearch-toimintoa. Muutos astuu voimaan seuraavalla `bundle-build`-ajolla tai millä tahansa tallennuksella — myös `lists-update`-`cron`-ajo julkaisee sen uudelleen; `why` näyttää osuman `own allow`-sääntönä; `inspect` listaa ne erillisessä `whitelist · N` -lohkossa, joten `own rules` -luku ei sisällä sallittujen listan nimiä. Listat ovat repossa kansiossa `core/lists/custom/` *adblock*-muodossa: `||nimi.fi^` estää nimen ja sen alidomainit (`||` = alidomainit mukaan, `^` = nimen loppu), pelkkä nimi ilman merkkejä estää vain täsmälleen sen nimen, ja `!` aloittaa kommentin. Jokaisen merkinnän yläpuolelle kirjataan päivämäärä ja lähde. `deploy` tarkistaa, että jokainen rivi on kommentti, tyhjä, pelkkä nimi tai muotoa `||nimi.tld^` pienillä kirjaimilla (kirjoitusvirhe `||fi^` estäisi koko `.fi`-päätteen) ja kopioi listat polkuun `/opt/nxd/dns/lists/` (`gravity`-ajoa ei enää ole — `lists-update` lukee ne `file://`-osoitteista).

**Yksittäiset estot** (entinen Pi-holen *domain*-lista) olivat nimiä, jotka eivät sopineet omille listoille: kansainväliset mainosverkot, joita muut listat eivät kata, Twitch-estot ja henkilökohtaiset estot. Ne olivat `own_domains`-taulun `service`-tason rivejä, joten `dnsdist` esti ne jokaiselle profiilille; `service`-taso ja sen säännöt on poistettu, joten ne eivät enää estä mitään. Uusi suomalainen mainos- tai huijausnimi lisätään listalle, ei yksittäiseksi estoksi. Poikkeus: `mask.icloud.com` ja `mask-h2.icloud.com` estetään `nxd-kids`-listalla, joten ne koskevat vain lapsia — aikuinen voi halutessaan käyttää iCloud Private Relaytä (se kierrättää Safarin DNS-kyselyt Applen kautta).

### Miten `dnsdist` päättää (`C1`-vaihe)

Mukana ovat vain profiilin luokkiin kuuluvat listat ja sen omat säännöt. Ensimmäinen osuma ratkaisee:

 1. Oma sallittu nimi (tarkka tai alinimipeite `*.`) → läpi.

 2. Oma estetty nimi → estetään.

 3. Nimi `blocklist.cdb`-tiedoston profiilin luokissa → estetään.

 4. Muuten kysytään `unbound`-palvelimelta (tai DNS4EU-vararesolverilta, kun `unbound` on alhaalla); vastauksen `CNAME`-kohde tarkistetaan vielä samalla päätöksellä.

* **Alinimet** riippuvat listan muodosta: *adblock*-muoto (`||example.com^`, Hagezi, OISD ja CTI) estää myös kaikki alinimet, *hosts*-muoto (`0.0.0.0 example.com`) vain tarkan nimen.

* **`CNAME`-tarkistus:** jos sallittu nimi osoittaa `CNAME`-tietueella estettyyn nimeen, koko vastaus estetään. Näin mainosverkko ei pääse läpi naamioitumalla sivuston alinimeksi.

* **Ylläpitäjän omat sallinnat ja estot** tulivat alun perin Pi-holen hallinnasta (*Domains*); ne elivät tietokannan `own_domains`-taulussa `service`-tasolla ja jokaisella oli kommenttina syy (esimerkiksi `twitch ads`, `consent popup`). `service`-taso ja sen säännöt on poistettu, joten ne eivät ole enää käytössä. Yksittäisen `kids`- tai `threat`-profiilin väärän eston voi korjata profiilikohtaisella `allow-domain`-sallinnalla (kysyy vahvistuksen).

* **Omat domainit.** Nimiä voi sallia tai estää kolmella tasolla komennoilla `allow-domain`, `deny-domain`, `del-domain` ja `show-domains`:

  | Kohde | Taso | 
  | ----- | ----- | 
  | `<tili> <käyttäjä> <profiili>` | yksi profiili | 
  | `<tili> <käyttäjä> all` | käyttäjän kaikki profiilit | 
  | `@<tili>` | tilin kaikki käyttäjät | 

  `example.com` tarkoittaa tarkkaa nimeä ja `*.example.com` nimeä ja kaikkia alinimiä (säännöllinen lauseke `(\.|^)example\.com$`). Kullakin kohteella voi olla enintään `200` sääntöä (käyttäjä- ja tilitaso laskevat sallinnat ja estot erikseen, profiilitaso yhdessä). `kids`- ja `threat`-profiilissa sallinta ohittaa suojan, joten käyttäjä- ja tilitason sallinnat koskevat vain `default`- ja `ads`-profiileita; laaja sallinta ei siis avaa nimeä vahingossa kaikille lapsille. Profiilitasolla `kids`- ja `threat`-profiilin sallinta onnistuu vahvistuksen jälkeen (`(y/n)`); se on tarkoitettu väärien estojen korjaamiseen. Komentoja ajaa vain ylläpitäjä; tulevassa paneelissa sallinnan saa tehdä tilin omistaja, ei lapsi. SafeSearch-toimintoa (`kids`) sallinta ei ohita, koska `dnsdist` vastaa hakukoneiden nimiin ennen omien sääntöjen tarkistusta. Esto koskee kaikkia profiileja. Profiilin nimi `all` on varattu.

  Toteutus: säännöt elävät SQLite-tietokannan `own_domains`-taulussa (tasot `account`, `user`, `profile`; `comment` = syy), ja jokainen komento on yksi tietokantatransaktio (`allow-domain`, `deny-domain` ja `del-domain` kirjoittavat vain tietokantaan — `dnsdist` päättää niistä `users.cdb`-tietueen omista säännöistä noin sekunnin kuluttua). Komentojen luomilla riveillä on kommentti `own`. Poistot koskevat nimen ja tyypin molempia toimintoja (salli ja esto); `del-profile`, `del-user` ja `del-account` poistavat tasonsa rivit aina — poisto tapahtuu samassa transaktiossa kuin itse kohteen poisto (`del-profile` poistaa myös käyttäjätason rivit, kun kyseessä oli käyttäjän viimeinen profiili), ja tietokannan avaus siivoaa lisäksi rivit, joiden kohde on jo kadonnut. Jos sääntö on jo olemassa, `allow-domain` ja `deny-domain` eivät muuta mitään vaan tulostavat `already present: <nimi> for <kohde>` (yritys kirjataan silti ylläpitolokiin).

  Huomio: sallinta voittaa aina eston riippumatta tasosta (sama sääntö kuin Pi-holessa oli). Oma sallinta ohittaa siis estolistat, ja tilin esto ei estä nimeä, jonka käyttäjä tai profiili on sallinut.

  Esimerkki: TV-boksin profiili on `default`, mutta yksi suoratoistopalvelun nimi on estolistalla.

  ```
  allow-domain nxd tv default '*.esimerkki-tv.fi'
  why nxd tv default api.esimerkki-tv.fi     → own allow · *.esimerkki-tv.fi
  show-domains nxd tv default
  show-domains nxd tv                        → käyttäjä-, profiili- ja tilitason säännöt kerralla
  deny-domain nxd markus all uhkapeli.fi     → estetty kaikissa profiileissa
  deny-domain @nxd '*.huijaus.fi'            → estetty tilin kaikilla käyttäjillä
  
  ```

* **Mistä esto tulee:** `why <tili> <käyttäjä> <profiili> <nimi>` näyttää päätöksen (`own allow` / `own deny` / `<luokka>` / `allowed`) samasta CDB-tietueesta, josta `dnsdist` päättää. Lisäksi `list urls`-rivi näyttää ne estolistojen lähdeosoitteet (URL), joiden ladattu tiedosto osuu nimeen: tarkka listarivi osuu vain itse nimeen, ja `||nimi^`-rivi osuu nimeen ja sen alidomaineihin. Rivillä on osumien määrä ja sen alla yksi sisennetty `<kategoria> · <URL>`-rivi kutakin osumaa kohden. Osoitteet luetaan parhaan ymmärryksen mukaan sillä hetkellä ladatuista listatiedostoista — kesken olevan tai epäonnistuneen listapäivityksen aikana ne voivat poiketa datasta, johon palvelimen estopäätös perustuu. Skannauksen määräaikaisella estolla (myös käsin lisätyllä) ei ole lähdelistaa, joten rivi on silloin `list urls · -`, ellei jokin varsinainen listakin täsmää.

### SafeSearch (`kids`)

`kids`-profiilissa `dnsdist` vastaa hakukoneiden nimiin suoraan niiden SafeSearch-palvelimien IP-osoitteilla (`DNSAction.Spoof`, osoitteet `config.cdb`-tiedoston `safe/<kohde>`-avaimista), eikä kysely mene `unbound`-palvelimelle. Muihin profiileihin tämä ei vaikuta.

| Kysytty nimi | Vastataan osoitteilla | 
| ----- | ----- | 
| Google (`google.<tld>` ja `www.google.<tld>`, vain yhden osan maatunnus — esim. `google.co.uk` ei täsmää) | `forcesafesearch.google.com` | 
| `www.bing.com` | `strict.bing.com` | 
| `duckduckgo.com` ja `www.duckduckgo.com` | `safe.duckduckgo.com` | 
| YouTube (`www.youtube.com`, `m.youtube.com`, `youtubei.googleapis.com`, `youtube.googleapis.com` ja `www.youtube-nocookie.com`) | `restrict.youtube.com` | 

`safesearch-update.ts` hakee osoitteet (`A` ja `AAAA`) `unbound`-palvelimelta tunnin välein tietokannan `safesearch`-tauluun ja julkaisee muutoksen `config.cdb`-tiedostossa samassa pakettiversiossa. Jos jokin haku epäonnistuu, vanhat osoitteet jäävät voimaan. Osoitteet järjestetään, ja taulu kirjoitetaan vain, kun ne muuttuvat, joten joka tunti ei synny turhaa lokiriviä. IP-vastaus valittiin `CNAME`-vastauksen sijaan, koska osa asiakkaista ei seuraa pelkkää `CNAME`-tietuetta. `HTTPS`-tietueet (tyyppi `65`) menevät läpi muuttamattomina, mutta niissä ei ole IP-vihjeitä, joten ne eivät ohita SafeSearch-toimintoa.

**DNS-suodatuksen rajat:** DNS ei pysäytä sovellusta, joka käyttää kiinteitä IP-osoitteita, omaa salattua DNS-palvelinta tai tuntematonta VPN-yhteyttä, eikä se suodata sisältöä sovelluksen sisällä. Lapsilla tarvitaan lisäksi laitteen oma lapsilukko (iOS Screen Time, Android Family Link).

## Rajat

Kuormaa rajoitetaan kolmessa kerroksessa: palomuuri rajoittaa yhteyksiä, Caddy katkaisee hitaat `:443`-yhteydet (web ja DoH:n *wildcard* `/dns-query`-polku — DoH kulkee aina tämän reitin kautta) ja `dnsdist` rajoittaa kyselyjä sekä katkaisee TCP- tai DoT-yhteyden, joka on ollut kyselyttä `30 s` (`setTCPRecvTimeout(30)`). Kyselyn pitää mahtua kaikkiin voimassa oleviin rajoihin, muuten `dnsdist` vastaa `REFUSED`.

### Kyselyrajat (`dnsdist`)

| Taso | Mitä rajoittaa | Oletusarvo | Asetus | 
| ----- | ----- | ----- | ----- | 
| IP | yhden IP-osoitteen kyselyt sekunnissa, DoH ja DoT yhteensä, kaikki profiilit | `50 qps`, jos ei asetettu (nykyinen arvo: `rate-limit`) | `rate-limit ip <qps>` (käynnistää `dnsdist`-palvelimen uudelleen) | 
| Käyttäjä | jokainen käyttäjän profiili erikseen; julkisilla profiileilla (`nxd/public`, kaikki käyttäjät yhdessä) korkeampi raja, joka erottaa julkisen kuorman omista profiileista | `50 qps` (`add-user`) | `rate-limit <tili> <käyttäjä> <qps>` | 
| Tili | tilin kaikki profiilit yhteensä | `150 qps` (`add-account`) | `rate-limit @<tili> <qps>` | 

Rajat ovat *token bucket* -rajoja: kiintiö täyttyy `qps`-määrällä sekunnissa ja siihen mahtuu kaksinkertainen määrä, joten lyhyt ryöppä ($2 \times \text{qps}$) pääsee läpi mutta jatkuva ylitys ei. Arvo `0` poistaa rajan. Rajat ovat tietokannassa `/var/lib/nxd/data.sqlite`: käyttäjä- ja tilirajat matkaavat `users.cdb`-tietueissa ja IP-raja `config.cdb`-tiedoston `ip`-avaimessa (`data/limits.lua` poistui `C2-2`-vaiheessa). Käyttäjät ja profiilit ovat nekin tietokannassa, ja `users.cdb` kantaa ne.

Esimerkki: käyttäjän raja on `40` ja tilin `60`. Kumpikin käyttäjän kahdesta profiilista saa `40 qps`, mutta yhteensä enintään `60`. Sivun latautuessa puhelin voi lähettää `120` kyselyä sekunnissa: `80` ensimmäistä menee kiintiöstä läpi ja loput saavat `REFUSED`.

* DoH ja DoT jakavat profiilin kiintiön. Saman IP-osoitteen takana olevat laitteet (esim. kotiverkko) jakavat IP-rajan. IP-osoite on asiakkaan oikea osoite: DoT-yhteydessä Caddy välittää sen `PROXY v2` -protokollalla, DoH-yhteydessä `dnsdist` lukee sen `X-Forwarded-For`-otsakkeesta, jonka Caddy asettaa `:443`-välityksessä (`/dns-query` — profiiliasiakkaiden reitti); `:53`-portissa se tulee suoraan yhteydestä.

* Liian pieni tiliraja koskee kaikkia tilin laitteita: testissä `2 qps` hylkäsi kymmeniä kotiverkon kyselyjä muutamassa sekunnissa.

* Ylitykset näkyvät `check`-, `details`- ja `usage`-näkymissä rivillä `Limits` (esim. `ip 0 · users 58`) ja `live`-näkymässä riveinä `LIMIT`. Laskurit kerääntyvät `dnsdist`-palvelimen käynnistyksestä.

* **Pi-holen oma raja** (`dns.rateLimit`, `3 000` kyselyä / `60 s`) oli varmistus ennen `C1`-vaihetta; `pihole-FTL` poistettiin `C2`-vaiheessa — nyt `dnsdist`-palvelimen `BINDS`-tunnistettuja profiileja rajoittavat samat käyttäjä- ja tilirajat kuin DoH- ja DoT-kyselyjäkin.

### Yhteysrajat (`ufw`)

Yhdeltä IPv4-osoitteelta (IPv6-protokollassa koko `/64`-lähdeverkosta) enintään `200` rinnakkaista yhteyttä portteihin `80`, `443`, `853` ja UDP `443` sekä enintään `120` uutta yhteyttä minuutissa portteihin `443`, `853` ja UDP `443`. HTTP/3-protokollalle (UDP `443`) samat rajat: yhteysseuranta käsittelee jokaista QUIC-yhteyttä omana yhteytenään, ja uusi yhteys tunnistetaan tilasta `NEW` (TCP-protokollassa `--syn`). Kotiverkko on poikkeus vain IPv4-protokollassa — LAN-verkossa ei ole julkista IPv6-lähdeverkkoa, joten IPv6-säännöissä ei ole lähdevapautusta. Lähtevää liikennettä rajoittavat *owner-match*-säännöt: `_dnsdist` ei saa yhteyksiä koneen ulkopuolelle — ainoa sallittu kohde on vararesolveri DNS4EU `86.54.11.1` (UDP ja TCP `53`), `caddy` saa yhteyksiä TCP `443`- ja TCP `80`-portteihin (ACME, OVH DNS-01 ja OCSP-kyselyt — Let's Encryptin OCSP-vastineet ovat vain HTTP-protokollassa) sekä UDP- ja TCP-`53`-yhteyksiä (ACME DNS-01 -haasteen levitystarkistus kysyy TXT-tietuetta suoraan vyöhykkeen nimipalvelimilta). Palveluporttien vastauspaketit (TCP `53`, `80`, `443`, `853` ja UDP `53`, `443`) hyväksytään, joten vastaus- ja *keepalive*-kohina ei enää kirjaudu; `[CADDY-OUT]` tarkoittaa nyt aitoa uutta ulospäin suuntautuvaa yritystä. Estetyt yritykset kirjataan `[DNSDIST-OUT]`- ja `[CADDY-OUT]`-merkinnöillä. Säännöt ovat tiedostoissa `/etc/ufw/before.rules` ja `before6.rules`; portin sallinta on `ufw`-sääntö (`sudo ufw allow 443/udp`).

### Aikarajat (Caddy `:443` ja `dnsdist`)

Otsakkeiden ja rungon luku `10 s`, kirjoitus `30 s`, tyhjä yhteys `2 min`. Ne koskevat Caddyn `:443`-liikennettä — sivua, profiileja ja DoH:n *wildcard* `/dns-query`-polkua (kaikki DoH kulkee tämän reitin kautta, joten aikarajat ovat DoH-liikenteelle aina voimassa); DoT saapuu portin `:853` kautta, joten ne eivät koske sitä. Hitaasti dataa tiputtava hyökkäys (*slowloris*) ei siis pysty pitämään `:443`-yhteyksiä auki. DoT-liikenteen ja muun `dnsdist`-palvelimen TCP-liikenteen joutilaraja on `dnsdist`-palvelimessa: `setTCPRecvTimeout(30)` katkaisee yhteyden, joka on ollut kyselyttä `30 s` (oletusarvo `2 s`) — tauolla oleva asiakas pitää yhteytensä eikä maksa uutta TCP- ja TLS-kättelyä.

## Domain ja varmenteet

Palvelu on alinimessä `dns.nxd.fi`; juuri `nxd.fi` tarjoaa julkisen sivun ja hoitaa sähköpostin edelleenlähetyksen. Domain on OVH-palvelussa, ja myös sen DNS-vyöhyke on OVH-palvelussa (DNSSEC päällä).

| Nimi | Tyyppi | Kohde | Tarkoitus | 
| ----- | ----- | ----- | ----- | 
| `dns.nxd.fi` | `A` (DynHost) | kodin julkinen IP-osoite | palvelu | 
| `nxd.fi` | `A` (DynHost) | kodin julkinen IP-osoite | julkinen sivu | 
| `*.dns.nxd.fi` | `CNAME` | `dns.nxd.fi` | DoT-nimet | 
| `nxd.fi` | `MX`, `SPF` | OVH:n postipalvelin | sähköpostin edelleenlähetys | 

Palvelun osoitteet ovat yhdessä paikassa, `/opt/nxd/dns/config.env`-tiedostossa (`DOMAIN=dns.nxd.fi`, `ROOT_DOMAIN=nxd.fi`), josta skriptit ja Caddy lukevat ne. Domainin vaihto koskee lisäksi DNS-tietueita, tietokannan DoT-nimiä, WireGuardin `Endpoint`-osoitetta (`/etc/pivpn/wireguard/setupVars.conf` ja asiakkaat) ja `ovh-dyn.ts`-skriptin päivittämiä nimiä; sen jälkeen Caddy käynnistetään uudelleen, ajetaan `sync-dnsdist-cert` ja `update-all-profiles` ja profiilit asennetaan laitteille.

### DynHost

Kodin julkinen IP-osoite voi vaihtua ilman ilmoitusta. `ovh-dyn.ts` tarkistaa sen `5` minuutin välein ja päivittää kaksi OVH:n DynHost-tietuetta, `dns.nxd.fi`-alinimen ja juuren `nxd.fi`, jos osoite on muuttunut (vastaus `good` = päivitetty, `nochg` = ennallaan). Molemmat nimet käyttävät samaa DynHost-tunnusta (`/etc/ovh-dynhost.env`: `DYNHOST_LOGIN`/`DYNHOST_PASSWORD`). `check` varoittaa (`ovh-dyn`), jos päivitysloki puuttuu, on yli `15 min` vanha tai jokin sen riveistä ei ole `good`- tai `nochg`-vastaus. `/var/log/ovh-dyn.log` sisältää viimeisimmän ajon — yhden rivin kutakin nimeä kohden muodossa `<nimi> <vastaus>` (esim. `dns.nxd.fi nochg 198.51.100.81`; tyhjä vastaus kirjataan sanana `no response`). IP-osoitteen vaihdot (`good`-vastaukset) ja epäonnistumiset kirjataan lisäksi järjestelmälokiin, josta ne näkee komennolla `journalctl -t ovh-dyn` (`good` = IP-osoite vaihtui; `nochg`-vastaus ei kirjaudu). `journald` säilyttää rivit vain nykyisen käynnistyksen ajan (enintään vuorokauden), joten vanhemmat rivit puuttuvat.

Epäonnistuessaan skripti tekee pikatestit ja kirjaa ne epäonnistuneen nimen riville, jotta operaattorin katkos erottuu `mini`-koneen omasta viasta:

```
nxd.fi no response · fetch timeout · router ok · internet fail · dns fail

```

| Kenttä | Merkitys | 
| ----- | ----- | 
| `fetch` | pyynnön tulos: `ok` vastaus vastaanotettu, `timeout` aikakatkaisu, muu arvo järjestelmän virhekoodi (esim. `ENOTFOUND`) tai `error` | 
| `router` | vastaako reititin (`ping` oletusyhdyskäytävään) | 
| `internet` | vastaako internet IP-osoitteella (`ping 1.1.1.1`), eli ilman nimihakua | 
| `dns` | löytyykö `www.ovh.com` koneen omalla nimihaulla (`dnsdist` → `unbound`) | 

Tulkinta: `router fail` = vika `mini`-koneen ja reitittimen välillä; `router ok · internet fail` = operaattorin katkos; `internet ok · dns fail` = vika `mini`-koneen DNS-palvelussa (`dnsdist` tai `unbound`); kaikki `ok` = vika OVH:n päässä.

### Varmenne

Caddy hankkii Let's Encryptiltä kolme varmennetta: `dns.nxd.fi` ja `nxd.fi` (kumpikin oletusarvoisella ACME-haasteella) sekä *wildcard*-varmenteen `*.dns.nxd.fi`. *Wildcard*-varmenne kattaa kaikki DoH- ja DoT-nimet, joten uusi profiili ei tarvitse uutta varmennetta. *Wildcard*-varmenne myönnetään vain DNS-haasteella: Caddy lisää OVH:n API:lla hetkeksi `TXT`-tietueen `_acme-challenge.dns.nxd.fi` ja poistaa sen tarkistuksen jälkeen. Varmenteet ovat voimassa `90 vrk`, ja Caddy uusii ne noin `30 vrk` ennen loppua (tallessa kansiossa `/var/lib/caddy/`). Varmenteiden avaintyyppi on `ECDSA P-384` (Caddyn `key_type p384` -asetus). Kvanttisiirtymän taustaa käsitellään tiedostossa `06-technologies.md` (Kvanttiturvallisuus ja salauksen tulevaisuus).

DoH:n TLS päättyy Caddyyn: se purkaa `:443`-yhteyden, välittää `/dns-query`-pyynnöt `dnsdist`-palvelimelle poolatulla `h2c`-yhteydellä *loopback*-osoitteessa (`127.0.0.1:8053`) ja kopioi asiakkaan SNI-nimen pyyntökohtaisena `x-nxd-sni`-otsakkeena — pyyntökohtainen otsake on se, mikä sallii yhden poolatun yhteyden kaikille asiakkaille; yhteyskohtainen tunniste (vanha `tls_server_name`-asetus) pakotti `keepalive off` -käsittelyn ja uuden TLS-kättelyn jokaiseen kyselyyn. DoH:n polulla `dnsdist` ei siis tarvitse varmentetta. DoT:n TLS-yhteyden (`:8853`) purkaa edelleen `dnsdist`, joten se tarvitsee *wildcard*-varmenteesta oman kopion; sama varmenne palvelee DoT:n kuuntelijaa. DoT tunnistetaan SNI-nimestä, joka näkyy salaamattomana, joten Caddy ei pura DoT:n TLS-yhteyttä. `dnsdist` on tehty hoitamaan DNS-liikennettä TCP-yhteyden yli — kehystys, useat kyselyt samassa yhteydessä ja yhteyksien uudelleenkäyttö — ja DoH-liikennettä samoin; Caddy-`l4` vain välittäisi tavuja. Vaihtoehto DoT-yhteydelle olisi purkaa TLS Caddyssä ja välittää salaamaton DNS `dnsdist`-palvelimelle, jolloin `dnsdist` ei tarvitsisi varmennetta, mutta väliin tulisi DNS-protokollaa ymmärtämätön kerros. Syytä ei kirjattu rakennusvaiheessa; tämä on jälkikäteen kirjattu perustelu (`9.11.2026`; DoH siirtyi `dnsdist`-palvelimelle `22.11.2026`). `sync-dnsdist-cert` kopioi sen viikoittain; `check` varoittaa (`dot-cert`), jos kopio on alle `21 vrk` vanhenemisesta. TLS-versio on kaikilla julkisilla päätöksillä vähintään `1.3`: kaikki Caddyn sivulohkot tuovat `(tls_hybrid)`-snippetistä asetuksen `protocols tls1.3`, ja `dnsdist`-palvelimen DoT-kuuntelijassa on `minTLSVersion="tls1.3"`, joten TLS 1.2 -kättely epäonnistuu. Avaintenvaihto on rajattu `:443`-portilla pelkkään hybridiin: saman snippetin `curves x25519mlkem768` koskee kaikkia kolmea Caddyn sivustoa, joten pelkän klassisen ryhmän tarjoava kättely epäonnistuu. DoT:n `:853`-polku sallii edelleen klassiset ryhmät — `dnsdist` saa ryhmärajoituksen (`ecdheCurves`) vasta versiossa `2.2`. TLS-yhteyden kvanttikesto riippuu sekä palvelimen että asiakkaan tukemasta avaintenvaihtomenetelmästä; tausta ja tarkistusohje ovat tiedostossa `06-technologies.md`. Asiakaslaitteiden vähimmäisvaatimukset ja epäonnistuneen kättelyn käytös on koottu tiedoston `06-technologies.md` osioon *Asiakasvaatimukset ja epäonnistunut yhteys* — pelkän DNS:n LAN- ja VPN-asiakkaat (`:53`) eivät käytä TLS:ää, joten vaatimukset eivät koske niitä.

### OVH-tunnukset

| Tiedosto | Mikä | Oikeus | 
| ----- | ----- | ----- | 
| `/etc/caddy/ovh.env` | API-avain, oikeus vain vyöhykkeeseen `nxd.fi` (`GET`, `POST`, `DELETE` poluille `/domain/zone/nxd.fi` ja `/domain/zone/nxd.fi/*`); uusi avain: `eu.api.ovh.com/createToken`; myös `CADDY_EMAIL` (Let's Encryptin yhteystieto) | DNS-haaste | 
| `/etc/ovh-dynhost.env` | DynHost-tunnus (`DYNHOST_LOGIN`/`DYNHOST_PASSWORD`, kattaa molemmat nimet) | nimien `dns.nxd.fi` ja `nxd.fi` IP-osoitteen päivitys | 

Molemmat ovat `root`-käyttäjän omistuksessa oikeuksilla `600` ja tallessa salasananhallinnassa. OVH-tilillä on kaksivaiheinen tunnistautuminen.

**VPS-siirrossa:** kiinteä IP-osoite, joten DynHost-palvelua ei enää tarvita — `nxd.fi`:n ja `dns.nxd.fi`:n DynHost-päivitykset korvautuvat kiinteillä `A`-tietueilla. Julkinen sivu on jo nyt juuressa `nxd.fi` (Caddyn `{$ROOT_DOMAIN}`-lohko tuo `public-root.caddy`-reitin), ja sen latauslinkit ovat absoluuttisia (`https://dns.nxd.fi/p-...`), joten sivu itsessään ei muutu. DNS pysyy omassa alinimessään `dns.nxd.fi`: DoH, DoT-nimet `*.dns.nxd.fi` ja profiilien lataus.

## Tietoturva

Palvelu on rakennettu niin, ettei yksi pettävä kohta avaa kaikkea.

* **Pieni hyökkäyspinta.** Internetiin näkyvät Caddy (TCP `80`, `443`, `853` ja UDP `443` — HTTP/3) ja WireGuard (`51820/udp`). Caddy katkaisee kaiken muun web-liikenteen, ja `dnsdist` vastaa `REFUSED`-vastauksella kyselyihin, joiden SNI-tunnistetta ei tunneta; WireGuard ei vastaa tuntemattomiin paketteihin lainkaan.

* **Hallinta erillään.** SSH toimii vain kotiverkosta ja VPN-yhteydestä. SSH sallitaan vain avaimella; *root*-kirjautuminen sekä salasana- ja näppäimistövuorovaikutteinen kirjautuminen on kielletty, X11-, TCP- ja agenttivälitys on pois päältä ja kirjautumisyrityksiä on korkeintaan `3` (`/etc/ssh/sshd_config.d/00-hardening.conf` + `10-no-password.conf`). *Root*-käyttäjäksi pääsee `sudo`-komennolla ja omalla salasanalla, joka muistetaan `15 min` (`/etc/sudoers.d/10-timeout`). API-palvelu (`nxd-api`) voi kutsua `sudo`-komentoa ilman salasanaa vain `api-ctl`-komennolle (`/etc/sudoers.d/20-nxd-api`). SSH-yhteyden avaimenvaihdon kvanttikesto ja sen tarkistaminen on selitetty tiedostossa `06-technologies.md`.

* **Vahingon rajaus.** `dnsdist` ajetaan omana käyttäjänään, ja palomuuri estää sen lähtevän liikenteen koneen ulkopuolelle (*owner-match*-sääntö; ainoa poikkeus DNS4EU-vararesolveri `86.54.11.1`: UDP ja TCP `53`); Caddy (`caddy`) saa ulospäin TCP `443`- ja TCP `80`-yhteydet (ACME, OVH DNS-01 ja OCSP-kyselyt) sekä UDP- ja TCP-`53`-yhteydet nimipalvelimille (DNS-01-levitystarkistus); palveluporttien vastauspaketit hyväksytään, joten `[CADDY-OUT]`-merkintä tarkoittaa nyt aitoa uutta ulospäin suuntautuvaa yritystä. Estetyt yritykset kirjataan `[DNSDIST-OUT]`- ja `[CADDY-OUT]`-merkinnöillä, ja `check` hälyttää niistä (`dnsdist-out`, `caddy-out`) — odottamaton ulospäin suuntautuva liikenne on aina syytä tutkia.

* **Kovennetut palvelut.** `unbound` ei paljasta versiotaan eikä identiteettiään. Julkisen sivun reitillä on tiukat HTTP-otsakkeet (`HSTS`, `CSP`, `nosniff`, `referrer`, `frame`, `permissions`). Debianin tietoturvapäivitykset asentuvat automaattisesti (`unattended-upgrades`).

* **Hallintarajapinnat suljettu.** Caddyn hallintarajapinta on vain Unix-soketissa (`/run/caddy/admin.sock`), jota voivat käyttää vain Caddyn käyttäjä ja `root`. Paikallinen prosessi ei siis pääse muuttamaan Caddyn asetuksia eikä lukemaan OVH-avainta. Profiilitiedostot (`/srv/profile`) kuuluvat `root`-käyttäjälle, ja käyttäjä- ja tilinimet tarkistetaan ennen kuin ne viedään `sed`- tai `grep`-komentoon.

* **Käyttäjädata minimissä.** Kyselyt ja IP-osoitteet säilyvät enintään `24 h` eivätkä päädy varmuuskopioihin.

* **Muutokset näkyvät.** Tiedostovalvonta ja ylläpitolokit kertovat, mitä muuttui ja kuka sen teki.

* **Salatut varmuuskopiot.** Varmuuskopio salataan julkisella avaimella, jota palvelin ei itse pysty avaamaan. `age`-salauksessa on käytössä kvanttikestävä `age1pq1…`-vastaanottaja; tausta ja avaintyyppi on selitetty tiedostossa `06-technologies.md`.

### Tiedostovalvonta ja ylläpitolokit

`file-check` (tunneittain) vertaa valvottujen kansioiden tiedostojen tarkistussummia tallennettuun vertailukohtaan — generoituja datatiedostoja ei enää ole valvotussa joukossa (`C2-2` poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n; `safesearch.lua` poistui `4d D2`-vaiheessa). Muutos kirjataan tiedostoon `files.log`, ja `check` näyttää `CHECK files`, kunnes muutos hyväksytään komennolla `file-check accept`. Samaan aikaan `rsyslog` kirjoittaa SSH-, `sudo`- ja kirjautumistapahtumat suoraan tiedostoon `auth.log`. Kolmas loki, `data.log`, kirjaa jokaisen SQLite-tietokantaan tehdyn datamuutoksen yhdeksi riviksi: aika, tekijä (`sudo`-käyttäjä) ja mitä tehtiin — esimerkiksi `rate-limit @a1x 200`, `add-account a1x` tai `own-domain allow profile a1x liisa default example.com`. Yhdessä ne kertovat, mikä muuttui (`files.log`, `data.log`) ja kuka sen teki (`sudo`-rivit `auth.log`-lokissa, tekijä `data.log`-lokissa).

Lokit ovat kansiossa `/var/lib/admin-audit/` (vain `root`), kiertyvät päivittäin ja säilyvät palvelimella `23 vrk` ja varmuuskopioissa `7 vrk` lisää (yhteensä noin `30 vrk`). Koska ne kulkevat varmuuskopioiden mukana pois koneelta, murtautuja ei voi poistaa kaikkia jälkiä. `sudo` kirjaa koko komentorivin, joten salasanoja tai tunnisteita ei anneta komentojen argumentteina.

## Data, lokit ja ajastukset

DNS-kyselyjä ei tallenneta lainkaan; IP-osoitteet ja web-polut (Caddyn loki) säilyvät enintään `24` tuntia; ylläpitolokit noin `30 vrk`; asetukset ja profiilit pysyvästi. DoH-kyselyjä ei kirjata mihinkään — Caddyn `:443` `/dns-query`-pyynnöt menevät *wildcard*-sivustolle, jolla ei ole `log`-lohkoa, joten yksittäiset DoH-pyynnöt eivät näy lokissa (kaikki Caddy-lokin rivit lasketaan WEB-liikenteeksi). `live`-näkymä näyttää DoH-aktiviteetin silti `DoH`-tikkeinä (`N req/Ns`, oletusikkuna `30 s`, `live 5` lyhentää; pienin arvo `5`): ne luetaan `dnsdist`-palvelimen `/run/dnsdist/doh`-minuuttilaskureista, eivätkä ne sisällä nimiä, IP-osoitteita tai muita pyyntötietoja.

| Data | Paikka | Säilyy | Miten | 
| ----- | ----- | ----- | ----- | 
| julkisen sivun tilastot (koko palvelu: tänään, `7 pv`, `30 pv`, kaikki) | `/run/nxd-public/stats.json` (muisti) | korvataan minuutin välein | `public-stats.ts` (`cron`) | 
| virheenkorjaustilan loki (vain pyydettäessä) | `/run/nxd-debug/` (muisti) | enintään `60 min` | `dnsdist` poistaa ajan umpeuduttua; `debug-user <tili> <käyttäjä> off` heti | 
| Caddyn pääsyloki (IP-osoite, polku; vain web-pyynnöt — DoH:n `:443`-reitti menee lokittamattomalle *wildcard*-sivustolle) | `/var/log/caddy/` | noin `24 h` (enintään `25 h`) | Caddy kierrättää lokin tunnin välein (`roll_interval 1h`) ja poistaa yli `24 h` vanhat kierretyt tiedostot itse (`roll_keep_for 24h`) | 
| järjestelmä- ja palomuuriloki | `journald` (muistissa) | nykyinen käynnistys, enintään `1 vrk` | `journald.conf.d/size.conf` | 
| `cron`- ja `deploy`-lokit (`dnsdist-cert`, `update-profile`, `trim-stats`, `backup`, `nxd-deploy`) | `/var/log/` | `8` viikkoa | `logrotate`, `weekly rotate 8` | 
| ylläpitolokit | `/var/lib/admin-audit/` | `23 vrk` + `7 vrk` kopioissa | `logrotate`, `rotate 22` | 
| varmuuskopiot | USB-levy `/mnt/backup` | `7 vrk` | `backup` | 
| yksityisen huijausskannerin jono ja todisteet | `/var/lib/nxd-scan/` | jonossa odottavat rivit enintään `7 vrk`; valmiit todisteet ja ehdotukset säilyvät ilman automaattista siivousta tässä vaiheessa | `scan-worker` poistaa vain vanhat jonossa odottavat rivit | 
| ilmoituslomakkeen IP-osoiterajat (`POST /api/report`) | API-palvelun muisti | nollautuvat palvelun käynnistyessä uudelleen; ei kirjoiteta lokeihin | `api/server/ratelimit.ts`, liukuva ikkuna | 
| tilit, käyttäjät, profiilit, rajat, virheenkorjaustilojen päättymisajat, omat domainit, SafeSearch-osoitteet | tietokanta `/var/lib/nxd/data.sqlite` | pysyvä | — | 
| rajaylitysten laskurit ja DoH-määrät | `/run/dnsdist/` | laskurit uudelleenkäynnistykseen; `doh`-tiedosto typistetään viimeisiin `1 440` minuuttiin | muistissa | 
| kyselyjen päiväsummat profiileittain (vain numerot) | `/var/lib/nxd-stats/` | `90 vrk` | `trim-stats` päivittäin klo `00.20` | 
| koko palvelun päiväsumma `_all` (anonyymi) | `/var/lib/nxd-stats/` | pysyvä (julkisen sivun *"Kaikki"*) | — | 

### Ajastetut tehtävät

| Milloin | Mitä | Mekanismi | 
| ----- | ----- | ----- | 
| `~1 s` | profiilit, rajat ja SafeSearch-IP-osoitteet luetaan, jos pakettiversio vaihtui | `dnsdist` | 
| `5 min` | kodin IP-osoite päivitetään OVH-palveluun (`dns.nxd.fi` ja `nxd.fi`) | `cron`: `ovh-dyn.ts` | 
| tunneittain | Caddy kierrättää pääsylokin | Caddy (`roll_interval 1h`) | 
| tunneittain `:00` | tiedostovalvonta | `cron`: `file-check` | 
| minuutin välein | julkisen sivun tilastot `/run/nxd-public/stats.json` (vain kun sivu on päällä) | `cron`: `public-stats.ts` | 
| joka minuutti | korkeintaan yksi jonossa oleva yksityinen huijausskannaus sekä `scan_entries`-merkintöjen vanheneminen ja vanhenemista lähestyvien `scan`-merkintöjen skannaaminen uudelleen | `cron`: `scan-worker.ts` | 
| tunneittain `:17` | SafeSearch-osoitteet | `cron`: `safesearch-update.ts` | 
| tunneittain `:23` | huijausnimiehdokkaiden haku `crt.sh`-palvelusta, Traficomin RSS-syötteestä ja PhishTankin CSV-syötteestä | `cron`: `scan-discover.ts` | 
| jatkuvasti | ylläpitolokit (SSH, `sudo`, kirjautuminen) tiedostoon | `rsyslog` | 
| `~1 min` ja `00.00` | kyselyjen päiväsummat tiedostoon | `dnsdist` | 
| `00.20` | päiväsummat: profiilirivit yli `90 vrk` pois (`_all` jää) | `cron`: `trim-stats.ts` | 
| `~00–01` | ylläpitolokit ja `cron`- ja `deploy`-lokit kiertyvät | `systemd`: `logrotate.timer` | 
| `~03.30` | salattu varmuuskopio USB-levylle | `cron`: `backup.ts` | 
| `05.50`, `11.50`, `17.50` ja `23.50` | estolistojen erillislataus kansioon `/var/lib/nxd/lists/` + `blocklist.cdb`-tiedoston rakentaminen | `cron`: `lists-update.ts` | 
| `~06–07` | tietoturvapäivitykset (Debianin omat sekä `dnsdist`- ja `nodejs`-ohjelmien omat repot) | `unattended-upgrades` | 
| `07.15` | Caddyn uusin versio (`/var/lib/nxd-updates/status`, `check` näyttää ja päivittää tilanteen myös itse, jos se puuttuu tai on vanhempi kuin `caddy`-binääri) | `cron`: `update-check.ts` | 
| su `04.00` | varmenteen kopio `dnsdist`-palvelimelle | `cron`: `sync-dnsdist-cert` | 
| su `04.30` | iOS-profiilit rakennetaan uudelleen | `cron`: `update-all-profiles` | 
| `~30 vrk` ennen vanhenemista | varmenne uusiutuu | Caddy | 

Omat `cron`-tehtävät ovat repon tiedostossa `server/cron/nxd`, joka asennetaan tiedostoksi `/etc/cron.d/nxd` (`cat /etc/cron.d/nxd`). Kuusi niistä (`public-stats`, `scan-worker`, `scan-discover`, `safesearch-update`, `lists-update`, `trim-stats`) kirjoittaa jokaisen ajonsa tilan tiedostoon `/var/lib/admin-audit/jobs/<nimi>`, ja `check` varoittaa `jobs`-merkillä, jos ajo puuttuu, on vanhentunut tai epäonnistui. `scan-worker`-komennon vanhenemiskynnys on `10` minuuttia ja `scan-discover`-komennon `3` tuntia. Riville tulee myös johdettu `bundle`-kohta (`fail`, kun `dnsdist`-palvelimen lataama pakettiversio poikkeaa levyn `current`-versiosta). `trim-stats`-komennon tuloste ohjataan tiedostoon `/var/log/trim-stats.log`.

## Julkinen sivu

Julkinen sivu esittelee palvelun ja jakaa käyttäjän `nxd/public` profiilit (`default` suositeltuna, `ads`, `threat` ja `kids`) asennusohjeineen iPhonelle, Androidille ja selaimelle. Sivu on staattinen HTML-tiedosto, joka näkyy osoitteen `nxd.fi` juuressa vain, kun se on julkaistu. Profiilien latauslinkit sivulla ovat absoluuttisia (`https://dns.nxd.fi/p-...`), koska sivu on `nxd.fi`-osoitteessa mutta lataukset tarjoaa `dns.nxd.fi`-sivusto.

 1. `build-public-page [tili käyttäjä]` lukee profiilit tietokannasta (`/var/lib/nxd/data.sqlite`), täyttää pohjan `/opt/nxd/dns/public/public-page.template.html` ja kirjoittaa tuloksen kansioon `/srv/public-built/` (fontit mukaan). Ilman argumentteja sivu rakennetaan käyttäjälle `nxd/public`; muu käyttäjä vaatii vahvistuksen `(y/n)` ennen rakennusta. Kortit ja tekstit ovat skriptissä, ulkoasu pohjassa. Ylätunnisteessa ovat nimi `nxd.fi` ja `EN`/`FI`-kielivalinta. Sivun alussa on suuri esittelyotsikko ja sen vieressä pieni terminaalia muistuttava paneeli, jossa on kolme lyhyttä ominaisuusmainintaa (*Salattu DNS*, *Oma nimipalvelin*, *Lasten profiili*); kapealla näytöllä paneeli siirtyy otsikon alle. Taustalla on himmeä ruudukko, ja sisältö on selkeästi rajatuissa paneeleissa. Pienet tekniset selitteet ja välilehdet käyttävät *monospace*-fonttia. Sen alla on väliotsikko *Profiilit* (alaotsikko *"Valitse profiili ja asenna se laitteellesi."*) ja välilehdet (*Suositeltu*, *Mainokset*, *Uhkien esto*, *Lapset*), joista näkyy yksi kortti kerrallaan (kortin otsikossa profiilin koko nimi); valinta näkyy osoitteen lopussa (esimerkiksi `#kids`), joten suoran linkin voi jakaa. Ilman JavaScriptiä kaikki kortit näkyvät allekkain. Profiilikorttien alla on väliotsikon *Tilastot* alla koko palvelun luvut neljänä soluna yhtenäisessä paneelissa rinnakkain (kapealla näytöllä `2×2`): tänään, `7` päivää, `30` päivää ja kaikki, kussakin kyselyt, estoprosentti ja palkki; alarivillä ensimmäinen tilastopäivä (*"4.11.2026 alkaen"*) ja päivitysaika. `public-stats.ts` kirjoittaa ne minuutin välein tiedostoon `/run/nxd-public/stats.json` (muistissa) `dnsdist`-palvelimen `_all`-riveistä, vain kun sivu on päällä; Caddy tarjoaa sen polussa `/stats.json` (`Cache-Control: no-store`), ja sivu hakee sen minuutin välein (`CSP` `connect-src 'self'`). Luvut ovat koko palvelun summia, eivät käyttäjä- tai profiilikohtaisia. Ilman JavaScriptiä tai tiedostoa osio on piilossa. Väriteema seuraa laitteen tumma- tai vaaleatilaa (`prefers-color-scheme`); värit ovat CSS-muuttujina pohjan alussa. Jos sivu on päällä, myös julkinen kopio päivittyy.

 2. `public-page on` kopioi sivun kansioon `/srv/public-root/`; `public-page off` poistaa sen.

 3. `nxd.fi`-sivuston (`{$ROOT_DOMAIN}`) tuoma reitti `/etc/caddy/public-root.caddy` vastaa poluista `/` ja `/fonts/*` vain, jos `/srv/public-root/index.html` on olemassa, ja polusta `/stats.json` vain, jos `/run/nxd-public/stats.json` on olemassa. Kun sivu on pois päältä, reitti ei osu ja yhteys katkaistaan kuten muukin ylimääräinen liikenne.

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

Fontit (*Roboto Condensed* otsikoissa, *Inter* leipätekstissä, osoitteet laitteen *monospace*-fontilla; jokaisella painolla oma `@font-face`) ovat palvelimella itsellään (repossa `server/public/fonts/`, `@fontsource`-paketeista; `build-public-page` kopioi ne kansioon `/srv/public-root/fonts/`), ja niiden lisenssitekstit ovat samassa kansiossa (`/fonts/LICENSE-*.txt`; *Inter* = `SIL OFL 1.1`, *Roboto Condensed* = `Apache 2.0`, molemmat sallivat kaupallisen käytön, kunhan lisenssiteksti seuraa tiedostoja), joten sivu ei lataa mitään ulkopuolelta eikä kävijöiden IP-osoitteet päädy kolmansille. `CSP` sallii vain sivun omat *inline*-tyylit ja -skriptit sekä omat fontit, joten ulkoisen resurssin lisääminen vaatii säännön muutoksen. Sivu on toistaiseksi `noindex` sekä pohjassa (`meta`) että Caddyn otsakkeessa. Ylätunnisteen nimessä `nxd.fi` piste on korostettu värillä; nimi tulee DNS-vastauksesta `NXDOMAIN` (*"nimeä ei ole"*).

**Ilmoituslomake** on sivulla profiiliosion ja tilastojen välissä (suomeksi ja englanniksi): kävijä syöttää epäillyn huijaussivun osoitteen, ja selain lähettää sen JSON-muodossa `POST /api/report` -päätepisteeseen (`connect-src 'self'` kattaa sen). Lomake näkyy vain JavaScriptin kanssa; ilman sitä osiossa näkyy sähköpostiosoite varavaihtoehtona. Piilotettu `website`-kenttä (*hunajapurkki*) antaa boteille tekaistun `received`-vastauksen tekemättä mitään, ja alle noin `3` sekunnissa ladattua sivua ei voi lähettää (aika-ansa). Kävijälle näytetään yksi viidestä käännetyistä tilavastauksista (jo estetty, nimeä ei ole, virallinen sivu, sallintalistalla tai *vastaanotettu*); verkkovirheen tai `429`-rajan sattuessa näytetään yleinen *"lähetä sähköpostia"*-ohje. Ilmoitus menee skannausjonoon lähteellä `web` eikä yksinään estä mitään.

**Miten se toimii** -osio on sivun alaosassa ennen tietosuojaa (`<details>`, suomeksi ja englanniksi): esto, salaus (DoH/DoT), oma nimipalvelin, lasten SafeSearch, käytetyt listat kiitoksineen, ohjelmat lisensseineen ja lähdekoodilinkkeineen (`dnsdist` `GPL-2.0`, `Unbound` `BSD`, Caddy `Apache-2.0`) sekä fonttien lisenssit (`/fonts/LICENSE-*.txt`), nimen alkuperä (`NXDOMAIN`; ylätunnisteessa `nxd.fi`), DNS-eston rajat ja ohje, jos sivu ei aukea (estosivua ei ole, koska HTTPS-varmenne ei kelpaisi estetylle nimelle), ja huijaussivujen ilmoitus lomakkeella tai sähköpostilla (jokainen ilmoitus tarkistetaan ennen estoa — skannauksen on löydettävä todisteet). Ohjelmat nimetään vapaaehtoisesti läpinäkyvyyden vuoksi; versioita ei kerrota. Kun estolistoja lisätään tai poistetaan, listaus päivitetään samalla.

**Tietosuojateksti** on sivun alaosassa (suomeksi ja englanniksi, `<details>`). Se lupaa: IP-osoite, aika ja profiili kirjataan väärinkäytön estämiseksi ja poistetaan `24` tunnissa; haettuja verkkotunnuksia ei tallenneta; ilmoituslomakkeella kerrottu sivun osoite tallennetaan tarkistusta varten (jonossa oleva ilmoitus vanhenee `7` vuorokaudessa, skannaustiedot säilyvät), ja ilmoittajan IP-osoitetta käytetään vain määrärajoitukseen palvelimen muistissa — sitä ei kirjoiteta API:n lokeihin (Caddyn `24` tunnin pääsyloki kattaa sen kuten muutkin web-pyynnöt); profiileista säilytetään vain päiväkohtaiset kyselyjen ja estojen määrät `90` päivää, ja julkisia profiileja käyttävät kaikki yhdessä, joten luvut eivät liity yksittäiseen käyttäjään; nimet selvittää oma `unbound` suoraan nimipalvelimilta ilman ulkopuolista DNS-palvelua, eikä käyttäjän IP-osoitetta välitetä; ei evästeitä eikä analytiikkaa. Ylläpitäjäksi on kirjattu nimi (`GDPR` `13` artikla). Lupaus perustuu näihin asetuksiin: Caddyn lokisuodatin (`dns`-parametri pois), kyselylokkien puuttuminen kokonaan, `dnsdist`-palvelimen päiväsummat, `debug-user`, joka ei salli käyttäjää `nxd/public`, ja `unbound`-palvelimen asetukset (ei `forward-zone`-lohkoa eikä ECS-moduulia, `qname-minimisation`). Jos jokin näistä muuttuu, teksti päivitetään samalla. Muutos tulee voimaan komennoilla `build-public-page` ja `public-page on`.

## Repo ja `deploy`

Palvelimen asetukset ja skriptit versioidaan yksityisessä GitHub-repossa `nxd`. Muokkaukset tehdään Macilla, ja palvelimen tiedostot päivitetään repon sisällöstä komennolla `deploy`. Jokainen muutos jää historiaan, ja vanhan version voi palauttaa.

### Rakenne

* `commands/` → `/opt/nxd/commands` (komentoskriptit)

* `core/` → `/opt/nxd/core` ja `package.json` → `/opt/nxd/package.json` (TypeScript-ydin; `package.json` kertoo moduulityypin ja Node-pääversion)

* `api/` → `/opt/nxd/api` (API-palvelu)

* `server/caddy/`, `server/dnsdist/`, `server/unbound/`, `server/ufw/`, `server/ssh/` → vastaavat asetukset kansiossa `/etc`

* `server/systemd/` → `/etc/systemd/system` (palvelujen omat tiedostot)

* `server/system/` → `sudoers`-, `logrotate`-, `tmpfiles`-, `journald`- (`/etc/systemd/journald.conf.d/`) ja `rsyslog`-tiedostot (`/etc/rsyslog.d/`)

* `server/apt/` → `/etc/apt` (ulkoiset repot: `dnsdist`-palvelimen PowerDNS- ja `nodejs`-ohjelman NodeSource-lähde, avain, pinnaus ja automaattisten päivitysten sallinta)

* `server/cron/nxd` → `/etc/cron.d/nxd` (ajastukset; ne eivät ole enää `root`-käyttäjän `crontab`-tiedostossa)

* `server/config.env`, `server/backup-recipient.txt`, `server/deploy.ts`, `server/deploy-scan.ts`, `server/deploy-apply.ts` → `/opt/nxd/dns/` (domain, varmuuskopion julkinen avain ja `deploy`-komennon lähde)

* `server/manifest` ja `server/links` kertovat, minne tiedostot menevät ja mitkä komentolinkit luodaan

* `server/deploy.ts` on `deploy`-komennon käynnistystiedosto, joka ohjaa käyttöönoton vaiheet; `server/deploy-scan.ts` ja `server/deploy-apply.ts` ovat sen aputiedostoja samassa kansiossa (`bash`-versio `dns/deploy.sh` on poistettu; sitä ei voi enää ajaa edes palautuksessa)

### Manifesti ja linkit

Jokainen manifestin rivi on muotoa `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Kansion oikeuksina on `dir`. Jälkitoimi on `none`, `daemon-reload`, `ufw-reload`, `reload:<palvelu>` tai `restart:<palvelu>`; muuta on `apt-install:<paketti>` (`apt-get update` ja `apt-get install -y <paketti>`). Nimien muoto on rajattu (`apt-install:` `^[a-z0-9][a-z0-9+.-]*$`, `reload:`/`restart:` `^[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*$` — nimi ei voi alkaa `-`-merkillä, joten valitsimen näköistä arvoa ei voi antaa). Muu jälkitoimi pysäyttää käyttöönoton jo ennen kopiointia: `deploy` tulostaa virheellisen manifestirivin. Tyhjä jälkitoimikenttä sallitaan. Manifestirivin poluilla on samoin muotovaatimukset: repo-polun on oltava suhteellinen eikä se saa sisältää `..`-osaa ja palvelimen polun on oltava absoluuttinen eikä se saa sisältää `..`-osaa — virheellinen rivi pysäyttää käyttöönoton ennen kopiointia ja `deploy` tulostaa sen. `systemd`-tiedostoille `deploy` päättelee itse lataus- ja uudelleenkäynnistystoimet.

Tiedosto `server/links` listaa komentolinkit (`/usr/local/bin/<komento>|<kohde>`); `#`-alkuiset rivit ohitetaan kommentteina kuten manifestissa. `deploy` luo puuttuvat linkit ja poistaa linkit, joita ei ole listassa mutta jotka osoittavat kansioon `/opt/nxd/` (muut linkit säilyvät). Rivin on oltava täsmällinen: linkin nimen on oltava suoraan `/usr/local/bin`- tai `/usr/local/sbin`-kansiossa ja kohteen `/opt/nxd/`-kansion alla — virheellinen rivi pysäyttää käyttöönoton ennen kopiointia ja `deploy` tulostaa rivin. `deploy` listaa luotavat ja uudelleenohjattavat linkit ennen vahvistuskysymystä. Uusi komento tarvitsee siis skriptin lisäksi rivin linkkilistaan; uusi hallittu tiedosto tarvitsee rivin manifestiin.

### Mitä repossa ei ole

Salaisuudet ja palvelimella syntyvä data pidetään repon ulkopuolella (`.gitignore`): `data/` (profiilien `uuid`-tilat), OVH:n tunnukset (`ovh*.env`), TLS-avaimet, WireGuard-avaimet, generoitu julkinen sivu ja tietokanta `/var/lib/nxd/data.sqlite`. Ne kuuluvat varmuuskopioon, ei Git-historiaan.

### Työnkulku

 1. Muokkaa tiedostoa Macilla kansiossa `~/nxd`, tee *commit* ja `git push`.

 2. Aja `mini`-koneella `deploy`. Se hakee muutokset, näyttää eroavat tiedostot ja kysyy vahvistuksen.

 3. Aja `file-check accept`, jotta tiedostovalvonta hyväksyy uuden tilan, ja sen jälkeen `check`.

Palvelimella ei muokata hallittuja tiedostoja suoraan. Jos niin käy, `deploy status` näyttää eron repoon, ja muutos viedään jälkikäteen repoon (tai palvelimen tiedosto ylikirjoitetaan `deploy`-komennolla).

### `deploy`-komento

| Komento | Toiminta | 
| ----- | ----- | 
| `deploy` | hakee uusimman `main`-haaran, käynnistää itsensä kerran uudelleen (jotta mahdollisesti päivittynyt `deploy`-skripti on heti käytössä) ja ottaa muutokset käyttöön vahvistuksen jälkeen | 
| `deploy status` | näyttää, mitkä tiedostot poikkeavat repon versiosta; ensimmäinen rivi näyttää repon version ja käyttöönotetun version sekä tagin nimen, kun *commit* on tagattu | 
| `deploy dry-run` | hakee uusimman version ja näyttää muutokset, mutta ei muuta palvelinta | 
| `deploy <commit>` | ottaa käyttöön vanhan version (palautus); seuraava `deploy` palaa takaisin `main`-haaraan | 

Käyttöönotossa `deploy` toimii näin: se vertaa jokaista manifestin tiedostoa palvelimen vastaavaan (sisältö, oikeudet ja omistaja; kansioiden sisällä myös pelkät oikeusmuutokset), tarkistaa Node-version (`package.json`-tiedoston `engines`-kentän mukaan), TypeScript-tiedostojen syntaksin (`node --check`) ja `sudoers`-tiedostot (`visudo -cf`), ennen kuin mitään kopioidaan, ja tallentaa ylikirjoitettavat ja poistetut tiedostot kansioon `/var/lib/nxd-deploy/prev`. Jos repo on poistanut tiedoston tai linkin, `deploy` poistaa sen palvelimelta (tiedostot varmuuskopioidaan `prev`-kansioon) ja listaa kaikki poistot sekä luotavat ja uudelleenohjattavat linkit ennen vahvistuskysymystä. Kopioinnin jälkeen se tarkistaa asetukset: Caddy `caddy adapt`, `dnsdist` `--check-config`, `unbound` `unbound-checkconf`, `sshd` `sshd -t` — kukin ajetaan, kun muuttunut tiedosto osuu palvelun `/etc/`-kansioon (`/etc/caddy/`, `/etc/dnsdist/`, `/etc/unbound/`, `/etc/ssh/`), myös silloin kun rivin jälkitoimi on `none`. Jos jokin tarkistus epäonnistuu, `deploy` pysähtyy, palauttaa tiedostot automaattisesti `/var/lib/nxd-deploy/prev`-kansiosta, poistaa käyttöönoton lisäämät tiedostot ja kansiot eikä käynnistä mitään uudelleen. Muuten se ajaa jälkitoimet: `apt-install:<paketti>` suorittaa `apt-get update` ja `apt-get install -y <paketti>` (käytössä `nodejs`-ohjelman NodeSource-asennuksessa), minkä lisäksi `systemd` ladataan uudelleen ja vain muuttuneet palvelut käynnistetään tai ladataan uudelleen. `deploy` kirjoittaa jälkitoimet tiedostoon `/var/lib/nxd-deploy/pending` jo ennen tiedostojen kopiointia ja poistaa tiedoston vasta, kun komentolinkit on käsitelty: jos kopiointi keskeytyy tai jälkitoimi tai linkkivaihe epäonnistuu, tiedosto jää jäljelle, ja seuraava `deploy` listaa odottavat toimet kohdan `pending actions from the last failed deploy:` alla (saman listauksen näyttää myös `deploy status`), suorittaa ne ja linkkivaiheen uudelleen sekä poistaa tiedoston. Lopuksi se luo puuttuvat komentolinkit, kirjaa ajon tiedostoon `/var/log/nxd-deploy.log` ja tallentaa käyttöönotetun *commit*-tunnisteen (`/var/lib/nxd-deploy/last`).

Palvelimella voi olla vain yksi `deploy` käynnissä kerrallaan: jos `deploy` on jo menossa, toinen `deploy`-ajo päättyy heti viestiin `another deploy is running` eikä muuta mitään.

Palomuurisääntöjen (`ufw`) muutokset ladataan komennolla `ufw reload`. Jos lataus epäonnistuu, edelliset säännöt palautetaan.

### Pääsy repoon

`mini`-koneella repo on kloonattuna kansioon `/opt/nxd/repo` vain luku -oikeudella. Yhteys GitHubiin käyttää *deploy*-avainta `/root/.ssh/nxd-deploy` (asetettu tiedostossa `/root/.ssh/config`), jolla ei voi kirjoittaa repoon. Macilla `git push` käyttää henkilökohtaista käyttöoikeustunnusta (*fine-grained token*, vain tähän repoon, oikeus *Contents: Read and write*), joka on tallennettu macOS-avainnippuun.

## Komennot

Komennot ovat linkkejä kansiossa `/usr/local/bin` ja nostavat itsensä tarvittaessa `sudo`-komennolla. `commands` listaa ne palvelimella. Skriptejä muokataan repossa Macilla, ja ne otetaan käyttöön komennolla `deploy`; palvelimella niitä ei muokata suoraan.

| Komento | Tehtävä | 
| ----- | ----- | 
| `add-account <sähköposti> [tunniste]` | uusi tili (tunniste luodaan, jos sitä ei anneta) | 
| `show-accounts`, `show-account <tili>` | tilit: käyttö, rajat, käyttäjät | 
| `set-quota <tili> <käyttäjät> <profiilit>` | enimmäismäärät (ei alle nykyisen käytön) | 
| `set-stats <tili> <käyttäjä> on\|off` | käyttäjän päiväsummat päälle tai pois päältä; `off` poistaa myös tallennetut summat | 
| `set-threats <tili> <käyttäjä> on\|off` | käyttäjän uhkaestojen kirjaus päälle tai pois päältä; `off` poistaa myös aiempien päivien rivit | 
| `del-account <tili>` | poisto, kun käyttäjät on poistettu | 
| `add-user <tili> <nimi> [qps]` | uusi käyttäjä + profiilit `default` ja `none` (muut profiilit `add-profile`-komennolla) | 
| `show-users`, `show-user <tili> <käyttäjä>` | käyttäjät, rajat ja profiilit | 
| `del-user <tili> <käyttäjä>` | poistaa käyttäjän, profiilit ja rajan; profiilien aiempien päivien uhkaestorivit poistuvat samalla; kieltäytyy, jos profiili on sidottu `dnsdist.conf`-tiedoston `BINDS`-tauluun | 
| `add-profile <tili> <käyttäjä> [profiili]` | uusi profiili (oletusarvo `default`) | 
| `del-profile <tili> <käyttäjä> <profiili>` | poistaa profiilin (myös viimeisen); profiilin aiempien päivien uhkaestorivit poistuvat samalla; kieltäytyy, jos profiilin `u/<tili>/<käyttäjä>/<profiili>`-tunniste on sidottu `dnsdist.conf`-tiedoston `BINDS`-tauluun (esim. TV-boksi) — poista sidos ensin asetuksesta | 
| `allow-domain <kohde> <domain>` | oma sallinta (`*.nimi` = alinimineen); kohde `<tili> <käyttäjä> <profiili>`, `<tili> <käyttäjä> all` tai `@<tili>`; käyttäjä- ja tilitasolla vain `default`- ja `ads`-profiilit, `kids`- ja `threat`-profiili kysyy vahvistuksen | 
| `deny-domain <kohde> <domain>` | oma esto (kaikki profiilit) | 
| `del-domain <kohde> <domain>` | poistaa tason oman sallinnan ja eston | 
| `show-domains <kohde>` | tason omat säännöt; pelkkä `<tili> <käyttäjä>` näyttää kaikki käyttäjään vaikuttavat tasot (käyttäjä, jokainen profiili, tili) | 
| `show-profile <tili> <käyttäjä> <profiili>` | asennuslinkit (salaisia) | 
| `rotate-sni`, `rotate-download-path <tili> <käyttäjä> <profiili>` | uusi salainen arvo; `rotate-sni` luo iOS-profiilin uudelleen, koska SNI on DoH-osoitteessa — asenna se laitteelle uudelleen | 
| `update-profile <tili> <käyttäjä> <profiili>`, `update-all-profiles` | iOS-profiilien uudelleenrakennus | 
| `rate-limit` | näyttää rajat (`rate-limit <kohde>` yhden); `rate-limit <tili> <käyttäjä>\|@<tili>\|ip <qps>` asettaa; `0` poistaa käyttäjä- ja tilirajan, `ip 0` tallentuu `1 000 000 qps` -rajana (käytännössä ei rajaa) | 
| `check`, `details`, `usage [päiviä]`, `live [sekuntia]` | valvonta (`live`: oletusarvo `30 s`, vähintään `5 s`) | 
| `why <tili> <käyttäjä> <profiili> <domain>` | miksi nimi estetään tai sallitaan profiililla (päätös CDB-paketeista, vastaus ajonaikaisesta kyselystä, lähdelistojen URL-osoitteet ladatuista listatiedostoista) | 
| `inspect <tili> <käyttäjä> [profiili]` | käyttäjän `users.cdb`-tietueet: kategoriat, omat säännöt, tili, `qps`-rajat, virheenkorjausaika ja tilastolippu — kaikki profiilit tai vain annettu; lopussa `whitelist · N` -lohko, jossa `nxd-whitelist`-sallitut nimet | 
| `debug-user <tili> <käyttäjä> [min\|off]`, `debug-log <tili> <käyttäjä>` | käyttäjän kyselyt muistiin rajatuksi ajaksi (oletusarvo `15`, enintään `60 min`); näkymä reaaliajassa | 
| `check-ports`, `reset-logs` | palomuurin pudottamat yhteydet ikkunassa; laskurien nollaus | 
| `scan-domain <domain-tai-url>` | yksityinen ja vain `root`-käyttäjän käytössä oleva huijausskannaus: hyväksyy pelkän isäntänimen tai koko URL-osoitteen, mutta tallentaa ja skannaa vain kanonisen isäntänimen pienillä kirjaimilla (URL-osoitteen käyttäjätieto eli *userinfo*, polku, kyselymerkkijono ja fragmentti jätetään pois). Maksullinen Devin-pilviselain käynnistyy vain, jos ilmainen esitarkistus ei ratkaise nimeä; rajana on enintään `3` ACU-yksikköä skannausta kohden. Todisteet ja kustannustiedot tallennetaan `/var/lib/nxd-scan/`-kansioon, myös keskeytyneestä skannauksesta. Ehdotusrivi syntyy vain vahvasta kopiotodisteesta. Vahva `candidate`-arvio julkaisee automaattisesti `7` päivän pituisen `scan_entries`-eston (lähde `scan`); heikompi `review`-arvio päätyy vain `scan-queue`-komennon tarkistuslistalle eikä estä mitään. Määräaikaista estoa voit pidentää tai poistaa komennolla `scan-entries`; pysyvän eston saat `||nimi^`-rivillä tiedostossa `core/lists/custom/nxd-threat.txt` ja ajamalla `deploy` | 
| `scan-entries [add <domain> [brändiavain] [päivää] \| remove <domain>]` | hallitsee tietokannan `scan_entries`-taulun määräaikaisia estoja: ilman argumentteja komento listaa merkinnät muodossa `<isäntänimi> · <brändiavain tai -> · <tila> · expires VVVV-KK-PP · <lähde>`; `add` lisää uuden eston tai pidentää olemassa olevaa (oletusarvo `7 vrk`, sallittu kokonaisluku `1–365`; `brändiavain` on valinnainen, ja sen on oltava tunnettu brändiavain tai se jätetään pois) ja tulostaa `added` tai `updated`; `remove` poistaa eston. Tunnetun brändin virallisen domainin tai sallitun listan nimen lisäys kielletään. Jokainen lisäys ja poisto rakentaa estolistan (`blocklist.cdb`) heti uudelleen. `scan`-lähteiset rivit (putken automaattisesti julkaisemat) skannataan uudelleen ennen vanhenemista; käsin lisätyt `manual`-rivien esteet päättyvät ajallaan ilman uusintaa. `add` merkitsee saman isäntänimen skannauksen käsitellyksi, jolloin se poistuu `scan-queue`-komennon `REVIEW`-listalta. Vain `root`-käyttäjän käytössä | 
| `scan-discover [ct\|traficom\|phishtank]` | hakee huijausnimiehdokkaita `crt.sh`-varmennetietokannasta, Traficomin RSS-syötteestä ja PhishTankin CSV-syötteestä ja lisää brändinimeä sisältävät nimet skannausjonoon `background`-ryhmään; `cron` suorittaa sen tunneittain (minuutilla `23`), ja ilman argumenttia komento käy kaikki kolme lähdettä läpi — se tulostaa yhden tilannerivin lähdettä kohden (`ok`, `skipped` tai `failed`) | 
| `scan-queue [review <nimi>]` | näyttää yksityisen skannerin budjetin käytön, jonon tilan, mitatun ACU- ja dollarikulutuksen sekä tapausten määrän, joiden kulutus on tuntematon; jonon riveillä näkyy `source`-tieto (`ct`, `traficom`, `phishtank`, `web` ilmoituslomakkeelta tai `manual` käsin annetuille) ja `revalidates`-merkintä, kun rivi skannaa `scan_entries`-merkintää uudelleen sen lähestyessä vanhenemista; `entries`-lohko listaa aktiiviset `scan_entries`-estot, `discovery`-lohko kertoo lähteiden löydöt ja `REVIEW`-lohko listaa arvioimattomat `candidate`- ja `review`-arviot; `scan-queue review <nimi>` merkitsee yhden arvion käsitellyksi, jolloin `check`-komennon `scan-review`-varoitus häviää kyseisen nimen osalta. Vain `root`-käyttäjän käytössä eikä tulosta API-tunnisteita tai istuntojen täysiä URL-osoitteita | 
| `scan-worker` | käsittelee korkeintaan yhden jonossa olevan yksityisen skannauksen, siivoaa vanhentuneet `scan_entries`-merkinnät ja listaa skannattavaksi `scan`-lähteiset merkinnät, joiden vanhenemiseen on enintään vuorokausi; `cron` suorittaa sen joka minuutti, ja onnistunut ajo on äänetön | 
| `scan-reports [tunniste\|latest]` | listaa enintään `20` uusinta skannausta uusimmasta alkaen (aika, domain, arvio, tulos ja lyhyt tunniste); `latest`, koko tunniste tai tunnisteen yksikäsitteinen alku näyttää valmiin skannin raportin tai epäonnistuneen skannin virheen sekä ACU- ja kustannustiedot — komento lukee vain `/var/lib/nxd-scan/`-kansion tiedostoja eikä muuta DNS-palvelua, repoa tai skannitiedostoja | 
| `file-check [accept]` | muuttuneet tiedostot; hyväksy nykytila | 
| `sudo backup` | varmuuskopio USB-levylle; salattu `age`-avaimella, yöajastettu | 
| `sync-dnsdist-cert` | tarkistaa varmenneparin (jäsentyy + avaimet täsmäävät), kopio `dnsdist`-palvelimelle + uudelleenkäynnistys | 
| `wg-psk inventory` | WireGuard-laitteiden jaettavien avainten (`PresharedKey`) inventaariota: jokaisesta laitteesta tulostuu rivi, jossa näkyy avaimen tila konfiguraatiossa, avaintiedostossa ja siirrettävässä asetuksessa sekä viimeisimmän kättelyn ikä — avaimet itse eivät koskaan tulostu; komento epäonnistuu, jos jokin suoja-arvo puuttuu tai poikkeaa tai jos kaksi laitetta jakaa saman avaimen. Puuttuva siirrettävä asetus (`copy missing`) ei yksinään kaada komentoa | 
| `wg-psk rotate <laite>` | luo ja asentaa laitteelle uuden jaetun avaimen (kohde: nimi tai `10.233.34.x`-tyyppinen IP-osoite — sama syntaksi `verify`- ja `rollback`-komennoissa): vanha avain varastoidaan kansioon `/etc/wireguard/psk-backups/` (palautusta varten), avain päivittyy avaintiedostoon, palvelimen konfiguraatioon ja molempiin asiakasasetuksiin, ja ajonaikainen arvo otetaan käyttöön `wg set`-komennolla. Kysyy ensin `(y/n)` — laitteen tunneli katkeaa, kunnes se saa uudet asetukset. Jos kirjoitus tai käyttöönotto epäonnistuu, vanha avain palautetaan kaikkialle | 
| `wg-psk verify <laite>` | varmistaa, että laitteen ajonaikainen jaettu avain vastaa konfiguraatiota ja että viimeisin kättely on tuore (alle `5 min` ja uudempi kuin käännön aikaleima `psk-state/`-kansiossa); tulostaa esim. `verify 10.233.34.2: ok · handshake 1m` | 
| `wg-psk rollback <laite>` | palauttaa laitteen uusimman varmuuskopioidun jaetun avaimen ja kysyy ensin `(y/n)` | 
| `update-caddy [--build-only]` | Caddyn rakennus ja vaihto | 
| `build-public-page [tili käyttäjä]` (ilman argumentteja `nxd public`, muu kohde vaatii vahvistuksen `(y/n)`), `public-page on\|off` | julkinen sivu | 
| `commands` | komentolista | 
| `api-ctl <toiminto>` | API-palvelun käyttämä JSON-toiminto (`check`, `getAccount`, `getAccountUsers`, `getUser`, `getUsers`, `submitScan` — viimeinen on ilmoituslomakkeen taustalla); muut toiminnot kielletty | 
| `lists-update` | synkronoi `lists`-taulun `LIST_SOURCES`-luetteloon ja lataa estolistat kansioon `/var/lib/nxd/lists/` (`<URL-osoitteen tiiviste>.txt`); virhe, yli `128 Mt`:n lataus (`list too large`), ei-`https`-uudelleenohjaus (`insecure redirect`), verkosta tyhjänä tullut tai edelliseen nimimäärään verrattuna alle kolmasosan kutistunut lista säilyttää edellisen toimivan tiedoston (omilla `file://`-listoilla ei ole kutistumisrajaa); ei-tyhjän ajon lopuksi listat käännetään `blocklist.cdb`-tiedostoksi ja julkaistaan uusi pakettiversio | 
| `bundle-build` | rakentaa `blocklist.cdb`-tiedoston ladatuista listoista, `users.cdb`- ja `config.cdb`-tiedostot tietokannasta ja julkaisee ne uutena versiona kansiossa `/var/lib/nxd/bundle/v<n>/` (`current`-linkki vaihtuu atomisesti, `3` uusinta versiota säilyy, muuttumattomat lähteet eivät tuota uutta versiota; `dnsdist` päättää paketista, `why` ja `inspect` lukevat sitä) | 
| `deploy [status\|dry-run\|<commit>]` | repon muutosten käyttöönotto palvelimelle (ks. Repo ja `deploy`) | 

### Yksityinen huijausskanneri (pilotti)

* Maksullista skannausta ei käynnistetä, kun ilmainen esitarkistus antaa selvän vastauksen: nimi on `nxd-whitelist`-sallintalistalla, se on jo estolistalla, se on tunnetun brändin virallinen domain tai nimihaku palauttaa selvän `NXDOMAIN`-vastauksen. Muut nimihakuvirheet eivät ole selvä vastaus.

* Tarkan isäntänimen skannitulos säilyy välimuistissa: `legitimate` `72 h` ja `scam` tai `unclear` `6 h`. Skannausvirheen jälkeen samaa nimeä voi yrittää uudelleen `15` minuutin kuluttua.

* Uusi skannaus tallennetaan yksityiseen, vain `root`-käyttäjän käytössä olevaan SQLite-jonoon `/var/lib/nxd-scan/queue.sqlite`. `scan-domain` yrittää käsitellä jonon heti, ja `/etc/cron.d/nxd` ajaa `scan-worker`-komennon `root`-käyttäjänä joka minuutti. Lukitus sallii vain yhden jononkäsittelyn kerrallaan, ja yksi ajo käsittelee korkeintaan yhden jonossa olevan skannauksen. Jonossa odottaneet rivit poistetaan `7 vrk` kuluttua.

* Skannaustuotokset kansiossa `/var/lib/nxd-scan/` ovat operatiivista näyttöä. Ne eivät ole osa tilitilaa eivätkä kuulu varmuuskopiointiin tai palautukseen. Niillä ei ole automaattista siivousta tässä vaiheessa.

* Skannauksen määräaikaiset estot elävät datatietokannan `scan_entries`-taulussa; pysyvät tai käsin poimitut `threat`-estot sen sijaan `nxd-threat`-listassa. Voimassa oleva merkintä estää nimen ja sen alidomainit `threat`-kategoriassa samalla tavoin kuin listan `||nimi^`-rivi, ja estetty vastaus on `0.0.0.0` — osumat kirjataan kuten muutkin `threat`-estot. `scan-worker`-`cron`-ajo merkitsee vanhentuneen merkinnän tilaksi `expired` ja julkaisee estolistan uudelleen, joten esto avautuu noin minuutin kuluessa vanhenemisesta; jos julkaisu epäonnistuu, esto avautuu viimeistään seuraavan `lists-update`-ajon rakentaessa listan (enintään noin `6 h`). Kun skannaus tuottaa vahvan `candidate`-arvion, `scan-worker` luo tai uusii `scan_entries`-rivin automaattisesti (lähde `scan`, `7 vrk`); jos omistaja on ehtinyt poistaa rivin (`closed`), automaatio ei sitä herätä, eikä se korvaa aktiivista käsin lisättyä (`manual`) riviä. Kun `scan`-lähteisen rivin vanhenemiseen on enintään vuorokausi, `scan-worker` listaa nimen skannattavaksi uudelleen — jos uusi skannaus hylkää nimen tai ilmainen esitarkistus ratkaisee sen (virallinen domain, sallittu lista tai `NXDOMAIN`), merkintä suljetaan ennenaikaisesti, ja jos skannaus vahvistaa epäilyksen, esto jatkuu seitsemällä uudella vuorokaudella. Käsin lisättyjä (`manual`) merkintöjä ei skannata uudelleen eikä suljeta automaattisesti. Merkintöjä hallitaan komennolla `scan-entries`.

* `scan-worker` kirjoittaa ajotilansa tiedostoon `/var/lib/admin-audit/jobs/scan-worker`; `check`-komennon `Jobs`-rivi pitää sitä vanhentuneena `10` minuutin jälkeen. Onnistunut ajo on äänetön. Yksittäisen skannauksen virhe on jonon dataa eikä kaada työtä. Sen sijaan jonon tai tietokannan virheestä tai virheellisestä budjettiasetuksesta `scan-worker`-ajo voi epäonnistua.

* `/etc/devin-api.env` sisältää edelleen `DEVIN_API_KEY`- ja `DEVIN_ORG_ID`-avaimet sekä valinnaisen `DEVIN_MODE`-avaimen. Skannausbudjetin valinnaiset numeeriset avaimet ja oletusarvot ovat `SCAN_MAX_SCANS_PER_DAY=4`, `SCAN_MAX_SCANS_PER_MONTH=120`, `SCAN_MAX_ACU_PER_MONTH=30` ja `SCAN_MAX_DOMAIN_SCANS_PER_DAY=1`. Päivä tarkoittaa liukuvaa `24 h` -jaksoa ja kuukausi liukuvaa `30 vrk` -jaksoa. ACU on Devinin käyttöyksikkö. Tarkkaa dollarimääräistä laskutusta ei taata, joten skannausten lukumäärärajat ovat pilotin ensisijainen suoja.

* Julkinen rajapinta rajoittuu ilmoituslomakkeeseen: `POST /api/report` on API-palvelun ainoa internetistä tavoitettava reitti — Caddy katkaisee kaikki muut `/api/*`-polut. Lomakkeen ilmoitus menee samaan skannausjonoon kuin `scan-domain` (rivin lähde on `web`, käyttäjän ryhmä), ja pelkkä ilmoitus ei estä mitään — esto vaatii aina skannauksen löydökset. Kävijä näkee vain yhden viidestä valmiista vastauksesta (`blocked`, `nonexistent`, `official`, `whitelisted`, `received`); skannin tulokset, arviot ja jonon tila pysyvät sisäisinä. Väärinkäyttörajat ovat `10` ilmoitusta tunnissa IP-osoitetta kohden ja `200` päivässä kaikkiaan (API-palvelun muistissa, `429` rajojen ylityttyä) — lisäksi piilotettu hunajapurkkikenttä ja noin `3` sekunnin aika-ansa lomakkeessa; CAPTCHA:ta ei ole. Julkinen liikenne jakaa saman skannauspäiväbudjetin käsin annettujen skannausten kanssa.

* Uusia nimiä etsitään taustalla: `cron` ajaa `scan-discover`-komennon tunneittain (minuutilla `23`). Se hakee kolme lähdettä — `crt.sh`-varmennetietokannan CT-lokit (haku tunnettujen brändien avainsanoilla, vain alle `30 vrk` vanhat varmenteet), Traficomin kyberturvallisuuskeskuksen RSS-syötteen (alle `14 vrk` vanhat uudet artikkelit, vain `www.kyberturvallisuuskeskus.fi`-sivuston sivut) ja PhishTankin CSV-syötteen (ihmisen varmistamia tietojenkalastelusivuja, jotka ovat edelleen verkossa, uusin ensin). Nimistä vain ne, joissa on tunnettua brändiä vastaava avainsana, menevät skannausjonoon `background`-ryhmään. Ryhmällä on oma jonoraja (enintään `50` odottavaa riviä), joten syötteen tulva ei voi täyttää jaettua `100` rivin jonoa eikä estää käsin annettua `scan-domain`-skannausta — käyttäjän ryhmän skannaukset menevät aina edelle. Jos omistaja skannaa saman nimen käsin, rivi siirtyy käyttäjän ryhmään. Lähteestä löytynyt nimi skannataan normaalien budjettirajojen puitteissa, eikä `background`-ryhmä kuluta enempää kuin puolet päiväbudjetista. `check`-komennon `Discovery`-rivi näyttää lähteittäin, kuinka kauan sitten kunkin lähteen viimeisin onnistunut haku ajettiin (`ct 2h ago` -muodossa; `-` jos hakuja ei ole vielä, `unknown` jos jonotietokantaa ei voi lukea).

* Löydöt näkyvät `scan-queue`-komennossa: jokaisella jonon rivillä on `source`-tieto (`ct`, `traficom`, `phishtank`, `web` ilmoituslomakkeen kautta tulleille tai `manual` käsin annetulle) ja `revalidates`-merkintä, kun rivi skannaa `scan_entries`-merkintää uudelleen sen lähestyessä vanhenemista; `entries`-lohko listaa aktiiviset `scan_entries`-estot, `discovery`-lohko näyttää lähteittäin lasketut nähdyt nimet, jonotetut rivit ja ehdotukset, ja `REVIEW`-lohko listaa arvioimattomat `candidate`- ja `review`-arviot (nimi, lähde, valmistumisaika). Sama nimi ei jonotu uudelleen `30 vrk` sisällä (`scan_discovery`-taulu jonotietokannassa; RSS-artikkelit tarkistetaan uudelleen `7 vrk` välein ja merkinnät siivoutuvat `90 vrk` jälkeen). Jos Traficomin artikkeli kertoo huijauksesta, jossa ei ole mitään tunnettua brändinimeä, artikkelin otsikko ja linkki merkitään `scan-queue`-näkymään (enintään `5`) — kyseessä voi olla uusi kohde, jonka brändin omistaja voi lisätä skannerin bränditauluun. Merkitseminen ei laita mitään jonoon eikä skannaa mitään.

* Kun valmiissa skannauksissa on arvioimattomia `candidate`- tai `review`-arvioita (`candidate` = vahva todiste, `review` = epämääräinen tapaus), `check` varoittaa `scan-review`-merkillä ja näyttää `DOMAIN SCAN` -osion `Review`-rivin, jossa on arvioimattomien määrä (`N to review · scan-queue`; jos jonotietokantaa ei voi lukea, rivi näyttää `unknown`). Saman osion `Entries`-rivi näyttää aktiivisten `scan_entries`-merkintöjen määrän ja lähimmän vanhenemispäivän (`unknown`, jos datatietokantaa ei voi lukea). Aja `scan-queue`, käy läpi `REVIEW`-lohkon nimet (`scan-reports` näyttää todisteet) ja merkitse käsitellyt komennolla `scan-queue review <nimi>` tai estämällä nimi komennolla `scan-entries add`, joka merkitsee skannauksen käsitellyksi. Jos nimi skannataan myöhemmin uudelleen, arvioitavuus palaa ja nimi pitää merkitä uudelleen.

Suoraan ajettavat skriptit: `sudo /opt/nxd/commands/system/ovh-dyn.ts` (DynHost heti), `sudo /opt/nxd/commands/system/safesearch-update.ts` (SafeSearch-IP-osoitteet heti), `node /opt/nxd/commands/system/cdb-fixture.ts /tmp/<hakemisto> <variantti>` (CDB-testin testitiedostot; ei ole komentolistalla) ja `commands/system/restore-test.ts` (varmuuskopion sisällön tarkistus — ajetaan Macilla repokloonista, ks. `05-recovery.md`; ei komentolistalla).

**Kuukausihuolto:** `sudo apt update && sudo apt upgrade`, `update-caddy` (Caddy on pidossa), lopuksi `check`. SSD-levyn kunto: `sudo smartctl -A /dev/sda` (`Remaining` laskee hitaasti, `Reallocated` pysyy `0`-arvossa).

## Tiedostot

### Skriptit ja data (`/opt/nxd/`)

Komennot (`/opt/nxd/commands/`):

| Polku | Sisältö | 
| ----- | ----- | 
| `api/` | `api-ctl` (API-palvelun JSON-toiminto) | 
| `users/` | tili-, käyttäjä-, profiili-, `rate-limit`-, `rotate`- ja `update`-skriptit, `usage` | 
| `checks/` | `check`, `details`, `check-ports`, `reset-logs`, `why`, `inspect`, `debug-user`, `debug-log`, `scan-discover`, `scan-domain`, `scan-entries`, `scan-queue`, `scan-reports`, `scan-worker` | 
| `system/` | varmuuskopio, `update-caddy`, `update-check`, `sync-dnsdist-cert`, `ovh-dyn.ts`, `file-check`, `live`, `commands`, julkisen sivun skriptit (`build-public-page`, `public-page`, `public-stats`), `safesearch-update`, `lists-update`, `bundle-build`, `trim-stats`, `restore-test`, `collect-evidence.mts`, `cdb-fixture` | 

Asetukset ja data (`/opt/nxd/dns/`):

| Polku | Sisältö | 
| ----- | ----- | 
| `config.env` | `DOMAIN`, `ROOT_DOMAIN` | 
| `public/public-page.template.html`, `public/fonts/` | julkisen sivun pohja ja fontit | 
| `lists/` | paikalliset estolistat (`nxd-*`, `file://`-lähteet) | 
| `data/profiles/` | iOS-profiilien UUID-tunnisteet | 
| `backup-recipient.txt` | `age`-julkinen avain | 
| `deploy.ts` | `deploy`-komennon käynnistystiedosto (`/usr/local/bin/deploy` osoittaa tähän) | 
| `deploy-scan.ts` | `deploy`-komennon aputiedosto (skannausvaihe) | 
| `deploy-apply.ts` | `deploy`-komennon aputiedosto (käyttöönottovaihe) | 

Kaikki skriptit on siirretty TypeScriptiin ja `bash`-versiot on poistettu (`S12`-vaiheessa); `/usr/local/bin/<komento>`-linkit osoittavat `.ts`-tiedostoihin.

### Asetukset

| Polku | Mitä | 
| ----- | ----- | 
| `/etc/caddy/Caddyfile`, `public-root.caddy`, `ovh.env` | Caddy, julkisen sivun reitti, OVH API -avain (`root`, oikeudet `600`) | 
| `/etc/systemd/system/caddy.service.d/` | `domain.conf` (`DOMAIN`, `ROOT_DOMAIN` tiedostosta `/opt/nxd/dns/config.env`), `override.conf` (`ovh.env`), `admin.conf` (`admin`-soketti), `restart.conf` (uudelleenkäynnistys virheestä), `hardening.conf` (*sandboxing*) | 
| `/etc/dnsdist/dnsdist.conf`, `tls/` | `dnsdist`, DoH- ja DoT-varmenteen kopio | 
| `/etc/systemd/system/dnsdist.service.d/` | `override.conf` (käyttäjä `_dnsdist`), `hardening.conf` (*sandboxing*) | 
| `/etc/unbound/unbound.conf.d/` | `unbound`, `hardening.conf`, `resolver.conf`, `performance.conf`, `local-names.conf`; konekohtainen `host-threads.conf` (ei repossa) | 
| `/etc/ufw/before.rules`, `before6.rules` | yhteysrajat, `dnsdist`- ja Caddy-palvelimien lähtevän liikenteen rajoitus | 
| `/etc/wireguard/`, `/etc/pivpn/` | VPN; `/etc/wireguard/psk-backups/` pitää vanhat jaetut avaimet (`wg-psk`-käännön palautusta varten) ja `/etc/wireguard/psk-state/` käännöiden aikaleimat | 
| `/etc/ovh-dynhost.env` | DynHost-tunnukset (`dns.nxd.fi` ja `nxd.fi`; `root`, oikeudet `600`) | 
| `/etc/devin-api.env` | `DEVIN_API_KEY` ja `DEVIN_ORG_ID` yksityistä skanneria varten; valinnainen `DEVIN_MODE` hyväksyy arvot `fast`, `fast-ultra`, `fusion`, `lite`, `normal` tai `ultra` (oletusarvo `lite`). Valinnaiset numeeriset budjettiavaimet ovat `SCAN_MAX_SCANS_PER_DAY` (`4`), `SCAN_MAX_SCANS_PER_MONTH` (`120`), `SCAN_MAX_ACU_PER_MONTH` (`30`) ja `SCAN_MAX_DOMAIN_SCANS_PER_DAY` (`1`). Tiedosto on `root`-käyttäjän omistuksessa oikeuksilla `600`, ei repossa eikä varmuuskopiossa | 
| `/etc/ssh/sshd_config.d/00-hardening.conf`, `10-no-password.conf` | SSH vain avaimella, ei salasanalla, ei *root*-kirjautumista, ei tunneleita, `MaxAuthTries 3` | 
| `/etc/sudoers.d/10-timeout` | `sudo` muistaa salasanan `15 min` (muokkaus `visudo -f`) | 
| `/etc/sudoers.d/20-nxd-api` | `nxd-api` voi ajaa vain `api-ctl`-komennon ilman salasanaa (muokkaus `visudo -f`) | 
| `/etc/systemd/journald.conf.d/size.conf` | `journal` vain muistissa, enintään `1 vrk` | 
| `/etc/logrotate.d/admin-audit` | ylläpitolokien kierto | 
| `/etc/logrotate.d/nxd` | `cron`- ja `deploy`-lokien kierto | 
| `/etc/rsyslog.d/00-nxd.conf` | ylläpitoloki suoraan levylle (`auth`, `authpriv`) | 
| `/etc/tmpfiles.d/dnsdist-stats.conf` | luo `/run/dnsdist`, `/var/lib/nxd-stats`, `/var/lib/nxd-threats` ja `/run/nxd-debug` (`_dnsdist`, `0750`) | 
| `/etc/apt/` (`sources.list.d`, `preferences.d`, `keyrings`, `apt.conf.d`) | ulkoiset repot: `dnsdist` (PowerDNS) ja `nodejs` (NodeSource); lähteet, avaimet, pinnaus ja automaattiset päivitykset | 

### Muut

| Polku | Mitä | 
| ----- | ----- | 
| `/usr/local/bin` | komennot (linkit skripteihin) | 
| `/usr/local/sbin` | ei enää käytössä — `*.sh`-linkit poistettiin `S12`-vaiheessa; kansio voi säilyä vieraille linkeille | 
| `/srv/profile/<p-...>/` | ladattavat iOS-profiilit | 
| `/srv/public-built/`, `/srv/public-root/` | julkinen sivu: rakennettu ja julkaistu | 
| `/var/lib/caddy/` | varmenteet | 
| `/var/lib/admin-audit/` | `auth.log`, `files.log`, `data.log`, `backup.status`, `jobs/` | 
| `/var/log/caddy/`, `/var/log/ovh-dyn.log`, `/var/log/trim-stats.log` | Caddyn pääsyloki, DynHost-loki, `trim-stats`-ajon loki | 
| `/run/dnsdist/ratelimit.stats` | rajaylitysten laskurit | 
| `/run/dnsdist/doh` | DoH-määrät — `maintenance()`-funktion kirjoittama `key=value`-tilatiedosto (`last=` + minuuttikohtaiset DoH-määrät) | 
| `/run/dnsdist/upstream` | resolverien tilat — `maintenance()`-funktion kirjoittama tilatiedosto (`unbound=up\|down` ja `dns4eu=up\|down`); `check` lukee ne `Resolver`-riville | 
| `/var/lib/nxd-stats/*.stats` | kyselyjen päiväsummat (`dnsdist` kirjoittaa, `trim-stats` siivoaa) | 
| `/var/lib/nxd-threats/*.log` | uhkaluokan (`threat`) estot (`dnsdist` kirjoittaa, `trim-stats` siivoaa, `90 vrk`) | 
| `/var/lib/nxd-scan/` | yksityisen skannerin vain `root`-käyttäjän käytössä oleva SQLite-jono (`queue.sqlite`), jota `scan-queue` lukee, sekä todisteet (`<session-id>.json`) ja ehdotustiedostot (`<session-id>.review.txt`), joita `scan-reports` lukee; kansio on operatiivista näyttöä, ei osa tilitilaa; se ei kuulu varmuuskopiointiin tai palautukseen. Jonossa odottaneet rivit poistetaan `7 vrk` kuluttua, mutta skannaustuotoksilla ei ole automaattista siivousta tässä vaiheessa | 
| `/var/lib/nxd/data.sqlite` | DNS-datan SQLite-tietokanta (vain `root`, `600` — tilit, käyttäjät, profiilit, rajat, virheenkorjaustilojen päättymisajat, omat domainit, SafeSearch-osoitteet ja estolistojen kirjaus; ainoa auktoriteetti, josta `users.cdb` ja `config.cdb` rakennetaan jokaisella kirjoituksella) | 
| `/var/lib/nxd/lists/` | `lists-update`-komennon lataamat estolistat (`<URL-osoitteen tiiviste>.txt`; uudelleenladattavissa, ei varmuuskopiossa) | 
| `/var/lib/nxd/bundle/` | CDB-paketti: `v<n>/`-kansiot (`blocklist.cdb`, `users.cdb`, `MANIFEST`-tarkistussummat) + `current`-linkki; `3` uusinta versiota säilyy, ei varmuuskopiossa — `sudo bundle-build` tai seuraava tallennus rakentaa uudelleen | 
| `/opt/nxd/api/` | API-palvelun työtila (`deploy` kopioi reposta) | 
| `/run/nxd-public/stats.json` | julkisen sivun tilastot (`public-stats.ts` minuutin välein, muistissa) | 
| `/usr/local/src/pivpn` | PiVPN-skriptit (`Git`-klooni; `/opt/pivpn` ja `/usr/local/bin/pivpn` ovat linkkejä tänne) | 
| `/mnt/backup` | USB-levyn liitoskohta varmuuskopion ajaksi | 
| `/opt/nxd/core/`, `/opt/nxd/package.json` | TypeScript-ydin ja sen `package.json` (`deploy` kopioi reposta) | 
| `/opt/nxd/repo` | `Git`-repon klooni (vain luku), josta `deploy` kopioi tiedostot | 
| `/etc/cron.d/nxd` | omat ajastukset (repossa `server/cron/nxd`) | 
| `/var/lib/nxd-deploy/`, `/var/log/nxd-deploy.log` | `deploy`-komennon tila (viimeisin *commit*, edelliset tiedostot, kesken jääneet jälkitoimet `pending`) ja loki | 
| `/root/.ssh/nxd-deploy, /root/.ssh/config` | GitHubin *deploy*-avain (vain luku) ja sen käyttö | 