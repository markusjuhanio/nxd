// core/system/status-page.ts — the public info page: buildPublicPage
// generates it for a user (ports build-public-page) and setPublicPage
// publishes/removes it at the domain root (ports public-page; no
// set -e — the file errors the bash flow tolerated now throw instead of
// reaching the final message, hidden error #3). The built page is served
// only after `public-page on`. Typed: results out, NxdError/ExecError on
// failure.
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { dohUrl, MOBILECONFIG_FILE } from '../pure/doh.ts';
import { validDlPath, validProfileSni } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { isFile, readIfExists, rmForce } from '../runtime/fsx.ts';
import { requireStoreUser, storeProfileRow } from '../users/users.ts';

// the per-profile text table, verbatim.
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

// the card heredoc, verbatim substitutions.
// The DoH URL is the profile's SNI since roadmap 4f.
const cardHtml = (
  p: string,
  rec: string,
  t: ProfileText,
  dl: string,
  sni: string,
): string => {
  return `<section class="card${rec}" id="p-${p}"><h2><span class="en">${t.tEn}</span><span class="fi">${t.tFi}</span></h2><p class="desc"><span class="en">${t.dEn}</span><span class="fi">${t.dFi}</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="/${dl}/${MOBILECONFIG_FILE}"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en"><span class="step">iPhone, iPad: open Settings › Profile Downloaded › Install</span><span class="step">Mac: open System Settings › search for Profiles › Install</span></span><span class="fi"><span class="step">iPhone, iPad: avaa Asetukset › Profiili ladattu › Asenna</span><span class="step">Mac: avaa Järjestelmäasetukset › hae Profiilit › Asenna</span></span></p></div>
<div class="row"><span class="label">Android 9+ (Private DNS)</span><code>${sni}</code><button data-copy="${sni}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the name, then open Settings › search for Private DNS › Private DNS provider hostname › paste.</span><span class="fi">Kopioi nimi ja avaa Asetukset › hae Yksityinen DNS › Yksityisen DNS:n palveluntarjoajan isäntänimi › liitä.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others (DoH)</span><span class="fi">Selaimet ja muut (DoH)</span></span><code>${dohUrl(sni)}</code><button data-copy="${dohUrl(sni)}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the address, then in the browser settings › search for secure DNS › custom provider › paste.</span><span class="fi">Kopioi osoite ja avaa selaimen asetukset › hae Suojattu DNS › oma palveluntarjoaja › liitä.</span></p></div>
</section>`;
};

// the tab line appended to TABS (the awk
// getline strips the newline, so tabs concatenate with NO separator).
const tabHtml = (p: string, sEn: string, sFi: string): string => {
  return `<button type="button" role="tab" data-tab="${p}"><span class="en">${sEn}</span><span class="fi">${sFi}</span></button>`;
};

export interface BuildPublicPageResult {
  domain: string;
  live: boolean; // a live index.html existed and got install-updated
}

