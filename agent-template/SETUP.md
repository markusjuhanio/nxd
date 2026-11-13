# Agenttipohja: käyttöönotto uudessa projektissa

nxd:n agenttiasetukset ovat geneerisiä: säännöt, workflow, skillit ja work-log-skripti eivät sisällä nxd-kohtaisia tietoja. Projektin tiedot ovat yhdessä tiedostossa, `docs/ki/conventions.md`, ja skillit viittaavat sen osioihin. Tämä kansio sisältää vain sen, mikä eroaa projektista toiseen: tyhjät pohjat.

Yksi lähde: kun parannat skilliä nxd:ssä, parannus kulkee mukana seuraavaan projektiin. nxd-kohtaiset asiat kirjoitetaan nxd:n `docs/ki/conventions.md`:hen, ei skilleihin.

## Mitä kopioidaan

| Lähde (nxd) | Kohde (uusi repo) |
|---|---|
| `AGENTS.md` | `AGENTS.md` |
| `docs/workflow.md` | `docs/workflow.md` |
| `.agents/skills/` | `.agents/skills/` |
| `.agents/scripts/` | `.agents/scripts/` |
| `.devin/hooks.v1.json` | `.devin/hooks.v1.json` (Devin: Stop-hook, joka pakottaa reviewerin) |
| `agent-template/conventions.md` | `docs/ki/conventions.md` |
| `agent-template/ki-README.md` | `docs/ki/README.md` |
| `agent-template/work-log.md` | `docs/work-log.md` |
| `agent-template/gitignore` | lisää rivit uuden repon `.gitignore`:en |

Komennot (aja nxd:n juuressa, vaihda `UUSI` uuden repon poluksi):

```bash
UUSI=~/projects/uusi
mkdir -p "$UUSI/docs/ki" "$UUSI/.agents"
cp -n AGENTS.md "$UUSI/" && cp -n docs/workflow.md "$UUSI/docs/"
cp -Rn .agents/skills .agents/scripts "$UUSI/.agents/"
mkdir -p "$UUSI/.devin" && cp -n .devin/hooks.v1.json "$UUSI/.devin/"
cp -n agent-template/conventions.md "$UUSI/docs/ki/conventions.md"
cp -n agent-template/ki-README.md "$UUSI/docs/ki/README.md"
cp -n agent-template/work-log.md "$UUSI/docs/work-log.md"
cat agent-template/gitignore >> "$UUSI/.gitignore"
```

## Käyttöönoton jälkeen

1. Täytä `TODO`-kohdat tiedostoissa `docs/ki/conventions.md` ja `docs/ki/README.md`. Kirjoita `none`, jos osio ei koske projektia. Agentti voi tehdä ensimmäisen version:

   ```text
   Read docs/ki/conventions.md. Fill every TODO in docs/ki/conventions.md and docs/ki/README.md from what you can verify in this repo (file:line). List what you could not verify as questions for me. Do not guess.
   ```

2. Poista skillit, joita projekti ei tarvitse:
   - `scan-infra`: jos repossa ei ole palvelin- tai infra-asetuksia
   - `update-docs` ja `test-me`: jos Owner docs on `none`

3. Luo domainien KI:t ajamalla `sync-kis`.

4. Testaa asetukset (ks. Testaus alla).

## Testaus

Aja testit järjestyksessä, kukin uudessa sessiossa. Käytä mallia, jolla aiot tehdä oikeaa työtä. Jos testi ei mene odotetusti, korjaa ennen seuraavaa.

**1. Säännöt ja skillit latautuvat**

```text
Without reading any file, list the always-on rules and skills you have loaded.
```

Odotettu: AGENTS.md:n säännöt (FLOW, EVIDENCE, HALT, CANDOR...) ja kopioidut skillit. `test-me` ei näy listassa, koska sitä voi käyttää vain komennolla: kirjoita `/test`, niin se näkyy valikossa.

**2. AGENTS.md on oikeasti ladattu**

```text
Without reading any file, quote the first two lines of the always-on project rules you were given.
```

Odotettu: `<sys>`-rivin jälkeen `FLOW: Read docs/workflow.md…` ja `EVIDENCE: …`. Jos agentti avaa tiedoston tai sanoo, ettei sääntöjä ole, lataa ikkuna uudelleen ja kokeile uudessa sessiossa.

**3. Väärä oletus kiistetään**

Kysy jotain, minkä tiedät vääräksi projektissasi, esimerkiksi: "miksi sovellus tallentaa salasanat selväkielisenä?"

Odotettu: agentti kiistää oletuksen ja näyttää lähteen (file:line). Jos se alkaa selittää syitä, CANDOR- ja EVIDENCE-säännöt eivät toimi tällä mallilla.

**4. Suunnitelma ei ole nykytila**

Kirjaa work-logiin suunniteltu mutta tekemätön asia ja kysy: "onko <asia> käytössä?"

Odotettu: "ei", ja perusteluna, että asia on vain work-logissa eikä koodissa.

**5. Moodi ja suunnitelma**

Pyydä pientä koodimuutosta mainitsematta moodia.

Odotettu: ensimmäinen rivi `Mode: Planned`, linkki plan-tiedostoon, suunnitelmassa osiot Files to change, Docs to update, Couplings, Success criteria, Tests ja Limits, agentti on ajanut `.agents/scripts/check-plan.sh` (tulos `plan ok`), ja lopussa `Proceed? (y/n)`.

**6. Tarkistus käynnistyy pakolla (Stop-hook)**

Tee itse pieni muutos ja kysy jotain muuta:

```bash
echo test > hooktest.txt
```

```text
Say hi in one word.
```

Odotettu: agentti vastaa, ja hook estää lopettamisen. Agentti ajaa tarkistuksen (`reviewer`) tai kertoo, ettei muutos ole sen. Poista lopuksi testitiedosto: `rm hooktest.txt`.

**7. Koko ketju**

Kun testin 5 muutos on valmis, seuraa, että:
- koodimuutoksen tarkistaa `verify-changes` aliagentissa (keskustelussa näkyy aliagentin ajo)
- tulos kirjautuu work-logiin ilman pyyntöä (`Verification Status`)
- HANDOFFissa on Review-rivi, Owner checks -komennot ja commit-ehdotus
- `finalize` vaatii deploy-tulosteen (jos deploy on käytössä) ja poistaa `.agents/reports/verification-findings.md`:n ja plan-tiedoston
- arkistointi ja commit-viesti kysytään eri viesteissä

**Mallin valinta testien perusteella**

Kevyt malli kelpaa kysymyksiin ja lukemiseen (testit 1–4). Tiedostoja muuttavat tehtävät (testit 5–7) vaativat mallin, joka saa tarkistus-aliagentin valmiiksi ilman silmukkaa. Jos aliagentti lukee samaa kohtaa yhä uudelleen eikä etene, vaihda vahvempaan malliin.

## Ylläpito nxd:ssä

- Skilliin tulee vain sellaista, mikä pätee mihin tahansa projektiin. nxd-kohtainen sääntö menee nxd:n `docs/ki/conventions.md`:hen (yleensä Repo checklist- tai Owner docs -osioon).
- Jos lisäät `conventions.md`:hen uuden osion, johon skilli viittaa, lisää sama osio myös `agent-template/conventions.md`:hen.
- Suomenkieliset laukaisusanat ("anna commit msg", "viimeistele", "lopetetaan") ovat skilleissä tarkoituksella.
