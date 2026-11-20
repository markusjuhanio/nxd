# Lakiasiat ja tarkistuslista

Oma koonti lähteistä 2026-11-07, ei lakineuvontaa. Epäselvät kohdat kysytään viranomaiselta tai juristilta.

Tila: `[x]` tehty, `[ ]` auki, `[?]` selvitettävä.

## 1. Kyberturvallisuuslaki (NIS2), ennen julkista avaamista

Julkinen rekursiivinen resolveri on NIS2:n "DNS-palveluntarjoaja" koosta riippumatta, eikä maksullisuutta vaadita. Siksi palvelua ei ole avattu julkiseksi: julkinen sivu on pois päältä, `nxd_public`-profiilit eivät ole käytössä, ja palvelua käyttää vain omistajan perhe omilla profiileillaan.

- Määritelmä: "publicly available recursive domain name resolution services for internet end-users" (NIS2 art. 6(20)). Toimija voi olla myös luonnollinen henkilö (art. 6(38)).
- Suomessa kyberturvallisuuslaki 124/2025, voimassa 8.4.2025, valvoja Traficom (Kyberturvallisuuskeskus). Traficom: "sinua pidetään DNS-palveluntarjoajana koosta riippumatta".
- Velvoitteet:
  - ilmoittautuminen Traficomin toimijaluetteloon kuukauden kuluessa siitä, kun kriteerit täyttyvät
  - riittävä tietoturva (riskienhallinnan toimintamalli, jonka "johto" eli ylläpitäjä hyväksyy), Kybermittari-itsearvio pyydettäessä
  - merkittävistä poikkeamista ilmoitus: varoitus 24 h, ilmoitus 72 h, loppuraportti 1 kk
- Merkittävä poikkeama DNS:lle (asetus (EU) 2024/2690 art. 5): resolveri täysin poissa yli 30 min, tai vastausaika keskimäärin yli 10 s yli tunnin ajan.
  - Esimerkki: 2026-11-06 09:50–10:25 netti oli poikki noin 35 min; julkisena palveluna tämä olisi ollut ilmoitettava poikkeama.
- Seuraamus: hallinnollinen seuraamusmaksu vakavista tai törkeistä laiminlyönneistä.

Tehtävät:
- [?] Kysy Kyberturvallisuuskeskukselta ennen avaamista, koskeeko velvoite yksityishenkilön pientä ilmaista palvelua, ja mikä tekee resolverista "yleisesti saatavilla olevan" (esim. julkinen sivu ja `nxd_public` vs. vain omat profiilit).
- [ ] Jos koskee: ilmoittaudu toimijaluetteloon (Traficom, "Ilmoittaudu DNS-palveluntarjoajaksi").
- [ ] Jos koskee: tee alla olevan taulukon "Puuttuu"-sarake (riskienhallinnan toimintamalli ja poikkeamaohje).
- [ ] Ennen avaamista: VPS-siirto ja katkohälytys.
- [ ] Jos ei haluta velvoitteita: pidetään palvelu suljettuna (vain omat ja tutut).

### Mitä velvoitteet vaatisivat käytännössä

Toimien pitää olla oikeassa suhteessa kokoon ja riskeihin (asetus 2024/2690 art. 2). Yhden hengen palvelussa tämä tarkoittaa muutamaa kirjallista dokumenttia ja tapaa toimia katkoissa, ei sertifiointia. Jos jokin vaatimus ei sovellu (esim. henkilöstöturvallisuus), perustelu kirjataan.

Riskienhallinta, NIS2 art. 21(2) a–j (tarkemmin asetuksen liitteessä):

