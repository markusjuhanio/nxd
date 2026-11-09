# nxd.fi DNS – dokumentaatio

nxd.fi DNS on salattu DNS-palvelu (DoH ja DoT), joka suodattaa mainoksia, seurantaa ja haitallisia sivustoja profiilikohtaisesti. Se pyörii yhdellä Debian-koneella (`mini`) kotiverkossa osoitteessa `dns.nxd.fi`. Tämä dokumentti kuvaa, mistä osista palvelu koostuu, miten ne toimivat yhdessä ja mihin tekniikoihin ne perustuvat. Lopussa on komentoviite ja tiedostoluettelo.

Dokumentissa ei ole salaisia arvoja (DoH-polkuja, DoT-nimiä, latauslinkkejä, avaimia). Esimerkkiarvot kuten `a3f9c1_liisa` ovat keksittyjä.

## Arkkitehtuuri

Palvelu on ketju, jossa jokaisella osalla on yksi tehtävä: Caddy ottaa yhteydet vastaan, dnsdist tunnistaa kysyjän, Pi-hole suodattaa ja unbound hakee vastauksen internetistä. Vain Caddy ja WireGuard näkyvät internetiin.

```
laite ─DoH/DoT─> Caddy ─> dnsdist ─> Pi-hole ─> unbound ─> juuripalvelimet
```

DNS-kyselyn ketju · 6 kerrosta, 2 hylkäyskohtaa

| Osa | Rooli |
|---|---|
| Caddy | TLS ja varmenteet, päästää läpi vain oikeanmuotoiset DoH-polut, DoT-nimet ja latauslinkit, katkaisee muun, välittää asiakkaan IP:n (PROXY v2) |
| dnsdist | tunnistaa profiilin DoH-polusta tai DoT-nimestä, nopeusrajat, liittää profiilin ECS-osoitteen, SafeSearch kids-profiilille, tuntematon → REFUSED |
| Pi-hole (FTL) | valitsee estolistat ECS-osoitteen ryhmän mukaan, estää (0.0.0.0), ei tallenna kyselyjä; myös kotiverkon DNS ja DHCP |
| unbound | hakee vastaukset itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset |
| WireGuard (PiVPN) | VPN ylläpitoon (SSH ja Pi-holen hallinta vain sen tai kotiverkon kautta) |
| ufw | palomuuri: sallitut portit, yhteysrajat per IP, dnsdistin lähtevän liikenteen esto |
| OVH | domain nxd.fi, DNS-vyöhyke ja DynHost (kodin vaihtuva IP) |

**Portit internetiin:** TCP 80 (Caddy ohjaa HTTPS:ään), TCP 443 (DoH, profiilien lataus, julkinen sivu), UDP 443 (samat HTTP/3:lla), TCP 853 (DoT) ja UDP 51820 (WireGuard). Reititin ohjaa nämä miniin; muut portit päättyvät reitittimeen. Palomuuri (ufw) päästää kotiverkosta (192.168.0.0/24) ja VPN-liitännästä (wg0) kaikki portit, joten SSH (22) ja Pi-holen hallinta toimivat vain niistä eivätkä näy internetiin. Lisäksi auki ovat UDP 67 ja 68 DHCP:lle kotiverkon liitännässä sekä portti 53 VPN-liitännässä (DNS VPN-laitteille).

**Sisäiset portit** (vain 127.0.0.1): dnsdist 8053 (DoH) ja 8853 (DoT), Pi-hole 53, unbound 5335 sekä dnsdistin tyhjä kuuntelija 5399, joka estää dnsdistiä varaamasta Pi-holen porttia 53.

**Laitteisto:** Samsung NF210 -kannettava, Debian 13 amd64 (BIOS legacy), Transcend SSD220S 120 GB, noin 2 GB muistia, kotiverkon osoite 192.168.0.99 (NetworkManager-profiili `wired`, staattinen IP, DNS 127.0.0.1). Pi-hole on kotiverkon DHCP-palvelin; reitittimen DHCP on pois. Jos DNS kaatuu kokonaan, reitittimen DHCP:n voi kytkeä takaisin ja Pi-holen pois. Lokit pidetään muistissa (log2ram 256 MB), jotta SSD kuluu vähemmän, ja tlp hoitaa virranhallinnan.

## Kyselyn kulku

Kysely hylätään mahdollisimman aikaisin: Caddy katkaisee kaiken, mikä ei ole palvelun liikennettä, ja dnsdist hylkää tuntemattomat profiilit ja rajojen ylitykset ennen kuin Pi-hole tai unbound tekee mitään.

1. **Laite** kysyy salatusti: DoH (HTTPS, portti 443) tai DoT (TLS, portti 853). Osoitteessa on profiilin salainen osa: DoH:ssa polku `/dns-<hex>`, DoT:ssa palvelimen nimi `<hex>.dns.nxd.fi`.

1. **DNS ja reititin.** `dns.nxd.fi` osoittaa kodin julkiseen IP:hen (OVH DynHost). Reititin ohjaa portit miniin, ja ufw rajoittaa yhteyksien määrää per IP.

1. **Caddy.** DoH: Caddy purkaa TLS:n, tarkistaa polun muodon ja välittää pyynnön dnsdistille niin, että alkuperäinen polku kulkee otsakkeessa `X-Orig-Path`. DoT: Caddy ei pura salausta, vaan katsoo kättelyn SNI-nimen ja välittää yhteyden salattuna dnsdistille, jos nimi on muotoa `*.dns.nxd.fi`. Molemmissa yhteyden alkuun lisätään asiakkaan oikea IP (PROXY v2). Muu liikenne katkaistaan vastaamatta.

1. **dnsdist** (DoT:ssa purkaa ensin TLS:n) käy säännöt läpi järjestyksessä: IP-raja → profiilin tunnistus polusta tai SNI:stä → käyttäjä- ja account-raja → ECS-osoitteen liittäminen → kids-profiilille SafeSearch. Tuntematon profiili ja rajan ylitys saavat vastauksen REFUSED.

1. **Pi-hole** lukee ECS-osoitteen ja käsittelee sitä asiakkaana. Asiakkaan ryhmä määrää listat. Estetty nimi saa vastauksen 0.0.0.0, muut menevät unboundille (tai vastataan välimuistista).

1. **unbound** hakee vastauksen juuresta alaspäin, tarkistaa DNSSEC-allekirjoitukset ja tallentaa vastauksen välimuistiin TTL:n ajaksi.

Vastaus kulkee samaa reittiä takaisin. Esimerkki: `a3f9c1_liisa`n default-profiili kysyy `ads.example.net`. dnsdist tunnistaa polusta profiilin, liittää sen ECS-osoitteen 10.200.7.1, Pi-hole näkee asiakkaan kuuluvan ryhmään Default, löytää nimen Hagezi PRO -listalta ja vastaa 0.0.0.0. unboundia ei kysytä lainkaan.

### Muut reitit

- **Kotiverkon laitteet** kysyvät Pi-holelta suoraan portista 53 (Pi-hole jakaa DHCP:llä itsensä DNS:ksi). Caddy ja dnsdist eivät ole mukana, ja suodatus tapahtuu Default-ryhmän listoilla.

  Jos kotiverkon laite tarvitsee omia sääntöjä (esimerkiksi TV-boksi, jolle sallitaan yksi nimi), sille tehdään oma käyttäjä (`add-user`) ja säännöt komennoilla `allow-domain` ja `deny-domain`. Sen jälkeen laite lisätään Pi-holen hallinnassa asiakkaaksi MAC-osoitteella (Clients → Add a new client) ryhmiin Default ja `p_<user>_default`. MAC-tunnistus toimii, koska laite on samassa verkossa Pi-holen kanssa. Asiakkaaksi lisätään se laite, joka itse tekee DNS-kyselyt (esimerkiksi TV:hen kytketty boksi, ei TV). Profiilia ei saa poistaa, koska `del-profile` poistaa myös ryhmän. Kyselyt eivät kulje dnsdistin kautta, joten `usage` ja `debug-user` eivät näytä niitä. `sync-pihole-clients` käsittelee vain profiilien ECS-osoitteita eikä koske MAC-asiakkaaseen.

- **Profiilin asennus:** iOS-profiili ladataan Caddyn kautta salaisesta polusta `/p-<hex>/nxd_doh.mobileconfig` (tiedostot kansiossa `/srv/profile`). Profiili toimii iOS:llä, iPadOS:llä ja macOS:llä. Profiilissa on PayloadScope = System, koska macOS 26 ja uudemmat hylkäävät DNS-profiilin muuten virheellä "VPN Service payload could not be installed" (-319); iOS ohittaa avaimen. Caddy lähettää latauksille otsikon Cache-Control: no-store, ettei selain tarjoa vanhaa profiilia välimuistista (profiilin päivityksen jälkeen lataa uusi ja tarkista, että tiedostossa on PayloadScope). Kun DoH-profiili on käytössä, paikallinen nimi mini ei selviä kotiverkon osoitteeksi (Pi-hole vastaa 127.0.0.1), joten Macin SSH-asetuksessa mini-isännän HostName on IP-osoite.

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

dnsdist on DNS-kuormantasaaja ja -suodatin (PowerDNS). Versio 2.1 asennetaan PowerDNS:n omasta reposta (`trixie-dnsdist-21`; lähde ja pinnaus repossa `dns/apt/`, avain `/etc/apt/keyrings/dnsdist-21-pub.asc`), koska Debianin 1.9 on PowerDNS:n tuessa EOL 21.7.2026 alkaen. Asetukset ovat edelleen Luaa, ei YAMLia: logiikka (käyttäjät, rajat, tilastot, debug, SafeSearch) on Lua-funktioita. 2.1 etsii ensin `dnsdist.yml`:ää ja käyttää `dnsdist.conf`:ia, kun sitä ei ole; paketin mallitiedostot `*-dist` jäävät käyttämättä. Tietoturvapäivitykset tulevat unattended-upgradesilla (`/etc/apt/apt.conf.d/52unattended-dnsdist`, origin `PowerDNS`, codename `trixie-dnsdist-21`). Sen asetukset (`/etc/dnsdist/dnsdist.conf`) ovat Lua-ohjelmaa, joten profiilin tunnistus ja rajat ovat tavallista koodia. Se ajetaan käyttäjänä `_dnsdist` (systemd `override.conf`), ja palomuuri estää sitä ottamasta yhteyttä koneen ulkopuolelle.

```
newServer({address="127.0.0.1:53"})            -- Pi-hole
addAction(ipcap, ... Refused)                   -- IP-raja (_ip)

addAction(AllRule(), LuaAction(function(dq)
  local u = byPath[h["x-orig-path"]]            -- DoH: profiili polusta
         or bySni[dq:getServerNameIndication()] -- DoT: profiili SNI:stä
  if not u then return DNSAction.Refused end
  if not allow(u.key, qps) then                  -- token bucket
    return DNSAction.Refused end
  dq:setEDNSOption(8, u.ecsopt)                  -- ECS = EDNS-optio 8
  if u.profile == "kids" then
    local ips = safe[safesearch(dq.qname)]
    if ips then return DNSAction.Spoof, ips end  -- SafeSearch-IP:t suoraan
  end
  return DNSAction.Allow                         -- eteenpäin Pi-holelle
end))

addDOHLocal("127.0.0.1:8053", ...)              -- DoH Caddylta (h2c)
addTLSLocal("127.0.0.1:8853", crt, key, ...)    -- DoT, dnsdist purkaa TLS:n
addAction(AllRule(), RCodeAction(REFUSED))
```

Säännöt käydään ylhäältä alas, ja ensimmäinen päättävä toiminto (Refused, Spoof, Allow) lopettaa käsittelyn.

- **Tiedostot ajon aikana:** `users.lua` (profiilit), `limits.lua` (rajat) ja `safesearch.lua` (SafeSearch-IP:t) luetaan uudelleen noin 3 sekunnin välein, jos ne ovat muuttuneet. Profiilien ja käyttäjä- tai account-rajojen muutokset toimivat siis ilman uudelleenkäynnistystä. IP-rajan muutos ja varmenteen vaihto käynnistävät dnsdistin uudelleen.

- **DoT-varmenne:** dnsdist lukee kopion (`/etc/dnsdist/tls/`) vain käynnistyessä. `sync-dnsdist-cert` kopioi Caddyn uusimman varmenteen ja käynnistää dnsdistin uudelleen (cron sunnuntaisin).

- **Laskurit:** rajaylitykset kirjoitetaan noin 10 s välein tiedostoon `/run/dnsdist/ratelimit.stats` (ei kyselyjen sisältöä); ne nollautuvat uudelleenkäynnistyksessä.

- **Päiväsummat:** dnsdist laskee jokaisesta Pi-holen vastauksesta profiilin kyselyt ja estot. Estetty on A-vastaus `0.0.0.0` tai AAAA-vastaus `::` (Pi-holen `NULL`-estotapa); dnsdist 1.9 lukee vastauksen tavut jäsentimellä (`getContent`, `newDNSPacketOverlay`). Luvut pidetään muistissa ja kirjoitetaan minuutin välein ja keskiyöllä tiedostoon `/var/lib/nxd-stats/VVVV-KK-PP.stats`, rivit muotoa `käyttäjä/profiili kyselyt estetyt`, sekä koko palvelun summa `_all`. Uudelleenkäynnistyksessä päivän luvut luetaan tiedostosta. SafeSearch-vastaukset ja rajan takia hylätyt kyselyt eivät ole mukana. Käyttäjä, jolla on `users.lua`:ssa `stats=false` (`set-stats <user> off`), lasketaan vain summaan `_all`. Tiedostoissa ei ole domaineja, kellonaikoja eikä IP-osoitteita.

  Esimerkki tiedostosta `2026-11-05.stats`:

  ```
  nxd_markus/default 4210 512
  nxd_public/ads 380 41
  _all 4590 553
  ```

### Pi-hole

Pi-holen ydin on **pihole-FTL**: DNS-palvelin (dnsmasqin pohjalta), joka tarkistaa nimet listoja vasten ja pitää välimuistia. Kyselyjä se ei tallenna (anonyymi tila, ks. Asetukset). Web-käyttöliittymä ja API ovat hallintaa varten, ja niihin pääsee vain kotiverkosta tai VPN:stä.

- **Gravity** lataa estolistat ja kokoaa ne tietokantaan `/etc/pihole/gravity.db` (neljästi päivässä klo 05:40, 11:40, 17:40 ja 23:40 tai `sudo pihole -g`).

- **Ryhmät** määräävät, mitkä listat ja omat säännöt ovat käytössä. **Asiakkaat** (clients) ovat IP-osoitteita, tässä profiilien ECS-osoitteita, ja jokainen kuuluu ryhmään. Skriptit luovat asiakasrivin jokaiselle profiilille (kommenttina käyttäjä/profiili); `sync-pihole-clients` korjaa rivit.

- **API:** skriptit käyttävät Pi-holen API:a sovellussalasanalla (`data/pihole-api.pass`, root 600; apuskripti `lib/pihole-client.sh`). Sovellussalasana ohittaa 2FA:n tarkoituksella. Ryhmien ja listojen massamuutokset tehdään suoraan SQL:llä: `sudo pihole-FTL sqlite3 /etc/pihole/gravity.db "..."`.

- **Asetukset:** anonyymi tila (`misc.privacylevel 3`): kyselyjä ei tallenneta tietokantaan eikä näytetä kyselylokissa, vain nimettömät kokonaislaskurit pidetään muistissa. Tekstiloki pois (`dns.queryLogging false`). Välimuisti 65 536 nimeä (`dns.cache.size`, oletus 10 000). Pi-hole v6 lukee asetukset vain tiedostosta `pihole.toml`; vanhaa `pihole-FTL.conf`-tiedostoa ei lueta, joten asetukset ovat repossa tiedostossa `dns/pihole/settings` (avain ja arvo riveittäin), ja deploy asettaa ne komennolla `pihole-FTL --config`. `pihole.toml` ei ole repossa, koska siinä on salasanatiivisteet ja Pi-hole kirjoittaa siihen itse. Kyselytietokanta on kokonaan pois käytöstä (`database.maxDBdays 0`). Varmuuden vuoksi myös tekstilokin tyhjennys keskiyöllä (`/etc/logrotate.d/pihole`: daily, rotate 0; tarkista Pi-holen päivityksen jälkeen). Pi-holen oma DNSSEC pois (unbound validoi). Asetukset ovat pihole.tomlissa eivätkä gitissä. Koska historiaa ei ole, kyselyjen määrät lasketaan dnsdistissä (ks. dnsdist → Päiväsummat).

### unbound

unbound on rekursiivinen resolveri, joka kuuntelee vain osoitetta 127.0.0.1:5335 ja jota käyttää vain Pi-hole. Se validoi DNSSECin. Välimuisti ja suorituskyky (`/etc/unbound/unbound.conf.d/performance.conf`): välimuistit 100 Mt (viestit) ja 200 Mt (tietueet), vanhentuneen vastauksen tarjoaminen enintään vuorokauden (`serve-expired`), TTL vähintään 5 min, DNSSEC-avainten ennakkohaku (`prefetch-key`). Mitattu 9.11.2026: välimuistista noin 3 ms, täysi rekursio noin 100 ms. Kovennukset (`/etc/unbound/unbound.conf.d/hardening.conf`): `hide-identity` ja `hide-version` (ei paljasta itseään), `qname-minimisation` (kertoo kullekin nimipalvelimelle vain sen osan nimestä, jonka se tarvitsee) ja `harden-below-nxdomain` (olemattoman nimen alinimetäkin pidetään olemattomina). Pi-hole ei välitä ECS-kenttää unboundille, joten profiilien osoitteet eivät päädy internetiin.

