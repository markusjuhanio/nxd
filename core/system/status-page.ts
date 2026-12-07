// core/system/status-page.ts — the public info page: buildPublicPage
// generates it for a user and setPublicPage publishes/removes it at
// the domain root. File errors throw instead of reaching the final
// message. The built page is served only after `public-page on`.
// Typed: results out, NxdError/ExecError on failure.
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

import { buildDohUrl, buildMobileconfigUrl } from '../pure/doh.ts';
import { profileKey, userKey } from '../pure/format.ts';
import { isValidDownloadPath, isValidProfileSni } from '../pure/validate.ts';
import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { forceRemoveFile, isFile, readIfExists } from '../runtime/fsx.ts';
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
  threat: {
    dEn: 'Blocks malware, phishing, scams and fake sites only. Ads are not blocked.',
    dFi: 'Estää vain haittaohjelmat, kalastelun, huijaukset ja valesivut. Mainoksia ei estetä.',
    sEn: 'Threats',
    sFi: 'Uhkien esto',
    tEn: 'Threats',
    tFi: 'Uhkien esto',
  },
};

// the card HTML. The DoH URL is built from the profile's SNI.
const cardHtml = (
  p: string,
  rec: string,
  t: ProfileText,
  dl: string,
  sni: string,
  dlBase: string,
): string => {
  return `<section class="card${rec}" id="p-${p}"><h2><span class="en">${t.tEn}</span><span class="fi">${t.tFi}</span></h2><p class="desc"><span class="en">${t.dEn}</span><span class="fi">${t.dFi}</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="${buildMobileconfigUrl(dlBase, dl)}"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en">Download the profile, then open Settings › Profile Downloaded › Install</span><span class="fi">Lataa profiili ja avaa Asetukset › Profiili ladattu › Asenna</span></p></div>
<div class="row"><span class="label"><span class="en">Android 9+ (Private DNS)</span><span class="fi">Android 9+ (Yksityinen DNS)</span></span><code>${sni}</code><button data-copy="${sni}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the name, then open Settings › search for Private DNS › Private DNS provider hostname › paste.</span><span class="fi">Kopioi nimi ja avaa Asetukset › hae Yksityinen DNS › Yksityisen DNS:n palveluntarjoajan isäntänimi › liitä.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others</span><span class="fi">Selaimet ja muut</span></span><code>${buildDohUrl(sni)}</code><button data-copy="${buildDohUrl(sni)}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the address, then in the browser settings › search for secure DNS › custom provider › paste.</span><span class="fi">Kopioi osoite ja avaa selaimen asetukset › hae Suojattu DNS › oma palveluntarjoaja › liitä.</span></p></div>
</section>`;
};

// the tab line; the tabs concatenate with NO separator.
const tabHtml = (p: string, sEn: string, sFi: string): string => {
  return `<button type="button" role="tab" data-tab="${p}"><span class="en">${sEn}</span><span class="fi">${sFi}</span></button>`;
};

export interface BuildPublicPageResult {
  domain: string;
  live: boolean; // a live index.html existed and got install-updated
}

