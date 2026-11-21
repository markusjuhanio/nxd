# nxd.fi DNS – valvonta ja vianetsintä

`check`-varoitukset, `why`, `inspect`, debug-tila ja ohjeet, kun jokin osa kaatuu. Epäilty murto: `04-incident.md`.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

Tilannekuva saadaan neljällä näkymällä. Ne vain lukevat olemassa olevia lokeja ja laskureita eivätkä tallenna mitään uutta. DNS-kyselyjen määrät tulevat dnsdistin päiväsummista ja koskevat kuluvaa päivää; muut luvut lasketaan 24 tunnin ajalta tai viimeisestä `reset-logs`-nollauksesta (otsikossa `since HH:MM`).

| Näkymä | Mitä näyttää |
|---|---|
| `check` | yhteenveto: palvelut, koneen omat DoH-, DoT- ja DNS-testikyselyt, esto, tämän päivän kyselyt ja estoprosentti (dnsdistin päivätilastoista), varmenteet, varmuuskopiot, estolistojen ikä (`Lists`), Caddyn ja Pi-holen päivitykset (`Updates`), DNSSEC-testi, tiedostomuutokset, rajaylitykset, kone (muisti ja swap, levy, lämpö, SSD, CPU). Otsikkorivi näyttää verkon (network) ja koneen (machine) tilan erikseen: kaikki kunnossa = `network OK · machine OK`, muuten `network CHECK <syy> · machine CHECK <syy>` |
| `details` | samat tarkemmin: DoH-virheet ja aktiivisimmat IP:t, DoT-yhteydet, VPN (viimeisin kättely), muu liikenne (3 yleisintä polkua ja IP:tä, HTTP-koodit; koodi 0 = katkaistu ennen pyyntöä, tyypillistä skannereille), turvallisuus yhdellä rivillä (rajaylitykset, pudotetut paketit, tiedostovalvonta), ylläpito (varmuuskopiot, varmenteiden voimassaolo), kone (suurimmat muistinkäyttäjät, CPU-, muisti- ja IO-paine, SSD:n kuluminen ja virheet, suurimmat kansiot, lämpö ja kuristus) |
| `usage [päiviä]` | kyselyt ja estoprosentti accounteittain ja niiden profiileittain päiväsummista (oletus tänään; `usage 7` = 7 viimeistä päivää; jos tilastot alkavat myöhemmin, otsikossa lukee `(data from <päivä>)`, ilman tilastoja `(no data)`). `TOTAL` = koko palvelu, myös käyttäjät, joilla tilastot ovat pois, ja poistetut profiilit. Kotiverkon laitteista ei ole lukuja, koska ne kysyvät Pi-holelta suoraan |
| `live [s]` | reaaliaikainen virta: DoH-määrät jaksoittain, muut web-pyynnöt, DoT-yhteydet, VPN-kättelyt, palomuurin pudotukset (FW), rajaylitykset (LIMIT), SSH, sudo, tiedostomuutokset (FILE) ja dnsdistin estetyt yhteydet ulos (OUT) |

IP-osoitteiden perässä on tunniste käänteisestä DNS-hausta (`home`, operaattori tai palvelu; apukoodi `core/checks/iptag.ts`). Koneen omalla näytöllä `live` ajetaan tmuxissa, jotta historiaa voi vierittää (`PageUp`); SSH-yhteydellä tmuxia ei tarvita.

## Miksi nimi estettiin (`why`)

Kun profiilin käyttäjä kertoo, että sivu tai sovellus ei toimi, `why <user> <profile> <domain>` kertoo kerroksittain, mistä profiilin vastaus tulee. Koska kyselyjä ei tallenneta, komento ei katso historiaa vaan kysyy asian nyt. Suurin osa riveistä (`categories`, `own allow`, `own deny`, `lists`, `reason`) luetaan CDB-bundleista — `users.cdb` ja `blocklist.cdb` samasta `/var/lib/nxd/bundle/current/` -hakemistosta, josta dnsdist jo tekee päätöksensä (C1):