## Tietomalli

Malli on kolmitasoinen: **account → käyttäjä → profiili**. Suodatus ja tunnistus tapahtuvat profiilin tasolla; käyttäjä ja account kokoavat profiileja rajoja ja hallintaa varten.

| Taso | Mikä | Tunniste | Tiedosto |
|---|---|---|---|
| Account | asiakas, esim. perhe; yhteyssähköposti, enimmäismäärät (oletus 5 käyttäjää, 20 profiilia), yhteinen nopeusraja (oletus 150 qps) | lyhyt id, esim. `a3f9c1` | `data/accounts.lua` (vain skriptit) |
| Käyttäjä | henkilö accountin alla; nopeusraja per profiili (oletus 50 qps) | `<account>_<nimi>`, esim. `a3f9c1_liisa` | `data/users.lua`, `data/limits.lua` |
| Profiili | yksi suodatusasetus: `default`, `ads`, `security`, `kids` tai `none` (vain erikseen) | käyttäjä + profiilin nimi | `data/users.lua` |

- Alaviiva on varattu erottimeksi, joten se ei ole sallittu account- eikä käyttäjänimissä. Komennot hyväksyvät pelkän nimen (`liisa`), jos se on yksikäsitteinen; `del-user` vaatii aina koko tunnuksen.

- `add-user` luo automaattisesti profiilin `default`. Muut lisätään komennolla `add-profile`. Määrärajan täytyttyä luonti kieltäytyy. Viimeistä profiilia ei voi poistaa, eikä accountia ennen sen käyttäjiä.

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

`users.lua`:n rivillä on account, käyttäjä, profiili, DoH-polku, DoT-nimi ja ECS-osoite. dnsdist rakentaa siitä kaksi hakutaulua: polku → profiili ja nimi → profiili.

### Salaiset tunnisteet

DoH-polku, DoT-nimi ja latauspolku ovat profiilin ainoa "salasana": kuka tahansa, jolla on arvo, voi käyttää profiilia. Ne luodaan komennolla `openssl rand -hex 8` (8 satunnaista tavua = 16 heksamerkkiä = 2^64 vaihtoehtoa). Arvaaminen ei ole realistista, koska IP-raja päästää läpi vain 100 yritystä sekunnissa. Todellinen riski on vuoto (kuvakaappaus, jaettu linkki, lokit), joten vuotanut arvo vaihdetaan `rotate-*`-komennolla ja profiili asennetaan uudelleen.

DoT-nimi on heikompi salaisuus kuin DoH-polku: se kulkee TLS-kättelyssä salaamattomana (SNI), joten esimerkiksi vieraan wifin ylläpitäjä voi nähdä sen. DoH-polku kulkee salatun yhteyden sisällä. Caddyn pääsyloki sisältää polut (enintään 24 h, vain root).

### ECS-osoitteet

Muoto on `10.X.Y.Z`: X (200–232) ja Y (1–254) yksilöivät käyttäjän, Z (1–254) profiilin. Esimerkiksi `10.200.3.2` on kolmannen käyttäjän toinen profiili. Alue riittää noin 8 000 käyttäjälle (33 × 254), joilla kullakin enintään 254 profiilia. VPN käyttää aluetta 10.233.34.x, joten se ei törmää.

Osoite on pelkkä sisäinen tunniste, jota ei reititetä minnekään. Raja on vain siinä, miten `add-user` ja `add-profile` valitsevat seuraavan vapaan osoitteen, joten aluetta voi laajentaa myöhemmin (esim. koko 10.0.0.0/8 pois lukien käytössä olevat alueet) siirtämättä vanhoja osoitteita.

### Profiilin jakelu laitteille

`show-profile <käyttäjä> <profiili>` tulostaa kolme asennustapaa: iPhonen latauslinkin, Androidin DoT-nimen ja selaimen DoH-osoitteen. iOS-profiili (`nxd_doh.mobileconfig`) sisältää DoH-osoitteen valmiina. Sen nimi iPhonessa on `nxd.fi – <Nimi> (<Profiili>)` (esimerkiksi nxd.fi – Liisa (Kids); nimet isolla alkukirjaimella, default näkyy nimellä Recommended, account-tunnus ei näy; muodostetaan update-profile.sh:ssa), ja tunniste `fi.nxd.dns.<account>.<käyttäjä>.<profiili>` pysyy samana, joten uuden version asennus päivittää vanhan eikä tee kaksoiskappaletta. `update-all-profiles` rakentaa kaikki profiilit uudelleen sunnuntaisin.

## Suodatus

Profiili määrää Pi-hole-ryhmän, ja ryhmä määrää käytössä olevat listat. Profiilin vaihto on siis pelkkä ryhmän vaihto; palvelimiin ei tarvitse koskea.

| Profiili | Pi-hole-ryhmä | Estää |
|---|---|---|
| default | Default | mainokset, seuranta, ponnahdusmainokset, haittaohjelmat, kalastelu, huijaukset |
| ads | ads | mainokset ja seuranta |
| security | security | haittaohjelmat, kalastelu, huijaukset |
| kids | kids | kuten default + aikuissisältö, uhkapelit, piraattisivut, DNS/VPN-ohitukset; lisäksi SafeSearch |
| none (ja tuntematon) | none | ei mitään |

Pi-holen sisäänrakennettu ryhmä `Default` (id 0) vastaa profiilia `default`. Kotiverkon laitteet kuuluvat myös siihen.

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

Gravity päivittää listat neljästi päivässä. Yhteensä noin 2,8 miljoonaa riviä (noin 2,5 miljoonaa eri nimeä, 7.11.2026). Lisenssit (tarkistettu 7.11.2026): Hagezi ja OISD GPL-3.0; molemmat sallivat kaupallisen käytön (GPL:n ehdot koskevat vain listan jakamista eteenpäin). URLhaus poistettiin 7.11.2026, koska abuse.ch:n ehdot (2025) rajoittavat kaupallista käyttöä; siinä oli noin 1 900 nimeä (57 % jo Hagezin TIF- tai Fake-listalla) ja 16 000 IP-osoitetta, joihin DNS-esto ei vaikuta. Uutta listaa lisättäessä tarkistetaan ensin, että sen lisenssi sallii maksullisen käytön.

Uusi lista liitetään Pi-holessa oletuksena ryhmään Default, joten pelkän kids-listan kohdalla Default poistetaan ja oikea ryhmä lisätään. Lopuksi `sudo pihole -g`.

**Omat listat.** `fi-scam` sisältää suomalaisiin kohdistuvia huijaus- ja kalastelusivuja (pankit, Posti, Kela, Traficom; ryhmät Default, ads, security ja kids). `fi-ads` sisältää suomalaisten sivujen mainos- ja seurantapalvelimia, joita muut listat eivät kata (ryhmät Default, ads ja kids); siihen lisätään vain mainos- ja seurantanimiä, ei koskaan sivuston päädomainia. `fi-kids` sisältää suomalaisia aikuis-, treffi- ja seuralaissivuja, joita muut listat eivät kata (vain ryhmä kids). Listat ovat repossa kansiossa `dns/lists/` adblock-muodossa: `||nimi.fi^` estää nimen ja sen alidomainit (|| = alidomainit mukaan, ^ = nimen loppu), pelkkä nimi ilman merkkejä estää vain täsmälleen sen nimen, ja `!` aloittaa kommentin. Jokaisen merkinnän yläpuolelle kirjataan päivämäärä ja lähde. `deploy` tarkistaa, että jokainen rivi on kommentti, tyhjä, pelkkä nimi tai muotoa `||nimi.tld^` pienillä kirjaimilla (kirjoitusvirhe `||fi^` estäisi koko .fi:n), kopioi listat polkuun `/opt/nxd/dns/lists/` ja ajaa gravityn. Pi-hole lukee ne osoitteista `file:///opt/nxd/dns/lists/fi-scam.txt`, `file:///opt/nxd/dns/lists/fi-ads.txt` ja `file:///opt/nxd/dns/lists/fi-kids.txt`.

**Yksittäiset estot** (Pi-holen domain-lista) ovat vain nimiä, jotka eivät sovi omille listoille: kansainväliset mainosverkot, joita muut listat eivät kata, Twitch-estot ja henkilökohtaiset estot. Ne ovat ryhmissä Default, ads ja kids. Uusi suomalainen mainos- tai huijausnimi lisätään listalle, ei yksittäiseksi estoksi. Poikkeus: `mask.icloud.com` ja `mask-h2.icloud.com` on estetty vain kids-ryhmässä, jottei lapsi voi ohittaa suodatusta iCloud Private Relaylla (Private Relay kierrättää Safarin DNS-kyselyt Applen kautta). Pi-holen oma Private Relay -esto koskisi kaikkia, joten se on pois päältä (`sudo pihole-FTL --config dns.specialDomains.iCloudPrivateRelay false`); muuten iPhonen Mail valittaa, että verkkoasetukset estävät sisällön lataamisen suojatusti. Asetus on pihole.tomlissa eikä gitissä, joten se tehdään uudella koneella käsin.

### Miten Pi-hole päättää

Mukana ovat vain asiakkaan ryhmään liitetyt säännöt ja listat. Ensimmäinen osuma ratkaisee:

1. Oma sallittu nimi (tarkka tai regex) → läpi.

1. Oma estetty nimi (tarkka tai regex) → estetään.

1. Nimi gravityssä → estetään.

1. Muuten kysytään unboundilta.

- **Alinimet** riippuvat listan muodosta: adblock-muoto (`||example.com^`, Hagezi, OISD ja CTI) estää myös kaikki alinimet, hosts-muoto (`0.0.0.0 example.com`) vain tarkan nimen.

- **CNAME-tarkistus:** jos sallittu nimi osoittaa CNAME:lla estettyyn nimeen, koko vastaus estetään. Näin mainosverkko ei pääse läpi naamioitumalla sivuston alinimeksi.

- **Ylläpitäjän omat sallinnat ja estot** tehdään Pi-holen hallinnassa (Domains), ja jokaiselle kirjoitetaan kommentiksi syy (esimerkiksi `twitch ads`, `consent popup`). Ne kulkevat varmuuskopiossa Teleporter-viennin mukana. Ne ovat ryhmissä Default ja ads. Sallintaa ei liitetä ryhmiin security ja kids, koska se ohittaisi suojan. Yksittäisen kids- tai security-profiilin väärän eston voi korjata profiilikohtaisella `allow-domain`-sallinnalla (kysyy vahvistuksen).

- **Omat domainit.** Nimiä voi sallia tai estää kolmella tasolla komennoilla `allow-domain`, `deny-domain`, `del-domain` ja `show-domains`:

  | Kohde | Taso | Pi-hole-ryhmät |
  |---|---|---|
  | `<user> <profile>` | yksi profiili | `p_<user>_<profile>` |
  | `<user> all` | käyttäjän kaikki profiilit | `ud_<user>` (estot), `ua_<user>` (sallinnat) |
  | `@<account>` | accountin kaikki käyttäjät | `ad_<account>`, `aa_<account>` |

  `example.com` tarkoittaa tarkkaa nimeä ja `*.example.com` nimeä ja kaikkia alinimiä (regex `(\.|^)example\.com$`). Kids- ja security-profiilissa sallinta ohittaa suojan, joten käyttäjä- ja account-tasolla sallintaryhmään (`ua_`, `aa_`) liitetään vain default- ja ads-profiilit; laaja sallinta ei siis avaa nimeä vahingossa kaikille lapsille. Profiilitasolla kids- ja security-profiilin sallinta onnistuu vahvistuksen jälkeen (`(y/n)`); se on tarkoitettu väärien estojen korjaamiseen. Komentoja ajaa vain ylläpitäjä; tulevassa paneelissa sallinnan saa tehdä accountin omistaja, ei lapsi. SafeSearchia (kids) sallinta ei ohita, koska dnsdist vastaa hakukoneiden nimiin ennen Pi-holea. Esto koskee kaikkia profiileja. Enintään 200 sääntöä ryhmää kohden. Profiilin nimi `all` on varattu.

  Toteutus: ensimmäinen sääntö luo ryhmän ja liittää tason profiilien asiakkaat (ECS-osoitteet) siihen suodatusryhmän lisäksi. `add-profile` ja `sync-pihole-clients` liittävät profiilin käyttäjänsä ja accountinsa olemassa oleviin ryhmiin, koska Pi-holen asiakas luodaan niissä uudelleen pelkällä suodatusryhmällä. Pi-holessa sama nimi ja tyyppi on vain yhdellä rivillä, joten tasot ja profiilit jakavat rivin ja eroavat ryhmiltään. Skriptien luomilla riveillä on kommentti `own`; rivi poistetaan vasta, kun mikään ryhmä ei käytä sitä. Käsin tehtyihin riveihin (ylläpitäjän säännöt) skriptit lisäävät tai poistavat vain ryhmän. Muutokset tehdään suoraan `gravity.db`:hen yhdessä transaktiossa, ja `pihole reloadlists` ottaa ne käyttöön. `del-profile`, `del-user` ja `del-account` poistavat tasonsa ryhmät ja käyttämättömät rivit.

  Huomio: Pi-holessa sallinta voittaa aina eston riippumatta ryhmästä ja tasosta. Oma sallinta ohittaa siis estolistat, ja accountin esto ei estä nimeä, jonka käyttäjä tai profiili on sallinut.

  Esimerkki: TV-boksin profiili on default, mutta yksi suoratoistopalvelun nimi on estolistalla.

  ```
  allow-domain nxd_tv default '*.esimerkki-tv.fi'
  why nxd_tv default api.esimerkki-tv.fi     → own allow · regex (\.|^)esimerkki-tv\.fi$
  show-domains nxd_tv default
  show-domains nxd_tv                       → käyttäjä-, profiili- ja account-tason säännöt kerralla
  deny-domain nxd_markus all uhkapeli.fi    → estetty kaikissa profiileissa
  deny-domain @nxd '*.huijaus.fi'           → estetty accountin kaikilla käyttäjillä
  ```

- **Mistä esto tulee:** `pihole -q <nimi>` kertoo, millä listalla nimi on.

### SafeSearch (kids)

Kids-profiilissa dnsdist vastaa hakukoneiden nimiin suoraan niiden SafeSearch-palvelimien IP-osoitteilla (`DNSAction.Spoof`), eikä kysely mene Pi-holelle. Muihin profiileihin tämä ei vaikuta.

| Kysytty nimi | Vastataan osoitteilla |
|---|---|
| Google (www.google.* ja google.*, kaikki maat) | forcesafesearch.google.com |
| www.bing.com | strict.bing.com |
| duckduckgo.com | safe.duckduckgo.com |
| YouTube (www, m, youtubei-API, nocookie) | restrict.youtube.com |

`safesearch-update.sh` hakee osoitteet (A ja AAAA) unboundilta tunnin välein tiedostoon `data/safesearch.lua`. Jos jokin haku epäonnistuu, vanha tiedosto jää voimaan. Osoitteet järjestetään, ja tiedosto vaihdetaan vain, kun ne muuttuvat, joten tiedostovalvonta (`file-check`) ei hälytä joka tunti pelkästä järjestyksen vaihtumisesta. IP-vastaus valittiin CNAME-vastauksen sijaan, koska osa asiakkaista ei seuraa pelkkää CNAME:a. HTTPS-tietueet (tyyppi 65) menevät läpi muuttamattomina, mutta niissä ei ole IP-vihjeitä, joten ne eivät ohita SafeSearchia.

**DNS-suodatuksen rajat:** DNS ei pysäytä sovellusta, joka käyttää kiinteitä IP-osoitteita, omaa salattua DNS:ää tai tuntematonta VPN:ää, eikä se suodata sisältöä sovelluksen sisällä. Lapsilla tarvitaan lisäksi laitteen oma lapsilukko (iOS Screen Time, Android Family Link).

## Rajat

Kuormaa rajoitetaan kolmessa kerroksessa: palomuuri rajoittaa yhteyksiä, Caddy katkaisee hitaat yhteydet ja dnsdist rajoittaa kyselyjä. Kyselyn pitää mahtua kaikkiin voimassa oleviin rajoihin, muuten dnsdist vastaa REFUSED.

### Kyselyrajat (dnsdist)

| Taso | Mitä rajoittaa | Oletus | Asetus |
|---|---|---|---|
| IP | yhden IP-osoitteen kyselyt sekunnissa, DoH ja DoT yhteensä, kaikki profiilit | 50 qps, jos ei asetettu (nykyinen arvo: `rate-limit`) | `rate-limit ip <qps>` (käynnistää dnsdistin uudelleen) |
| Käyttäjä | jokainen käyttäjän profiili erikseen; julkisilla profiileilla (`nxd_public`, kaikki käyttäjät yhdessä) korkeampi raja, joka erottaa julkisen kuorman omista profiileista | 50 qps (add-user) | `rate-limit <user> <qps>` |
| Account | accountin kaikki profiilit yhteensä | 150 qps (add-account) | `rate-limit @<account> <qps>` |

Rajat ovat *token bucket* -rajoja: kiintiö täyttyy qps-määrällä sekunnissa ja siihen mahtuu kaksinkertainen määrä, joten lyhyt ryöppä (2 × qps) pääsee läpi mutta jatkuva ylitys ei. Arvo `0` poistaa rajan. Rajat ovat tiedostossa `data/limits.lua` (avaimet `_ip`, käyttäjän tunnus tai `["@account"]`).

