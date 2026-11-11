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

4. Testaa uudessa sessiossa:

   ```text
   Without reading any file, list the always-on rules and skills you have loaded.
   ```

   Odotettu tulos: AGENTS.md:n säännöt (FLOW, EVIDENCE, HALT...) ja kopioidut skillit.

## Ylläpito nxd:ssä

- Skilliin tulee vain sellaista, mikä pätee mihin tahansa projektiin. nxd-kohtainen sääntö menee nxd:n `docs/ki/conventions.md`:hen (yleensä Repo checklist- tai Owner docs -osioon).
- Jos lisäät `conventions.md`:hen uuden osion, johon skilli viittaa, lisää sama osio myös `agent-template/conventions.md`:hen.
- Suomenkieliset laukaisusanat ("anna commit msg", "viimeistele", "lopetetaan") ovat skilleissä tarkoituksella.