- **categories:** profiilin estolistakategoriat (esim. `ads, threat`).
- **own allow / own deny:** omat säännöt, jotka osuvat nimeen — tarkka nimi tai `*.nimi` (nimi ja sen alidomainit).
- **lists:** estolistojen kategoriat, jotka sisältävät nimen tai sen ylemmän domainin ja kuuluvat profiilin kategorioihin.
- **safesearch:** kids-profiilissa, vastasiko dnsdist hakukoneen SafeSearch-osoitteella.
- **answer:** todellinen vastaus koko ketjun läpi profiilin DoT-nimellä (Caddy → dnsdist → unbound), joten rajat ja SafeSearch ovat mukana. Kysely näkyy profiilin päiväsummissa.
- **reason:** bundle-päätös: oma sallinta → oma esto → estolista → ei sääntöä, tai `SafeSearch`/`no address`. C1:n jälkeen `answer` ja `reason` ovat yhtäpitävät, koska dnsdist päättää samasta paketista.

Esimerkki:

```
why nxd_markus/default ib.adnxs.com
  categories · ads, threat
  own allow  · -
  own deny   · -
  lists      · ads
  safesearch · -
  answer     · 0.0.0.0 (blocked)
  reason     · blocklist
```

`inspect <user> [profile]` näyttää käyttäjän `users.cdb`-tietueet — kategoriat, omat säännöt, tilin, qps-rajat, debug-ajan, tilastolipun ja profiilin numeron, eli sen, mitä dnsdist lukee. Ilman profiilia komento näyttää kaikki käyttäjän profiilit, profiilin nimellä vain sen. Jos profiilille ei ole tietuetta, riville tulee `record · missing`: bundle ja tietokanta ovat eriytyneet, ja `sudo bundle-build` generoi uuden version.

Jos sivu ei toimi mutta syyllistä nimeä ei tiedetä, `why` ei auta: silloin tarvitaan debug-tila.

## Debug-tila

Debug-tila kirjaa yhden käyttäjän kyselyt (kaikki profiilit) rajatuksi ajaksi, jotta näkee, mikä nimi rikkoo sovelluksen. Tila kytketään päälle vain käyttäjän pyynnöstä.

1. `debug-user nxd_tv 15` (oletus 15 min, enintään 60). Komento tallentaa käyttäjän ja päättymisajan tietokantaan; dnsdist lukee `dbg/<käyttäjä>`-avaimen `config.cdb`:stä paketin päivittyessä (oletus noin sekunnissa).
1. Käyttäjä toistaa ongelman (avaa sovelluksen).
1. `debug-log nxd_tv` näyttää kyselyt reaaliajassa:

   ```
   10:21:03 default A api.esimerkki-tv.fi blocked
   10:21:03 default HTTPS api.esimerkki-tv.fi blocked
   10:21:04 default A cdn.esimerkki-tv.fi ok
   ```

   Tulos on `ok`, `blocked` (dnsdist esti — listalta tai CNAME-kohteena), `safesearch` (kids, dnsdist vastasi) tai `refused (limit)` (nopeusraja).
1. `why nxd_tv default api.esimerkki-tv.fi` kertoo syyn, ja tarvittaessa `allow-domain`.
1. `debug-user nxd_tv off` lopettaa tilan ja poistaa lokin heti.

Loki on muistissa (`/run/nxd-debug/<user>.log`, tmpfs), ei levyllä eikä varmuuskopioissa. dnsdist sulkee ja poistaa sen, kun aika umpeutuu; enintään 5 000 riviä. Muiden käyttäjien kyselyjä ei kirjata. Tietosuojan kannalta debug-tila on ainoa poikkeus siihen, ettei kysyttyjä nimiä tallenneta, ja se on aina käyttäjän pyytämä ja määräaikainen. Käyttäjälle `nxd_public` sitä ei voi kytkeä: julkisia profiileja käyttävät kaikki yhdessä, ja julkinen sivu lupaa, ettei haettuja nimiä tallenneta.

## check-varoitukset