Esimerkki: käyttäjän raja on 40 ja accountin 60. Kumpikin käyttäjän kahdesta profiilista saa 40 qps, mutta yhteensä enintään 60. Sivun latautuessa puhelin voi lähettää 120 kyselyä sekunnissa: 80 ensimmäistä menee kiintiöstä läpi ja loput saavat REFUSED.

- DoH ja DoT jakavat profiilin kiintiön. Saman IP:n takana olevat laitteet (esim. kotiverkko) jakavat IP-rajan. IP on asiakkaan oikea osoite, koska Caddy välittää sen PROXY v2:lla.

- Liian pieni account-raja koskee kaikkia accountin laitteita: testissä 2 qps hylkäsi kymmeniä kotiverkon kyselyjä muutamassa sekunnissa.

- Ylitykset näkyvät `check`-, `details`- ja `usage`-näkymissä rivillä `Limits` (esim. `ip 0 · users 58`) ja `live`-näkymässä riveinä `LIMIT`. Laskurit kerääntyvät dnsdistin käynnistyksestä.

- **Pi-holen oma raja** (`dns.rateLimit`, 3000 kyselyä / 60 s eli 50 qps per asiakas) on varmistus kotiverkon ja VPN:n laitteille, jotka kysyvät Pi-holelta suoraan dnsdistin ohi (esim. jumittunut älylaite). DoH- ja DoT-käyttäjillä asiakas on profiilin ECS-osoite, joten raja koskee yhtä profiilia. Se pidetään aina dnsdistin käyttäjärajaa suurempana, jotta varsinainen raja on aina dnsdistissä ja näkyy rivillä `Limits`. Asetus on pihole.tomlissa (`sudo pihole-FTL --config dns.rateLimit.count 3000`).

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

Palvelun osoite on asetettu yhteen paikkaan, `/opt/nxd/dns/config.env` (`DOMAIN=dns.nxd.fi`), josta skriptit ja Caddy lukevat sen. Domainin vaihto koskee lisäksi DNS-tietueita, `users.lua`:n DoT-nimiä, WireGuardin Endpointia (`/etc/pivpn/wireguard/setupVars.conf` ja asiakkaat) ja `ovh-dyn.sh`:n nimeä; sen jälkeen Caddy käynnistetään uudelleen, ajetaan `sync-dnsdist-cert` ja `update-all-profiles` ja profiilit asennetaan laitteille.

### DynHost

Kodin julkinen IP voi vaihtua ilman ilmoitusta. `ovh-dyn.sh` tarkistaa sen 5 minuutin välein ja päivittää OVH:n DynHost-tietueen `dns`, jos osoite on muuttunut (vastaus `good` = päivitetty, `nochg` = ennallaan). DynHost-tunnus osaa päivittää vain alinimiä, minkä vuoksi palvelu on alinimessä eikä juuressa. `check` varoittaa (`ovh-dyn`), jos päivitysloki on yli 15 min vanha tai vastaus on virhe. `/var/log/ovh-dyn.log` sisältää vain viimeisimmän vastauksen; IP:n vaihdot (`good`) ja epäonnistumiset kirjataan lisäksi järjestelmälokiin, josta ne näkee komennolla `journalctl -t ovh-dyn` (`good` = IP vaihtui). Journald säilyttää rivit noin vuorokauden.

Epäonnistuessaan skripti tekee pikatestit ja kirjaa ne samalle riville, jotta operaattorin katkoksen erottaa minin omasta viasta:

```
no response · curl 28 · router ok · internet fail · dns fail
```

| Kenttä | Merkitys |
|---|---|
| `curl` | curlin virhekoodi: `6` nimeä ei löytynyt, `7` yhteys ei auennut, `28` aikakatkaisu |
| `router` | vastaako reititin (ping oletusyhdyskäytävään) |
| `internet` | vastaako internet IP-osoitteella (ping 1.1.1.1), eli ilman nimihakua |
| `dns` | löytyykö `www.ovh.com` koneen omalla nimihaulla (Pi-hole → unbound) |

Tulkinta: `router fail` = vika minin ja reitittimen välillä; `router ok · internet fail` = operaattorin katkos; `internet ok · dns fail` = vika minin DNS:ssä (Pi-hole tai unbound); kaikki `ok` = vika OVH:n päässä.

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

`file-check` (tunneittain) vertaa valvottujen kansioiden tiedostojen tarkistussummia tallennettuun vertailukohtaan. Muutos kirjataan tiedostoon `files.log`, ja `check` näyttää `CHECK files`, kunnes muutos hyväksytään komennolla `file-check accept`. Samaan aikaan `save-admin-log` poimii journaldista SSH-, sudo- ja kirjautumistapahtumat tiedostoon `auth.log`. Yhdessä ne kertovat, mikä muuttui (`files.log`) ja kuka sen teki (sudo-rivit `auth.log`issa).

Lokit ovat kansiossa `/var/lib/admin-audit/` (vain root), kiertyvät päivittäin ja säilyvät palvelimella 23 vrk ja varmuuskopioissa 7 vrk lisää (yhteensä noin 30 vrk). Koska ne kulkevat varmuuskopioiden mukana pois koneelta, murtautuja ei voi poistaa kaikkia jälkiä. Sudo kirjaa koko komentorivin, joten salasanoja tai tokeneita ei anneta komentojen argumentteina.

## Data, lokit ja ajastukset

DNS-kyselyjä ei tallenneta lainkaan; IP-osoitteet ja DoH-polut (Caddyn loki) säilyvät enintään 24 tuntia; ylläpitolokit noin 30 vrk; asetukset ja profiilit pysyvästi.

| Data | Paikka | Säilyy | Miten |
|---|---|---|---|
| DNS-kyselyt | ei tallenneta | – | `misc.privacylevel 3` (Pi-holen anonyymi tila) |
| Pi-holen tekstiloki: kyselyt | ei kirjoiteta | – | `dns.queryLogging false` |
| Pi-holen tekstiloki: kotiverkon DHCP-tapahtumat (laitenimi, MAC, IP) ja dnsmasqin virheet | `/var/log/pihole/pihole.log` | keskiyöhön | logrotate daily, rotate 0 |
| julkisen sivun tilastot (koko palvelu: tänään, 7 pv, 30 pv, kaikki) | `/run/nxd-public/stats.json` (muisti) | korvataan minuutin välein | `public-stats.sh` (cron) |
| debug-tilan loki (vain pyydettäessä) | `/run/nxd-debug/` (muisti) | enintään 60 min | dnsdist poistaa ajan umpeuduttua; `debug-user <user> off` heti |
| Caddyn pääsyloki (IP, polku; DoH-kyselyn `dns`-parametri poistetaan ennen kirjausta) | `/var/log/caddy/` | noin 24 h (enintään 25 h) | Caddy kierrättää lokin tunnin välein (`roll_interval 1h`); `trim-caddy-log` poistaa yli 24 h vanhat kierretyt tiedostot tunneittain |
| log2ramin levykopio | `/var/hdd.log` | alle 24 h | `trim-caddy-log` poistaa kyselylokit |
| järjestelmä- ja palomuuriloki | journald | 1 vrk | `journald.conf.d/size.conf` |
| ylläpitolokit | `/var/lib/admin-audit/` | 23 vrk + 7 vrk kopioissa | logrotate, rotate 22 |
| automaattiset varmuuskopiot | USB-levy `/mnt/backup` | 7 vrk | `backup-disk` |
| accountit, profiilit, rajat | `/opt/nxd/dns/data/` | pysyvä |  |
| rajaylitysten laskurit | `/run/dnsdist/` | uudelleenkäynnistykseen | muistissa |
| kyselyjen päiväsummat profiileittain (vain numerot) | `/var/lib/nxd-stats/` | 90 vrk | `trim-stats` päivittäin 00:20 |
| koko palvelun päiväsumma `_all` (anonyymi) | `/var/lib/nxd-stats/` | pysyvä (julkisen sivun "Kaikki") | – |

### Ajastetut tehtävät

| Milloin | Mitä | Mekanismi |
|---|---|---|
| ~3 s | profiilit, rajat ja SafeSearch-IP:t luetaan, jos muuttuneet | dnsdist |
| 5 min | kodin IP päivitetään OVH:lle | cron: `ovh-dyn.sh` |
| tunneittain | Caddy kierrättää pääsylokin | Caddy (`roll_interval 1h`) |
| tunneittain :00 | yli 24 h vanhat kierretyt Caddy-lokit pois | cron: `trim-caddy-log` |
| minuutin välein | julkisen sivun tilastot `/run/nxd-public/stats.json` (vain kun sivu on päällä) | cron: `public-stats.sh` |
| tunneittain :17 | SafeSearch-osoitteet | cron: `safesearch-update.sh` |
| tunneittain | ylläpitolokit talteen, tiedostovalvonta | systemd: `save-admin-log.timer` |
| ~1 min ja 00:00 | kyselyjen päiväsummat tiedostoon | dnsdist |
| 00:00 | Pi-holen tekstiloki tyhjenee | Pi-hole (logrotate) |
| 00:20 | päiväsummat: profiilirivit yli 90 vrk pois (`_all` jää) | cron: `trim-stats.sh` |
| ~00–01 | ylläpitolokit kiertyvät | systemd: `logrotate.timer` |
| ~03:30 | salattu varmuuskopio USB-levylle | systemd: `backup-disk.timer` |
| 05:40, 11:40, 17:40 ja 23:40 | estolistat päivittyvät (gravity) | cron: `pihole -g` |
| ~06–07 | Debianin tietoturvapäivitykset | unattended-upgrades |
| 07:15 | Caddyn ja Pi-holen uusimmat versiot (`/var/lib/nxd-updates/status`, `check` näyttää) | cron: `update-check.sh` |
| 23:55 | RAM-lokit kopioidaan levylle | log2ram |
| su 04:00 | varmenteen kopio dnsdistille | cron: `sync-dnsdist-cert` |
| su 04:30 | iOS-profiilit rakennetaan uudelleen | cron: `update-all-profiles` |
| su 04:36 | estolistat päivittyvät myös Pi-holen omalla ajolla | Pi-hole (cron) |
| ~30 vrk ennen vanhenemista | varmenne uusiutuu | Caddy |

Omat cron-tehtävät ovat repon tiedostossa dns/cron/nxd, joka asennetaan tiedostoksi /etc/cron.d/nxd (`cat /etc/cron.d/nxd`).

## Julkinen sivu

Julkinen sivu esittelee palvelun ja jakaa käyttäjän `nxd_public` profiilit (default suositeltuna, ads, security ja kids) asennusohjeineen iPhonelle, Androidille ja selaimelle. Sivu on staattinen HTML-tiedosto, joka näkyy osoitteen `dns.nxd.fi` juuressa vain, kun se on julkaistu.

1. `build-public-page [käyttäjä]` lukee profiilit `users.lua`:sta, täyttää pohjan `scripts/system/public-page.template.html` ja kirjoittaa tuloksen kansioon `/srv/public-built/` (fontit mukaan). Kortit ja tekstit ovat skriptissä, ulkoasu pohjassa. Esittelytekstin alla on väliotsikko Profiilit (alaotsikko "Valitse profiili ja asenna se laitteellesi.") ja välilehdet (Suositeltu, Mainokset, Tietoturva, Lapset), joista näkyy yksi kortti kerrallaan (kortin otsikossa profiilin koko nimi); valinta näkyy osoitteen lopussa (esimerkiksi `#kids`), joten suoran linkin voi jakaa. Ilman JavaScriptiä kaikki kortit näkyvät allekkain. Profiilikorttien alla on väliotsikon Tilastot alla koko palvelun luvut 2×2-ruudukossa: tänään, 7 päivää, 30 päivää ja kaikki, kussakin kyselyt, estoprosentti ja palkki; alarivillä ensimmäinen tilastopäivä ("4.11.2026 alkaen") ja päivitysaika. `public-stats.sh` kirjoittaa ne minuutin välein tiedostoon `/run/nxd-public/stats.json` (muistissa) dnsdistin `_all`-riveistä, vain kun sivu on päällä; Caddy tarjoaa sen polussa `/stats.json` (`Cache-Control: no-store`), ja sivu hakee sen minuutin välein (CSP `connect-src 'self'`). Luvut ovat koko palvelun summia, eivät käyttäjä- tai profiilikohtaisia. Ilman JavaScriptiä tai tiedostoa osio on piilossa. Väriteema seuraa laitteen tumma- tai vaaleatilaa (`prefers-color-scheme`); värit ovat CSS-muuttujina pohjan alussa. Jos sivu on päällä, myös julkinen kopio päivittyy.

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

Fontit (Roboto Condensed otsikoissa, Open Sans leipätekstissä, osoitteet laitteen monospace-fontilla; jokaisella painolla oma `@font-face`) ovat palvelimella itsellään (repossa `dns/public/fonts/`, @fontsource-paketeista; `build-public-page` kopioi ne kansioon `/srv/public-root/fonts/`), ja niiden lisenssitekstit ovat samassa kansiossa (`/fonts/LICENSE-*.txt`; Open Sans = SIL OFL 1.1, Roboto Condensed = Apache 2.0, molemmat sallivat kaupallisen käytön, kunhan lisenssiteksti seuraa tiedostoja), joten sivu ei lataa mitään ulkopuolelta eikä kävijöiden IP-osoitteet päädy kolmansille. CSP sallii vain sivun omat inline-tyylit ja -skriptit sekä omat fontit, joten ulkoisen resurssin lisääminen vaatii säännön muutoksen. Sivu on toistaiseksi `noindex` sekä pohjassa (meta) että Caddyn otsakkeessa. Otsikon `nxd<omain>.fi` pieni ja himmeä osa on sanaleikki DNS-vastauksesta NXDOMAIN ("nimeä ei ole"); palvelun nimi on `nxd.fi`.

**Miten se toimii** -osio on sivun alaosassa ennen tietosuojaa (`<details>`, suomeksi ja englanniksi): esto, salaus (DoH/DoT), oma nimipalvelin, lasten SafeSearch, käytetyt listat kiitoksineen, ohjelmat lisensseineen ja lähdekoodilinkkeineen (Pi-hole EUPL-1.2, dnsdist GPL-2.0, Unbound BSD, Caddy Apache-2.0) sekä fonttien lisenssit (`/fonts/LICENSE-*.txt`), nimen alkuperä (NXDOMAIN; otsikossa pelkkä `nxd.fi`), DNS-eston rajat ja ohje, jos sivu ei aukea (estosivua ei ole, koska HTTPS-varmenne ei kelpaisi estetylle nimelle), ja huijaussivujen ilmoitus sähköpostilla (tarkistetaan käsin ennen estoa). Ohjelmat nimetään, koska Pi-holen EUPL-1.2 pitää myös verkkopalvelua levittämisenä ja vaatii lisenssin ja lähdekoodin sijainnin mainitsemisen; versioita ei kerrota. Kun estolistoja lisätään tai poistetaan, listaus päivitetään samalla.

**Tietosuojateksti** on sivun alaosassa (suomeksi ja englanniksi, `<details>`). Se lupaa: IP-osoite, aika ja profiili kirjataan väärinkäytön estämiseksi ja poistetaan 24 tunnissa; haettuja verkkotunnuksia ei tallenneta; profiileista säilytetään vain päiväkohtaiset kyselyjen ja estojen määrät 90 päivää, ja julkisia profiileja käyttävät kaikki yhdessä, joten luvut eivät liity yksittäiseen käyttäjään; nimet selvittää oma unbound suoraan nimipalvelimilta ilman ulkopuolista DNS-palvelua, eikä käyttäjän IP-osoitetta välitetä; ei evästeitä eikä analytiikkaa. Ylläpitäjäksi on kirjattu nimi (GDPR art. 13). Lupaus perustuu näihin asetuksiin: Caddyn lokisuodatin (`dns`-parametri pois), Pi-holen anonyymi tila, dnsdistin päiväsummat, `debug-user`, joka ei salli käyttäjää `nxd_public`, ja unboundin asetukset (ei `forward-zone`a eikä ECS-moduulia, `qname-minimisation`). Jos jokin näistä muuttuu, teksti päivitetään samalla. Muutos tulee voimaan komennoilla `build-public-page` ja `public-page on`.

## Varmuuskopiot ja palautus

Varmuuskopioita on kaksi: automaattinen yöllinen kopio USB-levylle ja käsin otettu kopio, joka siirretään Macille. Molempien sisältö on sama: asetukset (`/etc`), `/opt/nxd/dns`, Pi-hole Teleporter -vienti, Caddyn varmenteet ja ylläpitolokit. Mukana ei ole gravityä (rakennetaan uudelleen) eikä kyselyhistoriaa.

|  | Automaattinen | Käsin |
|---|---|---|
| Komento | `backup-disk` (ajastin ~03:30) | `sudo backup-infra` |
| Salaus | age, julkinen avain | gpg, salasana |
| Tiedosto | `infra-backup-PVM.tgz.age` | `infra-backup-PVM.tgz.gpg` kotihakemistossa |
| Paikka | USB-levy (ext4, nimi `backup`) | Mac `~/infra-backup/` + toinen paikka |
| Säilytys | 7 vrk | poistetaan itse 30 vrk jälkeen |

