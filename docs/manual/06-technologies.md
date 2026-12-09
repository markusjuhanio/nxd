# nxd.fi DNS – tekniikat

Palvelun taustalla olevat tekniikat esimerkkien kanssa.

Muut tiedostot: `01-manual.md` (pikaopas), `02-reference.md` (tarkempi kuvaus), `03-troubleshooting.md` (vianetsintä), `04-incident.md` (epäilty murto), `05-recovery.md` (varmuuskopiot ja siirto), `06-technologies.md` (tekniikat).

Tämä osio selittää tekniikat, joiden varaan palvelu rakentuu, ja sen, missä kohtaa palvelua kukin näkyy. Luvut etenevät samassa järjestyksessä kuin kysely: ensin verkon perusteet, sitten DNS, salaus, kuljetus (DoH, DoT), välitys minin sisällä ja lopuksi koneen ylläpito. Jokaisessa luvussa on esimerkki ja tarvittaessa komento, jolla asian voi kokeilla itse.

Esimerkeissä julkiset IP-osoitteet ovat dokumentaatioon varattuja (`203.0.113.x`, `198.51.100.x`), eivät oikeita osoitteita.

| Tekniikka | Missä palvelussa |
|---|---|
| IP, portit, TCP/UDP | kaikki liikenne; palomuuri ja porttiohjaus |
| DNS | koko palvelun tarkoitus; dnsdist ja unbound |
| EDNS ja ECS | profiilin tunnistus (historiaa — C1 ja C2-2 poistivat) |
| DNSSEC | unbound tarkistaa vastausten aitouden |
| Välimuistit | laite ja unbound |
| Julkisen avaimen salaus ja tiivisteet | TLS, DNSSEC, WireGuard, SSH, varmuuskopiot, file-check |
| Kvanttiturvallisuus | TLS:n avaimenvaihto, varmenteet, WireGuard, SSH ja varmuuskopiot |
| TLS ja varmenteet | DoH, DoT, profiilien lataus; Caddy ja dnsdist |
| HTTP/2 | DoH:ssä — profiiliasiakkaat Caddyn `:443` `/dns-query` -reitin kautta (osoite on portiton), loopbackissa dnsdistille h2c:nä `:8053` |
| DoH ja DoT | laitteiden salattu DNS |
| Käänteinen välityspalvelin, layer 4, PROXY | Caddy ohjaa DoT:n dnsdistille ja profiilien DoH:n portittoman osoitteen (`:443` `/dns-query` → poolattu h2c dnsdist `:8053`) |
| Token bucket | dnsdistin kyselyrajat |
| NAT ja DynHost | kodin reititin ja OVH |
| Palomuuri | ufw |
| WireGuard | ylläpitoyhteys |
| TypeScript, Node.js | jaettu `core/`-ydin — pohja uudelle `server/`-toteutukselle |
| SQLite ja CDB | palvelun data tietokannassa `/var/lib/nxd/data.sqlite`; dnsdistin päätöspaketti `/var/lib/nxd/bundle/` |
| systemd, journald, oikeudet | koneen palvelut ja lokit |

## Verkon perusteet: IP, portti, TCP ja UDP

Jokaisella verkon laitteella on **IP-osoite**. IPv4-osoite on neljä lukua (esim. `192.168.0.99`), IPv6-osoite pidempi heksajono (esim. `2001:db8::1`). Osa osoitteista on varattu erityiskäyttöön:

| Osoitteet | Merkitys | Tässä palvelussa |
|---|---|---|
| `127.0.0.1` (`localhost`) | kone itse; ei koskaan lähde verkkoon | dnsdist ja unbound puhuvat toisilleen tässä |
| `192.168.0.0/16`, `10.0.0.0/8` | yksityiset osoitteet, eivät näy internetiin | kotiverkko `192.168.0.x`; VPN `10.233.34.x`; profiilinumeroinnin vanha ECS-alue `10.200–232.x.x` |
| muut | julkiset osoitteet | kodin julkinen IP, jonka `dns.nxd.fi` kertoo |

Merkintä `/24` tai `/32` kertoo, kuinka monta osoitteen alkubittiä on kiinteä: `192.168.0.0/24` tarkoittaa osoitteita `192.168.0.0–255` ja `/32` täsmälleen yhtä osoitetta.

IP-osoite vie paketin oikealle koneelle ja **portti** (`0–65535`) oikealle ohjelmalle koneen sisällä. Sama kone voi kuunnella monessa portissa: Caddy portissa `443`, dnsdist portissa `8853` ja niin edelleen. Yhteys tunnistetaan neljällä arvolla: lähde-IP, lähdeportti, kohde-IP ja kohdeportti.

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
| Tässä palvelussa | DoH (`443`), DoT (`853`), SSH | tavallinen DNS (`53`), WireGuard (`51820`), HTTP/3 (`443`) |

Protokollat ovat kerroksittain kuin kirjekuoret toistensa sisällä. DoH-kysely on DNS-viesti HTTP-pyynnön sisällä, se TLS:n sisällä, se TCP:n sisällä ja se IP-paketin sisällä. Kerroksiin viitataan numeroilla: **layer 4** on kuljetus (TCP, UDP) ja **layer 7** sovellus (HTTP, DNS). DoH:n layer-7-käsittely tapahtuu Caddyssä ja dnsdistissä ja DoT:n TLS-päätös dnsdistissä; Caddy tekee DoT:lle vain layer-4-välityksen ja hoitaa layer 7:ssä webin ja profiilien DoH:n `:443`-reitin (ks. Käänteinen välityspalvelin ja TCP-välityspalvelin).

## DNS

DNS (Domain Name System) muuttaa nimen IP-osoitteeksi. Selain ei voi avata osoitetta `yle.fi` ennen kuin joku kertoo, että nimi vastaa esimerkiksi osoitetta `13.32.x.x`. DNS on hajautettu tietokanta: kukaan ei tiedä kaikkia nimiä, vaan kukin domain ylläpitää omia tietueitaan omilla nimipalvelimillaan.

DNS:ssä on kolme roolia:

- **Stub resolver** on laitteen oma DNS-asiakas. Se ei selvitä mitään itse, vaan kysyy kaiken yhdeltä resolverilta. Tässä palvelussa se on puhelimen DoH- tai DoT-asiakas.

- **Rekursiivinen resolveri** selvittää vastauksen kysymällä nimipalvelimilta ketjussa ja muistaa tuloksen. Tässä palvelussa se on unbound (ja dnsdist sen edessä). Jos unbound lakkaa vastaamasta, dnsdist ohjaa kyselyt sen sijaan vararesolverille DNS4EU:lle (`86.54.11.1`) — suodatus ja rajat tehdään silti dnsdistissä ennen välitystä.

- **Autoritatiivinen nimipalvelin** tietää lopullisen vastauksen omalle domainilleen. `nxd.fi`:n autoritatiiviset palvelimet ovat OVH:lla.

Rekursiivinen haku etenee nimen oikeasta reunasta vasemmalle eli ylhäältä alas. Nimelle `www.yle.fi`:

1. Juuripalvelin (yksi 13 juuriosoitteesta): "En tiedä, mutta `.fi`:n nimipalvelimet ovat nämä."

2. `.fi`:n nimipalvelin (Traficom): "`yle.fi`:n nimipalvelimet ovat nämä."

3. `yle.fi`:n nimipalvelin: "`www.yle.fi` on `13.32.x.x`."

unbound muistaa jokaisen välivaiheen. Kun seuraavaksi kysytään `areena.yle.fi`, se kysyy suoraan `yle.fi`:n nimipalvelimelta, koska juuren ja `.fi`:n vastaukset ovat jo muistissa.

Haun voi katsoa itse minillä: `dig +trace www.yle.fi` näyttää jokaisen portaan, ja `dig @127.0.0.1 www.yle.fi` kysyy dnsdistiltä kuten kotiverkon laite.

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
| `A` / `AAAA` | IPv4- / IPv6-osoite | `dns.nxd.fi` → kodin julkinen IP |
| `CNAME` | "kysy tämän nimen sijaan tuota" | `*.dns.nxd.fi` → `dns.nxd.fi` |
| `NS` | domainin nimipalvelimet | `nxd.fi` → OVH:n palvelimet |
| `MX` | sähköpostipalvelin | `nxd.fi` → OVH:n postipalvelin |
| `TXT` | vapaa teksti | SPF; ACME-haasteen `_acme-challenge` |
| `HTTPS` (tyyppi 65) | yhteysvihjeet (protokollat, IP-vihjeet) | iPhone kysyy tätä `A`:n rinnalla |
| `PTR` | käänteinen haku: IP → nimi | `ip-tag` päättelee IP:n omistajan (esim. operaattori) |

Jokaisella vastauksella on **TTL** (*time to live*): kuinka monta sekuntia vastauksen saa muistaa. Jos `dns.nxd.fi`:n TTL on `60` ja IP vaihtuu, laitteet, jotka kysyivät juuri ennen vaihtoa, yrittävät vanhaan osoitteeseen vielä enintään minuutin.

Vastauksella on myös tilakoodi:

| Koodi | Merkitys | Missä näkyy |
|---|---|---|
| `NOERROR` | onnistui (vastaus voi silti olla tyhjä, jos nimellä ei ole kysyttyä tyyppiä) | tavallinen vastaus |
| `NXDOMAIN` | nimeä ei ole; palvelun nimi tulee tästä | kirjoitusvirhe nimessä |
| `SERVFAIL` | resolveri ei saanut luotettavaa vastausta | DNSSEC-virhe, nimipalvelin ei vastaa |
| `REFUSED` | palvelin kieltäytyy | dnsdist: tuntematon profiili tai rajan ylitys |

Estetty nimi saa dnsdistiltä vastauksen `0.0.0.0` (tila `NOERROR`). Laite yrittää yhteyttä olemattomaan osoitteeseen ja epäonnistuu heti, joten mainospaikka jää tyhjäksi eikä sivu jää odottamaan.

Tavallinen DNS kulkee UDP:n portissa `53` salaamattomana. Kuka tahansa verkon varrella (vieras wifi, operaattori) näkee jokaisen kysytyn nimen ja voi jopa vaihtaa vastauksen. Tämän takia palvelu käyttää DoH:ta ja DoT:ta, ja portti `53` on auki vain kotiverkkoon ja VPN:ään.

## EDNS ja ECS (historiaa)

Alkuperäinen DNS-viesti on pieni ja kiinteämuotoinen: UDP-vastaus sai olla enintään 512 tavua, eikä viestiin mahtunut lisätietoja. **EDNS** (*Extension Mechanisms for DNS*) lisää viestiin laajennusosion, jossa kysyjä kertoo, kuinka suuren vastauksen se ottaa vastaan (nykyään yleensä 1232 tavua), ja jossa voi kulkea numeroituja lisätietoja (optioita). DNSSEC-allekirjoitukset tarvitsevat isomman koon.

