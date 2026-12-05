# nxd.fi DNS – valvonta ja vianetsintä

`check`-varoitukset, `why`, `inspect`, virheenkorjaustila ja ohjeet, kun jokin osa kaatuu. Epäilty murto: `04-incident.md`.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

## Nopeat komennot

| Tarve | Komento | 
| ----- | ----- | 
| yleiskuva | `check` | 
| tarkempi tila | `details` | 
| reaaliaikainen liikenne | `live` (esim. `live 60`) | 
| miksi nimi estettiin tai sallittiin | `why <tili> <käyttäjä> <profiili> <domain>` | 
| käyttäjän tietueet | `inspect <tili> <käyttäjä> [profiili]` | 
| yhden käyttäjän kyselyjen virheenkorjaus | `debug-user <tili> <käyttäjä> 15`, sitten `debug-log <tili> <käyttäjä>`, lopuksi `debug-user <tili> <käyttäjä> off` | 
| palvelujen tila | `systemctl status caddy dnsdist unbound api` | 
| palvelun loki | `journalctl -u dnsdist -n 50` | 
| estolistan paketti | `sudo bundle-build` | 
| estolistojen lataus | `sudo lists-update` | 
| rajojen tila | `rate-limit` | 
| valvottujen tiedostojen tila | `file-check` | 

Asetusten tarkistus ennen uudelleenkäynnistystä:

```
sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf
sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'

```

Tilannekuva saadaan neljällä näkymällä. Ne vain lukevat olemassa olevia lokeja ja laskureita eivätkä tallenna mitään uutta. DNS-kyselyjen määrät tulevat dnsdistin päiväsummista ja koskevat kuluvaa päivää; muut luvut lasketaan 24 tunnin ajalta tai viimeisestä `reset-logs`-nollauksesta (otsikossa `since HH:MM`).

| Näkymä | Mitä näyttää | 
| ----- | ----- | 
| `check` | yhteenveto: palvelut, koneen omat DoH-, DoT- ja DNS-testikyselyt, esto, tämän päivän kyselyt ja estoprosentti (dnsdistin päivätilastoista), varmenteet, varmuuskopiot, estolistojen ikä (`Lists`), ajastettujen töiden tila (`Jobs`-rivi), Caddyn päivitykset (`Updates`), DNSSEC-testi, tiedostomuutokset, rajaylitykset, kone (muisti ja *swap*, levy, lämpö, SSD, CPU). Otsikkorivi näyttää verkon (`network`) ja koneen (`machine`) tilan erikseen: kaikki kunnossa = `network OK · machine OK`, muuten `network CHECK <syy> · machine CHECK <syy>` | 
| `details` | samat tarkemmin: DoT-yhteydet, VPN (viimeisin kättely), web-liikenne (Caddyn pääsyloki: `WEB`-rivi, yleisimmät polut ja IP-osoitteet, HTTP-koodit; koodi `0` = katkaistu ennen pyyntöä, tyypillistä skannereille — DoH ei näy tässä, koska DoH-pyynnöt menevät *wildcard*-sivustolle, joka ei lokita), turvallisuus yhdellä rivillä (rajaylitykset, pudotetut paketit, tiedostovalvonta), ylläpito (varmuuskopiot, varmenteiden voimassaolo), kone (suurimmat muistinkäyttäjät, CPU-, muisti- ja IO-paine, SSD-levyn kuluminen ja virheet, suurimmat kansiot, lämpö ja kuristus) | 
| `usage [päiviä]` | kyselyt ja estoprosentti tileittäin ja niiden profiileittain päiväsummista (oletus tänään; `usage 7` = 7 viimeistä päivää, enintään `3660`; jos tilastot alkavat myöhemmin, otsikossa lukee `(data from <päivä>)`, ilman tilastoja `(no data)`). `TOTAL` = koko palvelu, myös käyttäjät, joilla tilastot ovat pois, ja poistetut profiilit. Kotiverkon ja VPN:n laitteet lasketaan `BINDS`-sidonnaisten profiilien lukuihin (`u/nxd/markus/default`; TV `u/nxd/tv/default`). Lopuksi `LIMITS`-lohko: `LIMITS · none` tai `LIMITS · <N> refused` ja yksi rivi kutakin `/run/dnsdist/ratelimit.stats`-laskuria kohden | 
| `live [sekuntia]` | reaaliaikainen virta: WEB (Caddyn pääsylokin kaikki rivit — DoH-pyynnöt eivät näy riveinä, koska ne menevät *wildcard*-sivustolle, joka ei lokita; aktiviteetti näkyy `DoH N req/Ns`-riveinä `/run/dnsdist/doh`-laskureista, ikkuna = annettu sekuntiluku, oletus `30`, pienin `5`), DoT-yhteydet, VPN-kättelyt, palomuurin pudotukset (`FW`), rajaylitykset (`LIMIT`), SSH, `sudo`, tiedostomuutokset (`FILE`) ja dnsdistin sekä Caddyn estetyt yhteydet ulos (`OUT`) | 