- **Levy on irti, kun sitä ei käytetä.** `/etc/fstab`-rivillä on `noauto,nofail`, joten levy ei liity bootissa eikä puuttuva levy estä käynnistystä. `backup-disk` liittää levyn polkuun `/mnt/backup`, kirjoittaa kopion, peilaa ylläpitolokit kansioon `admin-audit` ja irrottaa levyn myös virhetilanteessa.

- **Palvelin osaa vain salata.** Palvelimella on vain age-julkinen avain (`/opt/nxd/dns/backup-recipient.txt`). Yksityinen avain on vain ylläpitäjällä, joten murtautuja ei saa vanhoja kopioita auki. Jos yksityinen avain katoaa, kopioita ei saa auki kukaan; se säilytetään salasananhallinnassa ja toisessa paikassa.

- **Seuranta:** onnistunut ajo kirjoittaa tiedoston `/var/lib/admin-audit/backup.status`. `check` varoittaa (`backup`), jos onnistuneesta kopiosta on yli 36 h.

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

### Siirto uudelle koneelle

1. Asenna Debian 13, SSH ja staattinen IP. Asenna paketit: unbound, ufw, tlp, log2ram, lm-sensors, dnsdist, wireguard, Pi-hole, PiVPN, git, jq, tmux, age.

1. Pura kopio kansioon `~/restore`, aseta omistajaksi root (`chown -R root:root`) ja kopioi `/etc`, `/opt`, `/srv`, `/usr/local`, `/var/lib/caddy`, `/var/lib/admin-audit`, `/etc/cron.d` ja kotihakemisto komennolla `cp -a`. Sitten `systemctl daemon-reload`.

1. Pi-hole: `pihole-FTL --teleporter <zip>`, `pihole -g`; asetukset (`dns/pihole/settings`) tulevat deployn mukana. Jos API ei toimi, luo sovellussalasana uudelleen (Settings → Web interface / API, Expert → Configure app password) tiedostoon `data/pihole-api.pass`.

1. dnsdist 2.1: hae avain `curl -fsS https://repo.powerdns.com/FD380FBB-pub.asc | sudo tee /etc/apt/keyrings/dnsdist-21-pub.asc` (sormenjälki `9FAAA5577E8FCF62093D036C1B0C6205FD380FBB`), aja `deploy` (apt-lähde ja pinnaus), sitten `apt-get update` ja `apt-get install -o Dpkg::Options::=--force-confold dnsdist`.

1. Asenna Go ja xcaddy ja aja `update-caddy`.

1. dnsdist: `override.conf` (`User=_dnsdist`), ryhmä `_dnsdist` ja oikeudet (`data` 750, `users.lua` ja `limits.lua` 640), sitten `sync-dnsdist-cert`.

1. Tarkista palomuurisäännöt (`/etc/ufw/before.rules`), sallitut portit (`sudo ufw status`: 80/tcp, 443/tcp, 443/udp, 853/tcp, 51820/udp; puuttuvat `sudo ufw allow <portti>/<tcp|udp>`), ajastukset (/etc/cron.d/nxd) ja `resolv.conf` (127.0.0.1).

1. USB-levy: luo `/mnt/backup`, lisää fstab-rivi UUID:llä (`lsblk -f`, `noauto,nofail,noatime`) ja testaa `backup-disk`.

1. Tarvittaessa `build-public-page` ja `public-page on`. Lopuksi `check` (`ALL OK`) ja profiilit laitteille, jos polut muuttuivat.

Repoon kuuluvat tiedostot voi palauttaa myös gitistä: luo uudelle koneelle deploy-avain (julkinen avain GitHubin Deploy keys -kohtaan, ilman kirjoitusoikeutta), kirjoita `/root/.ssh/config`, kloonaa repo kansioon `/opt/nxd/repo`, luo linkki `/usr/local/bin/deploy` ja aja `deploy`. Data, salaisuudet ja Pi-holen tila tulevat edelleen varmuuskopiosta.

Jos `pivpn`-komento puuttuu palautuksen jälkeen, PiVPN:n skriptit kloonataan uudelleen (`git clone --depth 1 https://github.com/pivpn/pivpn.git /usr/local/src/pivpn`) ja linkit `/opt/pivpn`, `/usr/local/bin/pivpn` ja `/etc/bash_completion.d/pivpn` osoittavat sinne. WireGuard itse toimii ilman niitä. Ennen 27.10.2026 otetuissa kopioissa skriptit ovat polussa `/opt/maatus_dns`, joka siirretään polkuun `/opt/nxd/dns`.

## Valvonta ja vianetsintä

Tilannekuva saadaan neljällä näkymällä. Ne vain lukevat olemassa olevia lokeja ja laskureita eivätkä tallenna mitään uutta. DNS-kyselyjen määrät tulevat dnsdistin päiväsummista ja koskevat kuluvaa päivää; muut luvut lasketaan 24 tunnin ajalta tai viimeisestä `reset-logs`-nollauksesta (otsikossa `since HH:MM`).

| Näkymä | Mitä näyttää |
|---|---|
| `check` | yhteenveto: palvelut, koneen omat DoH-, DoT- ja DNS-testikyselyt, esto, tämän päivän kyselyt ja estoprosentti (dnsdistin päivätilastoista), varmenteet, varmuuskopio, estolistojen ikä (`Lists`), Caddyn ja Pi-holen päivitykset (`Updates`), DNSSEC-testi, tiedostomuutokset, rajaylitykset, kone (muisti ja swap, levy, lämpö, SSD, CPU). Otsikkorivi näyttää verkon (network) ja koneen (machine) tilan erikseen: kaikki kunnossa = `network OK · machine OK`, muuten `network CHECK <syy> · machine CHECK <syy>` |
| `details` | samat tarkemmin: DoH-virheet ja aktiivisimmat IP:t, DoT-yhteydet, VPN (viimeisin kättely), muu liikenne (3 yleisintä polkua ja IP:tä, HTTP-koodit; koodi 0 = katkaistu ennen pyyntöä, tyypillistä skannereille), turvallisuus yhdellä rivillä (rajaylitykset, pudotetut paketit, tiedostovalvonta), ylläpito (varmuuskopio, varmenteiden voimassaolo), kone (suurimmat muistinkäyttäjät, CPU-, muisti- ja IO-paine, SSD:n kuluminen ja virheet, suurimmat kansiot, lämpö ja kuristus) |
| `usage [päiviä]` | kyselyt ja estoprosentti accounteittain ja niiden profiileittain päiväsummista (oletus tänään; `usage 7` = 7 viimeistä päivää; jos tilastot alkavat myöhemmin, otsikossa lukee `(data from <päivä>)`, ilman tilastoja `(no data)`). `TOTAL` = koko palvelu, myös käyttäjät, joilla tilastot ovat pois, ja poistetut profiilit. Kotiverkon laitteista ei ole lukuja, koska ne kysyvät Pi-holelta suoraan |
| `live [s]` | reaaliaikainen virta: DoH-määrät jaksoittain, muut web-pyynnöt, DoT-yhteydet, VPN-kättelyt, palomuurin pudotukset (FW), rajaylitykset (LIMIT), SSH, sudo, tiedostomuutokset (FILE) ja dnsdistin estetyt yhteydet ulos (OUT) |

IP-osoitteiden perässä on tunniste käänteisestä DNS-hausta (`home`, operaattori tai palvelu; apuskripti `ip-tag`). Koneen omalla näytöllä `live` ajetaan tmuxissa, jotta historiaa voi vierittää (`PageUp`); SSH-yhteydellä tmuxia ei tarvita.

### Miksi nimi estettiin (`why`)

Kun profiilin käyttäjä kertoo, että sivu tai sovellus ei toimi, `why <user> <profile> <domain>` kertoo kerroksittain, mistä profiilin vastaus tulee. Koska Pi-hole ei tallenna kyselyjä, komento ei katso historiaa vaan kysyy asian nyt:

- **group:** profiilin Pi-hole-ryhmät (`gravity.db`, kuten `show-profile`).
- **own allow / own deny:** omat sallinnat ja estot (tarkka nimi tai regex), jotka osuvat nimeen ja kuuluvat profiilin ryhmiin. Tieto tulee Pi-holen API-hausta (`/api/search/<domain>`), joka tunnistaa myös alinimet ja regex-säännöt.
- **lists:** estolistat, jotka sisältävät nimen tai sen ylemmän domainin (adblock-muoto `||esimerkki.fi^`) ja kuuluvat profiilin ryhmiin. Näkyy kaksi ensimmäistä ja lukumäärä.
- **safesearch:** kids-profiilissa, vastasiko dnsdist hakukoneen SafeSearch-osoitteella.
- **answer:** todellinen vastaus koko ketjun läpi profiilin DoT-nimellä (Caddy → dnsdist → Pi-hole), joten rajat ja SafeSearch ovat mukana. Kysely näkyy profiilin päiväsummissa.
- **reason:** päätelmä Pi-holen järjestyksessä: oma esto, estolista, sallintasääntö tai ei sääntöä.

Esimerkki:

```
why nxd_markus/default ib.adnxs.com
  group      · Default
  own allow  · -
  own deny   · -
  lists      · popupads.txt, big.oisd.nl (+1)
  safesearch · -
  answer     · 0.0.0.0 (blocked)
  reason     · blocklist
```

Jos sivu ei toimi mutta syyllistä nimeä ei tiedetä, `why` ei auta: silloin tarvitaan debug-tila.

### Debug-tila

Debug-tila kirjaa yhden käyttäjän kyselyt (kaikki profiilit) rajatuksi ajaksi, jotta näkee, mikä nimi rikkoo sovelluksen. Tila kytketään päälle vain käyttäjän pyynnöstä.

1. `debug-user nxd_tv 15` (oletus 15 min, enintään 60). Komento kirjoittaa käyttäjän ja päättymisajan tiedostoon `data/debug.lua`; dnsdist lukee sen 3 sekunnissa.
1. Käyttäjä toistaa ongelman (avaa sovelluksen).
1. `debug-log nxd_tv` näyttää kyselyt reaaliajassa:

   ```
   10:21:03 default A api.esimerkki-tv.fi blocked
   10:21:03 default HTTPS api.esimerkki-tv.fi blocked
   10:21:04 default A cdn.esimerkki-tv.fi ok
   ```

   Tulos on `ok`, `blocked` (Pi-hole esti), `safesearch` (kids, dnsdist vastasi) tai `refused (limit)` (nopeusraja).
1. `why nxd_tv default api.esimerkki-tv.fi` kertoo syyn, ja tarvittaessa `allow-domain`.
1. `debug-user nxd_tv off` lopettaa tilan ja poistaa lokin heti.

Loki on muistissa (`/run/nxd-debug/<user>.log`, tmpfs), ei levyllä eikä varmuuskopioissa. dnsdist sulkee ja poistaa sen, kun aika umpeutuu; enintään 5 000 riviä. Muiden käyttäjien kyselyjä ei kirjata. Tietosuojan kannalta debug-tila on ainoa poikkeus siihen, ettei kysyttyjä nimiä tallenneta, ja se on aina käyttäjän pyytämä ja määräaikainen. Käyttäjälle `nxd_public` sitä ei voi kytkeä: julkisia profiileja käyttävät kaikki yhdessä, ja julkinen sivu lupaa, ettei haettuja nimiä tallenneta.

### check-varoitukset

| Varoitus | Merkitys |
|---|---|
| `services` | jokin palveluista (caddy, dnsdist, pihole-FTL, unbound) ei käy |
| `doh-test`, `dot-test`, `dns-test` | koneen oma testikysely epäonnistui |
| `adblock` | testimainosta ei estetty |
| `dnssec` | unbound ei hylännyt tarkoituksella rikkinäistä nimeä (`dnssec-failed.org` → pitää olla SERVFAIL) tai ei merkinnyt allekirjoitettua nimeä (`isc.org`) varmennetuksi (`ad`); DNSSEC-tarkistus ei toimi |
| `update` | Caddylle tai Pi-holelle on uudempi versio (`Updates`-rivi); päivitä `update-caddy` / `sudo pihole -up`. Tarkistus kerran päivässä (`update-check.sh`), koska kumpikaan ei päivity aptilla |
| `update-check` | päivitystarkistusta ei ole ajettu kahteen päivään tai jotain ei voitu tarkistaa |
| `cert`, `dot-cert` | varmenne alle 30 vrk / dnsdistin kopio alle 21 vrk |
| `ovh-dyn` | DynHost-päivitys vanha tai epäonnistunut |
| `backup` | onnistuneesta kopiosta yli 36 h |
| `lists` | estolistat (gravity) päivitetty yli 12 h sitten tai aikaa ei saada; `check` ja `details` näyttävät rivin `Lists` (ikä ja nimien määrä) |
| `reboot` | päivitys (yleensä ydin) odottaa uudelleenkäynnistystä (`/var/run/reboot-required`); `Uptime`-rivillä `REBOOT needed`. Kone ei käynnisty itse (`Automatic-Reboot` ei käytössä), joten aja `sudo reboot` sopivana hetkenä ja sen jälkeen `check` |
| `files` | valvottu tiedosto muuttui (`file-check accept` hyväksyy) |
| `dnsdist-out` | dnsdist yritti yhteyttä ulos: tutkitaan aina |
| `profile-old` | iOS-profiilit yli 9 vrk vanhoja |
| `caddy-requests`, `dropped` | yli 500 muuta kuin DoH-pyyntöä / yli 50 pudotettua yhteyttä |
| `listening` | odottamaton portti auki |
| `memory`, `disk`, `log-space`, `temp`, `load`, `ssd, cpu-wait, swap` | alle 200 MB muistia, alle 3 GB levyä, lokitila yli 80 %, yli 80 °C, kuorma ≥ 1, SSD:n kunto (elinikä tai SMART-virheet), CPU odottaa yli 10 % (5 min), swapia yli 100 MB |

### Kun jokin osa kaatuu

Salattua DNS:ää käyttävä laite ei yleensä vaihda toiseen DNS:ään, joten vika näkyy käyttäjälle muodossa "netti ei toimi". Oireesta näkee, mikä osa on rikki:

| Rikki | Oire | Tarkistus |
|---|---|---|
| Caddy | kaikki DoH ja DoT katkeaa, profiilin lataus ei toimi | `systemctl status caddy` |
| dnsdist | DoH palauttaa 502, DoT ei yhdistä | `systemctl status dnsdist` |
| Pi-hole | ei vastauksia, myös kotiverkon DNS lakkaa | `systemctl status pihole-FTL` |
| unbound | vain välimuistissa olevat nimet toimivat, muut SERVFAIL | `systemctl status unbound` |
| julkinen IP vaihtunut | ulkoa ei yhteyttä, kotiverkossa toimii | `check` (ovh-dyn) |
| varmenne | laite hylkää yhteyden TLS-virheellä | `check` (cert) |
| raja täynnä | osa sivuista latautuu puutteellisesti | `live` (LIMIT) |
| profiili poistettu tai salaisuus vaihdettu | yksi laite ei saa vastauksia | `show-profile`, asenna uudelleen |

Hyödyllisiä tarkistuksia:

- **Asetukset ennen uudelleenkäynnistystä:** `sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf` ja `sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'` (Caddy tarvitsee `DOMAIN`-muuttujan).

- **Profiilin suodatus suoraan Pi-holelta:** `dig +short +subnet=<ECS>/32 @127.0.0.1 doubleclick.net` → default, ads ja kids `0.0.0.0`, security ja none oikea IP. SafeSearch ei näy tässä, koska se tehdään dnsdistissä.

- **DNSSEC:** `dig sigok.verteiltesysteme.net @127.0.0.1 -p 5335 +dnssec` → `NOERROR` ja lippu `ad`; `dig dnssec-failed.org @127.0.0.1 -p 5335` → `SERVFAIL`.

- **PROXY v2** pitää olla päällä sekä Caddyssä että dnsdistissä tai ei kummassakaan; ristiriita katkaisee kaiken DNS-liikenteen.

- **dnsdist ei käynnisty (Permission denied):** `data`-kansion pitää olla ryhmässä `_dnsdist` (750) ja `users.lua` sekä `limits.lua` 640.

- **Lokit:** `journalctl -u dnsdist -n 50`, `/var/log/caddy/access.log`, `/var/log/ovh-dyn.log`.

- **Välimuisti:** muutos ei aina näy heti, koska laite, Pi-hole ja unbound muistavat vastaukset TTL:n ajan (ks. Teknologiat → Välimuistit).

### Epäilty murto

Merkkejä: `check` hälyttää `[DNSDIST-OUT]`-yrityksistä, `CHECK files` näyttää muutoksia, joita et tehnyt, `auth.log`issa on sudo-komentoja tai kirjautumisia, joita et tunnista, tai koneella on prosesseja, käyttäjiä tai SSH-avaimia, joita et tunne.

**1. Selvitä ensin, onko selitys viaton.** Älä aja `file-check accept` -komentoa, äläkä poista mitään.

- `file-check` näyttää muuttuneet tiedostot. Vertaa aikoja automaattisiin ajoihin: `/var/log/apt/history.log` (päivitykset), `journalctl -u cron --since <aika>` ja oma deployn aika (`deploy` ja vastaus `n` näyttää ilman muutoksia, mitkä tiedostot eroavat reposta).
- `[DNSDIST-OUT]`-rivi (`journalctl _TRANSPORT=kernel | grep DNSDIST-OUT`): `DST=` on kohteen IP ja `DPT=` portti. Jos yritykset alkoivat heti dnsdistin päivityksen tai asetusmuutoksen jälkeen, syy on todennäköisesti uusi ominaisuus (esim. päivitystarkistus); se kytketään pois `dnsdist.conf`:ssa, palomuuria ei avata.
- `sudo grep -E 'sudo|sshd' /var/lib/admin-audit/auth.log` näyttää, kuka teki mitä ja mistä osoitteesta.