Yksi optioista on **ECS** (*EDNS Client Subnet*, optio 8). Sen alkuperäinen tarkoitus on, että suuri julkinen resolveri kertoo nimipalvelimelle, mistä verkosta kysyjä tulee, jotta sisällönjakeluverkko voi antaa lähimmän palvelimen osoitteen.

Tässä palvelussa ECS:ää käytettiin sisäisenä tunnisteena ennen C1:tä (profiili tunnistetaan nyt dnsdistin sisällä CDB-paketista ja osoitteisto poistui C2-2:ssa). Pi-hole näki muuten kaikkien kyselyjen tulevan osoitteesta `127.0.0.1` (dnsdist), eikä se osannut erottaa profiileja. Esimerkki:

```
puhelin ──DoH /dns-a1b2…──> Caddy ──> dnsdist
  dnsdist: polku a1b2… = a3f9c1_liisa, profiili kids
  dnsdist lisää kyselyyn: ECS 10.200.7.3/32
                          ──> Pi-hole
  Pi-hole: asiakas 10.200.7.3 kuuluu ryhmään kids → kids-listat
                          ──> unbound (ilman ECS:ää) ──> internet
```

Pi-hole käsitteli ECS-osoitetta asiakkaan osoitteena ja valitsi ryhmän sen mukaan. Pi-hole ei lähettänyt ECS:ää eteenpäin unboundille, joten keksitty osoite ei vuotanut internetiin.

Saman voi tehdä käsin, mikä oli kätevä testi: `dig @127.0.0.1 +subnet=10.200.7.3/32 example.com` kysyi Pi-holelta kuin kyseinen profiili. Esimerkiksi `kids`-profiilin estojen testaus tehtiin näin.

## DNSSEC

DNSSEC lisää DNS-vastauksiin digitaaliset allekirjoitukset, joten resolveri voi todeta, ettei vastausta ole väärennetty matkalla. Ilman sitä hyökkääjä voisi syöttää resolverille väärän osoitteen (esim. pankin nimelle oman palvelimensa), ja resolveri muistaisi sen TTL:n ajan.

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

unbound tarkistaa koko ketjun. Jos jokin allekirjoitus ei täsmää, se palauttaa `SERVFAIL` eikä väärää osoitetta. Onnistuneesti tarkistetussa vastauksessa on lippu `ad` (*authenticated data*).

Kokeile minillä:

- `dig nxd.fi` → lipuissa `ad`, koska `nxd.fi` on allekirjoitettu.
- `dig dnssec-failed.org` → `SERVFAIL`. Domain on tarkoituksella rikki allekirjoitettu testejä varten, joten `SERVFAIL` todistaa, että tarkistus toimii.

Kaikkia domaineja ei ole allekirjoitettu; niiden vastaukset hyväksytään ilman tarkistusta (ei `ad`-lippua). DNSSEC todistaa vastauksen aitouden, mutta ei salaa sitä: salauksen hoitavat DoH ja DoT.

## Välimuistit

Vastaus voi olla muistissa kolmessa kerroksessa, ja jokainen pitää sen TTL:n ajan.

| Kerros | Muistaa | Tyhjennys |
|---|---|---|
| Laite (puhelin, selain) | viimeisimmät vastaukset, myös `0.0.0.0` | lentokonetila päälle ja pois, selaimen uudelleenkäynnistys |
| dnsdist | CDB-paketti (päätösdata, ei vastausvälimuistia) | `sudo bundle-build` / `sudo systemctl restart dnsdist` |
| unbound | vastaukset internetistä | `sudo systemctl restart unbound` |

Välimuisti tekee toistuvista kyselyistä millisekunnin mittaisia: ensimmäinen haku `www.yle.fi` voi kestää `50 ms` (kolme nimipalvelinta), seuraava alle `1 ms`.

Esimerkki siitä, miksi muutos ei näy heti:

1. Klo `12.00` puhelin kysyy `tracker.example`, ja dnsdist estää sen: `0.0.0.0`. Estolle annetaan lyhyt TTL, mutta selain ja käyttöjärjestelmä voivat pitää vastauksen omassa muistissaan pidempään.

2. Klo `12.01` nimi sallitaan omissa säännöissä.

3. Puhelin käyttää yhä muistamaansa vastausta, kunnes sen muisti vanhenee tai se tyhjennetään (lentokonetila).

Myös "nimeä ei ole" (`NXDOMAIN`) muistetaan (*negatiivinen välimuisti*), joten juuri luotu uusi nimi voi näkyä olemattomana jonkin aikaa.

## Julkisen avaimen salaus ja tiivisteet

Lähes kaikki palvelun suojaus perustuu **avainpariin**: yksityinen avain pysyy omistajalla, julkisen voi jakaa kenelle tahansa. Avaimet liittyvät toisiinsa matemaattisesti, mutta julkisesta ei voi laskea yksityistä. Vertauskuva: julkinen avain on avoin riippulukko, jota kuka tahansa voi käyttää laatikon lukitsemiseen, mutta vain yksityisen avaimen haltija saa lukon auki.

Salaustapoja on kaksi:

| | Symmetrinen | Epäsymmetrinen (avainpari) |
|---|---|---|
| Avaimet | sama avain salaa ja avaa | julkinen ja yksityinen |
| Nopeus | erittäin nopea | hidas |
| Ongelma | avain pitää toimittaa toiselle turvallisesti | ei sovi suurelle datamäärälle |
| Esimerkki | AES, ChaCha20; `gpg`-salasana | Ed25519, ECDSA, X25519 |

Käytännössä niitä käytetään yhdessä: avainparilla sovitaan yhteinen salaisuus, ja varsinainen data salataan sillä nopeasti symmetrisesti.

Avainparilla tehdään kolmea asiaa:

- **Allekirjoitus:** omistaja allekirjoittaa datan yksityisellä avaimella, ja kuka tahansa voi tarkistaa sen julkisella. Todistaa, kuka datan teki ja ettei sitä ole muutettu.

- **Avainten sopiminen (Diffie–Hellman):** kaksi osapuolta laskee omista avainpareistaan saman yhteisen salaisuuden lähettämättä sitä verkossa. Vertauskuva: kumpikin sekoittaa yhteiseen perusväriin oman salaisen värinsä ja lähettää sekoituksen. Kumpikin lisää saamaansa sekoitukseen vielä oman salaisen värinsä, ja molemmille syntyy sama lopputulos. Salakuuntelija näkee vain sekoitukset eikä pysty erottamaan niistä salaisia värejä.

- **Salaus vastaanottajalle:** data salataan vastaanottajan julkisella avaimella, ja vain yksityisen avaimen haltija saa sen auki.

**Tiiviste** (*hash*, esim. SHA-256) on datan "sormenjälki": mistä tahansa datasta lasketaan kiinteän mittainen luku (64 heksamerkkiä). Sama data antaa aina saman tiivisteen, mutta pienikin muutos muuttaa sen täysin, eikä tiivisteestä voi palauttaa dataa.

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
| SSH | kirjautuminen avaimella: palvelin tarkistaa, että asiakas pystyy allekirjoittamaan yksityisellä avaimella; GitHubin *deploy key* toimii samoin |
| iOS-profiili | `nxd_doh.mobileconfig` allekirjoitetaan palvelimen varmenteella |
| Varmuuskopio (`age`) | salataan julkisella avaimella palvelimella, avataan yksityisellä muualla; palvelimelle murtautuja ei saa vanhoja kopioita auki |
| `file-check` | SHA-256-tiivisteet tiedostoista |

## Satunnaiset tunnisteet

Profiilin DoH/DoT-nimi (`<16 hex>.dns.nxd.fi` — sama tunniste molemmille; F4-ajan profiileilla 32 heksamerkkiä, molemmat kelpaavat), DoH-osoite ja latauspolku ovat satunnaisia. 16 heksamerkkiä on 64 bittiä eli noin `1,8 × 10¹⁹` vaihtoehtoa. Vaikka hyökkääjä kokeilisi miljoonaa tunnistetta sekunnissa, oikean osuminen veisi keskimäärin satoja tuhansia vuosia, ja palomuurin ja dnsdistin rajat hidastavat kokeilua paljon enemmän. Siksi tunniste toimii salasanana: sen tietävä käyttää profiilia, muut saavat `REFUSED` tai yhteys katkaistaan. Jos tunniste vuotaa, se vaihdetaan (`rotate-sni`, `rotate-download-path`).

## Kvanttiturvallisuus ja salauksen tulevaisuus

Kvanttitietokone ei ole murtanut tämän palvelun salausta. Kyse on ennakoinnista: hyökkääjä voi tallentaa salattua liikennettä jo nyt ja yrittää purkaa sitä myöhemmin, jos salausmenetelmät heikkenevät. Siksi siirtymä tehdään porrastetusti ennen kuin muutos on pakko tehdä kiireessä.

### Luottamuksellisuus, aitous ja eheys

Salaus suojaa kolmea eri asiaa. Ne menevät helposti sekaisin, koska sama TLS-yhteys tekee kaikki kolme.

| Suoja | Kysymys | Esimerkki |
|---|---|---|
| **Luottamuksellisuus** | saako ulkopuolinen lukea sisällön? | DNS-kyselyt eivät näy vieraan wifin ylläpitäjälle |
| **Aitous** | onko toinen osapuoli se, joka väittää? | laite tietää, että se puhuu palvelimelle `dns.nxd.fi` eikä väärälle palvelimelle |
| **Eheys** | onko dataa muutettu matkalla? | DNS-vastausta tai allekirjoitettua profiilia ei voi muuttaa huomaamatta |

Avainten sopiminen ja allekirjoitus suojaavat eri asiaa. Avainten sopimisesta syntyy istuntoavain, jolla liikenne salataan. Jos se murretaan myöhemmin, vanha tallennettu liikenne voi paljastua. Varmenteen tai profiilin allekirjoitus puolestaan todistaa aitouden ja eheyden. Jos allekirjoitusmenetelmä murtuu vasta vuosien kuluttua, se ei yksin avaa vanhoja salattuja tallenteita, mutta sen jälkeen hyökkääjä voi esittäytyä palvelimena tai väärentää uusia allekirjoituksia. Siksi tallennetun liikenteen kannalta tärkein muutos on kvanttikestävä avainten sopiminen. Varmenneallekirjoitusten siirtymä tulee myöhemmin, mutta se on silti tarpeellinen.

### Tallenna nyt, pura myöhemmin

Yksinkertainen esimerkki:

1. Vuonna 2026 hyökkääjä tallentaa DoT-yhteyden salatut paketit reitittimen tai operaattorin verkosta. Hän ei saa niitä auki.

2. Vuosien kuluttua hän saa käyttöön riittävän vahvan kvanttitietokoneen.