IP-osoitteiden perässä on tunniste käänteisestä DNS-hausta (`home`, operaattori tai palvelu; apukoodi `core/checks/iptag.ts`). Koneen omalla näytöllä `live` ajetaan `tmux`-ohjelmassa, jotta historiaa voi vierittää (`PageUp`); SSH-yhteydellä `tmux`-ohjelmaa ei tarvita.

## Miksi nimi estettiin (`why`)

Kun profiilin käyttäjä kertoo, että sivu tai sovellus ei toimi, `why <account> <user> <profile> <domain>` kertoo kerroksittain, mistä profiilin vastaus tulee. Koska kyselyjä ei tallenneta, komento ei katso historiaa vaan kysyy asian nyt. Suurin osa riveistä (`categories`, `own allow`, `own deny`, `lists`, `reason`) luetaan CDB-paketeista — `users.cdb` ja `blocklist.cdb` samasta `/var/lib/nxd/bundle/current/`-hakemistosta, josta dnsdist jo tekee päätöksensä (C1):

* **categories:** profiilin estolistakategoriat (esim. `ads, threat`).

* **own allow / own deny:** omat säännöt, jotka osuvat nimeen — tarkka nimi tai `*.nimi` (nimi ja sen alidomainit).

* **lists:** estolistojen kategoriat, jotka sisältävät nimen tai sen ylemmän domainin ja kuuluvat profiilin kategorioihin.

* **list urls:** niiden estolistojen määrä, joiden lähdeosoitteesta ladattu tiedosto osuu nimeen: tarkka listarivi osuu vain itse nimeen, ja `||nimi^`-rivi osuu nimeen ja sen alidomaineihin. Jokaisen osuman alla on sisennetty rivi muodossa `<kategoria> · <URL>`, ja mukana ovat vain profiilin käyttämien kategorioiden listat. Poikkeuksena muista riveistä tämä rivi ei tule paketista vaan luetaan parhaan ymmärryksen mukaan sillä hetkellä ladatuista listatiedostoista: kesken olevan tai epäonnistuneen listapäivityksen aikana ne voivat poiketa datasta, johon palvelimen estopäätös perustuu. Skannauksen määräaikaisella estolla — myös käsin lisätyllä — ei ole lähdelistaa, joten rivi on silloin `list urls · -`, ellei jokin varsinainen listakin täsmää.

* **safesearch:** `kids`-profiilissa, vastasiko dnsdist hakukoneen SafeSearch-osoitteella.

* **answer:** todellinen vastaus koko ketjun läpi profiilin DoT-nimellä (Caddy → dnsdist → unbound), joten rajat ja SafeSearch ovat mukana. Kysely näkyy profiilin päiväsummissa.

* **reason:** pakettipäätös: oma sallinta → oma esto → estolista → ei sääntöä, tai `SafeSearch`/`no address`. C1:n jälkeen `answer` ja `reason` ovat yhtäpitävät, koska dnsdist päättää samasta paketista.

Esimerkki:

```
why nxd markus default ib.adnxs.com
  categories · ads, threat
  own allow  · -
  own deny   · -
  lists      · ads
  list urls  · 1
    ads · https://example.org/mainoslista.txt
  safesearch · -
  answer     · 0.0.0.0 (blocked)
  reason     · blocklist

```