Jos selitys löytyy, kirjaa se työlokiin ja hyväksy muutos vasta sitten. Jos ei löydy, toimi kuin murto olisi tapahtunut.

**2. Katkaise pääsy ulkoa, mutta jätä kotiverkko auki.** Poista reitittimestä porttiohjaukset miniin (80, 443, 853, 51820) tai irrota reitittimen WAN-kaapeli. Kone jää kotiverkkoon, jotta todisteet saa talteen SSH:lla. Palvelu on nyt poikki kaikilta ulkoa tulevilta käyttäjiltä.

**3. Ota todisteet talteen ennen kuin muutat mitään.** Käytä Macilla olevaa kopiota skriptistä `dns/scripts/system/collect-evidence.sh`, ei palvelimen omaa kopiota, koska murtautuja on voinut muuttaa sitä (ajetaan Macilla, repon kansiossa):

```
scp dns/scripts/system/collect-evidence.sh <käyttäjä>@<palvelimen IP>:/tmp/
```

```
ssh -t <käyttäjä>@<palvelimen IP> sudo bash /tmp/collect-evidence.sh
```

Skripti ei muuta tutkittavia tiedostoja. Se tallentaa ensin koneen hetkellisen tilan, joka katoaa sammutuksessa: käynnissä olevat prosessit ja niiden ohjelmatiedostot (`(deleted)` = poistettu mutta yhä käynnissä oleva ohjelma), avoimet yhteydet, kirjautuneet ja viimeksi kirjautuneet käyttäjät, palomuurin säännöt, palvelut ja ajastimet, crontabit, SSH-avaimet sekä `/tmp`-, `/var/tmp`- ja `/dev/shm`-kansioiden sisällön. Sen jälkeen se vertaa asennettuja paketteja niiden tarkistussummiin (`dpkg --verify` näyttää muutetut järjestelmätiedostot), listaa viikon aikana muuttuneet tiedostot ja SUID-tiedostot sekä kopioi 3 vuorokauden journalin, `/var/log`:n, `/var/lib/admin-audit`:n, `/etc`:n, `/opt/nxd`:n, `/srv`:n ja komentohistoriat. Kaikesta lasketaan tarkistussummat (`MANIFEST.sha256`).

Tulos on muistissa `/dev/shm/evidence-<kone>-<aika>.tgz` (vain sinun luettavissasi) ja vieressä `.sha256`. Haetaan Macille, tarkistetaan ja poistetaan palvelimelta:

```
rsync -av '<käyttäjä>@<palvelimen IP>:/dev/shm/evidence-*' ~/nxd-evidence/
```

```
cd ~/nxd-evidence && shasum -a 256 -c evidence-*.tgz.sha256
```

```
ssh <käyttäjä>@<palvelimen IP> 'rm /dev/shm/evidence-* /tmp/collect-evidence.sh'
```

Paketissa on salaisuuksia (`/etc`, `data/`), joten säilytä se salattuna äläkä jaa sitä. Journald säilyttää rivit vain noin vuorokauden, joten tämä tehdään heti.

Kun tarkistussumma täsmää Macilla, palvelimen voi sammuttaa (`sudo poweroff`); se myös pysäyttää murtautujan. Ei ennen: paketti on muistissa (`/dev/shm`) ja katoaa sammutuksessa. Sammutuksen jälkeen kotiverkosta puuttuvat DHCP ja DNS (Pi-hole), joten kytke heti reitittimen DHCP takaisin päälle (ks. Arkkitehtuuri → Laitteisto).

**4. Arvioi laajuus.** Milloin murto alkoi (ensimmäinen outo rivi `auth.log`issa tai `files.log`issa)? Mitä tiedostoja on luettu tai muutettu? Oliko root-oikeus? Ensimmäinen outo aika määrää, mikä varmuuskopio on puhdas: vain sitä ennen otettu kopio kelpaa.

**5. Älä korjaa konetta, vaan asenna se puhtaaksi.** Murrettuun koneeseen ei voi enää luottaa, koska hyökkääjä on voinut jättää takaportin. Älä asenna uutta järjestelmää samalle SSD:lle: levy on todiste, josta voi myöhemmin ottaa levykuvan (esim. rikosilmoitusta tai NIS2-loppuraporttia varten). Asenna toiselle levylle tai VPS:lle ja pidä vanha levy sivussa. Asenna Debian uudelleen (tai siirry suoraan VPS:lle) ja seuraa kohtaa Varmuuskopiot ja palautus → Siirto uudelle koneelle:

- Skriptit ja asetukset reposta (GitHub), ei murretulta koneelta.
- Data (`data/*.lua`, Pi-holen Teleporter-vienti) puhtaasta varmuuskopiosta. Tarkista ennen palautusta, ettei `data/`-tiedostoissa ole tuntemattomia käyttäjiä.

**6. Vaihda kaikki salaisuudet,** koska murtautuja on voinut lukea ne:

| Salaisuus | Miten |
|---|---|
| OVH API-avain (`/etc/caddy/ovh.env`) | poista vanha avain OVH:n hallinnassa (API-avaimet), luo uusi (eu.api.ovh.com/createToken, samat oikeudet) |
| DynHost-tunnus (`/etc/ovh-dynhost.env`) | vaihda salasana OVH:n DynHost-asetuksista |
| OVH-tilin salasana | vaihda, jos se on voinut olla koneella (esim. selaimessa tai skriptissä) |
| Pi-holen salasana ja sovellussalasana | `sudo pihole setpassword`; uusi sovellussalasana hallinnasta tiedostoon `data/pihole-api.pass` |
| WireGuard | uudet avaimet palvelimelle ja kaikille asiakkaille, uudet asetukset laitteisiin |
| SSH | uusi avainpari Macille; uusi kone saa uudet palvelinavaimet asennuksessa; GitHubin deploy-avain uusiksi |
| Käyttäjien DoH-polut, DoT-nimet ja latauspolut | `rotate-doh-path`, `rotate-dot-name` ja `rotate-download-path` jokaiselle profiilille; profiilit asennetaan laitteille uudelleen |
| Varmenteet | uusi kone hakee uudet; vanhat voi mitätöidä Let's Encryptillä (tarkista komento ennen käyttöä) |

age-varmuuskopioiden yksityinen avain ei ole palvelimella, joten sitä ei tarvitse vaihtaa. Vanhat kopiot pysyvät turvassa.

**7. Kerro käyttäjille.** Mitä tapahtui, mitä tietoja oli koneella (käyttäjien salaiset osoitteet, Caddyn lokin IP-osoitteet enintään 24 h) ja että profiilit pitää asentaa uudelleen. Kun palvelu on julkinen:

- NIS2: varoitus Kyberturvallisuuskeskukselle 24 tunnin sisällä, ilmoitus 72 tunnin sisällä ja loppuraportti kuukauden sisällä (ks. `docs/legal-checklist.md`).
- Tietosuoja: jos henkilötietoja (esim. tilien sähköpostit) on voinut vuotaa, ilmoitus tietosuojavaltuutetulle 72 tunnin sisällä, ellei vuoto todennäköisesti aiheuta riskiä.

**8. Kirjaa tapahtuma työlokiin:** aikajana, syy, mitä vaihdettiin ja mitä muutetaan, jottei sama toistu.

## Repo ja deploy

Palvelimen asetukset ja skriptit versioidaan yksityisessä GitHub-repossa `nxd`. Muokkaukset tehdään Macilla, ja palvelimen tiedostot päivitetään repon sisällöstä komennolla `deploy`. Jokainen muutos jää historiaan, ja vanhan version voi palauttaa.

### Rakenne

- `dns/scripts/` → `/opt/nxd/dns/scripts` (omat skriptit)

- `dns/caddy/`, `dns/dnsdist/`, `dns/unbound/`, `dns/ufw/`, `dns/ssh/` → vastaavat asetukset kansiossa `/etc`

- `dns/systemd/` → `/etc/systemd/system` (palvelujen ja ajastimien omat tiedostot)

- `dns/system/` → sudoers-, logrotate- ja tmpfiles-tiedostot

- `dns/cron/nxd` → `/etc/cron.d/nxd` (ajastukset; ne eivät ole enää rootin crontabissa)

- `dns/config.env`, `dns/backup-recipient.txt` → `/opt/nxd/dns/` (domain ja varmuuskopion julkinen avain)

- `dns/manifest` ja `dns/links` kertovat, minne tiedostot menevät ja mitkä komentolinkit luodaan

- `dns/deploy.sh` on `deploy`-komennon lähde

### Manifest ja linkit

Jokainen manifestin rivi on muotoa `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Kansion oikeuksina on `dir`. Jälkitoimi on `none`, `daemon-reload`, `ufw-reload`, `reload:<palvelu>` tai `restart:<palvelu>`. Jälkitoimi gravity ajaa pihole -g (omat estolistat). Jälkitoimi `pihole-config` ajaa jokaiselle tiedoston `dns/pihole/settings` riville `pihole-FTL --config <avain> <arvo>`; deploy tarkistaa ensin rivien muodon. Systemd-tiedostoille `deploy` päättelee itse lataus- ja uudelleenkäynnistystoimet.

Tiedosto `dns/links` listaa komentolinkit (`/usr/local/bin/<komento>|<kohde>`). `deploy` luo puuttuvat linkit. Uusi komento tarvitsee siis skriptin lisäksi rivin linkkilistaan; uusi hallittu tiedosto tarvitsee rivin manifestiin.

### Mitä repossa ei ole

Salaisuudet ja palvelimella syntyvä data pidetään repon ulkopuolella (`.gitignore`): `data/` (`users.lua`, `accounts.lua`, profiilit), OVH:n tunnukset (`ovh*.env`), TLS-avaimet, Pi-holen asetukset ja salasana, WireGuard-avaimet sekä generoitu julkinen sivu. Ne kuuluvat varmuuskopioon, ei gitiin.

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

Käyttöönotossa `deploy` toimii näin: se vertaa jokaista manifestin tiedostoa palvelimen vastaavaan (sisältö, oikeudet ja omistaja), tarkistaa kaikkien skriptien syntaksin (`bash -n`) ja sudoers-tiedostot (`visudo -cf`), ennen kuin mitään kopioidaan, ja tallentaa ylikirjoitettavat tiedostot kansioon `/var/lib/nxd-deploy/prev`. Kopioinnin jälkeen se tarkistaa asetukset (Caddy `caddy adapt`, dnsdist `--check-config`, unbound `unbound-checkconf`, sshd `sshd -t`). Jos tarkistus epäonnistuu, edelliset tiedostot palautetaan eikä mitään käynnistetä uudelleen. Muuten se lataa systemd:n uudelleen ja käynnistää tai lataa uudelleen vain ne palvelut, joita muutos koski. Lopuksi se luo puuttuvat komentolinkit, kirjaa ajon tiedostoon `/var/log/nxd-deploy.log` ja tallentaa käyttöönotetun commitin (`/var/lib/nxd-deploy/last`).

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
| `add-user <account> <nimi> [qps]` tai `add-user <id> [qps]` | uusi käyttäjä + profiilit default ja none |
| `show-users`, `show-user <user>` | käyttäjät, rajat, profiilit ja ECS-osoitteet |
| `del-user <id>` | poistaa käyttäjän, profiilit ja rajan |
| `add-profile <user> [profiili]` | uusi profiili (oletus default) |
| `del-profile <user> <profiili>` | poistaa profiilin (ei viimeistä) |
| `allow-domain <kohde> <domain>` | oma sallinta (`*.nimi` = alinimineen); kohde `<user> <profiili>`, `<user> all` tai `@<account>`; käyttäjä- ja account-tasolla vain default- ja ads-profiilit, kids- ja security-profiili kysyy vahvistuksen |
| `deny-domain <kohde> <domain>` | oma esto (kaikki profiilit) |
| `del-domain <kohde> <domain>` | poistaa tason oman sallinnan ja eston |
| `show-domains <kohde>` | tason omat säännöt; pelkkä `<user>` näyttää kaikki käyttäjään vaikuttavat tasot (käyttäjä, jokainen profiili, account) |
| `show-profile <user> <profiili>` | asennuslinkit (salaisia) |
| `rotate-doh-path`, `rotate-dot-name`, `rotate-download-path <user> <profiili>` | uusi salainen arvo, profiili asennetaan uudelleen |
| `update-profile <user> <profiili>`, `update-all-profiles` | iOS-profiilien uudelleenrakennus |
| `sync-pihole-clients` | korjaa Pi-holen asiakasrivit `users.lua`:n mukaisiksi |
| `rate-limit` | näyttää rajat; `rate-limit <user>\|@<account>\|ip <qps>` asettaa, `0` poistaa |
| `check`, `details`, `usage [päiviä]`, `live [s]` | valvonta |
| `why <user> <profile> <domain>` | miksi nimi estetään tai sallitaan profiililla |
| `debug-user <user> [min\|off]`, `debug-log <user>` | käyttäjän kyselyt muistiin rajatuksi ajaksi (oletus 15, enintään 60 min); näkymä reaaliajassa |
| `check-ports`, `reset-logs` | avoimet portit; laskurien nollaus |
| `file-check [accept]` | muuttuneet tiedostot; hyväksy nykytila |
| `backup-disk`, `sudo backup-infra` | varmuuskopio levylle; salasanalla salattu kopio |
| `sync-dnsdist-cert` | varmenteen kopio dnsdistille + uudelleenkäynnistys |
| `update-caddy [--build-only]` | Caddyn rakennus ja vaihto |
| `build-public-page [user]`, `public-page on\|off` | julkinen sivu |
| `commands` | komentolista |
| `deploy [status\|dry-run\|<commit>]` | repon muutosten käyttöönotto palvelimelle (ks. Repo ja deploy) |

Suoraan ajettavat skriptit: `sudo /opt/nxd/dns/scripts/system/ovh-dyn.sh` (DynHost heti) ja `sudo /opt/nxd/dns/scripts/system/safesearch-update.sh` (SafeSearch-IP:t heti).

**Kuukausihuolto:** `sudo apt update && sudo apt upgrade`, `update-caddy` (Caddy on pidossa), `sudo pihole -up`, lopuksi `check`. SSD:n kunto: `sudo smartctl -A /dev/sda` (Remaining laskee hitaasti, Reallocated pysyy 0:ssa).

## Teknologiat

Tämä osio selittää tekniikat, joiden varaan palvelu on rakennettu, ja sen, missä kohtaa palvelua kukin näkyy. Osiot etenevät samassa järjestyksessä kuin kysely: ensin verkon perusteet, sitten DNS, salaus, kuljetus (DoH, DoT), välitys minin sisällä ja lopuksi koneen ylläpito. Jokaisessa osiossa on esimerkki ja tarvittaessa komento, jolla asian voi kokeilla itse.

Esimerkeissä julkiset IP-osoitteet ovat dokumentaatioon varattuja (`203.0.113.x`, `198.51.100.x`), eivät oikeita osoitteita.

| Tekniikka | Missä palvelussa |
|---|---|
| IP, portit, TCP/UDP | kaikki liikenne; palomuuri ja porttiohjaus |
| DNS | koko palvelun tarkoitus; Pi-hole ja unbound |
| EDNS ja ECS | dnsdist → Pi-hole: profiilin tunnistus |
| DNSSEC | unbound tarkistaa vastausten aitouden |
| Välimuistit | laite, Pi-hole, unbound |
| Julkisen avaimen salaus ja tiivisteet | TLS, DNSSEC, WireGuard, SSH, varmuuskopiot, file-check |
| TLS ja varmenteet | DoH, DoT, profiilien lataus; Caddy ja dnsdist |
| HTTP/2 | DoH puhelimelta Caddylle ja Caddylta dnsdistille |
| DoH ja DoT | laitteiden salattu DNS |
| Reverse proxy, layer 4, PROXY | Caddy ohjaa liikenteen dnsdistille |
| Token bucket | dnsdistin kyselyrajat |
| NAT ja DynHost | kodin reititin ja OVH |
| Palomuuri | ufw |
| WireGuard | ylläpitoyhteys |
| systemd, journald, oikeudet | koneen palvelut ja lokit |

### Verkon perusteet: IP, portti, TCP ja UDP

Jokaisella verkon laitteella on **IP-osoite**. IPv4-osoite on neljä lukua (esim. `192.168.0.99`), IPv6-osoite pidempi heksajono (esim. `2001:db8::1`). Osa osoitteista on varattu erityiskäyttöön:

| Osoitteet | Merkitys | Tässä palvelussa |
|---|---|---|
| `127.0.0.1` (localhost) | kone itse; ei koskaan lähde verkkoon | dnsdist, Pi-hole ja unbound puhuvat toisilleen tässä |
| `192.168.0.0/16`, `10.0.0.0/8` | yksityiset osoitteet, eivät näy internetiin | kotiverkko 192.168.0.x; VPN 10.233.34.x; profiilien keksityt ECS-osoitteet 10.200–232.x.x |
| muut | julkiset osoitteet | kodin julkinen IP, jonka `dns.nxd.fi` kertoo |

Merkintä `/24` tai `/32` kertoo, kuinka monta osoitteen alkubittiä on kiinteä: `192.168.0.0/24` tarkoittaa osoitteita 192.168.0.0–255, ja `/32` täsmälleen yhtä osoitetta.

IP-osoite vie paketin oikealle koneelle, ja **portti** (0–65535) oikealle ohjelmalle koneen sisällä. Sama kone voi kuunnella monessa portissa: Caddy portissa 443, dnsdist portissa 8853 ja niin edelleen. Yhteys tunnistetaan neljällä arvolla: lähde-IP, lähdeportti, kohde-IP ja kohdeportti.

```
puhelin 203.0.113.25:51234  ──TCP──>  dns.nxd.fi 198.51.100.7:443
        (asiakas, satunnainen portti)        (Caddy)