3. Jos yhteyden avain sovittiin pelkällä klassisella X25519-vaihdolla, hyökkääjä voi ehkä laskea istuntoavaimen ja purkaa tallenteen.

4. Jos avain sovittiin hybridimenetelmällä, hän joutuu murtamaan sekä X25519:n että ML-KEM:in. Toinenkin kestävä osa riittää pitämään tallenteen suljettuna.

Tämä on *harvest now, decrypt later* eli "kerää nyt, pura myöhemmin" -riski. Se koskee erityisesti liikennettä, jonka sisällöllä on arvoa vielä vuosienkin kuluttua. DNS-kyselyt kertovat laitteen käyttämistä palveluista, joten nekin kannattaa suojata etukäteen.

### Shor, Grover ja algoritmien kesto

Kaksi kvanttialgoritmia ovat käytännön kannalta tärkeitä:

| Algoritmi | Mihin vaikuttaa | Mitä se tarkoittaa |
|---|---|---|
| **Shor** | RSA, Diffie–Hellman, ECDH/ECDHE, ECDSA, Ed25519, Curve25519/X25519 | voi murtaa nämä julkisen avaimen menetelmät riittävän vahvalla kvanttitietokoneella |
| **Grover** | symmetriset avaimet, kuten AES ja ChaCha20 | nopeuttaa raakaa avainten arvausta, mutta vain osittain |

Shorin algoritmi hyödyntää sitä matemaattista rakennetta, johon RSA ja elliptisten käyrien menetelmät perustuvat. Siksi myös Curve25519- ja X25519-perustainen avainten sopiminen on klassista salausta, vaikka ne ovat nykymittojen mukaan erittäin vahvoja.

Groverin algoritmi ei murra AES:ää tai ChaCha20:tä samalla tavalla. Se pienentää raa’an avainarvauksen työmäärää: käytännön nyrkkisääntönä kvanttihyökkäystä vastaan 256 bitin avain vastaa suunnilleen 128 bitin vahvuutta. Se on yhä erittäin vahva taso. Siksi AES-256 ja ChaCha20 ovat vertailussa turvallisia, eikä niitä tarvitse vaihtaa samalla tavalla kuin julkisen avaimen menetelmiä.

**RSA-4096 ei ole kvanttiturvallinen.** Se on vain tavallista RSA:ta suuremmalla avaimella. Suurempi avain hidastaa klassista murtoa, mutta ei muuta sitä perusongelmaa, jonka Shorin algoritmi ratkaisee. Sama pätee myös P-256:een ja P-384:ään: P-384 on klassisesti vahvempi, mutta edelleen elliptisen käyrän menetelmä.

### ML-KEM, ML-DSA ja hybridi

**ML-KEM** on kvanttikestäväksi suunniteltu avaimen kapselointimenetelmä. Vertauskuva: lähettäjä tekee vastaanottajan julkisella avaimella suljetun paketin, jonka sisällä on satunnainen jaettu salaisuus. Vastaanottaja avaa paketin yksityisellä avaimella. ML-KEM ei perusta turvallisuuttaan tekijöihin jakamiseen tai elliptisten käyrien logaritmiongelmaan vaan erilaiseen matemaattiseen rakenteeseen. TLS:ssä käytetään yleensä ML-KEM-768-parametrijoukkoa.

**ML-DSA** on puolestaan kvanttikestäväksi suunniteltu allekirjoitusmenetelmä. Se ei sovi istuntoavaimen sopimiseen vaan allekirjoituksiin: varmenteisiin, profiileihin ja muihin todisteisiin. ML-KEM ja ML-DSA eivät siis korvaa toisiaan, koska ne tekevät eri työn.

Käytännön siirtymässä käytetään ensin **hybridiä**. Se yhdistää klassisen ja kvanttikestävän avainten sopimisen:

```
X25519MLKEM768 = X25519 + ML-KEM-768
```

Molemmista lasketaan oma salaisuutensa, ja ne sekoitetaan yhdeksi istuntoavaimeksi. Hyökkääjän pitää murtaa molemmat osat. Jos ML-KEM:issä löytyy myöhemmin heikkous, klassinen X25519 ei ainakaan heikennä yhdistelmää. Jos kvanttitietokone murtaa X25519:n, ML-KEM suojaa yhteyttä edelleen. Luku 768 on ML-KEM:in parametrijoukko eikä tavallinen avainpituus bitteinä.

### Miksi julkiset kvanttiturvalliset varmenteet eivät ole vielä arkipäivää

Varmenne on eri asia kuin istuntoavaimen sopiminen. Vaikka TLS-yhteys käyttäisi hybridimenetelmää, palvelimen varmenne voi edelleen olla klassinen ECDSA-varmenne. Se ei ole ristiriita: varmenne todistaa palvelimen aitouden, ja hybridimenetelmä suojaa istunnon sisällön.

Julkisten web-varmenteiden kvanttisiirtymä ei ole vielä käytännössä valmis. ML-DSA on olemassa standardina, mutta sen käyttö vaatii tuen varmentajilta, selainten, käyttöjärjestelmien, varmenteiden julkisilta lokeilta ja muulta tarkistusinfrastruktuurilta. Tämä siirtymä on alkanut, mutta yleisesti luotettuja julkisia kvanttiturvallisia varmenteita ei voi vielä ottaa käyttöön tavalliseen web-palveluun. Siksi palvelun varmenteen vahvistaminen P-256-avaimesta P-384-avaimeen on vain välivaiheen klassinen kovenus, ei kvanttisiirtymä.

### Varmuuskopiot ja age

`age` suojaa tiedoston käytännössä kahdella kerroksella:

1. Arkiston sisältö salataan satunnaisella symmetrisellä tiedostoavaimella.

2. Tämä tiedostoavain kääritään eli salataan erikseen jokaiselle vastaanottajalle. Vastaanottaja avaa yksityisellä avaimellaan vain tiedostoavaimen kääreen.

Varmuuskopiot on siirretty kvanttikestävään `age1pq1…`-vastaanottajaan, joka on hybridi: se yhdistää ML-KEM-768:n ja klassisen X25519:n. Uudet kopiot avautuvat vain uudella yksityisellä avaimella. Vanhat `age1…`-kopiot jäävät klassisiksi — niitä ei salata uudelleen, joten vanha yksityinen avain pitää säilyttää niiden purkamiseksi. Jos vanhojen kopioiden sisältö pitää suojata pitkäksi aikaa, ne voi purkaa hallitusti ja salata uudelleen. Jos hyökkääjä on jo tallentanut vanhan salatun kopion, uudelleensalaus ei poista tuota tallennetta.

Purku vaatii `age`-version `1.3.0` tai uudemman koneella, jolla kopio avataan — vanhempi versio ei ymmärrä `age1pq1…`-avainta. Palvelimella `backup` käyttää käsin asennettua `/usr/local/bin/age`-versiota v1.3.2, koska Debianin `age` 1.2.1 ei tue `age1pq1`-avaimia. Uudelle koneelle siirrettäessä tai jos `/usr/local`-kansio puuttuu, `age` pitää asentaa ohjeen `05-recovery.md` mukaisesti.

### SSH

Nykyinen OpenSSH tukee hybridiä `mlkem768x25519-sha256` -avaimenvaihtoa, ja uusissa versioissa se on oletus. Tämä suojaa SSH-istunnon salattua sisältöä. SSH-palvelimen ja käyttäjän pitkäaikaiset avaimet ovat eri asia: ne tunnistavat osapuolet, mutta avaintenvaihto päättää, kuinka hyvin istunnon salaus kestää myöhemmän purkamisen.

SSH:n riski on tässä palvelussa pienempi kuin DoH:n ja DoT:n, koska SSH on auki vain kotiverkosta ja WireGuardista. Se ei ole suoraan internetissä. Kannattaa silti varmistaa, että sekä palvelin että asiakas käyttävät hybridimenetelmää. Macilla tai muulla asiakkaalla yhteyden voi testata näin:

```
ssh -vv <käyttäjä>@mini true 2>&1 | grep 'kex: algorithm'
```

Odotettu rivi sisältää `mlkem768x25519-sha256`. Myös vanhempi `sntrup761x25519-sha512@openssh.com` on hybridi. Jos rivillä on pelkkä klassinen menetelmä, syynä voi olla vanha asiakas tai palvelin. Jos palvelin tarjoaa hybridiä mutta asiakas silti valitsee klassisen, asiakkaan oma oletusjärjestys asettaa klassisen ensimmäiseksi — korjaus on yksi rivi asiakkaan `~/.ssh/config`-tiedostoon:

```
Host mini 192.168.0.99
    KexAlgorithms +mlkem768x25519-sha256
```

Tämä Mac tarvitsi tämän rivin: sen OpenSSH-oletusjärjestys asetti `ecdh-sha2-nistp256`-menetelmän ensimmäiseksi (varmistettu 2026-12-05).

### Palvelun tilanne ja suunnitelma

| Järjestelmä | Mitä se suojaa | Nykyinen algoritmi | Kvanttiriski | Suunniteltu parannus | Operatiivinen vaikutus |
|---|---|---|---|---|---|
| DoH/DoT TLS:n avaimenvaihto | istunnon salattu sisältö | DoH `:443`: X25519MLKEM768 tai klassiset ryhmät (`x25519`, `secp256r1`); DoT `:853`: X25519 tai X25519MLKEM768 | DoH- ja DoT-kättely voivat avautua myöhemmin klassisella vaihdolla | `:443` pelkäksi hybridiksi ja DoT `:853` hybridiksi myöhemmin (`dnsdist` ≥ `2.2`: `ecdheCurves`) | hybridiä tukematon asiakas ei enää yhdistä |
| TLS-varmenteet | palvelimen aitous | ECDSA P-384 | tuleva väärentäminen, ei vanhojen tallenteiden purku | tehty — P-384 välivaiheena; varsinainen kvanttivarmenne vasta kun ekosysteemi on valmis | uusiminen, dnsdist-synkronointi ja testaus |
| WireGuard | VPN-liikenteen salaus | Curve25519-perustainen kättely | tallennettu VPN-liikenne voi avautua myöhemmin | laitekohtainen `PresharedKey`; myöhemmin mahdollinen Rosenpass-automaatio | avain pitää jakaa ja vaihtaa molemmissa päissä |
| SSH | ylläpitoistunnon salaus | hybridi `mlkem768x25519-sha256` (varmistettu 2026-12-05) | pienempi, koska SSH ei näy internetiin | tehty — hybridi varmistettu käytössä | yksi rivi asiakkaan `~/.ssh/config`-tiedostoon, jos sen oletusjärjestys valitsee klassisen |
| `age`-varmuuskopiot | kopioiden luottamuksellisuus | `age1pq1…`-hybridi (ML-KEM-768 + X25519); vanhat kopiot jäävät klassisiksi `age1…`-kopioiksi | vanhat `age1…`-kopiot voivat avautua myöhemmin | tehty — siirretty `age1pq1…`-vastaanottajaan | purkava kone tarvitsee `age` ≥ `1.3.0`; palvelimella `/usr/local/bin/age` v1.3.2 käsin asennettuna |
| `mobileconfig`-allekirjoitus | profiilin aitous ja eheys | sama ECDSA P-384 -varmenne kuin palvelimella | tuleva profiilin väärentäminen; ei liity tallenteiden purkuun | tehty — P-384 käytössä | profiilit pitää luoda uudelleen ja testata |
| DNSSEC (unbound) | DNS-vastausten aitous ja eheys | klassiset allekirjoitusmenetelmät | tuleva väärentäminen; DNSSEC ei salaa liikennettä | seurata DNSSEC-standardien siirtymää | ei välitöntä palvelinmuutosta |

