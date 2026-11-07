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
- [ ] Jos koskee: kirjoita lyhyt riskienhallinnan toimintamalli (varmuuskopiot, päivitykset, pääsynhallinta, valvonta, poikkeamien käsittely) ja poikkeamailmoituksen ohje.
- [ ] Jos ei haluta velvoitteita: pidetään palvelu suljettuna (vain omat ja tutut).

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

## Lähteet

- Traficom, DNS-palveluntarjoajat ja NIS2: https://traficom.fi/fi/fi-verkkotunnukset/fi-verkkotunnuksen-hakeminen-ja-kayttaminen/nis-2-tietoturvadirektiivin-soveltaminen-verkkotunnustoiminnassa
- Traficom, ilmoittautuminen: https://traficom.fi/fi/fi-verkkotunnukset/ilmoittaudu-dns-palveluntarjoajaksi
- NIS2 art. 6: https://www.springlex.eu/en/packages/nis2/nis2-directive/article-6/
- Asetus 2024/2690 art. 5: https://www.springlex.eu/en/packages/nis2/cmsi-regulation/article-5/
- Vero, ALV-raja 20 000 €: https://www.vero.fi/tietoa-verohallinnosta/uutishuone/lehdistötiedotteet/2024/pienten-yritysten-alv-velvollisuus-muuttuu--vahaisen-toiminnan-raja-nousee-20-000-euroon/
- Vero, verokannat: https://vero.fi/yritykset-ja-yhteisot/verot-ja-maksut/arvonlisaverotus/arvonlisaveroprosentit/
- Peruuttamisoikeus: https://www.minilex.fi/a/14-päivän-peruuttamisoikeus
- ODR-alustan sulkeminen: https://www.iubenda.com/en/help/173458-discontinuation-of-the-european-online-dispute-resolution-odr-platform