| Varoitus | Merkitys |
|---|---|
| `services` | jokin palveluista (caddy, dnsdist, pihole-FTL, unbound) ei käy — pihole-FTL on pysäytetty tarkoituksella, joten varoitus on odotettu C1-ikkunan ajan (C2 poistaa sen valvonnasta) |
| `doh-test`, `dot-test`, `dns-test` | koneen oma testikysely epäonnistui |
| `adblock` | testimainosta ei estetty |
| `bundle` | dnsdistin lataaman paketin versio (`/run/dnsdist/bundle.version`) puuttuu tai poikkeaa levyn `current`-versiosta; aja `sudo bundle-build` jos `current` on vanha, muuten `sudo systemctl restart dnsdist` — pakettivahti lataa uuden version sekunnin sisällä julkaisusta |
| `dnssec` | unbound ei hylännyt tarkoituksella rikkinäistä nimeä (`dnssec-failed.org` → pitää olla SERVFAIL) tai ei merkinnyt allekirjoitettua nimeä (`isc.org`) varmennetuksi (`ad`); DNSSEC-tarkistus ei toimi |
| `update` | Caddylle tai Pi-holelle on uudempi versio (`Updates`-rivi); päivitä `update-caddy` / `sudo pihole -up`. Tarkistus kerran päivässä (`update-check.ts`), koska kumpikaan ei päivity aptilla |
| `update-check` | päivitystarkistusta ei ole ajettu kahteen päivään tai jotain ei voitu tarkistaa |
| `cert`, `dot-cert` | varmenne alle 30 vrk / dnsdistin kopio alle 21 vrk |
| `ovh-dyn` | DynHost-päivitys vanha tai epäonnistunut |
| `backup` | onnistuneesta automaattisesta kopiosta yli 36 h |
| `manual-backup` | viimeisestä `sudo backup-infra` -ajosta yli 14 vrk, tai kopiota ei ole otettu koskaan; aja `sudo backup-infra` ja siirrä `.gpg`-tiedosto Macille |
| `teleporter` | viimeinen varmuuskopio valmistui ilman Pi-holen teleporter-vientiä, kopiorivillä ` · teleporter missing`; varoitus on odotettu C1-ikkunan ajan, koska pihole-FTL on pysäytetty (vientiä ei voi ajaa) — muulloin tarkista `sudo pihole-FTL --teleporter` palvelimella tai hae vienti Pi-holen web-käyttöliittymästä |
| `lists` | estolistat (gravity) päivitetty yli 12 h sitten tai aikaa ei saada, jonkun `lists-update`:n lataaman listan lataus on epäonnistunut tai se on vanhentunut, tai `lists`-taulu on tyhjä; `check` ja `details` näyttävät rivin `Lists` (ikä ja nimien määrä sekä `fetch onnistuneet/yhteensä`, poikkeustilanteessa ` · N failed`/` · N stale`) — gravity-ikä on odotettu C1-ikkunan ajan (pihole-FTL pysäytetty, gravity vanhenee C2:een asti); latausongelma korjaantuu `sudo lists-update`-ajolla (tuloste kertoo epäonnistuneen listan ja syyn) |
| `reboot` | päivitys (yleensä ydin) odottaa uudelleenkäynnistystä (`/var/run/reboot-required`); `Uptime`-rivillä `REBOOT needed`. Kone ei käynnisty itse (`Automatic-Reboot` ei käytössä), joten aja `sudo reboot` sopivana hetkenä ja sen jälkeen `check` |
| `files` | valvottu tiedosto muuttui (`file-check accept` hyväksyy) |
| `lua-drift` | jokin tietokannasta generoiduista `data/*.lua`-tiedostoista eroaa tietokannan tuottamasta versiosta; `sudo data-import republish` kirjoittaa tiedostot uudelleen tietokannasta — tutki ensin, miten tiedosto muuttui |
| `admin-log` | rsyslog ei ole käynnissä; `Admin log`-rivi näyttää tilan. Korjaus: `sudo systemctl restart rsyslog`; toistuessa `journalctl -u rsyslog` |
| `dnsdist-out` | dnsdist yritti yhteyttä ulos: tutkitaan aina |
| `profile-old` | iOS-profiilit yli 9 vrk vanhoja |
| `caddy-requests`, `dropped` | yli 500 muuta kuin DoH-pyyntöä / yli 50 pudotettua yhteyttä |
| `listening` | odottamaton portti auki |
| `memory`, `disk`, `temp`, `load`, `ssd, cpu-wait, swap` | alle 200 MB muistia, alle 3 GB levyä, yli 80 °C, kuorma ≥ 1, SSD:n kunto (elinikä tai SMART-virheet), CPU odottaa yli 10 % (5 min), swapia yli 100 MB |