### Operatiivinen tarkistuslista

1. Kartoita, mitkä asiakkaat tukevat TLS 1.3:a ja `X25519MLKEM768`-ryhmää.

2. Lisää jokaiselle WireGuard-laitteelle oma vahva `PresharedKey` ja testaa yhteys — inventaario, käännöt ja tarkistus hoitaa `wg-psk`-komento.

3. Varmuuskopioiden `age1pq1…`-avainpari on luotu ja käytössä (tehty); vanhat `age1…`-kopiot jäävät klassisiksi eikä niitä salata uudelleen.

4. Varmenneavaimet on vaihdettu P-256:sta P-384:ään (tehty, `key_type p384` -asetus) — välivaiheen kovennus.

5. TLS 1.3 vaaditaan vähimmäistasoksi (asetus tehty — Caddy `protocols tls1.3`, dnsdist `minTLSVersion="tls1.3"`).

6. Hybridiavaimenvaihto käytössä `:443`-portilla (`curves x25519mlkem768 x25519 secp256r1` — hybridi ensin, klassiset ryhmät sallittu vanhempia asiakkaita varten); pelkkä hybridi otetaan käyttöön myöhemmin. `:853` odottaa `dnsdist` ≥ `2.2` -versiota (`ecdheCurves`).

7. SSH käyttää hybridimenetelmää sekä palvelimella että ylläpitäjän asiakkaalla (varmistettu 2026-12-05).

8. Palautus- ja avaintenvaihto-ohjeet on kirjattu (tehty 2026-12-05): koottu osioon *Avainten kierto ja palautus* alla.

### Asiakasvaatimukset ja epäonnistunut yhteys

Portti `443` vaatii asiakkaalta TLS 1.3:n ja hyväksyy sekä hybridiryhmän `X25519MLKEM768` että klassiset ryhmät (`x25519`, `secp256r1`) — hybridi on tarjolla ensimmäisenä, joten sitä tukeva asiakas käyttää sitä ja vanhempi asiakas neuvottelee klassisen. Rajoitus koskee DoH:ta, profiilien latausta ja julkista sivua. Jos asiakas ei tue TLS 1.3:a lainkaan, kättely epäonnistuu: yhteys ei muodostu eikä kättely neuvottele TLS 1.2:ta. Laite näyttää tavallista yhteysvirhettä — kyseessä ei ole estetty DNS-vastaus vaan aukeamaton yhteys.

Portti `853` (DoT) vaatii TLS 1.3:n mutta sallii edelleen klassiset ryhmät, koska `dnsdist` saa ryhmärajoituksen (`ecdheCurves`) vasta versiossa `2.2`.

Vähimmäisversiot alustoittain (tarkempi matriisi ja käytössä olevat laitteet: `docs/plans/client-inventory.md`):

| Alusta | TLS 1.3 | `X25519MLKEM768` |
|---|---|---|
| iOS / macOS | kyllä | versiosta `26` |
| Chrome / Chromium | kyllä | versiosta `131` |
| Firefox | kyllä | `132` (työpöytä), `145` (Android) |
| OpenSSL-asiakkaat | kyllä | versiosta `3.5` |
| Android Private DNS | kyllä | ei varmistettu — uusi Android-asiakas tarvitsee käytännön kokeen |

`nxd/public`-demoasiakkaita ei voi luetella etukäteen — riski on hyväksytty, koska palvelu on vain kotikäytössä. Tavallisen DNS:n LAN- ja VPN-asiakkaat (`:53`) eivät käytä TLS:ää lainkaan, joten nämä vaatimukset eivät koske niitä.

### Avainten kierto ja palautus

Jokaisen osan avaintenvaihto ja paluu edelliseen tilaan on koottu tähän:

- **WireGuardin jaetut avaimet.** Laitteen avain vaihdetaan `wg-psk rotate <laite>` ja palautetaan `wg-psk rollback <laite>`; vanhat avaimet jäävät kansioon `/etc/wireguard/psk-backups/` eivätkä poistu automaattisesti. Laite tarvitsee uudet asetukset käännön jälkeen. Yksityiskohdat: *WireGuard*-osio alla.

- **Varmuuskopioiden salausavain.** Uusi `age`-avainpari luodaan aina Git-varaston ja palvelimen ulkopuolella; palvelimelle ja Gitiin vaihdetaan vain julkinen vastaanottaja (`server/backup-recipient.txt`), ja yksi oikea salaus–purku-kierros varmistetaan ennen käyttöönottoa. Vanhat `age1…`-kopiot avautuvat vain vanhalla yksityisellä avaimella — molemmat avaimet säilytetään (`05-recovery.md`). Vanhat kopiot voi halutessa purkaa ja salata uudelleen.

- **Varmenneavainten tyyppi.** `key_type`-asetus määrää avaintyypin, ja tyyppi vaihtuu vasta varmennetta uusittaessa. Pakotettu vaihto: poista Caddyn tallentamat varmenteet ja käynnistä Caddy uudelleen, aja sitten `sync-dnsdist-cert` ja luo profiilit uudelleen (`update-all-profiles`). Paluu edelliseen tyyppiin on sama toimenpide toiseen suuntaan. `sync-dnsdist-cert` jättää vanhan varmenteen käyttöön, jos uusi avainpari ei läpäise tarkistusta.

- **TLS:n vähimmäisversio ja hybridivaatimus.** Caddy-puolen paluu: poista `protocols`- tai `curves`-rivi Caddyfilestä ja aja `deploy` — manifesti käynnistää Caddyn uudelleen. DoT-puolen vastaavat asetukset ovat `minTLSVersion` ja myöhemmin `ecdheCurves` `dnsdist.conf`-tiedostossa.

- **SSH.** Palvelimen `KexAlgorithms`-rajoitusta ei ole vielä asetettu — se odottaa, kunnes pääsyn palautus on varmistettu. Rajoitetta asetettaessa pidä yksi istunto auki ja testaa toinen yhteys ennen sulkemista. Asiakkaan korjaus on yksi rivi `~/.ssh/config`-tiedostossa (*SSH*-osio yllä).

- **Yleinen paluu.** Mikä tahansa asetusmuutos palautuu myös deployoimalla edellinen testattu tagi: `deploy <tag>`.

### Mikä muuttuu käytännössä?

- Tiukka TLS- tai hybridivaatimus parantaa luottamuksellisuutta, mutta yhteensopimaton asiakas ei enää yhdistä lainkaan.

- Uusi `PresharedKey`-asetus pitää asentaa sekä palvelimelle että laitteelle. Jos vain toinen pää muutetaan, tunneli katkeaa.

- Uudet varmuuskopioavaimet suojaavat vain tulevat kopiot. Vanhoja kopioita pitää tarvittaessa salata uudelleen.

- Varmennetta vaihdettaessa pitää huomioida uusiminen, `sync-dnsdist-cert` ja `mobileconfig`-profiilien uudelleenluonti sekä testaus yhdellä laitteella ennen laajaa jakelua.

- Yksikään yksittäinen muutos ei tee koko palvelusta kvanttiturvallista. Kyseessä on porrastettu siirtymä: ensin varmistetaan helpot ja yhteensopivat osat, sitten tiukennetaan vaatimuksia.

## TLS

TLS (*Transport Layer Security*) salaa yhteyden ja todistaa, että palvelin on se, mikä se väittää olevansa. Se on HTTPS:n, DoH:n ja DoT:n alla. Yhteys alkaa kättelyllä (TLS 1.3):

1. **ClientHello:** laite kertoo tukemansa salausmenetelmät, lähettää oman osuutensa avainten sopimisesta ja ilmoittaa nimen, johon se haluaa yhdistää (**SNI**, *Server Name Indication*). SNI kulkee salaamattomana, koska palvelimen pitää tietää, minkä varmenteen se näyttää.

2. **ServerHello:** palvelin valitsee menetelmän ja lähettää oman osuutensa. Molemmat laskevat nyt yhteisen istuntoavaimen (Diffie–Hellman tai hybridimenetelmä), ja loppu kättelystä on salattua.

3. **Varmenne:** palvelin lähettää varmenteensa ja allekirjoittaa kättelyn yksityisellä avaimellaan, mikä todistaa, että avain on sen hallussa.

4. **Tarkistus:** laite tarkistaa, että varmenne on luotetun varmentajan allekirjoittama, voimassa ja koskee kysyttyä nimeä. Sen jälkeen data kulkee salattuna.

Kättely vie yhden edestakaisen matkan. Samalle palvelimelle palaava laite voi jatkaa vanhaa istuntoa (*session resumption*), jolloin uusi yhteys aukeaa nopeammin.

Istuntoavain on joka yhteydellä uusi (*forward secrecy*): vaikka palvelimen yksityinen avain vuotaisi myöhemmin, vanhoja tallennettuja yhteyksiä ei saisi sillä auki.

### Avaimenvaihto kättelyssä

Avainten sopiminen tapahtuu kättelyn kahdessa ensimmäisessä vaiheessa: `ClientHello` ja `ServerHello`. Ne eivät vielä salaa varsinaista DNS-dataa, vaan niistä syntyy salaisuus, jolla loppu yhteys suojataan. Tässä kohdassa ratkaistaan, onko tallennettu liikenne kestävä myöhempiä purkuyrityksiä vastaan.

Nykyaikainen asiakas voi käyttää hybridiryhmää `X25519MLKEM768`. Nimi tarkoittaa, että klassinen X25519 ja kvanttikestävä ML-KEM-768 tehdään rinnakkain ja niiden tulokset sekoitetaan yhdeksi istuntoavaimeksi. Palvelu hyväksyy hybridiryhmän molemmilla reiteillä: DoH:n `:443`-yhteydessä, jonka TLS:n päättää Caddy, ja DoT:n `:853`-yhteydessä, jonka TLS:n päättää dnsdist. Modernit asiakkaat voivat siis neuvotella hybridin, kun asiakas itse tukee sitä. Tämä on palvelimen valmius, ei tae siitä, mitä jokainen yhteys käyttää.

