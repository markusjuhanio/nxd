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
| Pi-hole (FTL) | valitsee estolistat ECS-osoitteen ryhmän mukaan, estää (0.0.0.0), tilastot profiileittain; myös kotiverkon DNS ja DHCP |
| unbound | hakee vastaukset itse juuripalvelimista alkaen ja tarkistaa DNSSEC-allekirjoitukset |
| WireGuard (PiVPN) | VPN ylläpitoon (SSH ja Pi-holen hallinta vain sen tai kotiverkon kautta) |
| ufw | palomuuri: sallitut portit, yhteysrajat per IP, dnsdistin lähtevän liikenteen esto |
| OVH | domain nxd.fi, DNS-vyöhyke ja DynHost (kodin vaihtuva IP) |

**Portit internetiin:** TCP 80 (Caddy ohjaa HTTPS:ään), TCP 443 (DoH, profiilien lataus, julkinen sivu), TCP 853 (DoT) ja UDP 51820 (WireGuard). Reititin ohjaa nämä miniin; muut portit päättyvät reitittimeen. Palomuuri (ufw) päästää kotiverkosta (192.168.0.0/24) ja VPN-liitännästä (wg0) kaikki portit, joten SSH (22) ja Pi-holen hallinta toimivat vain niistä eivätkä näy internetiin. Lisäksi auki ovat UDP 67 ja 68 DHCP:lle kotiverkon liitännässä sekä portti 53 VPN-liitännässä (DNS VPN-laitteille).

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
        protocols h1 h2                  # ei HTTP/3 (UDP 443 kiinni)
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
    log { ... roll_keep_for 24h }

    @doh path_regexp ^/dns-[0-9a-f]+$
    handle @doh {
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
        header Content-Type application/x-apple-aspen-config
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

Caddy käyttää ensimmäistä `handle`-lohkoa, jonka ehto (matcher) osuu; viimeinen `handle { abort }` ottaa kaiken muun. `abort` sulkee yhteyden vastaamatta mitään, joten skanneri ei näe edes HTTP-virhekoodia. Wildcard-lohko on olemassa vain, jotta Caddy hankkii varmenteen `*.dns.nxd.fi`; sama varmenne kopioidaan dnsdistille DoT:ta varten. Polkujen hex-osan pituutta ei ole rajattu.

### dnsdist

dnsdist on DNS-kuormantasaaja ja -suodatin (PowerDNS). Sen asetukset (`/etc/dnsdist/dnsdist.conf`) ovat Lua-ohjelmaa, joten profiilin tunnistus ja rajat ovat tavallista koodia. Se ajetaan käyttäjänä `_dnsdist` (systemd `override.conf`), ja palomuuri estää sitä ottamasta yhteyttä koneen ulkopuolelle.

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

### Pi-hole

Pi-holen ydin on **pihole-FTL**: DNS-palvelin (dnsmasqin pohjalta), joka tarkistaa nimet listoja vasten, pitää välimuistia ja kirjaa kyselyt tietokantaan. Web-käyttöliittymä ja API ovat hallintaa varten, ja niihin pääsee vain kotiverkosta tai VPN:stä.

- **Gravity** lataa estolistat ja kokoaa ne tietokantaan `/etc/pihole/gravity.db` (sunnuntaisin klo 04:36 tai `sudo pihole -g`).

- **Ryhmät** määräävät, mitkä listat ja omat säännöt ovat käytössä. **Asiakkaat** (clients) ovat IP-osoitteita, tässä profiilien ECS-osoitteita, ja jokainen kuuluu ryhmään. Skriptit luovat asiakasrivin jokaiselle profiilille (kommenttina käyttäjä/profiili); `sync-pihole-clients` korjaa rivit.

- **API:** skriptit käyttävät Pi-holen API:a sovellussalasanalla (`data/pihole-api.pass`, root 600; apuskripti `lib/pihole-client.sh`). Sovellussalasana ohittaa 2FA:n tarkoituksella. Ryhmien ja listojen massamuutokset tehdään suoraan SQL:llä: `sudo pihole-FTL sqlite3 /etc/pihole/gravity.db "..."`.

- **Asetukset:** kyselyhistoria 1 vrk (`database.maxDBdays 1`), Pi-holen oma DNSSEC pois (unbound validoi), tekstiloki tyhjenee keskiyöllä (`/etc/logrotate.d/pihole`: daily, rotate 0; tarkista Pi-holen päivityksen jälkeen). Pi-hole v6 ei näytä asiakasnimeä kyselylokissa, joten profiilikohtainen kulutus katsotaan komennolla `usage`.

### unbound

unbound on rekursiivinen resolveri, joka kuuntelee vain osoitetta 127.0.0.1:5335 ja jota käyttää vain Pi-hole. Se validoi DNSSECin. Kovennukset (`/etc/unbound/unbound.conf.d/hardening.conf`): `hide-identity` ja `hide-version` (ei paljasta itseään), `qname-minimisation` (kertoo kullekin nimipalvelimelle vain sen osan nimestä, jonka se tarvitsee) ja `harden-below-nxdomain` (olemattoman nimen alinimetäkin pidetään olemattomina). Pi-hole ei välitä ECS-kenttää unboundille, joten profiilien osoitteet eivät päädy internetiin.

## Tietomalli

Malli on kolmitasoinen: **account → käyttäjä → profiili**. Suodatus ja tunnistus tapahtuvat profiilin tasolla; käyttäjä ja account kokoavat profiileja rajoja ja hallintaa varten.

| Taso | Mikä | Tunniste | Tiedosto |
|---|---|---|---|
| Account | asiakas, esim. perhe; yhteyssähköposti, enimmäismäärät (oletus 5 käyttäjää, 20 profiilia), yhteinen nopeusraja (oletus 80 qps) | lyhyt id, esim. `a3f9c1` | `data/accounts.lua` (vain skriptit) |
| Käyttäjä | henkilö accountin alla; nopeusraja per profiili (oletus 40 qps) | `<account>_<nimi>`, esim. `a3f9c1_liisa` | `data/users.lua`, `data/limits.lua` |
| Profiili | yksi suodatusasetus: `default`, `ads`, `security`, `kids` tai `none` | käyttäjä + profiilin nimi | `data/users.lua` |

- Alaviiva on varattu erottimeksi, joten se ei ole sallittu account- eikä käyttäjänimissä. Komennot hyväksyvät pelkän nimen (`liisa`), jos se on yksikäsitteinen; `del-user` vaatii aina koko tunnuksen.

- `add-user` luo automaattisesti profiilit `default` ja `none`. Muut lisätään komennolla `add-profile`. Määrärajan täytyttyä luonti kieltäytyy. Viimeistä profiilia ei voi poistaa, eikä accountia ennen sen käyttäjiä.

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
| kids | kids | kuten default + aikuissisältö, uhkapelit, huumeet, piraattisivut, DNS/VPN-ohitukset; lisäksi SafeSearch |
| none (ja tuntematon) | none | ei mitään |

Pi-holen sisäänrakennettu ryhmä `Default` (id 0) vastaa profiilia `default`. Kotiverkon laitteet kuuluvat myös siihen.

### Estolistat

| Lista | Estää | Ryhmät |
|---|---|---|
| Hagezi PRO | mainokset, seuranta | Default, ads, kids |
| OISD Big | mainokset, seuranta (toinen lähde) | Default, ads, kids |
| Hagezi Pop-Up Ads | ponnahdusmainokset | Default, ads, kids |
| Perflyst SmartTV | älytelevisioiden seuranta | Default, ads, kids |
| Hagezi TIF | haittaohjelmat, kalastelu (uhkatieto) | Default, security, kids |
| Hagezi Fake | valekaupat, huijaukset | Default, security, kids |
| URLhaus | haittaohjelmien jakelu | Default, security, kids |
| Hagezi NSFW | aikuissisältö | kids |
| Hagezi Gambling | uhkapelit | kids |
| Hagezi nosafesearch | hakukoneet ilman SafeSearchia | kids |
| Hagezi DoH/VPN/Proxy Bypass | DNS-, VPN-, Tor- ja proxypalvelut | kids |
| Blocklist Project drugs | huumeet | kids |
| Blocklist Project piracy | piraattisivut | kids |

Gravity päivittää listat sunnuntaisin. Yhteensä noin 3,4 miljoonaa riviä (noin 2,9 miljoonaa eri nimeä). Lisenssit: Hagezi ja OISD GPLv3, Blocklist Project Unlicense; tarkistettava ennen maksullista palvelua.

Uusi lista liitetään Pi-holessa oletuksena ryhmään Default, joten pelkän kids-listan kohdalla Default poistetaan ja oikea ryhmä lisätään. Lopuksi `sudo pihole -g`.

**Omat listat.** `fi-scam` sisältää suomalaisiin kohdistuvia huijaus- ja kalastelusivuja (pankit, Posti, Kela, Traficom; ryhmät Default, ads, security ja kids). `fi-ads` sisältää suomalaisten sivujen mainos- ja seurantapalvelimia, joita muut listat eivät kata (ryhmät Default, ads ja kids); siihen lisätään vain mainos- ja seurantanimiä, ei koskaan sivuston päädomainia. Listat ovat repossa kansiossa `dns/lists/` adblock-muodossa: `||nimi.fi^` estää nimen ja sen alidomainit (|| = alidomainit mukaan, ^ = nimen loppu), pelkkä nimi ilman merkkejä estää vain täsmälleen sen nimen, ja `!` aloittaa kommentin. Jokaisen merkinnän yläpuolelle kirjataan päivämäärä ja lähde. `deploy` tarkistaa, että jokainen rivi on kommentti, tyhjä, pelkkä nimi tai muotoa `||nimi.tld^` pienillä kirjaimilla (kirjoitusvirhe `||fi^` estäisi koko .fi:n), kopioi listat polkuun `/opt/nxd/dns/lists/` ja ajaa gravityn. Pi-hole lukee ne osoitteista `file:///opt/nxd/dns/lists/fi-scam.txt` ja `file:///opt/nxd/dns/lists/fi-ads.txt`.

**Yksittäiset estot** (Pi-holen domain-lista) ovat vain nimiä, jotka eivät sovi omille listoille: kansainväliset mainosverkot, joita muut listat eivät kata, Twitch-estot ja henkilökohtaiset estot. Ne ovat ryhmissä Default, ads ja kids. Uusi suomalainen mainos- tai huijausnimi lisätään listalle, ei yksittäiseksi estoksi. Poikkeus: `mask.icloud.com` ja `mask-h2.icloud.com` on estetty vain kids-ryhmässä, jottei lapsi voi ohittaa suodatusta iCloud Private Relaylla (Private Relay kierrättää Safarin DNS-kyselyt Applen kautta). Pi-holen oma Private Relay -esto koskisi kaikkia, joten se on pois päältä (`sudo pihole-FTL --config dns.specialDomains.iCloudPrivateRelay false`); muuten iPhonen Mail valittaa, että verkkoasetukset estävät sisällön lataamisen suojatusti. Asetus on pihole.tomlissa eikä gitissä, joten se tehdään uudella koneella käsin.

### Miten Pi-hole päättää

Mukana ovat vain asiakkaan ryhmään liitetyt säännöt ja listat. Ensimmäinen osuma ratkaisee:

1. Oma sallittu nimi (tarkka tai regex) → läpi.

1. Oma estetty nimi (tarkka tai regex) → estetään.

1. Nimi gravityssä → estetään.

1. Muuten kysytään unboundilta.

- **Alinimet** riippuvat listan muodosta: adblock-muoto (`||example.com^`, Hagezi ja OISD) estää myös kaikki alinimet, hosts-muoto (`0.0.0.0 example.com`, Blocklist Project) vain tarkan nimen.

- **CNAME-tarkistus:** jos sallittu nimi osoittaa CNAME:lla estettyyn nimeen, koko vastaus estetään. Näin mainosverkko ei pääse läpi naamioitumalla sivuston alinimeksi.

- **Omat sallitut ja estetyt nimet** ovat nyt ryhmissä Default ja ads. Sallintaa ei liitetä ryhmiin security ja kids, koska se ohittaisi suojan. Suunnitelma käyttäjäkohtaisille nimille: profiilille oma ryhmä, johon asiakas liitetään profiilin ryhmän lisäksi.

- **Mistä esto tulee:** `pihole -q <nimi>` kertoo, millä listalla nimi on.

### SafeSearch (kids)

Kids-profiilissa dnsdist vastaa hakukoneiden nimiin suoraan niiden SafeSearch-palvelimien IP-osoitteilla (`DNSAction.Spoof`), eikä kysely mene Pi-holelle. Muihin profiileihin tämä ei vaikuta.

| Kysytty nimi | Vastataan osoitteilla |
|---|---|
| Google (www.google.* ja google.*, kaikki maat) | forcesafesearch.google.com |
| www.bing.com | strict.bing.com |
| duckduckgo.com | safe.duckduckgo.com |
| YouTube (www, m, youtubei-API, nocookie) | restrict.youtube.com |

`safesearch-update.sh` hakee osoitteet (A ja AAAA) unboundilta tunnin välein tiedostoon `data/safesearch.lua`. Jos jokin haku epäonnistuu, vanha tiedosto jää voimaan. IP-vastaus valittiin CNAME-vastauksen sijaan, koska osa asiakkaista ei seuraa pelkkää CNAME:a. HTTPS-tietueet (tyyppi 65) menevät läpi muuttamattomina, mutta niissä ei ole IP-vihjeitä, joten ne eivät ohita SafeSearchia.

**DNS-suodatuksen rajat:** DNS ei pysäytä sovellusta, joka käyttää kiinteitä IP-osoitteita, omaa salattua DNS:ää tai tuntematonta VPN:ää, eikä se suodata sisältöä sovelluksen sisällä. Lapsilla tarvitaan lisäksi laitteen oma lapsilukko (iOS Screen Time, Android Family Link).

## Rajat

Kuormaa rajoitetaan kolmessa kerroksessa: palomuuri rajoittaa yhteyksiä, Caddy katkaisee hitaat yhteydet ja dnsdist rajoittaa kyselyjä. Kyselyn pitää mahtua kaikkiin voimassa oleviin rajoihin, muuten dnsdist vastaa REFUSED.

### Kyselyrajat (dnsdist)

| Taso | Mitä rajoittaa | Oletus | Asetus |
|---|---|---|---|
| IP | yhden IP-osoitteen kyselyt sekunnissa, DoH ja DoT yhteensä, kaikki profiilit | 100 qps | `rate-limit ip <qps>` |
| Käyttäjä | jokainen käyttäjän profiili erikseen | 40 qps (add-user) | `rate-limit <user> <qps>` |
| Account | accountin kaikki profiilit yhteensä | 80 qps (add-account) | `rate-limit @<account> <qps>` |

Rajat ovat *token bucket* -rajoja: kiintiö täyttyy qps-määrällä sekunnissa ja siihen mahtuu kaksinkertainen määrä, joten lyhyt ryöppä (2 × qps) pääsee läpi mutta jatkuva ylitys ei. Arvo `0` poistaa rajan. Rajat ovat tiedostossa `data/limits.lua` (avaimet `_ip`, käyttäjän tunnus tai `["@account"]`).

Esimerkki: käyttäjän raja on 40 ja accountin 60. Kumpikin käyttäjän kahdesta profiilista saa 40 qps, mutta yhteensä enintään 60. Sivun latautuessa puhelin voi lähettää 120 kyselyä sekunnissa: 80 ensimmäistä menee kiintiöstä läpi ja loput saavat REFUSED.

- DoH ja DoT jakavat profiilin kiintiön. Saman IP:n takana olevat laitteet (esim. kotiverkko) jakavat IP-rajan. IP on asiakkaan oikea osoite, koska Caddy välittää sen PROXY v2:lla.

- Liian pieni account-raja koskee kaikkia accountin laitteita: testissä 2 qps hylkäsi kymmeniä kotiverkon kyselyjä muutamassa sekunnissa.

- Ylitykset näkyvät `check`-, `details`- ja `usage`-näkymissä rivillä `Limits` (esim. `ip 0 · users 58`) ja `live`-näkymässä riveinä `LIMIT`. Laskurit kerääntyvät dnsdistin käynnistyksestä.

- **Pi-holen oma raja** (`dns.rateLimit`, 3000 kyselyä / 60 s eli 50 qps per asiakas) on varmistus kotiverkon ja VPN:n laitteille, jotka kysyvät Pi-holelta suoraan dnsdistin ohi (esim. jumittunut älylaite). DoH- ja DoT-käyttäjillä asiakas on profiilin ECS-osoite, joten raja koskee yhtä profiilia. Se pidetään aina dnsdistin käyttäjärajaa suurempana, jotta varsinainen raja on aina dnsdistissä ja näkyy rivillä `Limits`. Asetus on pihole.tomlissa (`sudo pihole-FTL --config dns.rateLimit.count 3000`).

### Yhteysrajat (ufw)

Yhdeltä IP:ltä enintään 200 rinnakkaista yhteyttä portteihin 80, 443 ja 853 ja enintään 120 uutta yhteyttä minuutissa portteihin 443 ja 853. Kotiverkko on poikkeus. Säännöt ovat tiedostoissa `/etc/ufw/before.rules` ja `before6.rules`.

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

Kodin julkinen IP voi vaihtua ilman ilmoitusta. `ovh-dyn.sh` tarkistaa sen 5 minuutin välein ja päivittää OVH:n DynHost-tietueen `dns`, jos osoite on muuttunut (vastaus `good` = päivitetty, `nochg` = ennallaan). DynHost-tunnus osaa päivittää vain alinimiä, minkä vuoksi palvelu on alinimessä eikä juuressa. `check` varoittaa (`ovh-dyn`), jos päivitysloki on yli 15 min vanha tai vastaus on virhe. `/var/log/ovh-dyn.log` sisältää vain viimeisimmän vastauksen; IP:n vaihdot (`good`) ja epäonnistumiset kirjataan lisäksi järjestelmälokiin, josta ne näkee komennolla `journalctl -t ovh-dyn` (`no response` = verkko- tai OVH-katkos, `good` = IP vaihtui).

### Varmenne

Caddy hankkii Let's Encryptiltä kaksi varmennetta: `dns.nxd.fi` ja wildcard `*.dns.nxd.fi`. Wildcard kattaa kaikki DoT-nimet, joten uusi profiili ei tarvitse uutta varmennetta. Wildcard myönnetään vain DNS-haasteella: Caddy lisää OVH:n API:lla hetkeksi TXT-tietueen `_acme-challenge.dns.nxd.fi` ja poistaa sen tarkistuksen jälkeen. Varmenteet ovat voimassa 90 vrk, ja Caddy uusii ne noin 30 vrk ennen loppua (tallessa `/var/lib/caddy/`).

DoT:n TLS:n purkaa dnsdist, joten se tarvitsee wildcard-varmenteesta oman kopion. `sync-dnsdist-cert` kopioi sen viikoittain; `check` varoittaa (`dot-cert`), jos kopio on alle 21 vrk:n päässä vanhenemisesta.

### OVH-tunnukset

| Tiedosto | Mikä | Oikeus |
|---|---|---|
| `/etc/caddy/ovh.env` | API-avain, oikeus vain vyöhykkeeseen nxd.fi (GET, POST, DELETE poluille `/domain/zone/nxd.fi` ja `/domain/zone/nxd.fi/*`); uusi avain: eu.api.ovh.com/createToken | DNS-haaste |
| `/etc/ovh-dynhost.env` | DynHost-tunnus | alinimien IP:n päivitys |

Molemmat ovat root 600 ja tallessa salasananhallinnassa. OVH-tilillä on kaksivaiheinen tunnistautuminen.

**VPS-siirrossa:** kiinteä IP, joten DynHostia ei tarvita. Juurelle `nxd.fi` tulee oma A-tietue ja kotisivu, julkisen sivun latauslinkit muutetaan absoluuttisiksi (`https://dns.nxd.fi/p-...`).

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

Käyttäjädata säilyy enintään 24 tuntia; ylläpitolokit noin 30 vrk; asetukset ja profiilit pysyvästi.

| Data | Paikka | Säilyy | Miten |
|---|---|---|---|
| DNS-kyselyt ja tilastot | `/etc/pihole/pihole-FTL.db` | 1 vrk | `database.maxDBdays 1` |
| Pi-holen tekstiloki | `/var/log/pihole/` | keskiyöhön | logrotate daily, rotate 0 |
| Caddyn pääsyloki (IP, polku) | `/var/log/caddy/` | 24 h | `trim-caddy-log` tunneittain |
| log2ramin levykopio | `/var/hdd.log` | alle 24 h | `trim-caddy-log` poistaa kyselylokit |
| järjestelmä- ja palomuuriloki | journald | 1 vrk | `journald.conf.d/size.conf` |
| ylläpitolokit | `/var/lib/admin-audit/` | 23 vrk + 7 vrk kopioissa | logrotate, rotate 22 |
| automaattiset varmuuskopiot | USB-levy `/mnt/backup` | 7 vrk | `backup-disk` |
| accountit, profiilit, rajat | `/opt/nxd/dns/data/` | pysyvä |  |
| rajaylitysten laskurit | `/run/dnsdist/` | uudelleenkäynnistykseen | muistissa |

### Ajastetut tehtävät

| Milloin | Mitä | Mekanismi |
|---|---|---|
| ~3 s | profiilit, rajat ja SafeSearch-IP:t luetaan, jos muuttuneet | dnsdist |
| 5 min | kodin IP päivitetään OVH:lle | cron: `ovh-dyn.sh` |
| tunneittain :00 | yli 24 h vanhat Caddy-lokirivit pois | cron: `trim-caddy-log` |
| tunneittain :17 | SafeSearch-osoitteet | cron: `safesearch-update.sh` |
| tunneittain | ylläpitolokit talteen, tiedostovalvonta | systemd: `save-admin-log.timer` |
| 00:00 | Pi-holen tekstiloki tyhjenee | Pi-hole (logrotate) |
| ~00–01 | ylläpitolokit kiertyvät | systemd: `logrotate.timer` |
| ~03:30 | salattu varmuuskopio USB-levylle | systemd: `backup-disk.timer` |
| ~06–07 | Debianin tietoturvapäivitykset | unattended-upgrades |
| 23:55 | RAM-lokit kopioidaan levylle | log2ram |
| su 04:00 | varmenteen kopio dnsdistille | cron: `sync-dnsdist-cert` |
| su 04:30 | iOS-profiilit rakennetaan uudelleen | cron: `update-all-profiles` |
| su 04:36 | estolistat päivittyvät (gravity) | Pi-hole (cron) |
| ~30 vrk ennen vanhenemista | varmenne uusiutuu | Caddy |

Omat cron-tehtävät ovat repon tiedostossa dns/cron/nxd, joka asennetaan tiedostoksi /etc/cron.d/nxd (`cat /etc/cron.d/nxd`).

## Julkinen sivu

Julkinen sivu esittelee palvelun ja jakaa käyttäjän `nxd_public` profiilit (default suositeltuna, ads, security ja kids) asennusohjeineen iPhonelle, Androidille ja selaimelle. Sivu on staattinen HTML-tiedosto, joka näkyy osoitteen `dns.nxd.fi` juuressa vain, kun se on julkaistu.

1. `build-public-page [käyttäjä]` lukee profiilit `users.lua`:sta, täyttää pohjan `scripts/system/public-page.template.html` ja kirjoittaa tuloksen kansioon `/srv/public-built/` (fontit mukaan). Kortit ja tekstit ovat skriptissä, ulkoasu pohjassa. Jos sivu on päällä, myös julkinen kopio päivittyy.

1. `public-page on` kopioi sivun kansioon `/srv/public-root/`; `public-page off` poistaa sen.

1. Caddyn reitti `/etc/caddy/public-root.caddy` vastaa poluista `/` ja `/fonts/*` vain, jos `/srv/public-root/index.html` on olemassa. Kun sivu on pois, reitti ei osu ja yhteys katkaistaan kuten muukin ylimääräinen liikenne.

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

Fontit (Roboto Condensed otsikoissa, Open Sans tekstissä, osoitteet monospace) ovat palvelimella itsellään (`/srv/public-root/fonts/`, @fontsource-paketeista), joten sivu ei lataa mitään ulkopuolelta eikä kävijöiden IP-osoitteet päädy kolmansille. CSP sallii vain sivun omat inline-tyylit ja -skriptit sekä omat fontit, joten ulkoisen resurssin lisääminen vaatii säännön muutoksen. Sivu on toistaiseksi `noindex` sekä pohjassa (meta) että Caddyn otsakkeessa. Otsikon `nxd<omain>.fi` himmeä osa on sanaleikki NXDOMAIN-vastauksesta.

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

- **Kaksi paikkaa:** USB-levy suojaa SSD:n hajoamiselta mutta ei tulipalolta tai varkaudelta, siksi käsin otettu kopio siirretään muualle. Purku testataan muutaman kuukauden välein.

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

1. Pi-hole: `pihole-FTL --teleporter <zip>`, `pihole -g`, `pihole-FTL --config database.maxDBdays 1`. Jos API ei toimi, luo sovellussalasana uudelleen (Settings → Web interface / API, Expert → Configure app password) tiedostoon `data/pihole-api.pass`.

1. Asenna Go ja xcaddy ja aja `update-caddy`.

1. dnsdist: `override.conf` (`User=_dnsdist`), ryhmä `_dnsdist` ja oikeudet (`data` 750, `users.lua` ja `limits.lua` 640), sitten `sync-dnsdist-cert`.

1. Tarkista palomuurisäännöt (`/etc/ufw/before.rules`), ajastukset (/etc/cron.d/nxd) ja `resolv.conf` (127.0.0.1).

1. USB-levy: luo `/mnt/backup`, lisää fstab-rivi UUID:llä (`lsblk -f`, `noauto,nofail,noatime`) ja testaa `backup-disk`.

1. Tarvittaessa `build-public-page` ja `public-page on`. Lopuksi `check` (`ALL OK`) ja profiilit laitteille, jos polut muuttuivat.

Repoon kuuluvat tiedostot voi palauttaa myös gitistä: luo uudelle koneelle deploy-avain (julkinen avain GitHubin Deploy keys -kohtaan, ilman kirjoitusoikeutta), kirjoita `/root/.ssh/config`, kloonaa repo kansioon `/opt/nxd/repo`, luo linkki `/usr/local/bin/deploy` ja aja `deploy`. Data, salaisuudet ja Pi-holen tila tulevat edelleen varmuuskopiosta.

Jos `pivpn`-komento puuttuu palautuksen jälkeen, PiVPN:n skriptit kloonataan uudelleen (`git clone --depth 1 https://github.com/pivpn/pivpn.git /usr/local/src/pivpn`) ja linkit `/opt/pivpn`, `/usr/local/bin/pivpn` ja `/etc/bash_completion.d/pivpn` osoittavat sinne. WireGuard itse toimii ilman niitä. Ennen 27.10.2026 otetuissa kopioissa skriptit ovat polussa `/opt/maatus_dns`, joka siirretään polkuun `/opt/nxd/dns`.

## Valvonta ja vianetsintä

Tilannekuva saadaan neljällä näkymällä. Ne vain lukevat olemassa olevia lokeja ja laskureita eivätkä tallenna mitään uutta. Luvut lasketaan 24 tunnin ajalta tai viimeisestä `reset-logs`-nollauksesta (otsikossa `since HH:MM`).

| Näkymä | Mitä näyttää |
|---|---|
| `check` | yhteenveto: palvelut, koneen omat DoH-, DoT- ja DNS-testikyselyt, esto, varmenteet, varmuuskopio, tiedostomuutokset, rajaylitykset, kone (muisti ja swap, levy, lämpö, SSD, CPU). Otsikkorivi näyttää verkon (network) ja koneen (machine) tilan erikseen: kaikki kunnossa = `network OK · machine OK`, muuten `network CHECK <syy> · machine CHECK <syy>` |
| `details` | samat tarkemmin: DoH-virheet ja aktiivisimmat IP:t, DoT-yhteydet, VPN (viimeisin kättely), muu liikenne (3 yleisintä polkua ja IP:tä, HTTP-koodit; koodi 0 = katkaistu ennen pyyntöä, tyypillistä skannereille), turvallisuus yhdellä rivillä (rajaylitykset, pudotetut paketit, tiedostovalvonta), ylläpito (varmuuskopio, varmenteiden voimassaolo), kone (suurimmat muistinkäyttäjät, CPU-, muisti- ja IO-paine, SSD:n kuluminen ja virheet, suurimmat kansiot, lämpö ja kuristus) |
| `usage [tuntia]` | kyselyt accounteittain ja niiden profiileittain (`OTHER` = ei profiilia, `deleted profiles` = poistettujen profiilien kyselyt) |
| `live [s]` | reaaliaikainen virta: DoH-määrät jaksoittain, muut web-pyynnöt, DoT-yhteydet, VPN-kättelyt, palomuurin pudotukset (FW), rajaylitykset (LIMIT), SSH, sudo, tiedostomuutokset (FILE) ja dnsdistin estetyt yhteydet ulos (OUT) |

IP-osoitteiden perässä on tunniste käänteisestä DNS-hausta (`home`, operaattori tai palvelu; apuskripti `ip-tag`). Koneen omalla näytöllä `live` ajetaan tmuxissa, jotta historiaa voi vierittää (`PageUp`); SSH-yhteydellä tmuxia ei tarvita.

### check-varoitukset

| Varoitus | Merkitys |
|---|---|
| `services` | jokin palveluista (caddy, dnsdist, pihole-FTL, unbound) ei käy |
| `doh-test`, `dot-test`, `dns-test` | koneen oma testikysely epäonnistui |
| `adblock` | testimainosta ei estetty |
| `cert`, `dot-cert` | varmenne alle 30 vrk / dnsdistin kopio alle 21 vrk |
| `ovh-dyn` | DynHost-päivitys vanha tai epäonnistunut |
| `backup` | onnistuneesta kopiosta yli 36 h |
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

Jokainen manifestin rivi on muotoa `repo-polku|palvelimen polku|omistaja:ryhmä|oikeudet|jälkitoimi`. Kansion oikeuksina on `dir`. Jälkitoimi on `none`, `daemon-reload`, `ufw-reload`, `reload:<palvelu>` tai `restart:<palvelu>`. Jälkitoimi gravity ajaa pihole -g (omat estolistat). Systemd-tiedostoille `deploy` päättelee itse lataus- ja uudelleenkäynnistystoimet.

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
| `del-account <account>` | poisto, kun käyttäjät on poistettu |
| `add-user <account> <nimi> [qps]` tai `add-user <id> [qps]` | uusi käyttäjä + profiilit default ja none |
| `show-users`, `show-user <user>` | käyttäjät, rajat, profiilit ja ECS-osoitteet |
| `del-user <id>` | poistaa käyttäjän, profiilit ja rajan |
| `add-profile <user> [profiili]` | uusi profiili (oletus default) |
| `del-profile <user> <profiili>` | poistaa profiilin (ei viimeistä) |
| `show-profile <user> <profiili>` | asennuslinkit (salaisia) |
| `rotate-doh-path`, `rotate-dot-name`, `rotate-download-path <user> <profiili>` | uusi salainen arvo, profiili asennetaan uudelleen |
| `update-profile <user> <profiili>`, `update-all-profiles` | iOS-profiilien uudelleenrakennus |
| `sync-pihole-clients` | korjaa Pi-holen asiakasrivit `users.lua`:n mukaisiksi |
| `rate-limit` | näyttää rajat; `rate-limit <user>\|@<account>\|ip <qps>` asettaa, `0` poistaa |
| `check`, `details`, `usage [h]`, `live [s]` | valvonta |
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

Tämä osio selittää tekniikat, joiden varaan palvelu on rakennettu, ja sen, missä kohtaa palvelua kukin näkyy.

### DNS

DNS (Domain Name System) muuttaa nimen IP-osoitteeksi. Selain ei voi avata osoitetta `yle.fi` ennen kuin joku kertoo, että nimi vastaa esimerkiksi osoitetta 13.32.x.x. DNS on hajautettu tietokanta: kukin domain ylläpitää omia tietueitaan omilla nimipalvelimillaan.

DNS:ssä on kolme roolia:

- **Stub resolver** on laitteen oma DNS-asiakas. Se ei selvitä mitään itse, vaan kysyy kaiken yhdeltä resolverilta. Tässä palvelussa se on puhelimen DoH- tai DoT-asiakas.

- **Rekursiivinen resolveri** selvittää vastauksen kysymällä nimipalvelimilta ketjussa ja muistaa tuloksen. Tässä palvelussa se on unbound (ja Pi-hole sen edessä).

- **Autoritatiivinen nimipalvelin** tietää lopullisen vastauksen omalle domainilleen. nxd.fi:n autoritatiiviset palvelimet ovat OVH:lla.

Rekursiivinen haku etenee ylhäältä alas. Nimelle `yle.fi`:

1. Juuripalvelin: "en tiedä, mutta .fi:n nimipalvelimet ovat nämä."

1. .fi:n nimipalvelin (Traficom): "yle.fi:n nimipalvelimet ovat nämä."

1. yle.fi:n nimipalvelin: "yle.fi on 13.32.x.x."

| Tietue | Kertoo | Esimerkki tässä palvelussa |
|---|---|---|
| A / AAAA | IPv4- / IPv6-osoite | dns.nxd.fi → kodin julkinen IP |
| CNAME | "kysy tämän nimen sijaan tuota" | *.dns.nxd.fi → dns.nxd.fi |
| NS | domainin nimipalvelimet | nxd.fi → OVH:n palvelimet |
| MX | sähköpostipalvelin | nxd.fi → OVH:n postipalvelin |
| TXT | vapaa teksti | SPF; ACME-haasteen `_acme-challenge` |
| HTTPS (tyyppi 65) | yhteysvihjeet (protokollat, IP-vihjeet) | iPhone kysyy tätä A:n rinnalla |

Jokaisella vastauksella on **TTL** (time to live): kuinka monta sekuntia vastauksen saa muistaa. Muutos (esim. uusi IP) näkyy kaikille vasta, kun vanhan vastauksen TTL on kulunut.

Vastauksella on myös tilakoodi: **NOERROR** (onnistui), **NXDOMAIN** (nimeä ei ole; palvelun nimi tulee tästä), **SERVFAIL** (resolveri ei saanut luotettavaa vastausta, esim. DNSSEC-virhe) ja **REFUSED** (palvelin kieltäytyy; dnsdist käyttää tätä tuntemattomille profiileille ja rajan ylityksille). Estetty nimi saa Pi-holelta vastauksen 0.0.0.0, jolloin laite yrittää yhteyttä olemattomaan osoitteeseen ja epäonnistuu heti.

Tavallinen DNS kulkee UDP:n portissa 53 salaamattomana: kuka tahansa verkon varrella (vieras wifi, operaattori) näkee ja voi muuttaa kyselyt. Tämän takia palvelu käyttää DoH:ta ja DoT:ta.

### EDNS ja ECS

Alkuperäinen DNS-viesti on pieni ja kiinteämuotoinen. **EDNS** (Extension Mechanisms for DNS) lisää viestiin laajennusosion, jossa voi kulkea numeroituja lisätietoja (optioita). Yksi niistä on **ECS** (EDNS Client Subnet, optio 8). Sillä resolveri kertoo autoritatiiviselle nimipalvelimelle, mistä verkosta alkuperäinen kysyjä tulee, jotta sisällönjakeluverkot voivat antaa lähimmän palvelimen osoitteen.

Tässä palvelussa ECS:ää käytetään sisäisenä tunnisteena. Pi-hole näkisi muuten kaikkien kyselyjen tulevan osoitteesta 127.0.0.1 (dnsdist), eikä se osaisi erottaa profiileja. dnsdist kirjoittaa ECS-optioon profiilin keksityn osoitteen (esim. 10.200.7.3/32), ja Pi-hole käsittelee sitä asiakkaan osoitteena: valitsee ryhmän ja kirjaa tilastot sen mukaan. Pi-hole ei lähetä ECS:ää eteenpäin unboundille, joten osoite ei vuoda internetiin.

### DNSSEC

DNSSEC lisää DNS-vastauksiin digitaaliset allekirjoitukset, joten resolveri voi todeta, ettei vastausta ole väärennetty matkalla. Allekirjoitukset muodostavat ketjun samaa reittiä kuin haku: juuren avain on resolverissa valmiina (trust anchor), juuri allekirjoittaa .fi:n avaimen (DS-tietue), .fi allekirjoittaa nxd.fi:n avaimen, ja nxd.fi allekirjoittaa omat tietueensa (RRSIG).

unbound tarkistaa koko ketjun. Jos allekirjoitus ei täsmää, se palauttaa SERVFAIL eikä väärää osoitetta. Onnistuneesti tarkistetussa vastauksessa on lippu `ad` (authenticated data). Kaikkia domaineja ei ole allekirjoitettu; niiden vastaukset hyväksytään ilman tarkistusta. nxd.fi on allekirjoitettu. DNSSEC todistaa vastauksen aitouden, mutta ei salaa sitä: salauksen hoitavat DoH ja DoT.

### Välimuistit

Vastaus voi olla muistissa kolmessa kerroksessa, ja jokainen pitää sen TTL:n ajan.

| Kerros | Muistaa | Tyhjennys |
|---|---|---|
| Laite (puhelin, selain) | viimeisimmät vastaukset, myös 0.0.0.0 | lentokonetila päälle ja pois, selaimen uudelleenkäynnistys |
| Pi-hole | vastaukset kaikille profiileille | `sudo pihole reloaddns` |
| unbound | vastaukset internetistä | `sudo systemctl restart unbound` |

Välimuisti tekee toistuvista kyselyistä millisekunnin mittaisia, mutta muutos ei aina näy heti: jos nimi sallitaan Pi-holessa, puhelin voi silti muistaa vanhan estetyn vastauksen.

### Julkisen avaimen salaus

Lähes kaikki palvelun suojaus perustuu **avainpariin**: yksityinen avain pysyy omistajalla, julkisen voi jakaa kenelle tahansa. Avaimet liittyvät toisiinsa matemaattisesti, mutta julkisesta ei voi laskea yksityistä. Avainparilla tehdään kolmea asiaa:

- **Allekirjoitus:** omistaja allekirjoittaa datan yksityisellä avaimella, ja kuka tahansa voi tarkistaa sen julkisella. Todistaa, kuka datan teki ja ettei sitä ole muutettu.

- **Avainten sopiminen:** kaksi osapuolta laskee omista avainpareistaan yhteisen salaisuuden lähettämättä sitä verkossa (Diffie–Hellman). Varsinainen data salataan sitten sillä nopealla symmetrisellä salauksella (esim. AES tai ChaCha20).

- **Salaus vastaanottajalle:** data salataan vastaanottajan julkisella avaimella, ja vain yksityisen avaimen haltija saa sen auki.

| Missä | Käyttö |
|---|---|
| TLS (DoH, DoT, HTTPS) | palvelimen varmenne on varmentajan allekirjoittama julkinen avain; istuntoavain sovitaan kättelyssä |
| DNSSEC | jokainen taso allekirjoittaa seuraavan tason avaimen ja omat tietueensa |
| WireGuard | jokaisella laitteella avainpari; palvelin hyväksyy vain tunnetut julkiset avaimet |
| SSH | kirjautuminen avaimella: palvelin tarkistaa, että asiakas pystyy allekirjoittamaan yksityisellä avaimella |
| Varmuuskopio (age) | salataan julkisella avaimella palvelimella, avataan yksityisellä muualla |

Käsin otettu varmuuskopio (gpg) käyttää sen sijaan salasanaa (symmetrinen salaus), joten avaaminen vaatii saman salasanan.

### TLS

TLS (Transport Layer Security) salaa yhteyden ja todistaa, että palvelin on se, mikä se väittää olevansa. Se on HTTPS:n, DoH:n ja DoT:n alla. Yhteys alkaa kättelyllä (TLS 1.3):

1. **ClientHello:** laite kertoo tukemansa salausmenetelmät, lähettää oman osuutensa avainten sopimisesta ja ilmoittaa nimen, johon se haluaa yhdistää (**SNI**, Server Name Indication). SNI kulkee salaamattomana, koska palvelimen pitää tietää, minkä varmenteen se näyttää.

1. **ServerHello:** palvelin valitsee menetelmän ja lähettää oman osuutensa. Molemmat laskevat nyt yhteisen istuntoavaimen, ja loppu kättelystä on salattua.

1. **Varmenne:** palvelin lähettää varmenteensa ja allekirjoittaa kättelyn yksityisellä avaimellaan, mikä todistaa, että avain on sen hallussa.

1. **Tarkistus:** laite tarkistaa, että varmenne on luotetun varmentajan allekirjoittama, voimassa ja koskee kysyttyä nimeä. Sen jälkeen data kulkee salattuna.

Istuntoavain on joka yhteydellä uusi (*forward secrecy*): vaikka palvelimen yksityinen avain vuotaisi myöhemmin, vanhoja tallennettuja yhteyksiä ei saisi sillä auki.

Palvelussa TLS puretaan kahdessa paikassa: DoH:n ja profiilien latauksen TLS:n purkaa Caddy, DoT:n TLS:n dnsdist. Caddy katsoo DoT-yhteydestä vain ClientHellon SNI:n ja välittää yhteyden avaamatta sitä (*TLS passthrough*). Siksi dnsdistillä on oma kopio varmenteesta.

### Varmenteet ja Let's Encrypt

Varmenne on asiakirja, jossa on nimi (tai nimet), julkinen avain, voimassaoloaika ja varmentajan (CA) allekirjoitus. Laite luottaa varmenteeseen, jos allekirjoitusketju johtaa juurivarmenteeseen, joka on käyttöjärjestelmän luotettujen listalla: juuri-CA → välivarmentaja → palvelimen varmenne. Palvelin lähettää oman varmenteensa ja välivarmenteen, juuri on laitteessa valmiina.

Let's Encrypt on ilmainen varmentaja, joka myöntää varmenteet automaattisesti **ACME**-protokollalla. Ennen myöntämistä hakijan pitää todistaa hallitsevansa domainia ratkaisemalla haaste:

| Haaste | Miten | Wildcard |
|---|---|---|
| HTTP-01 | palvelin julkaisee tunnisteen osoitteessa `http://<nimi>/.well-known/acme-challenge/...` | ei |
| DNS-01 | domainiin lisätään TXT-tietue `_acme-challenge.<nimi>` | kyllä |

Palvelu tarvitsee wildcard-varmenteen `*.dns.nxd.fi`, koska jokaisella profiililla on oma DoT-nimi. Siksi Caddy käyttää DNS-01-haastetta: se luo OVH:n API:lla TXT-tietueen, Let's Encrypt tarkistaa sen, ja Caddy poistaa sen. Varmenteet ovat voimassa 90 vrk, ja Caddy uusii ne automaattisesti noin 30 vrk ennen loppua. Lyhyt voimassaolo rajaa vahinkoa, jos avain vuotaa.

Wildcard kattaa vain yhden tason: `abc.dns.nxd.fi` kelpaa, mutta `dns.nxd.fi` itse ja `x.abc.dns.nxd.fi` eivät. Siksi `dns.nxd.fi`:llä on oma varmenteensa.

### HTTP, HTTPS ja HTTP/2

HTTP-pyynnössä on metodi (GET, POST), polku (`/dns-...`), otsakkeet (`Host`, `Content-Type`, ...) ja mahdollinen runko. Vastauksessa on tilakoodi (200 onnistui, 404 ei löydy, 502 taustapalvelu ei vastaa), otsakkeet ja runko. **HTTPS** on HTTP TLS:n sisällä: kaikki, polku mukaan lukien, on salattua; vain palvelimen IP ja SNI näkyvät verkkoon.

**HTTP/2** kuljettaa monta pyyntöä rinnakkain samassa yhteydessä, joten puhelin voi lähettää kymmeniä DNS-kyselyjä avaamatta uusia yhteyksiä. Caddy puhuu dnsdistille **h2c**:tä eli HTTP/2:ta ilman TLS:ää, koska yhteys kulkee vain koneen sisällä. **HTTP/3** käyttäisi UDP:tä (QUIC), mutta UDP 443 on kiinni, joten Caddy tarjoaa vain HTTP/1.1:tä ja HTTP/2:ta.

### DoH ja DoT

DoH ja DoT ovat sama DNS-viesti salatun yhteyden sisällä.

|  | DoH (DNS over HTTPS) | DoT (DNS over TLS) |
|---|---|---|
| Portti | 443, sama kuin verkkosivuilla | 853, oma porttinsa |
| Kuljetus | HTTP-pyyntö, DNS-viesti rungossa | TLS-yhteys, DNS-viesti suoraan |
| Profiilin tunniste | polku `/dns-<hex>`, salattu | nimi `<hex>.dns.nxd.fi`, näkyy SNI:ssä |
| Asiakkaat | iPhone-profiili, selaimet | Androidin Yksityinen DNS |
| Estettävyys | vaikea, näyttää tavalliselta verkkoliikenteeltä | helppo, portti 853 on tunnistettava |

```
POST /dns-a1b2c3d4e5f60718 HTTP/2
Host: dns.nxd.fi
Content-Type: application/dns-message

<binäärinen DNS-kysely: yle.fi A>
```

Androidin Yksityinen DNS hyväksyy vain nimen, ei polkua, joten DoT:ssa profiili tunnistetaan nimestä. iPhone tukee molempia, mutta iOS-profiili käyttää DoH:ta, koska polku on salattu.

### Reverse proxy ja TCP-proxy

**Reverse proxy** ottaa yhteyden vastaan asiakkaan puolesta ja välittää pyynnön taustapalvelulle, joka ei itse näy internetiin. Asiakas näkee vain proxyn. Näin yksi ovi voi hoitaa varmenteet, suodattaa roskaliikenteen ja jakaa pyynnöt eri taustapalveluille.

Proxy voi toimia kahdella tasolla:

- **Sovellustaso (layer 7):** proxy ymmärtää protokollan (HTTP), purkaa TLS:n ja voi päättää polun tai otsakkeiden perusteella. Caddy tekee näin DoH:lle: se lukee polun, muuttaa sen muotoon `/dns-query` ja lisää alkuperäisen otsakkeeseen `X-Orig-Path`.

- **Kuljetustaso (layer 4):** proxy siirtää TCP-yhteyden tavu tavulta ymmärtämättä sisältöä. Caddyn layer4-lisäosa tekee näin DoT:lle: se kurkistaa vain TLS:n ClientHellon SNI-nimen ja ohjaa salatun yhteyden dnsdistille.

### PROXY-protokolla

Kun Caddy välittää yhteyden dnsdistille, dnsdist näkee yhteyden tulevan osoitteesta 127.0.0.1. Asiakkaan oikea IP katoaisi, eikä IP-raja tai lokit toimisi. **PROXY-protokolla** (versio 2) ratkaisee tämän: Caddy kirjoittaa jokaisen välitettävän yhteyden alkuun pienen binääriotsakkeen, jossa on asiakkaan alkuperäinen IP ja portti, ja dnsdist lukee sen ennen varsinaista dataa. Molempien päiden pitää olla samaa mieltä otsakkeesta: jos vain toinen käyttää sitä, toinen tulkitsee datan väärin ja yhteys katkeaa. dnsdist kuuntelee vain osoitteessa 127.0.0.1, joten ulkopuolinen ei voi lähettää sille väärennettyä otsaketta.

### Token bucket

Token bucket (polettiampäri) on tavallinen tapa rajoittaa nopeutta. Jokaisella rajoitettavalla (IP, profiili, account) on ämpäri, johon tulee tasaisesti `qps` polettia sekunnissa ja johon mahtuu enintään `2 × qps`. Jokainen kysely vie yhden poletin; tyhjästä ämpäristä kysely hylätään. Täysi ämpäri sallii lyhyen ryöpön (sivun latautuessa), mutta pitkällä aikavälillä nopeus ei ylitä `qps`-arvoa. dnsdistissä profiilien ja accountien ämpärit ovat Lua-koodissa muistissa, avaimena profiilin tai accountin tunnus; IP-raja on oma sääntönsä ennen niitä.

### NAT, porttiohjaus ja DynHost

Kodilla on operaattorilta yksi julkinen IPv4-osoite. Kotiverkon laitteilla on sisäiset osoitteet (192.168.x.x), joita internet ei näe. Reititin hoitaa välin **NAT**:lla (Network Address Translation): lähtevä liikenne näyttää tulevan julkisesta osoitteesta, ja reititin muistaa, mille sisäiselle laitteelle vastaukset kuuluvat.

Internetistä alkavaa yhteyttä reititin ei osaa ohjata minnekään ilman **porttiohjausta**: TCP 80, 443 ja 853 sekä UDP 51820 → mini. Kaikki muut portit päättyvät reitittimeen.

Operaattori voi vaihtaa julkisen IP:n (huolto, reitittimen uudelleenkäynnistys). **Dynaaminen DNS** (OVH:n DynHost) päivittää nimen osoittamaan uuteen IP:hen: `ovh-dyn.sh` kysyy 5 minuutin välein nykyisen IP:n ja lähettää sen OVH:lle. Vaihdon jälkeen palvelu on saavuttamattomissa enintään 5 minuuttia plus vanhan vastauksen TTL. VPS:llä IP on kiinteä, joten tätä ei tarvita.

### Palomuuri

Linuxin palomuuri on ytimen pakettisuodatin (netfilter, käyttöliittymänä iptables/nftables). **ufw** on sen yksinkertaistettu hallinta: perussäännöt (sallitut portit) asetetaan ufw-komennoilla, tarkemmat säännöt tiedostoihin `/etc/ufw/before.rules` ja `before6.rules`.

Palomuuri on **tilallinen** (conntrack): se seuraa avattuja yhteyksiä, joten vastaukset omiin lähteviin yhteyksiin pääsevät sisään ilman erillistä sääntöä, mutta uudet yhteydet ulkoa vain sallittuihin portteihin. Palvelussa käytetään kolmea tarkempaa sääntötyyppiä:

- **Rinnakkaisraja:** yhdeltä lähde-IP:ltä enintään 200 samanaikaista yhteyttä.

- **Tahtiraja:** yhdeltä lähde-IP:ltä enintään 120 uutta yhteyttä minuutissa.

- **Omistajasääntö (owner-match):** lähtevä liikenne rajataan prosessin käyttäjän mukaan (`_dnsdist` vain koneen sisällä).

Pudotetut paketit kirjataan journaldiin, ja `details` sekä `live` näyttävät ne.

### WireGuard

WireGuard on VPN, joka tekee laitteen ja minin välille salatun tunnelin (UDP 51820). Tunnelin sisällä laitteella on osoite 10.233.34.x, ja se on kuin kotiverkossa: SSH ja Pi-holen hallinta toimivat, vaikka ne eivät näy internetiin. PiVPN on apuohjelma, joka luo asiakkaat ja niiden asetukset (`pivpn -l` listaa laitteet).

WireGuardissa ei ole käyttäjätunnuksia eikä salasanoja. Jokaisella laitteella on oma avainpari, ja palvelin hyväksyy vain asetuksiinsa lisätyt julkiset avaimet. Tuntemattomaan pakettiin se ei vastaa lainkaan, joten porttiskanneri ei näe palvelua. Aktiivinen yhteys uusii kättelynsä noin 2 minuutin välein (näkyy `details`-näkymässä).

### Linuxin palvelut ja lokit

| Osa | Tehtävä |
|---|---|
| systemd | käynnistää palvelut (caddy, dnsdist, pihole-FTL, unbound) ja käynnistää ne uudelleen, jos ne kaatuvat. Asetuksia täydennetään lisätiedostoilla (*drop-in*) kansioissa `<palvelu>.service.d/`, esim. dnsdistin käyttäjä ja Caddyn ympäristömuuttujat |
| systemd-ajastimet | ajavat tehtäviä kellonajan mukaan (`backup-disk.timer`, `save-admin-log.timer`); `systemctl list-timers` |
| cron | vanhempi ajastin; omat tehtävät tiedostossa /etc/cron.d/nxd |
| journald | järjestelmän keskitetty loki (palvelut, ydin, palomuuri); `journalctl -u <palvelu>`; säilytys 1 vrk |
| logrotate | kierrättää lokitiedostot ja poistaa vanhat |
| log2ram | pitää `/var/log`:n muistissa ja kopioi sen levylle kerran vuorokaudessa, jotta SSD kuluu vähemmän |
| unattended-upgrades | asentaa Debianin tietoturvapäivitykset automaattisesti |

Palvelut ajetaan omina käyttäjinään (esim. `_dnsdist`, `caddy`, `unbound`), joten yhden palvelun murto ei anna pääsyä muiden tiedostoihin. Salaiset tiedostot ovat root 600 tai ryhmäkohtaisesti 640.

## Tiedostot

### Skriptit ja data (/opt/nxd/dns/)

| Polku | Sisältö |
|---|---|
| `config.env` | `DOMAIN` |
| `scripts/users/` | account-, käyttäjä-, profiili-, rate-limit-, rotate-, update- ja sync-skriptit, usage |
| `scripts/check/` | check, details, check-ports, reset-logs |
| `scripts/system/` | varmuuskopiot, update-caddy, sync-dnsdist-cert, ovh-dyn.sh, trim-caddy-log, save-admin-log, file-check, live, ip-tag, commands, julkisen sivun skriptit ja pohja, safesearch-update.sh |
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
| `/etc/unbound/unbound.conf.d/` | unbound, `hardening.conf` |
| `/etc/ufw/before.rules`, `before6.rules` | yhteysrajat, dnsdistin lähtevän liikenteen esto |
| `/etc/wireguard/`, `/etc/pivpn/` | VPN |
| `/etc/ovh-dynhost.env` | DynHost-tunnus (root 600) |
| `/etc/ssh/sshd_config.d/00-hardening.conf` | SSH vain avaimella, ei rootia |
| `/etc/sudoers.d/10-timeout` | sudo muistaa salasanan 15 min (muokkaus `visudo -f`) |
| `/etc/systemd/journald.conf.d/size.conf` | journal 1 vrk |
| `/etc/logrotate.d/pihole`, `admin-audit` | lokien kierto |
| `/etc/log2ram.conf` | RAM-lokit 256 MB |
| `/etc/tmpfiles.d/dnsdist-stats.conf` | luo `/run/dnsdist` käynnistyksessä |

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
| `/usr/local/src/pivpn` | PiVPN:n skriptit (git-klooni; `/opt/pivpn` ja `/usr/local/bin/pivpn` ovat linkkejä tänne) |
| `/mnt/backup` | USB-levyn liitoskohta varmuuskopion ajaksi |
| `/opt/nxd/repo` | git-repon klooni (vain luku), josta deploy kopioi tiedostot |
| `/etc/cron.d/nxd` | omat ajastukset (repossa dns/cron/nxd) |
| `/var/lib/nxd-deploy/, /var/log/nxd-deploy.log` | deployn tila (viimeisin commit, edelliset tiedostot) ja loki |
| `/root/.ssh/nxd-deploy, /root/.ssh/config` | GitHubin deploy-avain (vain luku) ja sen käyttö |