export const buildPublicPage = async (
  ctx: ServerContext,
  userArg: string,
): Promise<BuildPublicPageResult> => {
  // . config.env; the command passes
  // USR=${1:-nxd_public}
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // resolve-user + the user="USR"
  // existence check; both read the store since roadmap 2 b3-2 (a
  // missing store resolves to no users → user not found)
  const usr = requireStoreUser(ctx, userArg);
  const outDir = ctx.publicBuiltDir;
  const liveDir = dirname(ctx.publicIndex);
  // per profile default/ads/security/kids:
  // the user+profile row (the store's profiles table since b3-2; the
  // bash grepped 'user="USR", profile="P"' lines), dl/sni into the
  // card + tab.
  const cardLines: string[] = [];
  const tabLines: string[] = [];
  for (const p of ['default', 'ads', 'security', 'kids']) {
    const row = storeProfileRow(ctx, usr, p);
    if (row === null) {
      continue; // grep || continue
    }
    const t = PROFILE_TEXT[p];
    const dl = row.dl;
    const sni = row.sni;
    // both land in index.html unescaped — a corrupt store row fails the
    // build loudly instead of writing a bad path or host into the page
    if (!validDlPath(dl) || !validProfileSni(sni)) {
      throw new NxdError('invalid', `bad dl or sni for ${usr}/${p}`);
    }
    // [ "$P" = default ] && REC=" rec"
    const rec = p === 'default' ? ' rec' : '';
    // the heredoc appends 5 newline-terminated lines; awk prints them
    // back one record each — keep cardLines as individual lines
    cardLines.push(...cardHtml(p, rec, t, dl, sni).split('\n'));
    tabLines.push(tabHtml(p, t.sEn, t.sFi));
  }
  // [ -s "$CARDS" ]
  if (cardLines.length === 0) {
    throw new NxdError('not-found', `no profiles found for ${usr}`);
  }
  // mkdir -p "$OUT"
  mkdirSync(outDir, { recursive: true });
  // ls "$FONTS"/*.woff2: any non-dot .woff2
  // (a missing dir globs empty and drives the explicit no-fonts error —
  // a glob fallback, not a tolerated write failure)
  let fontNames: string[] = [];
  try {
    fontNames = readdirSync(ctx.publicFontsDir);
  } catch {
    /* missing dir → empty glob */
  }
  if (!fontNames.some((n) => n.endsWith('.woff2') && !n.startsWith('.'))) {
    throw new NxdError(
      'failed',
      `no fonts in ${ctx.publicFontsDir}, run deploy first`,
    );
  }
  // rm -rf OUT/fonts; cp -r FONTS OUT/
  rmSync(join(outDir, 'fonts'), { force: true, recursive: true });
  cpSync(ctx.publicFontsDir, join(outDir, 'fonts'), { recursive: true });
  // mkdir -p LIVE; chmod 755 LIVE
  mkdirSync(liveDir, { recursive: true });
  chmodSync(liveDir, 0o755);
  // rm -rf LIVE/fonts; cp -r FONTS LIVE/
  rmSync(join(liveDir, 'fonts'), { force: true, recursive: true });
  cpSync(ctx.publicFontsDir, join(liveDir, 'fonts'), { recursive: true });
  // chmod 755 both fonts dirs, 644 every
  // immediate child (the * glob never matches dotfiles; readdirSync
  // does, so they are skipped explicitly)
  for (const d of [join(outDir, 'fonts'), join(liveDir, 'fonts')]) {
    chmodSync(d, 0o755);
    for (const n of readdirSync(d)) {
      if (n.startsWith('.')) {
        continue;
      }
      chmodSync(join(d, n), 0o644);
    }
  }
  // the awk splice: @@TABS@@ → first
  // occurrence replaced by the tabs concatenated with NO separator
  // (tabs=tabs l), @@CARDS@@ → the template line is replaced by the card
  // lines; awk print terminates every record, so output ends with \n.
  const tplText = readIfExists(ctx.publicPageTemplate);
  if (tplText === null) {
    throw new NxdError('failed', `cannot read ${ctx.publicPageTemplate}`);
  }
  const tplLines = tplText.split('\n');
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
  writeFileSync(join(outDir, 'index.html'), indexHtml);
  // chmod 755 OUT, 644 index.html
  chmodSync(outDir, 0o755);
  chmodSync(join(outDir, 'index.html'), 0o644);
  // a live index.html gets updated via
  // install -m 644 (ExecError propagates — no more "built" after a
  // failed copy), otherwise publish stays manual
  const live = isFile(ctx.publicIndex);
  if (live) {
    await run(
      [bin.install, '-m', '644', join(outDir, 'index.html'), ctx.publicIndex],
      { runner: ctx.runner },
    );
  }
  return { domain, live };
};

export interface PublicPageResult {
  domain: string;
}

export const setPublicPage = async (
  ctx: ServerContext,
  on: boolean,
): Promise<PublicPageResult> => {
  // . config.env; only DOMAIN is used
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const dir = dirname(ctx.publicIndex);
  if (on) {
    // the built page must exist first
    const built = join(ctx.publicBuiltDir, 'index.html');
    if (!isFile(built)) {
      throw new NxdError('failed', 'build the page first: build-public-page');
    }
    // mkdir -p, install -m 644, chmod 755
    mkdirSync(dir, { recursive: true });
    await run([bin.install, '-m', '644', built, join(dir, 'index.html')], {
      runner: ctx.runner,
    });
    chmodSync(dir, 0o755);
    return { domain };
  }
  // rm -f the live page; a real rm failure now
  // exits non-zero like every other step (bash printed the diagnostic
  // but still ran the echo and exited 0)
  const target = join(dir, 'index.html');
  const reason = rmForce(target);
  if (reason !== null) {
    throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
  }
  return { domain };
};