`inspect <account> <user> [profile]` näyttää käyttäjän `users.cdb`-tietueet — kategoriat, omat säännöt, tilin, `qps`-rajat, virheenkorjausajan, tilastolipun ja uhkakirjauksen lipun (`threats`), eli sen, mitä dnsdist lukee. `nxd-whitelist`-sallitut nimet tulostuvat omaksi `whitelist · N` -lohkoksi komennon loppuun, joten `own rules` -luku ei sisällä sallittujen listan nimiä. Ilman profiilia komento näyttää kaikki käyttäjän profiilit, profiilin nimellä vain sen. Jos profiilille ei ole tietuetta, riville tulee `record · missing`: paketti ja tietokanta ovat eriytyneet, ja `sudo bundle-build` luo uuden version.

Jos sivu ei toimi mutta syyllistä nimeä ei tiedetä, `why` ei auta: silloin tarvitaan virheenkorjaustila.

## Virheenkorjaustila

Virheenkorjaustila kirjaa yhden käyttäjän kyselyt (kaikki profiilit) rajatuksi ajaksi, jotta näkee, mikä nimi rikkoo sovelluksen. Tila kytketään päälle vain käyttäjän pyynnöstä.

1. `debug-user nxd tv 15` (oletusarvo `15` min, enintään `60`). Komento tallentaa käyttäjän ja päättymisajan tietokantaan; dnsdist lukee `dbg/<tili>/<käyttäjä>`-avaimen `config.cdb`-tiedostosta paketin päivittyessä (oletusarvoisesti noin sekunnissa).

2. Käyttäjä toistaa ongelman (avaa sovelluksen).

3. `debug-log nxd tv` näyttää kyselyt reaaliajassa:

   ```
   10:21:03 default A api.esimerkki-tv.fi blocked (ads)
   10:21:03 default HTTPS api.esimerkki-tv.fi blocked (ads)
   10:21:04 default A cdn.esimerkki-tv.fi ok
   ```

   Tulos on `ok`, `blocked` (dnsdist esti — listalta tai `CNAME`-kohteena), `safesearch` (`kids`, dnsdist vastasi) tai `refused (limit)` (nopeusraja).
   Terminaalissa `debug-log` värittää rivit tuloksen mukaan (`ok` vihreä, `blocked (…)` punainen, `safesearch` keltainen, `refused (limit)` magenta); putkeen tai tiedostoon ohjattuna värit jäävät pois.

4. `why nxd tv default api.esimerkki-tv.fi` kertoo syyn, ja tarvittaessa `allow-domain`.

5. `debug-user nxd tv off` lopettaa tilan ja poistaa lokin heti.

Loki on muistissa (`/run/nxd-debug/<tili>-<käyttäjä>.log`, `tmpfs`), ei levyllä eikä varmuuskopioissa. dnsdist sulkee ja poistaa sen, kun aika umpeutuu; enintään `5 000` riviä. Muiden käyttäjien kyselyjä ei kirjata. Tietosuojan kannalta virheenkorjaustila on ainoa poikkeus siihen, ettei kysyttyjä nimiä tallenneta, ja se on aina käyttäjän pyytämä ja määräaikainen. Käyttäjälle `nxd/public` sitä ei voi kytkeä: julkisia profiileja käyttävät kaikki yhdessä, ja julkinen sivu lupaa, ettei haettuja nimiä tallenneta.

## `check`-varoitukset