Tämä ei tarkoita, että jokainen yhteys olisi jo kvanttiturvallinen. Jos asiakas ei tarjoa hybridiryhmää, sekä `:443`- että `:853`-kättely voi valita tavallisen X25519:n tai muun sallitun klassisen ryhmän. TLS 1.2 ei tue hybridiryhmää lainkaan, ja se on jo kielletty kaikilla julkisilla päätöksillä. Kaikki TLS 1.3 -asiakkaat eivät myöskään tue ML-KEM:iä, joten kättely on edelleen asiakaskohtainen.

Käytetyn ryhmän voi tarkistaa OpenSSL 3.5:llä tai uudemmalla:

```
openssl s_client -connect dns.nxd.fi:443 -servername <16hex>.dns.nxd.fi -groups X25519MLKEM768 -brief </dev/null
openssl s_client -connect dns.nxd.fi:853 -servername <16hex>.dns.nxd.fi -groups X25519MLKEM768 -brief </dev/null
```

Jos palvelin hyväksyy hybridin, vastauksessa näkyy `Negotiated TLS1.3 group: X25519MLKEM768`. Jos kättely epäonnistuu tai ryhmä on muu, palvelin tai asiakkaan TLS-kirjasto ei tue sitä. Käytä profiilin omaa SNI-nimeä, jos haluat testata saman reitin kuin laite. Komento testaa TCP-yhteyden TLS-kättelyn; HTTP/3:n QUIC-kättely on erikseen varmistettava, jos asiakas käyttää sitä.

**TLS 1.3:n vaatimus ja pelkän hybridin vaatimus ovat eri asioita.** TLS 1.3 on välttämätön, koska hybridiryhmää ei voi käyttää TLS 1.2:ssa. Se ei kuitenkaan riitä, koska TLS 1.3 voi edelleen sopia tavallisen X25519:n. Jos palvelin pakottaa vain TLS 1.3:n, vanhat TLS 1.2 -asiakkaat putoavat pois, mutta kaikki TLS 1.3 -yhteydet eivät vielä ole hybridisiä. Jos palvelin vaatii pelkkää hybridiryhmää, salaus on vahvempi onnistuneissa yhteyksissä, mutta asiakas ilman ML-KEM-tukea ei yhdistä lainkaan. Siksi tiukka hybridivaatimus otetaan käyttöön vasta, kun asiakkaiden yhteensopivuus on todistettu.

Mitä verkon varrella (esim. vieras wifi) näkee salatusta yhteydestä:

| Näkyy | Ei näy |
|---|---|
| palvelimen IP ja portti | HTTP-otsakkeet ja DoH-pyynnön runko |
| SNI eli nimi (DoH:ssa ja DoT:ssa profiilin tunniste) | DNS-kyselyt ja vastaukset |
| liikenteen määrä ja ajoitus | — |

Palvelussa TLS puretaan kahdessa paikassa: webin (julkinen sivu, profiilien lataus) ja profiilien DoH:n `:443` TLS:n purkaa Caddy — se välittää `/dns-query`-pyynnöt dnsdistille salaamattomana h2c:nä loopbackissa, joten DoH:n polulla varmenne ei ole käytössä — ja DoT:n (`:8853`) TLS:n dnsdist. Caddy katsoo DoT-yhteydestä vain `ClientHello`n SNI:n ja välittää yhteyden avaamatta sitä (*TLS passthrough*). Siksi dnsdistillä on oma kopio varmenteesta.

Kättelyn voi katsoa itse: `openssl s_client -connect dns.nxd.fi:443 -servername dns.nxd.fi </dev/null` tulostaa varmenneketjun ja sovitun TLS-version.

## Varmenteet ja Let's Encrypt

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

2. Caddy luo OVH:n API:lla tietueen `_acme-challenge.dns.nxd.fi TXT "<merkkijono>"`.

3. Let's Encrypt kysyy tietueen useasta paikasta maailmalla. Kun arvo täsmää, domainin hallinta on todistettu.

4. Let's Encrypt allekirjoittaa varmenteen, ja Caddy poistaa TXT-tietueen.

Varmenteet ovat voimassa `90 vrk`, ja Caddy uusii ne automaattisesti noin `30 vrk` ennen loppua. Lyhyt voimassaolo rajaa vahinkoa, jos avain vuotaa. `check` näyttää jäljellä olevat päivät (`Cert · 84d left`).

Wildcard kattaa vain yhden tason: `abc.dns.nxd.fi` kelpaa, mutta `dns.nxd.fi` itse ja `x.abc.dns.nxd.fi` eivät. Siksi `dns.nxd.fi`:llä on oma varmenteensa.

### Varmenneavaimet ja profiilien allekirjoitus

Varsinaista palvelinvarmennetta kutsutaan *lehtivarmenteeksi*. Se on ketjun viimeinen varmenne, jolla palvelin todistaa aitoutensa kättelyssä. Sen avaintyyppi kertoo, mitä algoritmia palvelimen yksityinen avain käyttää. P-256 ja P-384 ovat molemmat elliptisen käyrän ECDSA-menetelmiä. P-384 on klassisesti vahvempi, mutta se ei ole kvanttiturvallinen.

Caddy luo palvelun varmenteille ECDSA P-384 -avaimet (`key_type p384` -asetus). Siirto P-384-avaimeen on välivaiheen kovennus: se tekee klassisesta laskennasta raskaampaa, mutta ei suojaa Shorin algoritmia vastaan. Tämä muutos koskee lähinnä aitoutta ja allekirjoituksia, ei niinkään vanhojen salattujen tallenteiden purkamista. Tallenteiden salaus riippuu ennen kaikkea kättelyn avaimenvaihdosta, ei varmenteen avaintyypistä.

Sama palvelimen varmenne allekirjoittaa myös Apple-laitteille tehtävät `nxd_doh.mobileconfig`-profiilit. Siksi avaintyypin vaihto ei ole pelkkä Let's Encrypt -uusiminen: uusi varmenne pitää synkronoida myös dnsdistille (`sync-dnsdist-cert`), profiilit pitää luoda uudelleen (`update-all-profiles` tai `update-profile`) ja allekirjoitettu profiili pitää asentaa sekä testata yhdellä laitteella ennen kuin muutoksen katsotaan olevan kunnossa.

Julkisten kvanttiturvallisten varmenteiden siirtymä on vasta alkamassa. ML-DSA-allekirjoituksia ei voi vielä käyttää käytännössä tavallisissa julkisissa web-varmenteissa, koska varmentajien, selainten, käyttöjärjestelmien ja muun tarkistusinfrastruktuurin tuki ei ole vielä valmis. Siksi P-384 on realistinen välivaihe, ei lopullinen kvanttiratkaisu.

## HTTP, HTTPS ja HTTP/2

HTTP-pyynnössä on metodi (`GET` hakee, `POST` lähettää dataa), polku (`/dns-query`), otsakkeet (`Host`, `Content-Type`, ...) ja mahdollinen runko. Vastauksessa on tilakoodi, otsakkeet ja runko. **HTTPS** on HTTP TLS:n sisällä: kaikki, polku mukaan lukien, on salattua; vain palvelimen IP ja SNI näkyvät verkkoon.

```
pyyntö                                    vastaus
POST /dns-query HTTP/2                   HTTP/2 200
Host: <16hex>.dns.nxd.fi                 Content-Type: application/dns-message
Content-Type: application/dns-message
                                          <binäärinen DNS-vastaus>
<binäärinen DNS-kysely>
```

Tilakoodeja, jotka näkyvät `details`-näkymässä (Caddyn pääsyloki — vain web-pyynnöt, DoH ei näy tässä, koska DoH-pyynnöt menevät wildcard-sivustolle, joka ei lokita):

| Koodi | Merkitys | Tyypillinen syy |
|---|---|---|
| `200` | onnistui | normaali web-pyyntö |
| `308` | pysyvä uudelleenohjaus | HTTP (`80`) → HTTPS |
| `404` | ei löydy | tuntematon polku |
| `499` | asiakas sulki yhteyden ennen vastausta | selain luopui pyynnöstä |
| `0` | yhteys katkaistiin ennen pyyntöä | Caddy hylkäsi tuntemattoman liikenteen (skannerit) |

**HTTP/1.1** käsittelee yhdessä yhteydessä yhden pyynnön kerrallaan. **HTTP/2** kuljettaa monta pyyntöä rinnakkain samassa yhteydessä (*multiplexing*), joten puhelin voi lähettää sivun latautuessa kymmeniä DNS-kyselyjä yhtä aikaa avaamatta uusia yhteyksiä. DoH:ssä dnsdist kuuntelee loopbackissa `127.0.0.1:8053` ja puhuu vain HTTP/2:ta; profiilien DoH saapuu Caddyn `:443` `/dns-query`-välityksen kautta poolatulla h2c:llä — Caddy salaa asiakaspuolen ja välittää kohdeyhteyden salaamattomana.

**HTTP/3** käyttää UDP:n päällä kulkevaa QUIC-protokollaa: kättely on nopeampi, ja yhteys säilyy, kun puhelin vaihtaa wifistä mobiiliverkkoon. Caddy tarjoaa HTTP/3:a UDP `443`:ssa ja kertoo siitä jokaisessa HTTPS-vastauksessa otsakkeella `alt-svc: h3=":443"`. Selain kokeilee HTTP/3:a seuraavalla kerralla ja palaa HTTP/2:een, jos UDP ei pääse läpi. DoH:ssa varsinainen DNS-jalusta pysyy TCP:llä: dnsdist puhuu vain HTTP/2:ta, mutta Caddyn `:443` `/dns-query`-reitillä asiakas voi käyttää myös HTTP/3:a — Caddy purkaa QUIC:n ja välittää dnsdistille aina h2c:nä.

## DoH ja DoT

DoH ja DoT ovat sama DNS-viesti salatun yhteyden sisällä. Ero on siinä, miten viesti pakataan.

|  | DoH (DNS over HTTPS) | DoT (DNS over TLS) |
|---|---|---|
| Portti | `:443` Caddyn wildcard `/dns-query`-reitin kautta (profiiliosoite on portiton) | `853`, oma porttinsa |
| Kuljetus | HTTP-pyyntö, DNS-viesti rungossa | TLS-yhteys, DNS-viesti suoraan (pituus + viesti) |
| Profiilin tunniste | nimi `<16hex>.dns.nxd.fi`: DoH-osoitteessa ja SNI:ssä | nimi `<16hex>.dns.nxd.fi`, näkyy SNI:ssä |
| Asiakkaat | iPhone- ja macOS-profiili, selaimet | Androidin Yksityinen DNS |
| Estettävyys | korkea — profiilien DoH (`:443`) ei erotu web-liikenteestä | helppo, portti `853` on tunnistettava |

DoH-kysely voidaan lähettää kahdella tavalla:

- **`POST`:** DNS-viesti kulkee pyynnön rungossa (esimerkki edellä). Runko ei päädy mihinkään lokiin — DoH päättyy dnsdistiin eikä sitä kirjata mihinkään (Caddyn `:443` `/dns-query`-välityksessä wildcard-sivusto ei lokita).