export const buildPublicPage = async (
  ctx: ServerContext,
  acct: string,
  user: string,
): Promise<BuildPublicPageResult> => {
  // ROOT_DOMAIN is the page's public URL; DOMAIN is where the profile
  // downloads are served — the two differ since the page moved to the
  // domain root. config.env; the command passes the account+user pair
  // (default nxd public)
  const env = parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '');
  const domain = env.ROOT_DOMAIN ?? '';
  const dlBase = env.DOMAIN ?? '';
  // resolve the pair + the existence check; a missing store resolves
  // to no users → user not found
  const pair = requireStoreUser(ctx, acct, user);
  const usr = userKey(pair.acct, pair.user);
  const outDir = ctx.publicBuiltDir;
  const liveDir = dirname(ctx.publicIndex);

  // per profile default/ads/threat/kids: the pair+profile row's
  // dl/sni go into the card + tab.
  const cardLines: string[] = [];
  const tabLines: string[] = [];
  for (const p of ['default', 'ads', 'threat', 'kids']) {
    const row = storeProfileRow(ctx, pair.acct, pair.user, p);
    if (row === null) {
      continue; // no row → skip the profile
    }

    const t = PROFILE_TEXT[p];
    const dl = row.dl;
    const sni = row.sni;
    // both land in index.html unescaped — a corrupt store row fails the
    // build loudly instead of writing a bad path or host into the page
    if (!isValidDownloadPath(dl) || !isValidProfileSni(sni)) {
      throw new NxdError(
        'invalid',
        `bad dl or sni for ${profileKey(pair.acct, pair.user, p)}`,
      );
    }
    // the default profile gets the ' rec' card class
    const rec = p === 'default' ? ' rec' : '';
    // the card splices in as individual lines, so keep cardLines
    // split per line
    cardLines.push(...cardHtml(p, rec, t, dl, sni, dlBase).split('\n'));
    tabLines.push(tabHtml(p, t.sEn, t.sFi));
  }

  // no cards → the user has none of the four profiles
  if (cardLines.length === 0) {
    throw new NxdError('not-found', `no profiles found for ${usr}`);
  }

  mkdirSync(outDir, { recursive: true });

  // any non-dot .woff2 counts — a missing dir reads empty and drives
  // the explicit no-fonts error
  let fontNames: string[] = [];
  try {
    fontNames = readdirSync(ctx.publicFontsDir);
  } catch {
    /* missing dir → empty */
  }
  if (!fontNames.some((n) => n.endsWith('.woff2') && !n.startsWith('.'))) {
    throw new NxdError(
      'failed',
      `no fonts in ${ctx.publicFontsDir}, run deploy first`,
    );
  }

  // the fonts copy into both the built page and the live dir
  rmSync(join(outDir, 'fonts'), { force: true, recursive: true });
  cpSync(ctx.publicFontsDir, join(outDir, 'fonts'), { recursive: true });
  mkdirSync(liveDir, { recursive: true });
  chmodSync(liveDir, 0o755);
  rmSync(join(liveDir, 'fonts'), { force: true, recursive: true });
  cpSync(ctx.publicFontsDir, join(liveDir, 'fonts'), { recursive: true });

  // chmod 755 both fonts dirs, 644 every immediate child;
  // dotfiles are skipped
  for (const d of [join(outDir, 'fonts'), join(liveDir, 'fonts')]) {
    chmodSync(d, 0o755);
    for (const n of readdirSync(d)) {
      if (n.startsWith('.')) {
        continue;
      }
      chmodSync(join(d, n), 0o644);
    }
  }

  // the template splice: @@TABS@@ → first occurrence replaced by the
  // tabs concatenated with NO separator, @@CARDS@@ → the template line
  // is replaced by the card lines; output ends with \n.
  const tplText = readIfExists(ctx.publicPageTemplate);
  if (tplText === null) {
    throw new NxdError('failed', `cannot read ${ctx.publicPageTemplate}`);
  }
  const tplLines = tplText.split('\n');
  if (tplLines.at(-1) === '') {
    tplLines.pop(); // a trailing newline is not a line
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
  chmodSync(outDir, 0o755);
  chmodSync(join(outDir, 'index.html'), 0o644);

  // a live index.html gets updated in place (ExecError propagates —
  // no success after a failed copy), otherwise publish stays manual
  const live = isFile(ctx.publicIndex);
  if (live) {
    await run(
      [
        programPaths.install,
        '-m',
        '644',
        join(outDir, 'index.html'),
        ctx.publicIndex,
      ],
      { runner: ctx.dependencies.runner },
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
  // ROOT_DOMAIN from config.env — the page's public URL
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').ROOT_DOMAIN ?? '';
  const dir = dirname(ctx.publicIndex);
  if (on) {
    // the built page must exist first
    const built = join(ctx.publicBuiltDir, 'index.html');
    if (!isFile(built)) {
      throw new NxdError('failed', 'build the page first: build-public-page');
    }

    // create the live dir, install the page 644, dir stays 755
    mkdirSync(dir, { recursive: true });
    await run(
      [programPaths.install, '-m', '644', built, join(dir, 'index.html')],
      {
        runner: ctx.dependencies.runner,
      },
    );
    chmodSync(dir, 0o755);
    return { domain };
  }
  // remove the live page; a real rm failure exits non-zero like
  // every other step
  const target = join(dir, 'index.html');
  const reason = forceRemoveFile(target);
  if (reason !== null) {
    throw new NxdError('failed', `rm: cannot remove '${target}': ${reason}`);
  }
  return { domain };
};