## Kun jokin osa kaatuu

Salattua DNS:ää käyttävä laite ei yleensä vaihda toiseen DNS:ään, joten vika näkyy käyttäjälle muodossa "netti ei toimi". Oireesta näkee, mikä osa on rikki:

| Rikki | Oire | Tarkistus |
|---|---|---|
| Caddy | kaikki DoH ja DoT katkeaa, profiilin lataus ei toimi. Kotiverkon DNS toimii (dnsdist suoraan portissa 53). | `systemctl status caddy` |
| dnsdist | kaikki DNS lakkaa (DoH 502, DoT ei yhdistä, kotiverkon ja VPN:n :53 ei vastaa). Julkinen sivu (jos päällä) toimii. | `systemctl status dnsdist` |
| Pi-hole | pysäytetty tarkoituksella C1-ikkunan ajan — ei vaikutusta DNS:ään; käynnistys vain paluutiessä (ks. `05-recovery.md` → C1-paluutie). | `systemctl status pihole-FTL` |
| unbound | uudet sallitut kyselyt saavat SERVFAIL (dnsdistillä ei ole vastausvälimuistia); estetut nimet vastataan edelleen. | `systemctl status unbound` |
| julkinen IP vaihtunut | ulkoa ei yhteyttä, kotiverkossa toimii | `check` (ovh-dyn) |
| varmenne | laite hylkää yhteyden TLS-virheellä | `check` (cert) |
| raja täynnä | osa sivuista latautuu puutteellisesti | `live` (LIMIT) |
| profiili poistettu tai salaisuus vaihdettu | yksi laite ei saa vastauksia | `show-profile`, asenna uudelleen |

Hyödyllisiä tarkistuksia:

- **Asetukset ennen uudelleenkäynnistystä:** `sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf` ja `sudo sh -c 'set -a; . /opt/nxd/dns/config.env; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'` (Caddy tarvitsee `DOMAIN`-muuttujan).

- **Suodatus suoraan dnsdistiltä:** `dig +short @127.0.0.1 doubleclick.net` → loopback-kysely käyttää `u/nxd_markus/default`-sidosta, joten `0.0.0.0` tarkoittaa estoa. SafeSearch ei näy tässä (LAN-sidos käyttää ei-kids-profiilia) — testaa `why`-komennolla tai kids-profiiliin sidotulta laitteelta.

- **DNSSEC:** `dig sigok.verteiltesysteme.net @127.0.0.1 -p 5335 +dnssec` → `NOERROR` ja lippu `ad`; `dig dnssec-failed.org @127.0.0.1 -p 5335` → `SERVFAIL`.

- **PROXY v2** pitää olla päällä sekä Caddyssä että dnsdistissä tai ei kummassakaan; ristiriita katkaisee kaiken DNS-liikenteen.

- **dnsdist ei käynnisty (Permission denied):** `/var/lib/nxd/bundle`-kansion ja CDB-tiedostojen pitää olla luettavissa käyttäjälle `_dnsdist`, ja yläkansio `/var/lib/nxd` on oltava läpäistävissä hänelle (711); `run`-kansio `/run/dnsdist` kuuluu ryhmälle `_dnsdist` (tmpfiles.conf luo sen).

- **Lokit:** `journalctl -u dnsdist -n 50`, `/var/log/caddy/access.log`, `/var/log/ovh-dyn.log`.

- **Välimuisti:** muutos ei aina näy heti, koska laite ja unbound muistavat vastaukset TTL:n ajan (ks. `06-technologies.md` → Välimuistit).