- **`GET`:** DNS-viesti on koodattu osoitteeseen, esimerkiksi `/dns-query?dns=AAABAAABAAAAAAAAA3d3dwN5bGUCZmkAAAEAAQ`. Merkkijono on base64url-koodattu DNS-kysely, josta kysytty nimi (`www.yle.fi`) on helppo purkaa. `GET` toimii HTTP-välimuistien kanssa.

DoH-kyselyt eivät päädy Caddyn pääsylokiin — `:443` `/dns-query`-pyynnöt menevät wildcard-sivustolle, jolla ei ole `log`-lohkoa (pääsyloki on vain päädomainin `{$DOMAIN}`-sivustolla). Caddyn lokiasetuksessa on silti `format filter` -suodatin (`request>uri`-kentän `regexp`-suodattimet), joka peittää `dns`-parametrin arvon (`dns=MASKED`) ja profiililatausten `p-<hex>`-polun (`/p-MASKED/`) web-pyyntöjen URI:ssa — DoH:ssä se ei ole tarpeen.

Androidin Yksityinen DNS hyväksyy vain nimen, ei polkua, joten DoT:ssa profiili tunnistetaan nimestä. Laite yhdistää osoitteeseen `<hex>.dns.nxd.fi:853`, nimi selviää `CNAME`:n kautta osoitteeksi `dns.nxd.fi`, ja nimi kulkee `ClientHello`n SNI:ssä. iPhone ja muut laitteet käyttävät DoH:ta osoitteessa `https://<hex>.dns.nxd.fi/dns-query` — osoite on portiton, joten kaikki yhdistävät `:443`-porttiin: Caddy purkaa TLS:n, välittää `/dns-query`-pyynnön dnsdistille poolatulla h2c:llä ja kopioi SNI:n pyyntökohtaisena `x-nxd-sni`-otsakkeena — tunniste pysyy samana SNI:nä, mutta otsakkeena, ei yhteyskohtaisena asetuksena, joten yksi poolattu yhteys palvelee kaikkia asiakkaita. Porttia ei kirjoiteta osoitteeseen, koska Apple-asiakkaat (iOS `DNSSettings`-profiilit ja macOS `.mobileconfig`) jättävät `ServerURL`in portin huomiotta — ne olisivat yhdistäneet `:443`-porttiin joka tapauksessa, joten portiton osoite toimii kaikille. Tunniste on sama SNI-nimi kuin DoT:ssäkin, ja se näkyy salaamattomana kättelyssä.

Laite pitää yhteyden auki ja lähettää sen kautta peräkkäiset kyselyt. Siksi `details` näyttää DoT:lle yhteyksiä (`97 conns`) eikä kyselyjä: yhdessä yhteydessä voi kulkea satoja kyselyjä.

## Käänteinen välityspalvelin ja TCP-välityspalvelin

**Käänteinen välityspalvelin** (*reverse proxy*) ottaa yhteyden vastaan asiakkaan puolesta ja välittää pyynnön taustapalvelulle, joka ei itse näy internetiin. Asiakas näkee vain välityspalvelimen. Vertauskuva: vastaanottovirkailija, joka ottaa kaikki vieraat vastaan ja ohjaa heidät oikeaan huoneeseen, mutta käännyttää tuntemattomat ovelta. Näin yksi ovi voi hoitaa varmenteet, suodattaa roskaliikenteen ja jakaa pyynnöt eri taustapalveluille.

Välityspalvelin voi toimia kahdella tasolla:

- **Sovellustaso (layer 7):** välityspalvelin ymmärtää protokollan (HTTP), purkaa TLS:n ja voi päättää polun tai otsakkeiden perusteella. Caddy tekee näin webille: se palvelee staattisia tiedostoja (julkinen sivu ja iOS-profiilit), välittää profiilien `/dns-query`-DoH-pyynnöt dnsdistille ja katkaisee (`abort`) muuta liikennettä — kaikki DoH kulkee tämän layer-7-välityspalvelimen kautta.

- **Kuljetustaso (layer 4):** välityspalvelin siirtää TCP-yhteyden tavu tavulta ymmärtämättä sisältöä. Caddyn `layer4`-lisäosa tekee näin DoT:lle: se kurkistaa vain TLS:n `ClientHello`n SNI-nimen, ja jos nimi on muotoa `<hex>.dns.nxd.fi`, se ohjaa salatun yhteyden dnsdistille. Muut nimet katkaistaan.

## PROXY-protokolla

Kun Caddy välittää DoT-yhteyden dnsdistille (`:853` → `127.0.0.1:8853`), dnsdist näkee yhteyden tulevan osoitteesta `127.0.0.1`. Asiakkaan oikea IP katoaisi, eikä IP-raja tai lokit toimisi. **PROXY-protokolla** (versio 2) ratkaisee tämän: Caddy kirjoittaa jokaisen välitettävän yhteyden alkuun pienen otsakkeen, jossa on asiakkaan alkuperäinen IP ja portti, ja dnsdist lukee sen ennen varsinaista dataa. DoH:ssa (`:443` `/dns-query`-välitys) ja tavallisessa DNS:ssä (`:53`) PROXYä ei käytetä: `:53` saapuu suoraan yhteydestä, ja Caddyn DoH-välitys saapuu dnsdistille osoitteesta `127.0.0.1` ilman PROXY-otsaketta (h2c-välitys, ei layer4-välitys), mutta asiakkaan IP kulkee `X-Forwarded-For`-otsakkeessa, johon dnsdist luottaa.

Versio 2 on binäärinen, mutta sisältö vastaa version 1 tekstiriviä:

```
PROXY TCP4 203.0.113.25 127.0.0.1 51234 8853
           └ asiakas     └ kohde   └ portit
<sen jälkeen varsinainen TLS-yhteys>
```

Molempien päiden pitää olla samaa mieltä otsakkeesta: jos vain toinen käyttää sitä, toinen tulkitsee datan väärin ja yhteys katkeaa. PROXY-otsaketta odotetaan vain DoT-takapäässä (`127.0.0.1:8853`), johon vain Caddy yhdistää — ulkopuolinen ei voi lähettää sinne väärennettyä otsaketta.

## Token bucket

*Token bucket* (polettiämpäri) on tavallinen tapa rajoittaa nopeutta. Jokaisella rajoitettavalla (IP, profiili, account) on ämpäri, johon tulee tasaisesti `qps` polettia sekunnissa ja johon mahtuu enintään `2 × qps`. Jokainen kysely vie yhden poletin; tyhjästä ämpäristä kysely hylätään (`REFUSED`).

Esimerkki, profiilin raja `40 qps` (ämpäriin mahtuu `80`):

| Hetki | Tapahtuma | Ämpärissä |
|---|---|---|
| `0,0 s` | levossa, ämpäri täynnä | `80` |
| `0,1 s` | sivu latautuu: 120 kyselyä | 80 menee läpi, 40 saa `REFUSED` → `0` |
| `1,1 s` | sekunnissa on tullut 40 uutta | `40` |
| `1,2 s` | selain yrittää hylätyt uudelleen: 40 kyselyä | kaikki läpi → `0` |
| `3,1 s` | kaksi sekuntia levossa | `80` (täynnä) |

Täysi ämpäri sallii siis lyhyen ryöpön, mutta pitkällä aikavälillä nopeus ei ylitä `qps`-arvoa. Tavallinen käyttö ei koskaan tyhjennä ämpäriä; jatkuva ylitys tarkoittaa yleensä jumittunutta sovellusta tai väärinkäyttöä.

dnsdistissä profiilien ja accountien ämpärit ovat Lua-koodissa muistissa, avaimena profiilin tai accountin tunnus; IP-raja on oma sääntönsä ennen niitä. Kyselyn pitää saada poletti jokaisesta ämpäristä, jota se koskee (IP, profiili, account).

## NAT, porttiohjaus ja DynHost

Kodilla on operaattorilta yksi julkinen IPv4-osoite. Kotiverkon laitteilla on sisäiset osoitteet (`192.168.x.x`), joita internet ei näe. Reititin hoitaa välin **NAT**:lla (*Network Address Translation*): lähtevä liikenne näyttää tulevan julkisesta osoitteesta, ja reititin muistaa taulukossa, mille sisäiselle laitteelle vastaukset kuuluvat.

```
sisäinen                    reititin muuttaa       internet näkee
192.168.0.42:50001  ──>     198.51.100.7:61001  ──>  yle.fi
vastaus 61001       ──>     taulukosta: .0.42:50001
```

Internetistä alkavaa yhteyttä reititin ei osaa ohjata minnekään, koska taulukossa ei ole riviä. Siksi tarvitaan **porttiohjaus**: TCP `80`, `443` ja `853` sekä UDP `443` ja `51820` → mini (`192.168.0.99`). Kaikki muut portit päättyvät reitittimeen.

Kun kotiverkon laite käyttää DoH-profiilia, se yhdistää julkiseen osoitteeseen, ja reititin kääntää yhteyden takaisin sisäverkkoon miniin (*NAT loopback* eli *hairpin*). Siksi profiili toimii samalla tavalla kotona ja muualla.

Operaattori voi vaihtaa julkisen IP:n (huolto, reitittimen uudelleenkäynnistys). **Dynaaminen DNS** (OVH:n DynHost) päivittää nimen osoittamaan uuteen IP:hen:

1. Klo `03.12` operaattori vaihtaa IP:n `198.51.100.7` → `198.51.100.81`. Laitteet yrittävät yhä vanhaan osoitteeseen, ja DNS lakkaa toimimasta.

2. Klo `03.15` `ovh-dyn.ts` lähettää OVH:lle päivityksen molemmille nimille — `dns.nxd.fi` (palvelu) ja `nxd.fi` (julkinen sivu juuressa, `@`), samalla DynHost-tunnuksella — ja vastaus on `good 198.51.100.81` kummallekin (`good`-vastaus kirjataan myös `journalctl -t ovh-dyn`, `nochg` ei kirjaudu).

3. Kun laitteiden muistama vanha vastaus vanhenee (TTL), ne löytävät uuden osoitteen.

Katko kestää siis enintään 5 minuuttia plus TTL. VPS:llä IP on kiinteä, joten tätä ei tarvita.

## Palomuuri

Linuxin palomuuri on ytimen pakettisuodatin (netfilter, käyttöliittymänä iptables/nftables). Jokainen paketti kulkee sääntöketjun läpi: **INPUT** (koneelle tuleva), **OUTPUT** (koneelta lähtevä) ja **FORWARD** (koneen läpi kulkeva, esim. VPN). Ensimmäinen osuva sääntö ratkaisee, ja lopuksi sovelletaan oletusta (sisääntulevalle: pudota).