| Osa-alue | Jo tehty (repo) | Puuttuu |
|---|---|---|
| Riskiarvio ja tietoturvapolitiikka | – | 1–2 sivua: mitä suojataan, suurimmat riskit, mitä niille tehdään |
| Poikkeamien käsittely | `check`, ovh-dyn-diagnostiikka journaliin, `debug-user`, `why` | ohje: havaitseminen, toimet, ilmoitusrajat; hälytys katkosta puhelimeen |
| Jatkuvuus ja varmuuskopiot | `backup-infra` (salattu age), `backup-disk` (7 pv), siirto-ohje `docs/manual/05-recovery.md` | palautuksen testaus kirjattuna; varayhteys (kotinetti katkeilee) |
| Toimitusketju | estolistojen, fonttien, ohjelmien ja Let's Encryptin ehdot tarkistettu | riippuvuuslista: ISP, OVH (DynHost, DNS), Let's Encrypt, listojen tekijät |
| Hankinta, ylläpito, haavoittuvuudet | `deploy` (syntaksi- ja konfiguraatiotarkistus, palautus virheestä), `update-caddy` | kirjattu tapa seurata tietoturvapäivityksiä (Debian, Pi-hole, dnsdist, unbound, Caddy) |
| Toimien tehokkuuden arviointi | `file-check` (muutokset tiedostoihin), work-log | vuosittainen läpikäynti kirjattuna |
| Kyberhygienia ja koulutus | – | oma osaaminen ja käytännöt kirjattuna |
| Salaus | DoH/DoT, DNSSEC-validointi (unbound), salatut varmuuskopiot, allekirjoitetut profiilit | – |
| Pääsynhallinta ja laitteet | SSH vain avaimilla, ufw, WireGuard, admin-loki (rsyslog → `/var/lib/admin-audit/auth.log`), osoitteiden ja nimien vaihto (`rotate-*`), käyttörajat | lista: kenellä pääsy mihin |
| MFA ja hätäviestintä | SSH-avaimet | tarkista MFA: OVH-tili, GitHub, Pi-holen web-UI; varayhteystapa käyttäjiin |

Poikkeamailmoitus (NIS2 art. 23), vain merkittävistä (yli 30 min täysi katko tai yli 10 s keskivastausaika yli tunnin):
- 24 h tiedon saamisesta: varoitus Kyberturvallisuuskeskukselle (mitä tapahtui, epäilläänkö tahallista tekoa)
- 72 h: päivitys, alustava arvio vakavuudesta ja vaikutuksesta
- 1 kk: loppuraportti (kuvaus, syy, tehdyt ja tulevat toimet)
- käyttäjille tiedote, jos tarkoituksenmukaista
- aikaraja alkaa tiedon saamisesta, joten katkosta tarvitaan hälytys

Johtopäätös: kotiliittymän lähes päivittäiset katkot tekisivät julkisesta palvelusta raskaan ilmoittaa. Ennen avaamista kannattaa siirtyä VPS:lle ja lisätä katkohälytys.

## 2. Lisenssit

- [x] Estolistat: kaikki sallivat maksullisen käytön, URLhaus poistettu (work-log 2026-11-07).
- [x] Fontit: OFL-1.1 ja Apache-2.0, lisenssitekstit `/fonts/LICENSE-*.txt`.
- [x] Ohjelmat: Pi-hole EUPL-1.2 (lisenssi ja lähdekoodin sijainti mainittu sivulla), muut eivät vaadi mitään verkkopalvelulta.
- [x] Let's Encrypt: profiilien allekirjoitus ei kielletty, harmaa alue (work-log).

## 3. Liittymä

- [ ] Tarkista kotiliittymän sopimusehdot: saako liittymässä ajaa julkista (ja myöhemmin maksullista) palvelua.

## 4. Yritys (ennen ensimmäistä maksua)

- [ ] Toiminimi ja y-tunnus (YTJ). Y-tunnus ja yhteystiedot sivulle.
- [ ] ALV: vähäisen toiminnan raja 20 000 € / tilikausi (vuodesta 2025, alarajahuojennus poistui). Yleinen verokanta 25,5 %. Kuluttajahinnat ilmoitetaan aina verollisina.
- [?] Myynti muihin EU-maihin: sähköisesti suoritetut palvelut kuluttajille verotetaan ostajan maassa yli 10 000 €:n EU-rajan jälkeen (OSS). Tarkista vero.fi:stä, kun ulkomaisia asiakkaita tulee.
- [ ] Kirjanpito ja tositteiden säilytys (kirjanpitolaki), maksunvälittäjä (esim. kortit, MobilePay).
- [?] YEL-velvollisuus, jos työtulo ylittää vuoden rajan (tarkista ajantasainen raja).