| Varoitus | Merkitys | 
| ----- | ----- | 
| `services` | jokin palveluista (`caddy`, `dnsdist`, `unbound`, `api`) ei käy | 
| `doh-test`, `dot-test`, `dns-test` | koneen oma testikysely epäonnistui | 
| `adblock` | testimainosta ei estetty | 
| `bundle` | dnsdistin lataaman paketin versio (`/run/dnsdist/bundle.version`) puuttuu tai poikkeaa levyn `current`-versiosta; aja `sudo bundle-build`, jos `current` on vanha, muuten `sudo systemctl restart dnsdist` — pakettivahti lataa uuden version sekunnin sisällä julkaisusta; epäonnistunut lataus jättää merkin vanhaan versioon → sama `DRIFT` | 
| `dnssec` | unbound ei hylännyt tarkoituksella rikkinäistä nimeä (`dnssec-failed.org` → pitää olla `SERVFAIL`) tai ei merkinnyt allekirjoitettua nimeä (`isc.org`) varmennetuksi (`ad`); DNSSEC-tarkistus ei toimi | 
| `fallback` | unbound ei vastaa: kyselyt menevät vararesolverille DNS4EU (`86.54.11.1`). `Resolver`-rivi näyttää `FALLBACK dns4eu` (jos vararesolveri on myös alhaalla: `DOWN` ja `fallback-down`-varoitus; jos tilatiedosto `/run/dnsdist/upstream` puuttuu tai on lukukelvoton, rivi näyttää `unknown` eikä varoitusta tule). Paikalliset nimet (`mini`, `*.lan`, `PTR`) eivät ratkea, DNSSEC-tarkistus on DNS4EU:n ja kyselyt ovat näkyvissä sen operaattorille. Korjaa unbound: `systemctl status unbound`, `journalctl -u unbound` | 
| `fallback-down` | vararesolveri DNS4EU (`86.54.11.1`) ei vastaa: jos unbound nyt kaatuisi, kyselyt jäisivät palvelematta. Tarkista koneen internet-yhteys ja `[DNSDIST-OUT]`-merkinnät (`journalctl -k`) | 
| `update` | Caddylle on uudempi versio (`Updates`-rivi); päivitä komennolla `update-caddy`. Tarkistus kerran päivässä (`update-check.ts`), koska Caddy ei päivity `apt`-paketinhallinnalla | 
| `update-check` | päivitystarkistusta ei ole ajettu kahteen päivään tai jotain ei voitu tarkistaa | 
| `cert`, `dot-cert` | varmenne alle `30 vrk` / dnsdistin kopio alle `21 vrk` tai puuttuu | 
| `ovh-dyn` | DynHost-päivitys vanha tai epäonnistunut: `/var/log/ovh-dyn.log` puuttuu, on yli `15 min` vanha tai jokin sen riveistä ei ole `good`/`nochg`. Lokissa on yksi rivi kutakin päivitettyä nimeä kohden (`<nimi> <vastaus>`, esim. `dns.nxd.fi nochg <ip>` ja `nxd.fi good <ip>`); epäonnistuneen nimen rivillä on lisäksi reititin/internet/dns-pikatestien tulokset (`journalctl -t ovh-dyn`) | 
| `backup` | onnistuneesta kopiosta yli `36 h` tai `backup.status` puuttuu | 
| `lists` | estolistojen lataus (`SQLite` `lists`-taulu) on yli `12 h` vanha tai epäonnistunut, `lists`-taulu on tyhjä tai tietokanta puuttuu (`unknown`); `check` ja `details` näyttävät rivin `Lists` (ikä, käytössä olevan `blocklist.cdb`-tiedoston yksilöity nimimäärä ja `fetch onnistuneet/yhteensä`, poikkeustilanteessa ` · N failed` tai ` · N stale`) — latausongelma korjaantuu `sudo lists-update`-ajolla (tuloste kertoo epäonnistuneen listan ja syyn) | 
| `jobs` | jokin seurattu ajastettu työ ei ole ajanut, on vanhentunut tai epäonnistui (tilatiedostot `/var/lib/admin-audit/jobs/`; `bundle`-kohdalla kyse on levyn ja dnsdistin pakettiversioiden erosta) — aja tehtävä käsin (`sudo <nimi>`); `trim-stats`-ajon tulos kirjautuu tiedostoon `/var/log/trim-stats.log` | 
| `scan-review` | valmiissa huijausskannauksissa on arvioimattomia `candidate`- tai `review`-arvioita; `Review`-rivi näyttää määrän — aja `scan-queue`, käy läpi `REVIEW`-lohkon nimet ja merkitse jokainen käsitellyksi komennolla `scan-queue review <nimi>` tai `scan-entries add` | 
| `reboot` | päivitys (yleensä ydin) odottaa uudelleenkäynnistystä (`/var/run/reboot-required`); `Uptime`-rivillä `REBOOT needed`. Kone ei käynnisty itse (`Automatic-Reboot` ei käytössä), joten aja `sudo reboot` sopivana hetkenä ja sen jälkeen `check` | 
| `files` | valvottu tiedosto muuttui tai `file-check`-ajo kaatui kesken (`file-check accept` hyväksyy muutokset) | 
| `admin-log` | `rsyslog` ei ole käynnissä; `Admin log`-rivi näyttää tilan. Korjaus: `sudo systemctl restart rsyslog`; toistuessa `journalctl -u rsyslog` | 
| `dnsdist-out` | dnsdist yritti yhteyttä ulos: tutkitaan aina | 
| `caddy-out` | Caddy yritti uutta ulospäin suuntautuvaa yhteyttä (sallitut TCP `443` + TCP `80` + UDP/TCP `53`; palveluporttien vastaukset eivät enää kirjaudu): tutkitaan aina | 
| `profile-old` | iOS-profiilit yli `9 vrk` vanhoja | 
| `caddy-requests`, `dropped` | yli `500` WEB-pyyntöä / yli `50` pudotettua yhteyttä | 
| `listening` | odottamaton portti auki tai porttianturi (`ss`) epäonnistui (`Listening`-rivi näyttää `unknown`) | 
| `memory`, `disk`, `temp`, `load`, `ssd`, `cpu-wait`, `swap` | alle `200 MB` muistia, alle `3 GB` levyä, yli `80 °C`, kuorma `≥ 1`, SSD-levyn kunto (elinikä tai SMART-virheet), CPU odottaa vähintään `10 %` (`5 min`), *swap*-tilaa yli `100 MB` | 

