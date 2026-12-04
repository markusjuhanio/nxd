# nxd.fi DNS – epäilty murto

Toimi tämän ohjeen mukaan, jos epäilet, että palvelimelle on murtauduttu.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

## Nopeat komennot

Tarkistus ensin (etsi ensin viatonta selitystä):

| Mitä | Komento |
|---|---|
| muuttuneet tiedostot | `file-check` |
| ulospäin suuntautuvat yhteysyritykset | `journalctl _TRANSPORT=kernel \| grep -E 'DNSDIST-OUT\|CADDY-OUT'` |
| kuka teki mitä | `sudo grep -E 'sudo\|sshd' /var/lib/admin-audit/auth.log` |

Todisteiden keruu (ajetaan Macilla repon kansiossa):

```
scp commands/system/collect-evidence.mts <käyttäjä>@<palvelimen IP>:/tmp/
```

```
ssh -t <käyttäjä>@<palvelimen IP> sudo node /tmp/collect-evidence.mts
```

```
rsync -av '<käyttäjä>@<palvelimen IP>:/dev/shm/evidence-*' ~/nxd-evidence/
```

```
cd ~/nxd-evidence && shasum -a 256 -c evidence-*.tgz.sha256
```

```
ssh <käyttäjä>@<palvelimen IP> 'rm /dev/shm/evidence-* /tmp/collect-evidence.mts'
```

Tarkemmat ohjeet ja vaiheet ovat alla.

Merkkejä: `check` hälyttää `[DNSDIST-OUT]`- ja `[CADDY-OUT]`-yrityksistä, `CHECK files` näyttää muutoksia, joita et tehnyt, `auth.log`-lokissa on `sudo`-komentoja tai kirjautumisia, joita et tunnista, tai koneella on prosesseja, käyttäjiä tai SSH-avaimia, joita et tunne.

**1. Selvitä ensin, onko selitys viaton.** Älä aja `file-check accept` -komentoa äläkä poista mitään.

- `file-check` näyttää muuttuneet tiedostot. Vertaa aikoja automaattisiin ajoihin: `/var/log/apt/history.log` (päivitykset), `journalctl -u cron --since <aika>` ja oma `deploy`-ajo (`deploy` ja vastaus `n` näyttää ilman muutoksia, mitkä tiedostot eroavat reposta). `files.log` ja `data.log` kertovat, onko muutos oma kirjoitus vai ulkopuolinen. Generoituja datatiedostoja ei enää ole — C2-2 poisti `users.lua`:n, `limits.lua`:n ja `debug.lua`:n sekä niiden `lua-drift`-varoituksen, ja `safesearch.lua` poistui 4d D2 -vaiheessa, kun osoitteet siirtyivät tietokannan `safesearch`-tauluun.
- `[DNSDIST-OUT]`- tai `[CADDY-OUT]`-rivi (`journalctl _TRANSPORT=kernel | grep -E 'DNSDIST-OUT|CADDY-OUT'`): `DST=` on kohteen IP-osoite ja `DPT=` portti. Jos yritykset alkoivat heti dnsdistin päivityksen tai asetusmuutoksen jälkeen, syy on todennäköisesti uusi ominaisuus (esim. päivitystarkistus); se kytketään pois `dnsdist.conf`:ssa, palomuuria ei avata. Caddyn sallitut ulospäin suuntautuvat yhteydet menevät TCP `443`:lla, TCP `80`:lla ja UDP/TCP `53`:lla (ACME, OVH DNS-01, OCSP ja DNS-01-levitystarkistus); palveluporttien vastauspaketit hyväksytään, joten aiempi jatkuva kohina oli vastauspaketteja (*hairpin* / *keepalive*) eikä se kirjautunut enää — `[CADDY-OUT]`-rivi tarkoittaa nyt aitoa uutta ulospäin suuntautuvaa yritystä, ja se tutkitaan.
- `sudo grep -E 'sudo|sshd' /var/lib/admin-audit/auth.log` näyttää, kuka teki mitä ja mistä osoitteesta.