```

Kuljetukseen on kaksi päätapaa:

| | TCP | UDP |
|---|---|---|
| Yhteys | avataan kättelyllä, sitten tavuvirta molempiin suuntiin | ei yhteyttä; yksittäisiä paketteja |
| Luotettavuus | kadonnut data lähetetään uudelleen, järjestys säilyy | paketti voi kadota; sovellus hoitaa itse |
| Nopeus | kättely maksaa yhden edestakaisen matkan | nopea yksittäisiin kysymyksiin |
| Tässä palvelussa | DoH (443), DoT (853), SSH | tavallinen DNS (53), WireGuard (51820), HTTP/3 (443) |

Protokollat ovat kerroksittain kuin kirjekuoret toistensa sisällä. DoH-kysely on DNS-viesti HTTP-pyynnön sisällä, se TLS:n sisällä, se TCP:n sisällä ja se IP-paketin sisällä. Kerroksiin viitataan numeroilla: **layer 4** on kuljetus (TCP, UDP) ja **layer 7** sovellus (HTTP, DNS). Caddy toimii DoH:lle layer 7:ssä ja DoT:lle layer 4:ssä (ks. Reverse proxy).

### DNS

DNS (Domain Name System) muuttaa nimen IP-osoitteeksi. Selain ei voi avata osoitetta `yle.fi` ennen kuin joku kertoo, että nimi vastaa esimerkiksi osoitetta 13.32.x.x. DNS on hajautettu tietokanta: kukaan ei tiedä kaikkia nimiä, vaan kukin domain ylläpitää omia tietueitaan omilla nimipalvelimillaan.

DNS:ssä on kolme roolia:

- **Stub resolver** on laitteen oma DNS-asiakas. Se ei selvitä mitään itse, vaan kysyy kaiken yhdeltä resolverilta. Tässä palvelussa se on puhelimen DoH- tai DoT-asiakas.

- **Rekursiivinen resolveri** selvittää vastauksen kysymällä nimipalvelimilta ketjussa ja muistaa tuloksen. Tässä palvelussa se on unbound (ja Pi-hole sen edessä).

- **Autoritatiivinen nimipalvelin** tietää lopullisen vastauksen omalle domainilleen. nxd.fi:n autoritatiiviset palvelimet ovat OVH:lla.

Rekursiivinen haku etenee nimen oikeasta reunasta vasemmalle eli ylhäältä alas. Nimelle `www.yle.fi`:

1. Juuripalvelin (yksi 13 juuriosoitteesta): "en tiedä, mutta .fi:n nimipalvelimet ovat nämä."

1. .fi:n nimipalvelin (Traficom): "yle.fi:n nimipalvelimet ovat nämä."

1. yle.fi:n nimipalvelin: "www.yle.fi on 13.32.x.x."

unbound muistaa jokaisen välivaiheen. Kun seuraavaksi kysytään `areena.yle.fi`, se kysyy suoraan yle.fi:n nimipalvelimelta, koska juuren ja .fi:n vastaukset ovat jo muistissa.

Haun voi katsoa itse minillä: `dig +trace www.yle.fi` näyttää jokaisen portaan, ja `dig @127.0.0.1 www.yle.fi` kysyy Pi-holelta kuten kotiverkon laite.

**DNS-viesti** on pieni binääriviesti, jossa on tunniste (ID, jolla vastaus yhdistetään kysymykseen), liput, kysymysosa ja vastausosa. Lyhennetty `dig`-tuloste näyttää osat:

```
;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 4211
;; flags: qr rd ra ad              ← vastaus, rekursio pyydetty ja tehty, DNSSEC ok
;; QUESTION SECTION:
;www.yle.fi.            IN  A     ← kysymys: www.yle.fi:n IPv4-osoite
;; ANSWER SECTION:
www.yle.fi.      60     IN  A  13.32.x.x
                 └ TTL sekunteina
```

Tietueita on monta tyyppiä:

| Tietue | Kertoo | Esimerkki tässä palvelussa |
|---|---|---|
| A / AAAA | IPv4- / IPv6-osoite | dns.nxd.fi → kodin julkinen IP |
| CNAME | "kysy tämän nimen sijaan tuota" | *.dns.nxd.fi → dns.nxd.fi |
| NS | domainin nimipalvelimet | nxd.fi → OVH:n palvelimet |
| MX | sähköpostipalvelin | nxd.fi → OVH:n postipalvelin |
| TXT | vapaa teksti | SPF; ACME-haasteen `_acme-challenge` |
| HTTPS (tyyppi 65) | yhteysvihjeet (protokollat, IP-vihjeet) | iPhone kysyy tätä A:n rinnalla |
| PTR | käänteinen haku: IP → nimi | `ip-tag` päättelee IP:n omistajan (esim. operaattori) |

Jokaisella vastauksella on **TTL** (time to live): kuinka monta sekuntia vastauksen saa muistaa. Jos `dns.nxd.fi`:n TTL on 60 ja IP vaihtuu, laitteet, jotka kysyivät juuri ennen vaihtoa, yrittävät vanhaan osoitteeseen vielä enintään minuutin.

Vastauksella on myös tilakoodi:

| Koodi | Merkitys | Missä näkyy |
|---|---|---|
| NOERROR | onnistui (vastaus voi silti olla tyhjä, jos nimellä ei ole kysyttyä tyyppiä) | tavallinen vastaus |
| NXDOMAIN | nimeä ei ole; palvelun nimi tulee tästä | kirjoitusvirhe nimessä |
| SERVFAIL | resolveri ei saanut luotettavaa vastausta | DNSSEC-virhe, nimipalvelin ei vastaa |
| REFUSED | palvelin kieltäytyy | dnsdist: tuntematon profiili tai rajan ylitys |

Estetty nimi saa Pi-holelta vastauksen `0.0.0.0` (tila NOERROR). Laite yrittää yhteyttä olemattomaan osoitteeseen ja epäonnistuu heti, joten mainospaikka jää tyhjäksi eikä sivu jää odottamaan.

Tavallinen DNS kulkee UDP:n portissa 53 salaamattomana. Kuka tahansa verkon varrella (vieras wifi, operaattori) näkee jokaisen kysytyn nimen ja voi jopa vaihtaa vastauksen. Tämän takia palvelu käyttää DoH:ta ja DoT:ta, ja portti 53 on auki vain kotiverkkoon ja VPN:ään.

### EDNS ja ECS

Alkuperäinen DNS-viesti on pieni ja kiinteämuotoinen: UDP-vastaus sai olla enintään 512 tavua, eikä viestiin mahtunut lisätietoja. **EDNS** (Extension Mechanisms for DNS) lisää viestiin laajennusosion, jossa kysyjä kertoo, kuinka suuren vastauksen se ottaa vastaan (nykyään yleensä 1232 tavua), ja jossa voi kulkea numeroituja lisätietoja (optioita). DNSSEC-allekirjoitukset tarvitsevat isomman koon.

Yksi optioista on **ECS** (EDNS Client Subnet, optio 8). Sen alkuperäinen tarkoitus: suuri julkinen resolveri kertoo nimipalvelimelle, mistä verkosta kysyjä tulee, jotta sisällönjakeluverkko voi antaa lähimmän palvelimen osoitteen.

Tässä palvelussa ECS:ää käytetään sisäisenä tunnisteena. Pi-hole näkisi muuten kaikkien kyselyjen tulevan osoitteesta 127.0.0.1 (dnsdist), eikä se osaisi erottaa profiileja. Esimerkki:

```
puhelin ──DoH /dns-a1b2…──> Caddy ──> dnsdist
  dnsdist: polku a1b2… = a3f9c1_liisa, profiili kids
  dnsdist lisää kyselyyn: ECS 10.200.7.3/32
                          ──> Pi-hole
  Pi-hole: asiakas 10.200.7.3 kuuluu ryhmään kids → kids-listat
                          ──> unbound (ilman ECS:ää) ──> internet
```

Pi-hole käsittelee ECS-osoitetta asiakkaan osoitteena ja valitsee ryhmän sen mukaan. Pi-hole ei lähetä ECS:ää eteenpäin unboundille, joten keksitty osoite ei vuoda internetiin.

Saman voi tehdä käsin, mikä on kätevä testi: `dig @127.0.0.1 +subnet=10.200.7.3/32 example.com` kysyy Pi-holelta kuin kyseinen profiili. Esimerkiksi kids-profiilin estojen testaus tehtiin näin.

### DNSSEC

DNSSEC lisää DNS-vastauksiin digitaaliset allekirjoitukset, joten resolveri voi todeta, ettei vastausta ole väärennetty matkalla. Ilman sitä hyökkääjä voisi syöttää resolverille väärän osoitteen (esim. pankin nimelle oma palvelimensa), ja resolveri muistaisi sen TTL:n ajan.

Allekirjoitukset muodostavat ketjun samaa reittiä kuin haku:

```
juuri .        avain on unboundissa valmiina (trust anchor)
   │ allekirjoittaa .fi:n avaimen tiivisteen (DS-tietue)
.fi            
   │ allekirjoittaa nxd.fi:n avaimen tiivisteen (DS)
nxd.fi         
   │ allekirjoittaa omat tietueensa (RRSIG)
dns.nxd.fi A   ← vastaus, jonka aitous voidaan todistaa juureen asti
```

unbound tarkistaa koko ketjun. Jos jokin allekirjoitus ei täsmää, se palauttaa SERVFAIL eikä väärää osoitetta. Onnistuneesti tarkistetussa vastauksessa on lippu `ad` (authenticated data).

Kokeile minillä:

- `dig nxd.fi` → lipuissa `ad`, koska nxd.fi on allekirjoitettu.
- `dig dnssec-failed.org` → `SERVFAIL`. Domain on tarkoituksella rikki allekirjoitettu testejä varten, joten SERVFAIL todistaa, että tarkistus toimii.

Kaikkia domaineja ei ole allekirjoitettu; niiden vastaukset hyväksytään ilman tarkistusta (ei `ad`-lippua). DNSSEC todistaa vastauksen aitouden, mutta ei salaa sitä: salauksen hoitavat DoH ja DoT. Pi-holen oma DNSSEC on pois, koska unbound tekee tarkistuksen.

### Välimuistit

Vastaus voi olla muistissa kolmessa kerroksessa, ja jokainen pitää sen TTL:n ajan.

| Kerros | Muistaa | Tyhjennys |
|---|---|---|
| Laite (puhelin, selain) | viimeisimmät vastaukset, myös 0.0.0.0 | lentokonetila päälle ja pois, selaimen uudelleenkäynnistys |
| Pi-hole | vastaukset kaikille profiileille | `sudo pihole reloaddns` |
| unbound | vastaukset internetistä | `sudo systemctl restart unbound` |

Välimuisti tekee toistuvista kyselyistä millisekunnin mittaisia: ensimmäinen haku `www.yle.fi` voi kestää 50 ms (kolme nimipalvelinta), seuraava alle 1 ms.

Esimerkki siitä, miksi muutos ei näy heti:

1. Klo 12.00 puhelin kysyy `tracker.example`, ja Pi-hole estää sen: `0.0.0.0`. Pi-hole antaa estolle lyhyen TTL:n, mutta selain ja käyttöjärjestelmä voivat pitää vastauksen omassa muistissaan pidempään.
1. Klo 12.01 nimi sallitaan Pi-holessa.
1. Puhelin käyttää yhä muistamaansa vastausta, kunnes sen muisti vanhenee tai se tyhjennetään (lentokonetila).

Myös "nimeä ei ole" (NXDOMAIN) muistetaan (*negatiivinen välimuisti*), joten juuri luotu uusi nimi voi näkyä olemattomana jonkin aikaa.

### Julkisen avaimen salaus ja tiivisteet

Lähes kaikki palvelun suojaus perustuu **avainpariin**: yksityinen avain pysyy omistajalla, julkisen voi jakaa kenelle tahansa. Avaimet liittyvät toisiinsa matemaattisesti, mutta julkisesta ei voi laskea yksityistä. Vertauskuva: julkinen avain on avoin riippulukko, jota kuka tahansa voi käyttää laatikon lukitsemiseen, mutta vain yksityisen avaimen haltija saa lukon auki.

Salaustapoja on kaksi:

| | Symmetrinen | Epäsymmetrinen (avainpari) |
|---|---|---|
| Avaimet | sama avain salaa ja avaa | julkinen ja yksityinen |
| Nopeus | erittäin nopea | hidas |
| Ongelma | avain pitää toimittaa toiselle turvallisesti | ei sovi suurelle datamäärälle |
| Esimerkki | AES, ChaCha20; gpg-salasana | Ed25519, ECDSA, X25519 |

Käytännössä niitä käytetään yhdessä: avainparilla sovitaan yhteinen salaisuus, ja varsinainen data salataan sillä nopeasti symmetrisesti.

Avainparilla tehdään kolmea asiaa:

- **Allekirjoitus:** omistaja allekirjoittaa datan yksityisellä avaimella, ja kuka tahansa voi tarkistaa sen julkisella. Todistaa, kuka datan teki ja ettei sitä ole muutettu.

- **Avainten sopiminen (Diffie–Hellman):** kaksi osapuolta laskee omista avainpareistaan saman yhteisen salaisuuden lähettämättä sitä verkossa. Vertauskuva: kumpikin sekoittaa yhteiseen perusväriin oman salaisen värinsä ja lähettää sekoituksen. Kumpikin lisää saamaansa sekoitukseen vielä oman salaisen värinsä, ja molemmille syntyy sama lopputulos. Salakuuntelija näkee vain sekoitukset eikä pysty erottamaan niistä salaisia värejä.

- **Salaus vastaanottajalle:** data salataan vastaanottajan julkisella avaimella, ja vain yksityisen avaimen haltija saa sen auki.

**Tiiviste** (hash, esim. SHA-256) on datan "sormenjälki": mistä tahansa datasta lasketaan kiinteän mittainen luku (64 heksamerkkiä). Sama data antaa aina saman tiivisteen, mutta pienikin muutos muuttaa sen täysin, eikä tiivisteestä voi palauttaa dataa.

```
sha256("deploy") = b7bd…54ae
sha256("Deploy") = 4c23…0039   ← yksi kirjain eri, täysin eri tiiviste
```

Allekirjoitus tehdään käytännössä datan tiivisteelle. `file-check` tallentaa jokaisen valvotun tiedoston tiivisteen ja huomaa muutoksen vertaamalla.

| Missä | Käyttö |
|---|---|
| TLS (DoH, DoT, HTTPS) | palvelimen varmenne on varmentajan allekirjoittama julkinen avain; istuntoavain sovitaan kättelyssä |
| DNSSEC | jokainen taso allekirjoittaa seuraavan tason avaimen tiivisteen ja omat tietueensa |
| WireGuard | jokaisella laitteella avainpari; palvelin hyväksyy vain tunnetut julkiset avaimet |
| SSH | kirjautuminen avaimella: palvelin tarkistaa, että asiakas pystyy allekirjoittamaan yksityisellä avaimella; GitHubin deploy key toimii samoin |
| iOS-profiili | `nxd_doh.mobileconfig` allekirjoitetaan palvelimen varmenteella |
| Varmuuskopio (age) | salataan julkisella avaimella palvelimella, avataan yksityisellä muualla; palvelimelle murtautuja ei saa vanhoja kopioita auki |
| file-check | SHA-256-tiivisteet tiedostoista |

Käsin otettu varmuuskopio (gpg) käyttää sen sijaan salasanaa (symmetrinen salaus), joten avaaminen vaatii saman salasanan.

### Satunnaiset tunnisteet

Profiilin DoH-polku (`/dns-<16 hex>`), DoT-nimi ja latauspolku ovat satunnaisia. 16 heksamerkkiä on 64 bittiä eli noin 18 triljoonaa (1,8 × 10¹⁹) vaihtoehtoa. Vaikka hyökkääjä kokeilisi miljoona polkua sekunnissa, oikean osuminen veisi keskimäärin satoja tuhansia vuosia, ja palomuurin ja dnsdistin rajat hidastavat kokeilua paljon enemmän. Siksi tunniste toimii salasanana: sen tietävä käyttää profiilia, muut saavat REFUSED tai yhteys katkaistaan. Jos tunniste vuotaa, se vaihdetaan (`rotate-doh-path`, `rotate-download-path`).

### TLS

TLS (Transport Layer Security) salaa yhteyden ja todistaa, että palvelin on se, mikä se väittää olevansa. Se on HTTPS:n, DoH:n ja DoT:n alla. Yhteys alkaa kättelyllä (TLS 1.3):

1. **ClientHello:** laite kertoo tukemansa salausmenetelmät, lähettää oman osuutensa avainten sopimisesta ja ilmoittaa nimen, johon se haluaa yhdistää (**SNI**, Server Name Indication). SNI kulkee salaamattomana, koska palvelimen pitää tietää, minkä varmenteen se näyttää.

1. **ServerHello:** palvelin valitsee menetelmän ja lähettää oman osuutensa. Molemmat laskevat nyt yhteisen istuntoavaimen (Diffie–Hellman), ja loppu kättelystä on salattua.

1. **Varmenne:** palvelin lähettää varmenteensa ja allekirjoittaa kättelyn yksityisellä avaimellaan, mikä todistaa, että avain on sen hallussa.

1. **Tarkistus:** laite tarkistaa, että varmenne on luotetun varmentajan allekirjoittama, voimassa ja koskee kysyttyä nimeä. Sen jälkeen data kulkee salattuna.

Kättely vie yhden edestakaisen matkan. Samalle palvelimelle palaava laite voi jatkaa vanhaa istuntoa (*session resumption*), jolloin uusi yhteys aukeaa nopeammin.

Istuntoavain on joka yhteydellä uusi (*forward secrecy*): vaikka palvelimen yksityinen avain vuotaisi myöhemmin, vanhoja tallennettuja yhteyksiä ei saisi sillä auki.

Mitä verkon varrella (esim. vieras wifi) näkee salatusta yhteydestä:

| Näkyy | Ei näy |
|---|---|
| palvelimen IP ja portti | HTTP-polku (DoH:n profiilitunniste) |
| SNI eli nimi (DoT:ssa profiilin nimi) | DNS-kyselyt ja vastaukset |
| liikenteen määrä ja ajoitus | otsakkeet, sisältö |

Palvelussa TLS puretaan kahdessa paikassa: DoH:n ja profiilien latauksen TLS:n purkaa Caddy, DoT:n TLS:n dnsdist. Caddy katsoo DoT-yhteydestä vain ClientHellon SNI:n ja välittää yhteyden avaamatta sitä (*TLS passthrough*). Siksi dnsdistillä on oma kopio varmenteesta.

Kättelyn voi katsoa itse: `openssl s_client -connect dns.nxd.fi:443 -servername dns.nxd.fi </dev/null` tulostaa varmenneketjun ja sovitun TLS-version.

### Varmenteet ja Let's Encrypt

Varmenne on asiakirja, jossa on nimi (tai nimet), julkinen avain, voimassaoloaika ja varmentajan (CA) allekirjoitus. Vertauskuva: passi, jonka viranomainen on leimannut. Laite luottaa varmenteeseen, jos allekirjoitusketju johtaa juurivarmenteeseen, joka on käyttöjärjestelmän luotettujen listalla:

```
ISRG Root (juuri-CA, puhelimessa valmiina)
   └ allekirjoittaa Let's Encryptin välivarmenteen
        └ allekirjoittaa dns.nxd.fi:n varmenteen (palvelimella)