**ufw** on sen yksinkertaistettu hallinta: perussäännöt (sallitut portit) asetetaan ufw-komennoilla, tarkemmat säännöt tiedostoihin `/etc/ufw/before.rules` ja `before6.rules`. `sudo ufw status numbered` listaa säännöt.

Palomuuri on **tilallinen** (*conntrack*): se seuraa avattuja yhteyksiä. Esimerkki:

- unbound kysyy `.fi`:n nimipalvelimelta (lähtevä, sallittu). Vastaus tulee takaisin ja pääsee sisään, koska se kuuluu jo avattuun yhteyteen. Erillistä sääntöä ei tarvita.

- Tuntematon kone yrittää yhdistää porttiin `22` (SSH) internetistä. Yhteys on uusi, eikä sääntö salli sitä, joten paketti pudotetaan hiljaa. Kotiverkosta sama yhteys sallitaan.

Palvelussa käytetään kolmea tarkempaa sääntötyyppiä:

- **Rinnakkaisraja:** yhdeltä lähde-IP:ltä enintään 500 samanaikaista yhteyttä porttiin `80`, `443` ja `853` sekä UDP `443`:een.

- **Tahtiraja:** yhdeltä lähde-IP:ltä enintään 300 uutta yhteyttä minuutissa. Tavallinen laite pitää muutaman yhteyden auki, joten raja koskee lähinnä skannereita.

- **Omistajasääntö (*owner-match*):** lähtevä liikenne rajataan prosessin käyttäjän mukaan. `_dnsdist` saa puhua vain koneen sisällä — yksi poikkeus: vararesolveri DNS4EU `86.54.11.1` (UDP ja TCP portti `53`), koska dnsdist tarvitsee sen, kun unbound ei vastaa. Muu ulospäin yritys (esim. murron jälkeen) pudotetaan ja kirjataan merkinnällä `[DNSDIST-OUT]`. `caddy` saa ulospäin TCP `443`:n, TCP `80`:n ja UDP/TCP `53`:n (ACME, OVH DNS-01, OCSP-kyselyt ja DNS-01-levitystarkistus); palveluporttien vastauspaketit hyväksytään, joten `[CADDY-OUT]`-merkintä tarkoittaa nyt aitoa uutta ulospäin yritystä.

Pudotetut paketit kirjataan journaldiin, ja `details` sekä `live` näyttävät ne. Rivit `[UFW AUDIT]` ja `[UFW ALLOW]` ovat tavallisia lokimerkintöjä sallitusta liikenteestä, eivät virheitä.

## WireGuard

WireGuard on VPN, joka tekee laitteen ja minin välille salatun tunnelin (UDP `51820`). Tunnelin sisällä laitteella on osoite `10.233.34.x`, ja se on kuin kotiverkossa: SSH toimii, vaikka se ei näy internetiin. PiVPN on apuohjelma, joka luo asiakkaat ja niiden asetukset (`pivpn -l` listaa laitteet).

WireGuardin tavallinen kättely käyttää klassista Curve25519-tyyppistä salausta. Se on nykyaikainen ja vahva klassinen menetelmä, mutta ei kvanttikestävä. Jos hyökkääjä tallentaa VPN-liikennettä nyt ja saa myöhemmin käyttöön riittävän vahvan kvanttitietokoneen, vanha tallennettu tunneliliikenne voi olla vaarassa. Tähän riskiin WireGuard tarjoaa lisäsuojan: `PresharedKey`.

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

`PresharedKey` on suunniteltu lisäsuoja, ei korvaava kirjautumisavain. Se on pitkä satunnainen symmetrinen avain, joka asennetaan sekä palvelimen että yhden asiakkaan `[Peer]`-asetuksiin:

```
[Peer]
PresharedKey = <tähän laitteeseen kuuluva satunnainen avain>
```

Sitä ei lähetetä koskaan verkon yli. Jokaisen tunnelin kättely sekoittaa sen istuntoavaimiin, joten pelkän Curve25519-kättelyn murtaminen ei riitä tallenteiden purkuun, jos lisäavain pysyy salaisena.

Käytännön vaatimukset ovat tärkeämpiä kuin itse asetusrivi. Operaatiot hoitaa `wg-psk`-komento (`commands/system/wg-psk.ts`), joka ei koskaan tulosta avaimia komentoriville, lokiin tai Git-historiaan:

- `wg-psk inventory` näyttää jokaisen PiVPN-laitteen jaettavan avaimen tilan: konfiguraatiossa (`wg0.conf`), avaintiedostossa (`/etc/wireguard/keys/<nimi>_psk`), kanonisessa asiakasasetuksessa (`/etc/wireguard/configs/`) ja siirrettävässä asetuksessa (`~/configs/`) sekä viimeisimmän kättelyn iän. Komento epäonnistuu, jos jokin suoja-arvo puuttuu tai poikkeaa.

- `wg-psk rotate <laite>` (laite = nimi tai sen `10.233.34.x`-osoite) luo uuden korkean entropian jaetun avaimen ja asentaa sen kerralla jokaiseen paikkaan: avaintiedostoon, palvelimen konfiguraatioon ja molempiin asiakasasetuksiin. Vanha avain kopioidaan ensin kansioon `/etc/wireguard/psk-backups/` (oikeudet `600`/`700`) palautusta varten, ja ajonaikainen arvo otetaan käyttöön `wg set`-komennolla — salaisuus ei koskaan päädy komentoriviargumenttiin. Jos jokin vaihe epäonnistuu, vanha avain palautetaan kaikkiin paikkoihin. Komento kysyy ensin `(y/n)`, koska laitteen tunneli katkeaa, kunnes laite asentaa uudet asetukset.

- `wg-psk verify <laite>` tarkistaa, että laitteen ajonaikainen jaettu avain vastaa konfiguraatiota ja että viimeisin kättely on tuore (alle `5` minuuttia ja uudempi kuin käännön aikaleima `/etc/wireguard/psk-state/`-kansiossa). Tulostaa esim. `verify 10.233.34.2: ok · handshake 1m`.

- `wg-psk rollback <laite>` palauttaa laitteen uusimman varmuuskopioidun jaetun avaimen samoihin paikkoihin.

- Uusi avain siirretään laitteelle siirrettävästä asiakasasetuksesta (`~/configs/`), jonka `rotate` päivittää automaattisesti — asenna se laitteelle uudelleen käännön jälkeen.

- Älä käytä samaa avainta kahdella laitteella. Yhden laitteen vuoto ei saa paljastaa muiden tunnelien lisäavainta.

- Vaihda avain säännöllisesti ja aina, jos epäilet vuotoa.

- Jos laite katoaa, poista sen WireGuard-profiili (`pivpn -r <nimi>`). Jos vain jaetun avaimen epäillään vuotaneen, `wg-psk rotate <laite>` riittää ilman koko profiilin poistoa.

Koska `PresharedKey` pitää asentaa molempiin päihin, tunneli katkeaa, jos vain toinen pää muutetaan. Muutos tehdään siis yhdellä huoltokerralla: ensin yksi testilaite, sitten loput.

Rosenpass on mahdollinen tuleva automaatiotaso. Se on erillinen ohjelma, joka sopii kvanttikestävän jaetun salaisuuden päiden kesken ja syöttää sen WireGuardille uutena `PresharedKey`-arvona säännöllisesti. Sitä ei ole otettu käyttöön tässä palvelussa eikä sitä pidä tulkita jo olevaksi suojaksi. Mahdollinen käyttöönotto vaatii oman asennuksen, testauksen ja palautusohjeen.

Tuntemattomaan pakettiin WireGuard ei vastaa lainkaan, joten porttiskanneri ei edes näe palvelua. Syy: kättelyn ensimmäisessä paketissa on tarkistuskenttä, joka lasketaan minin julkisesta avaimesta. Avain on vain asiakkaiden asetuksissa, joten skanneri ei pysty tekemään kelvollista pakettia, ja mini hylkää sen hiljaa. Kelvollisesta paketista mini avaa lähettäjän julkisen avaimen ja vastaa vain, jos avain on sen asetuksissa. Yksityinen avain ei kulje verkossa koskaan; sillä vain todistetaan, että avain on hallussa. Toisin kuin Caddy, joka joutuu näyttämään varmenteensa jokaiselle, WireGuard ei paljasta todentamattomalle liikenteelle mitään. Aktiivinen yhteys uusii kättelynsä noin 2 minuutin välein (näkyy `details`-näkymässä viimeisimpänä kättelynä). Jos laite katoaa, sen julkinen avain poistetaan (`pivpn -r <nimi>`), eikä laite pääse enää sisään. Jos laitteella oli myös SSH-avain, se poistetaan lisäksi tiedostosta `~/.ssh/authorized_keys`; WireGuard ja SSH ovat eri avaimia. Muiden laitteiden avaimia ei tarvitse vaihtaa, koska jokaisella laitteella on oma avainparinsa. Kadonneella laitteella oli vain minin julkinen avain, eikä se riitä yksin mihinkään.

## Linuxin palvelut, oikeudet ja lokit

| Osa | Tehtävä |
|---|---|
| `systemd` | käynnistää palvelut (`caddy`, `dnsdist`, `unbound`, `api`) ja käynnistää ne uudelleen, jos ne kaatuvat; asetuksia täydennetään lisätiedostoilla (*drop-in*) kansioissa `<palvelu>.service.d/`, esim. dnsdistin käyttäjä ja Caddyn ympäristömuuttujat |
| `cron` | vanhempi ajastin; omat tehtävät tiedostossa `/etc/cron.d/nxd` (ks. alla) |
| `journald` | järjestelmän keskitetty loki (palvelut, ydin, palomuuri); vain muistissa, enintään 1 vrk — katoaa uudelleenkäynnistyksessä |
| `logrotate` | kierrättää lokitiedostot ja poistaa vanhat |
| `rsyslog` | kirjoittaa SSH-, `sudo`- ja kirjautumistapahtumat suoraan tiedostoon `/var/lib/admin-audit/auth.log` |
| `unattended-upgrades` | asentaa Debianin tietoturvapäivitykset automaattisesti |

Drop-in-esimerkki: Caddyn alkuperäistä palvelutiedostoa ei muokata (paketin päivitys korvaisi sen), vaan lisäasetus tulee omaan tiedostoonsa, joka luetaan perään:

```
/etc/systemd/system/caddy.service.d/admin.conf
[Service]
RuntimeDirectory=caddy        ← systemd luo /run/caddy käynnistyksessä
RuntimeDirectoryMode=0700
```

Muutoksen jälkeen `sudo systemctl daemon-reload` lukee tiedostot uudelleen.

**`cron`-rivi** on muotoa minuutti, tunti, kuukaudenpäivä, kuukausi, viikonpäivä, käyttäjä ja komento. `*` tarkoittaa "joka", pilkku luetteloa ja `*/5` "joka viides":