Jos selitys löytyy, kirjaa se työlokiin ja hyväksy muutos vasta sitten. Jos selitystä ei löydy, toimi kuin murto olisi tapahtunut.

**2. Katkaise pääsy ulkoa, mutta jätä kotiverkko auki.** Poista reitittimestä porttiohjaukset miniin (`80`, `443`, `853`, `51820`) tai irrota reitittimen WAN-kaapeli. Kone jää kotiverkkoon, jotta todisteet saa talteen SSH:lla. Palvelu on nyt poikki kaikilta ulkoa tulevilta käyttäjiltä.

**3. Ota todisteet talteen ennen kuin muutat mitään.** Käytä Macilla olevaa kopiota skriptistä `commands/system/collect-evidence.mts`, älä palvelimen omaa kopiota, koska murtautuja on voinut muuttaa sitä (ajetaan Macilla repon kansiossa):

```
scp commands/system/collect-evidence.mts <käyttäjä>@<palvelimen IP>:/tmp/
```

```
ssh -t <käyttäjä>@<palvelimen IP> sudo node /tmp/collect-evidence.mts
```

Skripti ei muuta tutkittavia tiedostoja. Se tallentaa ensin koneen hetkellisen tilan, joka katoaa sammutuksessa: käynnissä olevat prosessit ja niiden ohjelmatiedostot (`(deleted)` = poistettu mutta yhä käynnissä oleva ohjelma), avoimet yhteydet, kirjautuneet ja viimeksi kirjautuneet käyttäjät, palomuurin säännöt, palvelut ja ajastimet, crontabit, SSH-avaimet sekä `/tmp`-, `/var/tmp`- ja `/dev/shm`-kansioiden sisällön. Sen jälkeen se vertaa asennettuja paketteja niiden tarkistussummiin (`dpkg --verify` näyttää muutetut järjestelmätiedostot), listaa viikon aikana muuttuneet tiedostot ja SUID-tiedostot sekä kopioi 3 vuorokauden journalin, `/var/log`:n, `/var/lib/admin-audit`:n, `/etc`:n, `/opt/nxd`:n, `/srv`:n ja komentohistoriat. Kaikesta lasketaan tarkistussummat (`MANIFEST.sha256`).

Tulos on muistissa tiedostossa `/dev/shm/evidence-<kone>-<aika>.tgz` (vain sinun luettavissasi) ja vieressä `.sha256`. Hae tiedostot Macille, tarkista ne ja poista ne palvelimelta:

```
rsync -av '<käyttäjä>@<palvelimen IP>:/dev/shm/evidence-*' ~/nxd-evidence/
```

```
cd ~/nxd-evidence && shasum -a 256 -c evidence-*.tgz.sha256
```

```
ssh <käyttäjä>@<palvelimen IP> 'rm /dev/shm/evidence-* /tmp/collect-evidence.mts'
```

Paketissa on salaisuuksia (`/etc`, `data/`), joten säilytä se salattuna äläkä jaa sitä. `journald` säilyttää rivit vain noin vuorokauden, joten tämä on tehtävä heti.

Kun tarkistussumma täsmää Macilla, palvelimen voi sammuttaa (`sudo poweroff`); se pysäyttää myös murtautujan. Älä sammuta konetta ennen sitä: paketti on muistissa (`/dev/shm`) ja katoaa sammutuksessa. Sammutuksen jälkeen kotiverkon DNS lakkaa toimimasta, koska se on minissä; kytke laitteet tarvittaessa tilapäisesti toiseen DNS-palveluun.

**4. Arvioi laajuus.** Milloin murto alkoi (ensimmäinen outo rivi `auth.log`- tai `files.log`-lokissa)? Mitä tiedostoja on luettu tai muutettu? Oliko hyökkääjällä `root`-oikeudet? Ensimmäinen outo aikaleima määrää, mikä varmuuskopio on puhdas: vain sitä ennen otettu kopio kelpaa.