## 5. Kuluttajansuoja (verkkomyynti)

- [ ] Ennen tilausta näkyviin: kuka myy (nimi, y-tunnus, osoite, sähköposti), hinta verollisena, laskutusjakso, sopimuksen kesto ja irtisanominen, peruuttamisoikeus.
- [ ] 14 päivän peruuttamisoikeus: palvelu voi alkaa heti vain asiakkaan nimenomaisesta pyynnöstä. Asiakas maksaa peruttaessa käytetyn osuuden. Jos peruuttamisoikeudesta ei kerrota, peruuttamisaika voi pidentyä (jopa 12 kk).
- [ ] Tilausvahvistus pysyvällä tavalla (sähköposti), jossa ehdot ja peruuttamislomake.
- [ ] Helppo irtisanominen, hinnanmuutoksista ennakkoilmoitus.
- [ ] Käyttöehdot: palvelun luonne (eston paras yritys, ei takuuta), käyttörajat, kielletty käyttö, vastuunrajoitus (ei voi heikentää kuluttajan pakottavia oikeuksia), riitojen ratkaisu (kuluttajariitalautakunta).
- [x] EU:n ODR-linkkiä ei enää tarvita (alusta suljettiin 20.7.2025).

## 6. Tietosuoja (maksavat asiakkaat)

- [ ] Tietosuojaseloste tilitiedoille: nimi, sähköposti, laskutus, maksut, säilytysajat (kirjanpidon vaatimat ajat), käsittelyperuste (sopimus, lakisääteinen velvoite).
- [ ] Käsittelijät listattuna (maksunvälittäjä, sähköpostipalvelu, VPS-palveluntarjoaja muuton jälkeen).
- [ ] Seloste käsittelytoimista (GDPR art. 30) lyhyenä.
- [ ] DPA yritysasiakkaille (work-login TODO, ensimmäisen yritysasiakkaan kohdalla).
- [ ] Yrityksen ylläpitäjälle näytettävät laitekohtaiset uhkatiedot: ennen käyttöönottoa lakiasioiden tarkistus (sähköisen viestinnän palveluista annettu laki, laki yksityisyyden suojasta työelämässä).

## Lähteet

- Traficom, DNS-palveluntarjoajat ja NIS2: https://traficom.fi/fi/fi-verkkotunnukset/fi-verkkotunnuksen-hakeminen-ja-kayttaminen/nis-2-tietoturvadirektiivin-soveltaminen-verkkotunnustoiminnassa
- Traficom, ilmoittautuminen: https://traficom.fi/fi/fi-verkkotunnukset/ilmoittaudu-dns-palveluntarjoajaksi
- NIS2 art. 6: https://www.springlex.eu/en/packages/nis2/nis2-directive/article-6/
- NIS2 art. 23: https://www.springlex.eu/en/packages/nis2/nis2-directive/article-23/
- Asetus 2024/2690 art. 2: https://springlex.netlify.app/packages/nis2/cmsi-regulation/article-2
- Asetus 2024/2690 art. 5: https://www.springlex.eu/en/packages/nis2/cmsi-regulation/article-5/
- Vero, ALV-raja 20 000 €: https://www.vero.fi/tietoa-verohallinnosta/uutishuone/lehdistötiedotteet/2024/pienten-yritysten-alv-velvollisuus-muuttuu--vahaisen-toiminnan-raja-nousee-20-000-euroon/
- Vero, verokannat: https://vero.fi/yritykset-ja-yhteisot/verot-ja-maksut/arvonlisaverotus/arvonlisaveroprosentit/
- Peruuttamisoikeus: https://www.minilex.fi/a/14-päivän-peruuttamisoikeus
- ODR-alustan sulkeminen: https://www.iubenda.com/en/help/173458-discontinuation-of-the-european-online-dispute-resolution-odr-platform