```

Palvelin lähettää oman varmenteensa ja välivarmenteen, juuri on laitteessa valmiina. Juuren yksityistä avainta säilytetään offline-tilassa, ja päivittäinen allekirjoitus tehdään välivarmentajalla.

Let's Encrypt on ilmainen varmentaja, joka myöntää varmenteet automaattisesti **ACME**-protokollalla. Ennen myöntämistä hakijan pitää todistaa hallitsevansa domainia ratkaisemalla haaste:

| Haaste | Miten | Wildcard |
|---|---|---|
| HTTP-01 | palvelin julkaisee tunnisteen osoitteessa `http://<nimi>/.well-known/acme-challenge/...` | ei |
| DNS-01 | domainiin lisätään TXT-tietue `_acme-challenge.<nimi>` | kyllä |

Palvelu tarvitsee wildcard-varmenteen `*.dns.nxd.fi`, koska jokaisella profiililla on oma DoT-nimi. Siksi Caddy käyttää DNS-01-haastetta:

1. Caddy pyytää Let's Encryptiltä varmennetta nimelle `*.dns.nxd.fi` ja saa haasteen eli satunnaisen merkkijonon.
1. Caddy luo OVH:n API:lla tietueen `_acme-challenge.dns.nxd.fi TXT "<merkkijono>"`.
1. Let's Encrypt kysyy tietueen useasta paikasta maailmalla. Kun arvo täsmää, domainin hallinta on todistettu.
1. Let's Encrypt allekirjoittaa varmenteen, ja Caddy poistaa TXT-tietueen.

Varmenteet ovat voimassa 90 vrk, ja Caddy uusii ne automaattisesti noin 30 vrk ennen loppua. Lyhyt voimassaolo rajaa vahinkoa, jos avain vuotaa. `check` näyttää jäljellä olevat päivät (`Cert · 84d left`).

Wildcard kattaa vain yhden tason: `abc.dns.nxd.fi` kelpaa, mutta `dns.nxd.fi` itse ja `x.abc.dns.nxd.fi` eivät. Siksi `dns.nxd.fi`:llä on oma varmenteensa.

### HTTP, HTTPS ja HTTP/2

HTTP-pyynnössä on metodi (GET hakee, POST lähettää dataa), polku (`/dns-...`), otsakkeet (`Host`, `Content-Type`, ...) ja mahdollinen runko. Vastauksessa on tilakoodi, otsakkeet ja runko. **HTTPS** on HTTP TLS:n sisällä: kaikki, polku mukaan lukien, on salattua; vain palvelimen IP ja SNI näkyvät verkkoon.

```
pyyntö                                    vastaus
POST /dns-a1b2c3d4e5f60718 HTTP/2         HTTP/2 200
Host: dns.nxd.fi                          Content-Type: application/dns-message
Content-Type: application/dns-message
                                          <binäärinen DNS-vastaus>
<binäärinen DNS-kysely>
```

Tilakoodeja, jotka näkyvät `details`-näkymässä:

| Koodi | Merkitys | Tyypillinen syy |
|---|---|---|
| 200 | onnistui | normaali DoH-kysely |
| 308 | pysyvä uudelleenohjaus | HTTP (80) → HTTPS |
| 404 | ei löydy | väärä polku |
| 499 | asiakas sulki yhteyden ennen vastausta | puhelin vaihtoi verkkoa tai luopui kyselystä |
| 502 | taustapalvelu ei vastannut | dnsdist alhaalla tai käynnistymässä |
| 0 | yhteys katkaistiin ennen pyyntöä | Caddy hylkäsi tuntemattoman liikenteen (skannerit) |

**HTTP/1.1** käsittelee yhdessä yhteydessä yhden pyynnön kerrallaan. **HTTP/2** kuljettaa monta pyyntöä rinnakkain samassa yhteydessä (*multiplexing*), joten puhelin voi lähettää sivun latautuessa kymmeniä DNS-kyselyjä yhtä aikaa avaamatta uusia yhteyksiä. Caddy puhuu dnsdistille **h2c**:tä eli HTTP/2:ta ilman TLS:ää, koska yhteys kulkee vain koneen sisällä.

**HTTP/3** käyttää UDP:n päällä kulkevaa QUIC-protokollaa: kättely on nopeampi, ja yhteys säilyy, kun puhelin vaihtaa wifistä mobiiliverkkoon. Caddy tarjoaa HTTP/3:a UDP 443:ssa ja kertoo siitä jokaisessa HTTPS-vastauksessa otsakkeella `alt-svc: h3=":443"`. Selain kokeilee HTTP/3:a seuraavalla kerralla ja palaa HTTP/2:een, jos UDP ei pääse läpi. iPhonen ja macOSin DoH-profiilit käyttivät mittauksessa 4.11.2026 HTTP/2:ta (Caddyn lokissa `HTTP/2.0`), kun HTTP/3 ei vielä ollut käytössä. Caddy välittää kyselyn dnsdistille samalla tavalla protokollasta riippumatta, joten profiilin tunnistus ja rajat toimivat samoin.

### DoH ja DoT

DoH ja DoT ovat sama DNS-viesti salatun yhteyden sisällä. Ero on siinä, miten viesti pakataan.

|  | DoH (DNS over HTTPS) | DoT (DNS over TLS) |
|---|---|---|
| Portti | 443, sama kuin verkkosivuilla | 853, oma porttinsa |
| Kuljetus | HTTP-pyyntö, DNS-viesti rungossa | TLS-yhteys, DNS-viesti suoraan (pituus + viesti) |
| Profiilin tunniste | polku `/dns-<hex>`, salattu | nimi `<hex>.dns.nxd.fi`, näkyy SNI:ssä |
| Asiakkaat | iPhone- ja macOS-profiili, selaimet | Androidin Yksityinen DNS |
| Estettävyys | vaikea, näyttää tavalliselta verkkoliikenteeltä | helppo, portti 853 on tunnistettava |

DoH-kysely voidaan lähettää kahdella tavalla:

- **POST:** DNS-viesti kulkee pyynnön rungossa (esimerkki edellä). Runko ei päädy Caddyn lokiin.
- **GET:** DNS-viesti on koodattu osoitteeseen, esimerkiksi `/dns-a1b2…?dns=AAABAAABAAAAAAAAA3d3dwN5bGUCZmkAAAEAAQ`. Merkkijono on base64url-koodattu DNS-kysely, josta kysytty nimi (`www.yle.fi`) on helppo purkaa. GET toimii HTTP-välimuistien kanssa.

Mittauksessa 4.11.2026 Caddyn lokin DoH-kyselyt tulivat GETinä (HTTP/2, ilman User-Agent-otsaketta); palvelun DoH-asiakkaat ovat iOS- ja macOS-profiileja. Siksi Caddyn lokiasetuksessa on suodatin (`format filter`, `request>uri query { delete dns }`), joka poistaa `dns`-parametrin ennen kuin rivi kirjoitetaan. Lokiin jää polku (profiilin tunniste) ja IP, ei kysyttyä nimeä.

Androidin Yksityinen DNS hyväksyy vain nimen, ei polkua, joten DoT:ssa profiili tunnistetaan nimestä. Laite yhdistää osoitteeseen `<hex>.dns.nxd.fi:853`, nimi selviää CNAME:n kautta osoitteeksi `dns.nxd.fi`, ja nimi kulkee ClientHellon SNI:ssä. iPhone tukee molempia, mutta iOS-profiili käyttää DoH:ta, koska polku on salattu.

Laite pitää yhteyden auki ja lähettää sen kautta peräkkäiset kyselyt. Siksi `details` näyttää DoT:lle yhteyksiä (`97 conns`) eikä kyselyjä: yhdessä yhteydessä voi kulkea satoja kyselyjä.

### Reverse proxy ja TCP-proxy

**Reverse proxy** ottaa yhteyden vastaan asiakkaan puolesta ja välittää pyynnön taustapalvelulle, joka ei itse näy internetiin. Asiakas näkee vain proxyn. Vertauskuva: vastaanottovirkailija, joka ottaa kaikki vieraat vastaan ja ohjaa heidät oikeaan huoneeseen, mutta käännyttää tuntemattomat ovelta. Näin yksi ovi voi hoitaa varmenteet, suodattaa roskaliikenteen ja jakaa pyynnöt eri taustapalveluille.

Proxy voi toimia kahdella tasolla:

- **Sovellustaso (layer 7):** proxy ymmärtää protokollan (HTTP), purkaa TLS:n ja voi päättää polun tai otsakkeiden perusteella. Caddy tekee näin DoH:lle:

  ```
  sisään:  POST /dns-a1b2c3d4e5f60718      (puhelimelta, TLS)
  ulos:    POST /dns-query                  (dnsdistille, h2c)
           X-Orig-Path: /dns-a1b2c3d4e5f60718
  ```

  Väärän muotoinen polku (esim. `/wp-login.php`) ei pääse dnsdistille asti, vaan Caddy katkaisee sen.

- **Kuljetustaso (layer 4):** proxy siirtää TCP-yhteyden tavu tavulta ymmärtämättä sisältöä. Caddyn layer4-lisäosa tekee näin DoT:lle: se kurkistaa vain TLS:n ClientHellon SNI-nimen, ja jos nimi on muotoa `<hex>.dns.nxd.fi`, se ohjaa salatun yhteyden dnsdistille. Muut nimet katkaistaan.

### PROXY-protokolla

Kun Caddy välittää yhteyden dnsdistille, dnsdist näkee yhteyden tulevan osoitteesta 127.0.0.1. Asiakkaan oikea IP katoaisi, eikä IP-raja tai lokit toimisi. **PROXY-protokolla** (versio 2) ratkaisee tämän: Caddy kirjoittaa jokaisen välitettävän yhteyden alkuun pienen otsakkeen, jossa on asiakkaan alkuperäinen IP ja portti, ja dnsdist lukee sen ennen varsinaista dataa.

Versio 2 on binäärinen, mutta sisältö vastaa version 1 tekstiriviä:

```
PROXY TCP4 203.0.113.25 127.0.0.1 51234 8853
           └ asiakas     └ kohde   └ portit
<sen jälkeen varsinainen TLS-yhteys>
```

Molempien päiden pitää olla samaa mieltä otsakkeesta: jos vain toinen käyttää sitä, toinen tulkitsee datan väärin ja yhteys katkeaa. dnsdist kuuntelee vain osoitteessa 127.0.0.1, joten ulkopuolinen ei voi lähettää sille väärennettyä otsaketta.

### Token bucket

Token bucket (polettiämpäri) on tavallinen tapa rajoittaa nopeutta. Jokaisella rajoitettavalla (IP, profiili, account) on ämpäri, johon tulee tasaisesti `qps` polettia sekunnissa ja johon mahtuu enintään `2 × qps`. Jokainen kysely vie yhden poletin; tyhjästä ämpäristä kysely hylätään (REFUSED).

Esimerkki, profiilin raja 40 qps (ämpäriin mahtuu 80):

| Hetki | Tapahtuma | Ämpärissä |
|---|---|---|
| 0,0 s | levossa, ämpäri täynnä | 80 |
| 0,1 s | sivu latautuu: 120 kyselyä | 80 menee läpi, 40 saa REFUSED → 0 |
| 1,1 s | sekunnissa on tullut 40 uutta | 40 |
| 1,2 s | selain yrittää hylätyt uudelleen: 40 kyselyä | kaikki läpi → 0 |
| 3,1 s | kaksi sekuntia levossa | 80 (täynnä) |

Täysi ämpäri sallii siis lyhyen ryöpön, mutta pitkällä aikavälillä nopeus ei ylitä `qps`-arvoa. Tavallinen käyttö ei koskaan tyhjennä ämpäriä; jatkuva ylitys tarkoittaa yleensä jumittunutta sovellusta tai väärinkäyttöä.

dnsdistissä profiilien ja accountien ämpärit ovat Lua-koodissa muistissa, avaimena profiilin tai accountin tunnus; IP-raja on oma sääntönsä ennen niitä. Kyselyn pitää saada poletti jokaisesta ämpäristä, jota se koskee (IP, profiili, account).

### NAT, porttiohjaus ja DynHost

Kodilla on operaattorilta yksi julkinen IPv4-osoite. Kotiverkon laitteilla on sisäiset osoitteet (192.168.x.x), joita internet ei näe. Reititin hoitaa välin **NAT**:lla (Network Address Translation): lähtevä liikenne näyttää tulevan julkisesta osoitteesta, ja reititin muistaa taulukossa, mille sisäiselle laitteelle vastaukset kuuluvat.

```
sisäinen                    reititin muuttaa       internet näkee
192.168.0.42:50001  ──>     198.51.100.7:61001  ──>  yle.fi
vastaus 61001       ──>     taulukosta: .0.42:50001
```

Internetistä alkavaa yhteyttä reititin ei osaa ohjata minnekään, koska taulukossa ei ole riviä. Siksi tarvitaan **porttiohjaus**: TCP 80, 443 ja 853 sekä UDP 443 ja 51820 → mini (192.168.0.99). Kaikki muut portit päättyvät reitittimeen.

Kun kotiverkon laite käyttää DoH-profiilia, se yhdistää julkiseen osoitteeseen, ja reititin kääntää yhteyden takaisin sisäverkkoon miniin (*NAT loopback* eli hairpin). Siksi profiili toimii samalla tavalla kotona ja muualla.

Operaattori voi vaihtaa julkisen IP:n (huolto, reitittimen uudelleenkäynnistys). **Dynaaminen DNS** (OVH:n DynHost) päivittää nimen osoittamaan uuteen IP:hen:

1. Klo 03.12 operaattori vaihtaa IP:n 198.51.100.7 → 198.51.100.81. Laitteet yrittävät yhä vanhaan osoitteeseen, ja DNS lakkaa toimimasta.
1. Klo 03.15 `ovh-dyn.sh` lähettää OVH:lle päivityksen, ja vastaus on `good 198.51.100.81` (kirjataan myös `journalctl -t ovh-dyn`).
1. Kun laitteiden muistama vanha vastaus vanhenee (TTL), ne löytävät uuden osoitteen.

Katko kestää siis enintään 5 minuuttia plus TTL. VPS:llä IP on kiinteä, joten tätä ei tarvita.

### Palomuuri

Linuxin palomuuri on ytimen pakettisuodatin (netfilter, käyttöliittymänä iptables/nftables). Jokainen paketti kulkee sääntöketjun läpi: **INPUT** (koneelle tuleva), **OUTPUT** (koneelta lähtevä) ja **FORWARD** (koneen läpi kulkeva, esim. VPN). Ensimmäinen osuva sääntö ratkaisee, ja lopuksi sovelletaan oletusta (sisääntulevalle: pudota).