**5. Älä korjaa konetta, vaan asenna se puhtaaksi.** Murrettuun koneeseen ei voi enää luottaa, koska hyökkääjä on voinut jättää takaportin. Älä asenna uutta järjestelmää samalle SSD-levylle: levy on todiste, josta voi myöhemmin ottaa levykuvan (esim. rikosilmoitusta tai NIS2-loppuraporttia varten). Asenna järjestelmä toiselle levylle tai VPS:lle ja pidä vanha levy sivussa. Asenna Debian uudelleen (tai siirry suoraan VPS:lle) ja seuraa ohjetta `05-recovery.md` → Siirto uudelle koneelle:

- Skriptit ja asetukset reposta (GitHub), ei murretulta koneelta.
- Data (`state/data.sqlite` ja `data/`-kansio) puhtaasta varmuuskopiosta. Tarkista ennen palautusta, ettei varmuuskopion tietokannassa ole tuntemattomia käyttäjiä: `sqlite3 ~/restore/state/data.sqlite 'SELECT user FROM users'`.

**6. Vaihda kaikki salaisuudet,** koska murtautuja on voinut lukea ne:

| Salaisuus | Miten |
|---|---|
| OVH:n API-avain (`/etc/caddy/ovh.env`) | poista vanha avain OVH:n hallinnassa (API-avaimet), luo uusi (`eu.api.ovh.com/createToken`, samat oikeudet) |
| DynHost-tunnus (`/etc/ovh-dynhost.env`) | vaihda salasana OVH:n DynHost-asetuksista |
| OVH-tilin salasana | vaihda, jos se on voinut olla koneella (esim. selaimessa tai skriptissä) |
| WireGuard | uudet avaimet palvelimelle ja kaikille asiakkaille, uudet asetukset laitteisiin; laitteen jaettu avain (`PresharedKey`) vaihdetaan `wg-psk rotate <laite>` -komennolla ja uudet asetukset asennetaan laitteelle |
| SSH | uusi avainpari Macille; uusi kone saa uudet palvelinavaimet asennuksessa; GitHubin *deploy*-avain uusiksi |
| Käyttäjien DoH/DoT-nimet (SNI) ja latauspolut | `rotate-sni` ja `rotate-download-path` jokaiselle profiilille; `rotate-sni` luo iOS-profiilin uudelleen — profiilit asennetaan laitteille uudelleen |
| Varmenteet | uusi kone hakee uudet; vanhat voi mitätöidä Let's Encryptillä (tarkista komento ennen käyttöä) |

`age`-varmuuskopioiden yksityinen avain ei ole palvelimella, joten sitä ei tarvitse vaihtaa. Vanhat kopiot pysyvät turvassa.

**7. Kerro käyttäjille.** Mitä tapahtui, mitä tietoja koneella oli (käyttäjien salaiset osoitteet, Caddyn lokin IP-osoitteet vain web-pyynnöistä enintään 24 h — DoH-kyselyjä ei kirjata mihinkään) ja että profiilit pitää asentaa uudelleen. Kun palvelu on julkinen:

- NIS2: varoitus Kyberturvallisuuskeskukselle 24 tunnin sisällä, ilmoitus 72 tunnin sisällä ja loppuraportti kuukauden sisällä (ks. `docs/plans/legal-checklist.md`).
- Tietosuoja: jos henkilötietoja (esim. tilien sähköpostit) on voinut vuotaa, ilmoitus tietosuojavaltuutetulle 72 tunnin sisällä, ellei vuoto todennäköisesti aiheuta riskiä.

**8. Kirjaa tapahtuma työlokiin:** aikajana, syy, mitä vaihdettiin ja mitä muutetaan, jottei sama toistu.