Jos `jobs` koskee `scan-worker`-komentoa, aja ensin `scan-queue` ja tarkista tiedosto `/var/lib/admin-audit/jobs/scan-worker` (`MSG` näyttää viimeisimmän epäonnistumisen). Jos `scan-queue` tulostaa jonon tilan, `error`-tilassa olevien nimirivien alla näkyvä sisennetty teksti on yksittäisten skannausten virhetietoa — se ei itsessään kaada `cron`-työtä, ja uusi yritys on mahdollinen `15` minuutin kuluttua. Jos `scan-queue` ei saa `/var/lib/nxd-scan/queue.sqlite`-tietokantaa auki tai ilmoittaa virheellisestä budjettiavaimesta, kyse on infrastruktuurista tai asetuksista: tarkista jonotietokannan tiedostot ja `/etc/devin-api.env`-tiedoston numeeriset `SCAN_MAX_*`-arvot. Tällaisesta virheestä `scan-worker`-ajo voi epäonnistua.

Jos `jobs` koskee `scan-discover`-komentoa, aja se käsin (`sudo scan-discover`) ja lue tuloste: jokaiselle lähteelle (`ct`, `traficom`, `phishtank`) tulostuu oma rivinsä. Yksittäisen lähteen epäonnistuminen ei kaada työtä — `crt.sh` on joskus alhaalla tai hidas, ja lähde yrittää uudelleen seuraavalla tuntiajolla. Työ epäonnistuu vasta, kun kaikki lähteet epäonnistuvat: tällöin kyse on todennäköisesti koneen verkkoyhteydestä tai lähteiden yhteisestä katkosta.

`doh-test` varmistaa vain, että DoH-vastaus (HTTP `200`) saadaan dnsdistiltä Caddyn `:443` `/dns-query`-reitin kautta (`https://127.0.0.1:443`, SNI = profiilin tunniste): virheellinen SNI-tunniste voi silti tuottaa HTTP `200`-vastauksen, jonka sisällä on DNS `REFUSED`. Testi todistaa siis kuljetuksen ja TLS-päätöksen Caddyssä, ei tunnisteen kelpoisuutta.

## Kun jokin osa kaatuu

Salattua DNS:ää käyttävä laite ei yleensä vaihda toiseen DNS:ään, joten vika näkyy käyttäjälle muodossa "netti ei toimi". Oireesta näkee, mikä osa on rikki:

| Rikki | Oire | Tarkistus | 
| ----- | ----- | ----- | 
| Caddy | DoT, julkinen sivu, profiilien lataus ja profiilien DoH (`:443` `/dns-query`) katkeavat; kotiverkon DNS toimii (dnsdist). | `systemctl status caddy` | 
| dnsdist | kaikki DNS lakkaa (DoH-yhteys ei yhdistä, DoT ei yhdistä, kotiverkon ja VPN:n `:53` ei vastaa). Julkinen sivu (jos päällä) toimii. | `systemctl status dnsdist` | 
| unbound | kyselyt siirtyvät DNS4EU-vararesolverille (`86.54.11.1`) — `check` varoittaa `fallback`-merkillä ja `Resolver`-rivi näyttää `FALLBACK dns4eu`; paikalliset nimet (`mini`, `*.lan`, `PTR`) eivät ratkea. Jos molemmat taustapalvelut ovat alhaalla, kaikki kyselyt epäonnistuvat. | `systemctl status unbound` | 
| julkinen IP vaihtunut | ulkoa ei yhteyttä, kotiverkossa toimii | `check` (`ovh-dyn`) | 
| varmenne | laite hylkää yhteyden TLS-virheellä | `check` (`cert`) | 
| raja täynnä | osa sivuista latautuu puutteellisesti | `live` (`LIMIT`) | 
| profiili poistettu tai salaisuus vaihdettu | yksi laite ei saa vastauksia | `show-profile`, asenna uudelleen | 

Hyödyllisiä tarkistuksia:

* **Asetukset ennen uudelleenkäynnistystä:** `sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf` ja `sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'` (Caddy tarvitsee `DOMAIN`- ja `ROOT_DOMAIN`-muuttujat).

* **Suodatus suoraan dnsdistiltä:** `dig +short @127.0.0.1 doubleclick.net` → *loopback*-kysely käyttää `u/nxd/markus/default`-sidosta, joten `0.0.0.0` tarkoittaa estoa. SafeSearch ei näy tässä (LAN-sidos käyttää ei-`kids`-profiilia) — testaa `why`-komennolla tai `kids`-profiiliin sidotulta laitteelta.

* **DNSSEC:** `dig sigok.verteiltesysteme.net @127.0.0.1 -p 5335 +dnssec` → `NOERROR` ja lippu `ad`; `dig dnssec-failed.org @127.0.0.1 -p 5335` → `SERVFAIL`.

* **PROXY v2** koskee vain DoT-välitystä (Caddy `:853` → dnsdist `:8853`): Caddyn `proxy_protocol v2` ja dnsdistin `proxyProtocolOutsideTLS` pitää olla päällä tai pois päältä yhdessä — ristiriita katkaisee DoT-liikenteen. DoH:ssä (`:443` `/dns-query`-välitys) ja `:53`:ssa PROXYä ei ole lainkaan.

* **dnsdist ei käynnisty (`Permission denied`):** `/var/lib/nxd/bundle`-kansion ja CDB-tiedostojen pitää olla luettavissa käyttäjälle `_dnsdist`, ja yläkansio `/var/lib/nxd` on oltava läpäistävissä hänelle (`711`); `run`-kansio `/run/dnsdist` kuuluu ryhmälle `_dnsdist` (`tmpfiles.conf` luo sen).

* **Lokit:** `journalctl -u dnsdist -n 50`, `/var/log/caddy/access.log` (profiililatausten `p-<hex>`-polut peitetään lokissa), `/var/log/ovh-dyn.log` (yksi `<nimi> <vastaus>` -rivi nimelle `dns.nxd.fi` ja `nxd.fi`).

* **DoH ulkoa:** selain- tai sovelluskäyttäjä ei saa yhteyttä, mutta kotiverkosta DoH toimii → tarkista reitittimen TCP `443`-porttiohjaus (profiiliasiakkaat yhdistävät DoH:hen `:443`-porttiin — osoite on portiton; omistajan askel, ei minin `ufw`) ja operaattorin palomuuri.

* **Laite ei yhdistä `:443`-porttiin lainkaan:** jos laite ei tue TLS 1.3:a tai hybridiryhmää `X25519MLKEM768`, TLS-kättely epäonnistuu eikä yhteys aukea — kyseessä ei ole DNS-esto vaan aukeamaton yhteys. Tarkista laitteen tuki ja sovittu ryhmä `openssl`-kokeella (`06-technologies.md` → *Avaimenvaihto kättelyssä*).

* **Välimuisti:** muutos ei aina näy heti, koska laite ja unbound muistavat vastaukset TTL:n ajan (ks. `06-technologies.md` → Välimuistit).