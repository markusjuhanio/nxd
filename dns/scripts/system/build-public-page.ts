#!/usr/bin/env node
// build-public-page.ts — generate the public info page for a user (ports
// build-public-page.sh; no set -e — mutations are tolerated, the flow
// always reaches the final message). The built page is served only after
// `public-page on`.
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { run } from '../../../core/runtime/exec.ts';
import { isFile, readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../../core/users/users.ts';

// build-public-page.sh:22-35 — the per-profile text table, verbatim.
interface ProfileText {
  dEn: string;
  dFi: string;
  sEn: string;
  sFi: string;
  tEn: string;
  tFi: string;
}
const PROFILE_TEXT: Record<string, ProfileText> = {
  ads: {
    dEn: 'Blocks ads, trackers and pop-ups only.',
    dFi: 'Estää vain mainokset, seurannan ja ponnahdusikkunat.',
    sEn: 'Ads',
    sFi: 'Mainokset',
    tEn: 'Ads and trackers',
    tFi: 'Mainokset ja seuranta',
  },
  default: {
    dEn: 'Blocks ads, trackers, pop-ups, malware, phishing, scams and fake sites.',
    dFi: 'Estää mainokset, seurannan, ponnahdusikkunat, haittaohjelmat, kalastelun, huijaukset ja valesivut.',
    sEn: 'Recommended',
    sFi: 'Suositeltu',
    tEn: 'Recommended',
    tFi: 'Suositeltu',
  },
  kids: {
    dEn: 'Everything in Recommended, plus adult content, gambling and piracy. Forces SafeSearch and YouTube restricted mode, and blocks search engines without a safe mode and VPN/DNS services that could bypass the filter.',
    dFi: 'Kaikki Suositellun estot sekä aikuissisältö, uhkapelit ja piraattisivut. Pakottaa SafeSearchin ja YouTuben rajoitetun tilan sekä estää hakukoneet, joissa ei ole turvallista tilaa, ja VPN-/DNS-palvelut, joilla suodatuksen voisi ohittaa.',
    sEn: 'Kids',
    sFi: 'Lapset',
    tEn: 'Kids',
    tFi: 'Lapset',
  },
  security: {
    dEn: 'Blocks malware, phishing, scams and fake sites only. Ads are not blocked.',
    dFi: 'Estää vain haittaohjelmat, kalastelun, huijaukset ja valesivut. Mainoksia ei estetä.',
    sEn: 'Security',
    sFi: 'Tietoturva',
    tEn: 'Security',
    tFi: 'Tietoturva',
  },
};

// build-public-page.sh:19-20 — get(): echo "$ROW" | grep -oP 'key="\K[^"]+'
// over ALL matching rows → every key="value" match, newline-joined (a
// duplicated user+profile row yields a multi-line value, like bash). The
// capture needs no closing quote: [^"]+ runs to the next quote or EOL.
const getAll = (rows: readonly string[], key: string): string => {
  const re = new RegExp(`${key}="([^"]+)`, 'g');
  return rows.flatMap((l) => [...l.matchAll(re)].map((m) => m[1])).join('\n');
};

// build-public-page.sh:36-42 — the card heredoc, verbatim substitutions.
const cardHtml = (
  p: string,
  rec: string,
  t: ProfileText,
  dl: string,
  dpath: string,
  sni: string,
  domain: string,
): string => {
  return `<section class="card${rec}" id="p-${p}"><h2><span class="en">${t.tEn}</span><span class="fi">${t.tFi}</span></h2><p class="desc"><span class="en">${t.dEn}</span><span class="fi">${t.dFi}</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="/${dl}/nxd_doh.mobileconfig"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en"><span class="step">iPhone, iPad: open Settings › Profile Downloaded › Install</span><span class="step">Mac: open System Settings › search for Profiles › Install</span></span><span class="fi"><span class="step">iPhone, iPad: avaa Asetukset › Profiili ladattu › Asenna</span><span class="step">Mac: avaa Järjestelmäasetukset › hae Profiilit › Asenna</span></span></p></div>
<div class="row"><span class="label">Android 9+ (Private DNS)</span><code>${sni}</code><button data-copy="${sni}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the name, then open Settings › search for Private DNS › Private DNS provider hostname › paste.</span><span class="fi">Kopioi nimi ja avaa Asetukset › hae Yksityinen DNS › Yksityisen DNS:n palveluntarjoajan isäntänimi › liitä.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others (DoH)</span><span class="fi">Selaimet ja muut (DoH)</span></span><code>https://${domain}${dpath}</code><button data-copy="https://${domain}${dpath}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the address, then in the browser settings › search for secure DNS › custom provider › paste.</span><span class="fi">Kopioi osoite ja avaa selaimen asetukset › hae Suojattu DNS › oma palveluntarjoaja › liitä.</span></p></div>
</section>`;
};

// build-public-page.sh:43 — the tab line appended to TABS (the awk
// getline strips the newline, so tabs concatenate with NO separator).
const tabHtml = (p: string, sEn: string, sFi: string): string => {
  return `<button type="button" role="tab" data-tab="${p}"><span class="en">${sEn}</span><span class="fi">${sFi}</span></button>`;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // build-public-page.sh:6-9 — . config.env; USR=${1:-nxd_public}
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const arg = args[0] || 'nxd_public';
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // build-public-page.sh:10-11 — resolve-user.inc
  const r = resolveUser(parseUsersLua(usersText), arg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  // build-public-page.sh:14 — grep -q user="USR" (missing file → exit 2)
  if (!usersText.includes(`user="${usr}"`)) {
    io.err.write(`user not found: ${usr}\n`);
    return 1;
  }
  const outDir = ctx.publicBuiltDir;
  const liveDir = dirname(ctx.publicIndex);
  // build-public-page.sh:17-44 — per profile default/ads/security/kids:
  // grep 'user="USR", profile="P"' rows (the adjacency is required),
  // extract dl/path/sni as all-match newline-joins, emit card + tab.
  const cardLines: string[] = [];
  const tabLines: string[] = [];
  const lines = usersText.split('\n');
  for (const p of ['default', 'ads', 'security', 'kids']) {
    const rows = lines.filter((l) =>
      l.includes(`user="${usr}", profile="${p}"`),
    );
    if (rows.length === 0) {
      continue; // grep || continue
    }
    const t = PROFILE_TEXT[p];
    const dl = getAll(rows, 'dl');
    const dpath = getAll(rows, 'path');
    const sni = getAll(rows, 'sni');
    // build-public-page.sh:21 — [ "$P" = default ] && REC=" rec"
    const rec = p === 'default' ? ' rec' : '';
    // the heredoc appends 5 newline-terminated lines; awk prints them
    // back one record each — keep cardLines as individual lines
    cardLines.push(...cardHtml(p, rec, t, dl, dpath, sni, domain).split('\n'));
    tabLines.push(tabHtml(p, t.sEn, t.sFi));
  }
  // build-public-page.sh:45 — [ -s "$CARDS" ]
  if (cardLines.length === 0) {
    io.err.write(`no profiles found for ${usr}\n`);
    return 1;
  }
  // build-public-page.sh:46 — mkdir -p "$OUT" (no set -e: tolerated)
  try {
    mkdirSync(outDir, { recursive: true });
  } catch {
    /* tolerated */
  }
  // build-public-page.sh:48-49 — ls "$FONTS"/*.woff2: any non-dot .woff2
  let fontNames: string[] = [];
  try {
    fontNames = readdirSync(ctx.publicFontsDir);
  } catch {
    /* missing dir → empty glob */
  }
  if (!fontNames.some((n) => n.endsWith('.woff2') && !n.startsWith('.'))) {
    io.err.write(`no fonts in ${ctx.publicFontsDir}, run deploy first\n`);
    return 1;
  }
  // build-public-page.sh:50 — rm -rf OUT/fonts; cp -r FONTS OUT/
  try {
    rmSync(join(outDir, 'fonts'), { force: true, recursive: true });
    cpSync(ctx.publicFontsDir, join(outDir, 'fonts'), { recursive: true });
  } catch {
    /* tolerated */
  }
  // build-public-page.sh:51 — mkdir -p LIVE; chmod 755 LIVE
  try {
    mkdirSync(liveDir, { recursive: true });
  } catch {
    /* tolerated */
  }
  try {
    chmodSync(liveDir, 0o755);
  } catch {
    /* tolerated */
  }
  // build-public-page.sh:52 — rm -rf LIVE/fonts; cp -r FONTS LIVE/
  try {
    rmSync(join(liveDir, 'fonts'), { force: true, recursive: true });
    cpSync(ctx.publicFontsDir, join(liveDir, 'fonts'), { recursive: true });
  } catch {
    /* tolerated */
  }
  // build-public-page.sh:53 — chmod 755 both fonts dirs, 644 every
  // immediate child (the * glob never matches dotfiles; readdirSync
  // does, so they are skipped explicitly)
  for (const d of [join(outDir, 'fonts'), join(liveDir, 'fonts')]) {
    try {
      chmodSync(d, 0o755);
    } catch {
      /* tolerated */
    }
    try {
      for (const n of readdirSync(d)) {
        if (n.startsWith('.')) {
          continue;
        }
        chmodSync(join(d, n), 0o644);
      }
    } catch {
      /* tolerated */
    }
  }
  // build-public-page.sh:54-56 — the awk splice: @@TABS@@ → first
  // occurrence replaced by the tabs concatenated with NO separator
  // (tabs=tabs l), @@CARDS@@ → the template line is replaced by the card
  // lines; awk print terminates every record, so output ends with \n.
  const tplLines = (readIfExists(ctx.publicPageTemplate) ?? '').split('\n');
  if (tplLines.at(-1) === '') {
    tplLines.pop(); // a trailing newline is not an awk record
  }
  const tabsBlob = tabLines.join('');
  const outLines: string[] = [];
  for (const line of tplLines) {
    if (line.includes('@@TABS@@')) {
      // function replacer: $ sequences in the tabs blob stay literal
      outLines.push(line.replace('@@TABS@@', () => tabsBlob));
    } else if (line.includes('@@CARDS@@')) {
      outLines.push(...cardLines);
    } else {
      outLines.push(line);
    }
  }
  const indexHtml = outLines.length === 0 ? '' : `${outLines.join('\n')}\n`;
  try {
    writeFileSync(join(outDir, 'index.html'), indexHtml);
  } catch {
    /* tolerated — bash's > redirect fails the same way */
  }
  // build-public-page.sh:58-59 — chmod 755 OUT, 644 index.html
  try {
    chmodSync(outDir, 0o755);
  } catch {
    /* tolerated */
  }
  try {
    chmodSync(join(outDir, 'index.html'), 0o644);
  } catch {
    /* tolerated */
  }
  // build-public-page.sh:60-65 — a live index.html gets updated via
  // install -m 644, otherwise publish stays manual
  if (isFile(ctx.publicIndex)) {
    try {
      await run(
        [bin.install, '-m', '644', join(outDir, 'index.html'), ctx.publicIndex],
        { runner: ctx.runner },
      );
    } catch {
      /* tolerated */
    }
    io.out.write(`built and updated the live page: https://${domain}/\n`);
  } else {
    io.out.write('built. publish with: public-page on\n');
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