**ufw** on sen yksinkertaistettu hallinta: perussäännöt (sallitut portit) asetetaan ufw-komennoilla, tarkemmat säännöt tiedostoihin `/etc/ufw/before.rules` ja `before6.rules`. `sudo ufw status numbered` listaa säännöt.

Palomuuri on **tilallinen** (conntrack): se seuraa avattuja yhteyksiä. Esimerkki:

- unbound kysyy .fi:n nimipalvelimelta (lähtevä, sallittu). Vastaus tulee takaisin ja pääsee sisään, koska se kuuluu jo avattuun yhteyteen. Erillistä sääntöä ei tarvita.
- Tuntematon kone yrittää yhdistää porttiin 22 (SSH) internetistä. Yhteys on uusi, eikä sääntö salli sitä, joten paketti pudotetaan hiljaa. Kotiverkosta sama yhteys sallitaan.

Palvelussa käytetään kolmea tarkempaa sääntötyyppiä:

- **Rinnakkaisraja:** yhdeltä lähde-IP:ltä enintään 200 samanaikaista yhteyttä porttiin 80, 443 ja 853.

- **Tahtiraja:** yhdeltä lähde-IP:ltä enintään 120 uutta yhteyttä minuutissa. Tavallinen laite pitää muutaman yhteyden auki, joten raja koskee lähinnä skannereita.

- **Omistajasääntö (owner-match):** lähtevä liikenne rajataan prosessin käyttäjän mukaan. `_dnsdist` saa puhua vain koneen sisällä; jos dnsdist yrittäisi yhteyttä ulos (esim. murron jälkeen), yritys pudotetaan ja kirjataan merkinnällä `[DNSDIST-OUT]`.

Pudotetut paketit kirjataan journaldiin, ja `details` sekä `live` näyttävät ne. Rivit `[UFW AUDIT]` ja `[UFW ALLOW]` ovat tavallisia lokimerkintöjä sallitusta liikenteestä, eivät virheitä.

### WireGuard

WireGuard on VPN, joka tekee laitteen ja minin välille salatun tunnelin (UDP 51820). Tunnelin sisällä laitteella on osoite 10.233.34.x, ja se on kuin kotiverkossa: SSH ja Pi-holen hallinta toimivat, vaikka ne eivät näy internetiin. PiVPN on apuohjelma, joka luo asiakkaat ja niiden asetukset (`pivpn -l` listaa laitteet).

WireGuardissa ei ole käyttäjätunnuksia eikä salasanoja. Jokaisella laitteella on oma avainpari, ja palvelin hyväksyy vain asetuksiinsa lisätyt julkiset avaimet. Asiakkaan asetuksissa on kolme olennaista kohtaa:

```
[Interface]
PrivateKey = <laitteen yksityinen avain>
Address    = 10.233.34.2/24      ← laitteen osoite tunnelissa
[Peer]
PublicKey  = <minin julkinen avain>
Endpoint   = dns.nxd.fi:51820    ← mihin tunneli muodostetaan
AllowedIPs = …                   ← mitkä osoitteet kulkevat tunnelin kautta
```

Tuntemattomaan pakettiin WireGuard ei vastaa lainkaan, joten porttiskanneri ei edes näe palvelua. Syy: kättelyn ensimmäisessä paketissa on tarkistuskenttä, joka lasketaan minin julkisesta avaimesta. Avain on vain asiakkaiden asetuksissa, joten skanneri ei pysty tekemään kelvollista pakettia, ja mini hylkää sen hiljaa. Kelvollisesta paketista mini avaa lähettäjän julkisen avaimen ja vastaa vain, jos avain on sen asetuksissa. Yksityinen avain ei kulje verkossa koskaan; sillä vain todistetaan, että avain on hallussa. Toisin kuin Caddy, joka joutuu näyttämään varmenteensa jokaiselle, WireGuard ei paljasta todentamattomalle liikenteelle mitään. Aktiivinen yhteys uusii kättelynsä noin 2 minuutin välein (näkyy `details`-näkymässä viimeisimpänä kättelynä). Jos laite katoaa, sen julkinen avain poistetaan (`pivpn -r <nimi>`), eikä laite pääse enää sisään. Jos laitteella oli myös SSH-avain, se poistetaan lisäksi tiedostosta `~/.ssh/authorized_keys`; WireGuard ja SSH ovat eri avaimia. Muiden laitteiden avaimia ei tarvitse vaihtaa, koska jokaisella laitteella on oma avainparinsa. Kadonneella laitteella oli vain minin julkinen avain, eikä se riitä yksin mihinkään.

### Linuxin palvelut, oikeudet ja lokit

| Osa | Tehtävä |
|---|---|
| systemd | käynnistää palvelut (caddy, dnsdist, pihole-FTL, unbound) ja käynnistää ne uudelleen, jos ne kaatuvat. Asetuksia täydennetään lisätiedostoilla (*drop-in*) kansioissa `<palvelu>.service.d/`, esim. dnsdistin käyttäjä ja Caddyn ympäristömuuttujat |
| systemd-ajastimet | ajavat tehtäviä kellonajan mukaan (`backup-disk.timer`, `save-admin-log.timer`); `systemctl list-timers` |
| cron | vanhempi ajastin; omat tehtävät tiedostossa /etc/cron.d/nxd (ks. alla) |
| journald | järjestelmän keskitetty loki (palvelut, ydin, palomuuri); säilytys 1 vrk |
| logrotate | kierrättää lokitiedostot ja poistaa vanhat |
| log2ram | pitää `/var/log`:n muistissa ja kopioi sen levylle kerran vuorokaudessa, jotta SSD kuluu vähemmän |
| unattended-upgrades | asentaa Debianin tietoturvapäivitykset automaattisesti |

Drop-in-esimerkki: Caddyn alkuperäistä palvelutiedostoa ei muokata (paketin päivitys korvaisi sen), vaan lisäasetus tulee omaan tiedostoonsa, joka luetaan perään:

```
/etc/systemd/system/caddy.service.d/admin.conf
[Service]
RuntimeDirectory=caddy        ← systemd luo /run/caddy käynnistyksessä
RuntimeDirectoryMode=0700
```

Muutoksen jälkeen `sudo systemctl daemon-reload` lukee tiedostot uudelleen.

**cron-rivi** on muotoa minuutti, tunti, kuukaudenpäivä, kuukausi, viikonpäivä, käyttäjä ja komento. `*` tarkoittaa "joka", pilkku luetteloa ja `*/5` "joka viides":

```
40 5,11,17,23 * * * root /usr/local/bin/pihole -g >/dev/null 2>&1
│  │           │ │ │ │    └─ komento; tuloste heitetään pois
│  │           │ │ │ └─ käyttäjä (vain /etc/cron.d-tiedostoissa)
│  │           └─┴─┴─ joka päivä, joka kuukausi, joka viikonpäivä
│  └─ tunnit 5, 11, 17 ja 23
└─ minuutti 40
```

cron ajaa komennot suppealla `PATH`-muuttujalla (`/usr/bin:/bin`), joten esimerkiksi `/usr/local/bin`-kansion ohjelmat (pihole) kirjoitetaan koko polulla; muuten ajo epäonnistuu hiljaa. Kellonajat ovat palvelimen paikallista aikaa. Ajastukset ovat repossa (`dns/cron/nxd`), ja deploy vie ne paikalleen.

**Paketit ja ulkopuoliset repot.** Ohjelmat asennetaan apt:lla Debianin repoista, joihin tietoturvapäivitykset tulevat automaattisesti. Jos Debianin versio on liian vanha, käytetään valmistajan omaa repoa (dnsdist: PowerDNS; tuleva Node: NodeSource). Siihen tarvitaan kolme asiaa:

| Osa | Esimerkki (dnsdist) | Tehtävä |
|---|---|---|
| allekirjoitusavain | `/etc/apt/keyrings/dnsdist-21-pub.asc` | apt hyväksyy vain paketit, jotka on allekirjoitettu tällä avaimella; avaimen sormenjälki tarkistetaan haettaessa |
| lähde | `/etc/apt/sources.list.d/dnsdist-21.list` (`signed-by=` sitoo lähteen avaimeen) | mistä paketit haetaan |
| pinnaus | `/etc/apt/preferences.d/dnsdist-21` (`Pin-Priority: 600`) | kun sama paketti on kahdessa repossa, korkeampi prioriteetti voittaa (Debianin oletus on 500), joten apt ottaa dnsdistin valmistajalta |

`apt-cache policy dnsdist` näyttää asennetun version, ehdokkaan ja repojen prioriteetit. unattended-upgrades asentaa oletuksena vain Debianin omat päivitykset; valmistajan repo pitää sallia erikseen (`/etc/apt/apt.conf.d/52unattended-dnsdist`), muuten sen tietoturvakorjaukset jäävät asentumatta. Lähde, pinnaus ja unattended-sallinta ovat repossa kansiossa `dns/apt/`.

Hyödyllisiä lokikomentoja:

| Komento | Näyttää |
|---|---|
| `journalctl -u dnsdist -n 50` | palvelun 50 viimeistä riviä |
| `journalctl -u caddy --since "10 min ago"` | aikarajattu loki |
| `journalctl -t ovh-dyn` | rivit tietyllä tunnisteella |
| `journalctl -p warning` | vain varoitukset ja virheet |
| `journalctl -f` | uudet rivit reaaliajassa |

**Oikeudet.** Jokaisella tiedostolla on omistaja, ryhmä ja oikeudet kolmelle taholle: omistaja, ryhmä ja muut. Oikeudet merkitään numeroilla (4 = luku, 2 = kirjoitus, 1 = suoritus, laskettuna yhteen):

| Merkintä | Omistaja | Ryhmä | Muut | Esimerkki |
|---|---|---|---|---|
| 600 | luku + kirjoitus | – | – | salaiset tiedostot, esim. `/etc/caddy/ovh.env` |
| 640 | luku + kirjoitus | luku | – | `users.lua`: root kirjoittaa, ryhmä `_dnsdist` lukee |
| 644 | luku + kirjoitus | luku | luku | tavallinen asetustiedosto |
| 750 | kaikki | luku + pääsy | – | `data`-kansio |
| 755 | kaikki | luku + suoritus | luku + suoritus | skriptit |

Palvelut ajetaan omina käyttäjinään (esim. `_dnsdist`, `caddy`, `unbound`), joten yhden palvelun murto ei anna pääsyä muiden tiedostoihin. Esimerkiksi dnsdist voi lukea `users.lua`:n mutta ei muuttaa sitä, eikä se näe Caddyn OVH-avainta lainkaan.

**Miten oikeudet luetaan.** `ls -l` näyttää oikeudet kirjaimina ja `stat` numeroina:

```
$ ls -l /opt/nxd/dns/data/users.lua
-rw-r----- 1 root _dnsdist 2048 Nov  9 12:00 users.lua
│└┬┘└┬┘└┬┘   └┬─┘ └──┬───┘
│ │  │  │     │      └─ ryhmä
│ │  │  │     └─ omistaja
│ │  │  └─ muut: ---  ei mitään              → 0
│ │  └─ ryhmä:  r--  luku                    → 4
│ └─ omistaja:  rw-  luku + kirjoitus        → 6 (4+2)
└─ tyyppi: - tiedosto, d kansio, l linkki

$ stat -c '%a %U:%G %n' /opt/nxd/dns/data/users.lua
640 root:_dnsdist /opt/nxd/dns/data/users.lua
```

Esimerkki `users.lua` (640, root:_dnsdist):

| Kuka | Mitä saa | Miksi |
|---|---|---|
| root (skriptit sudolla) | lukea ja muuttaa | omistaja: `rw-` |
| dnsdist (`_dnsdist`, ryhmän jäsen) | vain lukea | ryhmä: `r--`; dnsdist ei voi lisätä itselleen käyttäjiä |
| kaikki muut (Caddy, Pi-hole, unbound, oma käyttäjäsi ilman sudoa) | ei mitään, ei edes lukea | muut: `---` |

Jos oikeudet olisivat `644`, jokainen koneen käyttäjä ja palvelu voisi lukea tiedoston. Siinä ovat kaikkien profiilien DoH-polut ja DoT-nimet, eli käytännössä jokaisen käyttäjän "salasana". Murto mihin tahansa palveluun (esim. Pi-holen web-käyttöliittymä) paljastaisi ne kaikki. Siksi salaiset tiedostot ovat aina `600` tai `640`, ei koskaan `644`.

**Kansioissa** kirjaimet tarkoittavat eri asioita: `r` = saa listata sisällön, `w` = saa luoda ja poistaa tiedostoja, `x` = saa mennä kansioon ja avata siellä olevia tiedostoja. `data`-kansio on `750`: ryhmä `_dnsdist` pääsee sisään lukemaan, muut eivät näe edes tiedostojen nimiä. Ilman kansion `x`-oikeutta tiedoston omat oikeudet eivät auta.

**Komennot:**

| Komento | Tekee |
|---|---|
| `sudo chmod 640 <tiedosto>` | asettaa oikeudet |
| `sudo chown root:_dnsdist <tiedosto>` | vaihtaa omistajan ja ryhmän |
| `sudo -u _dnsdist cat <tiedosto>` | kokeilee, pystyykö palvelun käyttäjä lukemaan |
| `id _dnsdist` | näyttää käyttäjän ryhmät |
| `sudo find /opt/nxd -perm -o+r -type f` | listaa tiedostot, joita kaikki voivat lukea |

Repon tiedostoissa oikeudet ja omistajat on kirjattu manifestiin, ja `deploy` asettaa ne; se myös huomaa, jos palvelimella oikeudet ovat muuttuneet (`deploy status`). Data-tiedostot (`users.lua`, `limits.lua`) eivät ole repossa; niiden oikeudet asetetaan asennuksessa (ks. Siirto uudelle koneelle), ja jos dnsdist ei käynnisty virheellä Permission denied, ne tarkistetaan `stat`-komennolla.

## Tiedostot

### Skriptit ja data (/opt/nxd/dns/)

| Polku | Sisältö |
|---|---|
| `config.env` | `DOMAIN` |
| `scripts/users/` | account-, käyttäjä-, profiili-, rate-limit-, rotate-, update- ja sync-skriptit, usage |
| `scripts/check/` | check, details, check-ports, reset-logs, why |
| `scripts/system/` | varmuuskopiot, update-caddy, sync-dnsdist-cert, ovh-dyn.sh, trim-caddy-log, save-admin-log, file-check, live, ip-tag, commands, julkisen sivun skriptit ja pohja (build-public-page, public-page, public-stats), safesearch-update.sh |
| `scripts/lib/` | yhteiset apuskriptit: check-osat, Pi-hole-asiakas (`pihole-client.sh`), käyttäjänimen tulkinta (`resolve-user.inc`), live-näkymän turvarivit, rajaylitysten laskenta (ratelimit.inc) |
| `data/users.lua` | profiilit (root:_dnsdist 640) |
| `data/accounts.lua` | accountit (root 640, dnsdist ei lue) |
| `data/limits.lua` | rajat (root:_dnsdist 640) |
| `data/safesearch.lua` | SafeSearch-IP:t (root 644) |
| `data/pihole-api.pass` | Pi-holen sovellussalasana (root 600) |
| `data/profiles/` | iOS-profiilien UUIDt |
| `backup-recipient.txt` | age-julkinen avain |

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
| `/etc/systemd/journald.conf.d/size.conf` | journal 1 vrk |
| `/etc/logrotate.d/pihole`, `admin-audit` | lokien kierto |
| `/etc/log2ram.conf` | RAM-lokit 256 MB |
| `/etc/tmpfiles.d/dnsdist-stats.conf` | luo `/run/dnsdist` ja `/var/lib/nxd-stats` (`_dnsdist`, 0750) |

### Muut

| Polku | Mitä |
|---|---|
| `/usr/local/bin` | komennot (linkit skripteihin) |
| `/usr/local/sbin` | `*.sh`-linkit cronille ja skripteille |
| `/srv/profile/<p-...>/` | ladattavat iOS-profiilit |
| `/srv/public-built/`, `/srv/public-root/` | julkinen sivu: rakennettu ja julkaistu |
| `/var/lib/caddy/` | varmenteet |
| `/var/lib/admin-audit/` | `auth.log`, `files.log`, `backup.status` |
| `/var/log/caddy/`, `/var/log/ovh-dyn.log` | Caddyn pääsyloki, DynHost-loki |
| `/run/dnsdist/ratelimit.stats` | rajaylitysten laskurit |
| `/var/lib/nxd-stats/*.stats` | kyselyjen päiväsummat (dnsdist kirjoittaa, `trim-stats` siivoaa) |
| `/run/nxd-public/stats.json` | julkisen sivun tilastot (`public-stats.sh` minuutin välein, muistissa) |
| `/usr/local/src/pivpn` | PiVPN:n skriptit (git-klooni; `/opt/pivpn` ja `/usr/local/bin/pivpn` ovat linkkejä tänne) |
| `/mnt/backup` | USB-levyn liitoskohta varmuuskopion ajaksi |
| `/opt/nxd/repo` | git-repon klooni (vain luku), josta deploy kopioi tiedostot |
| `/etc/cron.d/nxd` | omat ajastukset (repossa dns/cron/nxd) |
| `/var/lib/nxd-deploy/, /var/log/nxd-deploy.log` | deployn tila (viimeisin commit, edelliset tiedostot) ja loki |
| `/root/.ssh/nxd-deploy, /root/.ssh/config` | GitHubin deploy-avain (vain luku) ja sen käyttö |