```
50 5,11,17,23 * * * root /opt/nxd/commands/system/lists-update.ts >/dev/null 2>&1
│  │           │ │ │ │    └─ komento; tuloste heitetään pois
│  │           │ │ │ └─ käyttäjä (vain /etc/cron.d-tiedostoissa)
│  │           └─┴─┴─ joka päivä, joka kuukausi, joka viikonpäivä
│  └─ tunnit 5, 11, 17 ja 23
└─ minuutti 50
```

`cron` ajaa komennot suppealla `PATH`-muuttujalla (`/usr/bin:/bin`), joten esimerkiksi `/usr/local/bin`-kansion ohjelmat (esim. `lists-update`) kirjoitetaan koko polulla; muuten ajo epäonnistuu hiljaa. Kellonajat ovat palvelimen paikallista aikaa. Ajastukset ovat repossa (`server/cron/nxd`), ja deploy vie ne paikalleen.

**Paketit ja ulkopuoliset repot.** Ohjelmat asennetaan `apt`:lla Debianin repoista, joihin tietoturvapäivitykset tulevat automaattisesti. Jos Debianin versio on liian vanha, käytetään valmistajan omaa repoa (dnsdist: PowerDNS; Node.js: NodeSource). Siihen tarvitaan kolme asiaa:

| Osa | Esimerkki (dnsdist) | Tehtävä |
|---|---|---|
| allekirjoitusavain | `/etc/apt/keyrings/dnsdist-21-pub.asc` | `apt` hyväksyy vain paketit, jotka on allekirjoitettu tällä avaimella; avaimen sormenjälki tarkistetaan haettaessa |
| lähde | `/etc/apt/sources.list.d/dnsdist-21.list` (`signed-by=` sitoo lähteen avaimeen) | mistä paketit haetaan |
| pinnaus | `/etc/apt/preferences.d/dnsdist-21` (`Pin-Priority: 600`) | kun sama paketti on kahdessa repossa, korkeampi prioriteetti voittaa (Debianin oletus on 500), joten `apt` ottaa dnsdistin valmistajalta |

`apt-cache policy dnsdist` näyttää asennetun version, ehdokkaan ja repojen prioriteetit. `unattended-upgrades` asentaa oletuksena vain Debianin omat päivitykset; valmistajan repo pitää sallia erikseen (`/etc/apt/apt.conf.d/52unattended-dnsdist`), muuten sen tietoturvakorjaukset jäävät asentumatta. Lähde, pinnaus ja unattended-sallinta ovat repossa kansiossa `server/apt/`.

Node.js 26 (TypeScript-ydin) asentuu NodeSourcen omasta reposta (`node_26.x`, suite `nodistro`): lähde `server/apt/nodejs.list`, pinnaus `nodejs.pref` (isäntänimi `deb.nodesource.com`, prioriteetti `600`) ja julkinen avain `nodesource-pub.asc` ovat repossa, samoin automaattisten päivitysten sallinta `53unattended-nodejs` (`site=deb.nodesource.com`). Debianin oma `nodejs` ohitetaan juuri tällä pinnauksella.

Hyödyllisiä lokikomentoja:

| Komento | Näyttää |
|---|---|
| `journalctl -u dnsdist -n 50` | palvelun 50 viimeistä riviä |
| `journalctl -u caddy --since "10 min ago"` | aikarajattu loki |
| `journalctl -t ovh-dyn` | rivit tietyllä tunnisteella |
| `journalctl -p warning` | vain varoitukset ja virheet |
| `journalctl -f` | uudet rivit reaaliajassa |

**Oikeudet.** Jokaisella tiedostolla on omistaja, ryhmä ja oikeudet kolmelle taholle: omistaja, ryhmä ja muut. Oikeudet merkitään numeroilla (`4` = luku, `2` = kirjoitus, `1` = suoritus, laskettuna yhteen):

| Merkintä | Omistaja | Ryhmä | Muut | Esimerkki |
|---|---|---|---|---|
| `600` | luku + kirjoitus | – | – | salaiset tiedostot, esim. `/etc/caddy/ovh.env` |
| `640` | luku + kirjoitus | luku | – | `/etc/dnsdist/tls/wildcard.key`: `root` kirjoittaa, ryhmä `_dnsdist` lukee |
| `644` | luku + kirjoitus | luku | luku | tavallinen asetustiedosto |
| `750` | kaikki | luku + pääsy | – | `data`-kansio |
| `755` | kaikki | luku + suoritus | luku + suoritus | skriptit |

Palvelut ajetaan omina käyttäjinään (esim. `_dnsdist`, `caddy`, `unbound`), joten yhden palvelun murto ei anna pääsyä muiden tiedostoihin. Esimerkiksi dnsdist voi lukea TLS-yksityisavaimen `/etc/dnsdist/tls/wildcard.key` mutta ei muuttaa sitä, eikä se näe Caddyn OVH-avainta lainkaan.

**Miten oikeudet luetaan.** `ls -l` näyttää oikeudet kirjaimina ja `stat` numeroina:

```
$ ls -l /etc/dnsdist/tls/wildcard.key
-rw-r----- 1 root _dnsdist 241 Nov  9 12:00 wildcard.key
│└┬┘└┬┘└┬┘   └┬─┘ └──┬───┘
│ │  │  │     │      └─ ryhmä
│ │  │  │     └─ omistaja
│ │  │  └─ muut: ---  ei mitään              → 0
│ │  └─ ryhmä:  r--  luku                    → 4
│ └─ omistaja:  rw-  luku + kirjoitus        → 6 (4+2)
└─ tyyppi: - tiedosto, d kansio, l linkki

$ stat -c '%a %U:%G %n' /etc/dnsdist/tls/wildcard.key
640 root:_dnsdist /etc/dnsdist/tls/wildcard.key
```

Esimerkki `wildcard.key` (`640`, `root:_dnsdist`):

| Kuka | Mitä saa | Miksi |
|---|---|---|
| `root` (skriptit sudolla) | lukea ja muuttaa | omistaja: `rw-` |
| dnsdist (`_dnsdist`, ryhmän jäsen) | vain lukea | ryhmä: `r--`; dnsdist ei voi lisätä itselleen käyttäjiä |
| kaikki muut (Caddy, dnsdist, unbound, oma käyttäjäsi ilman sudoa) | ei mitään, ei edes lukea | muut: `---` |

Jos oikeudet olisivat `644`, jokainen koneen käyttäjä ja palvelu voisi lukea tiedoston. Siinä on palvelun TLS-yksityisavain, jolla liikennettä voi väijyä. Murto mihin tahansa palveluun (esim. dnsdist tai Caddy) paljastaisi sen. Siksi salaiset tiedostot ovat aina `600` tai `640`, ei koskaan `644`.

**Kansioissa** kirjaimet tarkoittavat eri asioita: `r` = saa listata sisällön, `w` = saa luoda ja poistaa tiedostoja, `x` = saa mennä kansioon ja avata siellä olevia tiedostoja. `data`-kansio on `750`: ryhmä `_dnsdist` pääsee sisään lukemaan, muut eivät näe edes tiedostojen nimiä. Ilman kansion `x`-oikeutta tiedoston omat oikeudet eivät auta.

**Komennot:**

| Komento | Tekee |
|---|---|
| `sudo chmod 640 <tiedosto>` | asettaa oikeudet |
| `sudo chown root:_dnsdist <tiedosto>` | vaihtaa omistajan ja ryhmän |
| `sudo -u _dnsdist cat <tiedosto>` | kokeilee, pystyykö palvelun käyttäjä lukemaan |
| `id _dnsdist` | näyttää käyttäjän ryhmät |
| `sudo find /opt/nxd -perm -o+r -type f` | listaa tiedostot, joita kaikki voivat lukea |

Repon tiedostoissa oikeudet ja omistajat on kirjattu manifestiin, ja `deploy` asettaa ne; se myös huomaa, jos palvelimella oikeudet ovat muuttuneet (`deploy status`). Data-tiedostot (TLS-avaimet) eivät ole repossa; niiden oikeudet asetetaan asennuksessa (ks. `05-recovery.md` → Siirto uudelle koneelle), ja jos dnsdist ei käynnisty virheellä `Permission denied`, ne tarkistetaan `stat`-komennolla.

## TypeScript-ydin (`core/`)

Uudessa toteutuksessa `server/`-skriptit kirjoitetaan TypeScriptiksi ja ajetaan Node.js:llä; kansiossa `core/` on niiden yhteinen koodi, jota API ja web-asiakkaat voivat myöhemmin käyttää. Palvelimelle on asennettu Node.js 26 NodeSource-reposta (ks. Paketit ja ulkopuoliset repot). Kolme sen tärkeintä osaa:

| Tiedosto | Tehtävä |
|---|---|
| `core/runtime/exec.ts` | ainoa tapa käynnistää ulkoisia komentoja: `argv`-taulukko ilman shelliä; salaisuudet menevät lapsiprosessin `stdin`:iin, eivät `argv`:iin eivätkä ympäristömuuttujiin (`pipe` ja `stream` asuvat omissa tiedostoissaan `exec-pipe.ts` ja `exec-stream.ts`) |
| `core/pure/validate.ts` | ainoa paikka syötteen tarkistukselle; samat säännöt kuin alkuperäisissä bash-versioissa, jotta skriptit, API ja asiakkaat eivät pääse eriytymään |
| `core/store/` | SQLite-tietokanta (`node:sqlite`) `/var/lib/nxd/data.sqlite` on palvelun ainoa auktoriteetti; kirjoitukset julkaisevat `users.cdb`:n ja `config.cdb`:n CDB-pakettiin (`core/cdb/`), josta dnsdist tekee suodatuspäätöksensä |

`commands/users/`-, `system/`- ja `checks/`-kansioiden komentojen varsinainen logiikka on `core/`-kansioissa (`accounts/`, `users/`, `profiles/`, `dnsdist/`, `system/` ja `checks/`); itse skriptitiedostot ovat niihin delegoivia kuoria.

**`exec.ts`.** Salaisuus ei koskaan näy komentorivillä — `ps` näyttäisi sen kaikille koneen käyttäjille:

```ts
await run(['curl', '-sS', '-K', '-'], {
  input: `user = "${user}:${pass}"\n`, // stdin, ei argv
});
```

Jos `argv[0]` on shell (`sh`, `bash`, `dash`, `zsh`, `ksh`, `fish`, `ash`, `csh` tai `tcsh` — kirjainkoolla ei ole väliä), kutsu hylätään; ainoa vapautus on `allowShell: true`, jota ei enää käytetä (`deploy.ts` ei ole tarvinnut sitä bash-tiedostojen poiston jälkeen).

**`validate.ts`.** Samat tarkistukset kuin alkuperäisissä bash-skripteissä, yhdestä paikasta:

```ts
isValidUserName('liisa')   // true
isValidUserName('1liisa')  // false — nimen pitää alkaa pienellä kirjaimella
```