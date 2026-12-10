// core/system/status-page.ts — the public info page: buildPublicPage
// generates it for a user, setPublicPage publishes/removes it at the
// domain root. file errors throw instead of reaching the final message;
// the built page is served only after `public-page on`.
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
import { profileKey, splitOutputLines, userKey } from '../pure/format.ts';
import { isValidDownloadPath, isValidProfileSni } from '../pure/validate.ts';
import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { forceRemoveFile, isFile, readIfExists } from '../runtime/fsx.ts';
import { readProfileRow, requireUser } from '../users/users.ts';

// the per-profile text table, verbatim.
interface ProfileText {
  descriptionEnglish: string;
  descriptionFinnish: string;
  shortNameEnglish: string;
  shortNameFinnish: string;
  titleEnglish: string;
  titleFinnish: string;
}
const PROFILE_TEXT: Record<string, ProfileText> = {
  ads: {
    descriptionEnglish: 'Blocks ads, trackers and pop-ups only.',
    descriptionFinnish: 'Estää vain mainokset, seurannan ja ponnahdusikkunat.',
    shortNameEnglish: 'Ads',
    shortNameFinnish: 'Mainokset',
    titleEnglish: 'Ads and trackers',
    titleFinnish: 'Mainokset ja seuranta',
  },
  default: {
    descriptionEnglish:
      'Blocks ads, trackers, pop-ups, malware, phishing, scams and fake sites.',
    descriptionFinnish:
      'Estää mainokset, seurannan, ponnahdusikkunat, haittaohjelmat, kalastelun, huijaukset ja valesivut.',
    shortNameEnglish: 'Recommended',
    shortNameFinnish: 'Suositeltu',
    titleEnglish: 'Recommended',
    titleFinnish: 'Suositeltu',
  },
  kids: {
    descriptionEnglish:
      'Everything in Recommended, plus adult content, gambling and piracy. Forces SafeSearch and YouTube restricted mode, and blocks search engines without a safe mode and VPN/DNS services that could bypass the filter.',
    descriptionFinnish:
      'Kaikki Suositellun estot sekä aikuissisältö, uhkapelit ja piraattisivut. Pakottaa SafeSearchin ja YouTuben rajoitetun tilan sekä estää hakukoneet, joissa ei ole turvallista tilaa, ja VPN-/DNS-palvelut, joilla suodatuksen voisi ohittaa.',
    shortNameEnglish: 'Kids',
    shortNameFinnish: 'Lapset',
    titleEnglish: 'Kids',
    titleFinnish: 'Lapset',
  },
  threat: {
    descriptionEnglish:
      'Blocks malware, phishing, scams and fake sites only. Ads are not blocked.',
    descriptionFinnish:
      'Estää vain haittaohjelmat, kalastelun, huijaukset ja valesivut. Mainoksia ei estetä.',
    shortNameEnglish: 'Threats',
    shortNameFinnish: 'Uhkien esto',
    titleEnglish: 'Threats',
    titleFinnish: 'Uhkien esto',
  },
};

// the card HTML. the DoH URL is built from the profile's SNI.
const buildProfileCardHtml = (
  profile: string,
  recommendedClass: string,
  profileText: ProfileText,
  downloadPath: string,
  sni: string,
  downloadBaseUrl: string,
): string => {
  return `<section class="card${recommendedClass}" id="p-${profile}"><h2><span class="en">${profileText.titleEnglish}</span><span class="fi">${profileText.titleFinnish}</span></h2><p class="desc"><span class="en">${profileText.descriptionEnglish}</span><span class="fi">${profileText.descriptionFinnish}</span></p>
<div class="row"><span class="label">iPhone, iPad, Mac</span><a class="btn" href="${buildMobileconfigUrl(downloadBaseUrl, downloadPath)}"><span class="en">Download profile</span><span class="fi">Lataa profiili</span></a><p class="hint"><span class="en">Download the profile, then open Settings › Profile Downloaded › Install</span><span class="fi">Lataa profiili ja avaa Asetukset › Profiili ladattu › Asenna</span></p></div>
<div class="row"><span class="label"><span class="en">Android 9+ (Private DNS)</span><span class="fi">Android 9+ (Yksityinen DNS)</span></span><code>${sni}</code><button data-copy="${sni}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the name, then open Settings › search for Private DNS › Private DNS provider hostname › paste.</span><span class="fi">Kopioi nimi ja avaa Asetukset › hae Yksityinen DNS › Yksityisen DNS:n palveluntarjoajan isäntänimi › liitä.</span></p></div>
<div class="row"><span class="label"><span class="en">Browsers and others</span><span class="fi">Selaimet ja muut</span></span><code>${buildDohUrl(sni)}</code><button data-copy="${buildDohUrl(sni)}"><span class="en">Copy</span><span class="fi">Kopioi</span></button><p class="hint"><span class="en">Copy the address, then in the browser settings › search for secure DNS › custom provider › paste.</span><span class="fi">Kopioi osoite ja avaa selaimen asetukset › hae Suojattu DNS › oma palveluntarjoaja › liitä.</span></p></div>
</section>`;
};

// the tab line; the tabs concatenate with NO separator.
const buildProfileTabHtml = (
  profile: string,
  shortNameEnglish: string,
  shortNameFinnish: string,
): string => {
  return `<button type="button" role="tab" data-tab="${profile}"><span class="en">${shortNameEnglish}</span><span class="fi">${shortNameFinnish}</span></button>`;
};

// per profile default/ads/threat/kids: the pair+profile row's
// dl/sni go into the card + tab.
const collectProfileCards = (
  context: ServerContext,
  pair: { acct: string; user: string },
  downloadBaseUrl: string,
): { cardLines: string[]; tabLines: string[] } => {
  const cardLines: string[] = [];
  const tabLines: string[] = [];
  for (const profile of ['default', 'ads', 'threat', 'kids']) {
    const row = readProfileRow(context, pair.acct, pair.user, profile);
    if (row === null) {
      continue; // no row → skip the profile
    }

    const profileText = PROFILE_TEXT[profile];
    const downloadPath = row.dl;
    const sni = row.sni;
    // both land in index.html unescaped — a corrupt store row fails the
    // build loudly instead of writing a bad path or host into the page
    if (!isValidDownloadPath(downloadPath) || !isValidProfileSni(sni)) {
      throw new NxdError(
        'invalid',
        `bad dl or sni for ${profileKey(pair.acct, pair.user, profile)}`,
      );
    }
    // the default profile gets the ' rec' card class
    const recommendedClass = profile === 'default' ? ' rec' : '';
    // the card splices in as individual lines, so keep cardLines
    // split per line
    cardLines.push(
      ...buildProfileCardHtml(
        profile,
        recommendedClass,
        profileText,
        downloadPath,
        sni,
        downloadBaseUrl,
      ).split('\n'),
    );
    tabLines.push(
      buildProfileTabHtml(
        profile,
        profileText.shortNameEnglish,
        profileText.shortNameFinnish,
      ),
    );
  }
  return { cardLines, tabLines };
};

const stagePublicFonts = (
  context: ServerContext,
  outDir: string,
  liveDir: string,
): void => {
  // any non-dot .woff2 counts — a missing dir reads empty and drives
  // the explicit no-fonts error
  let fontNames: string[] = [];
  try {
    fontNames = readdirSync(context.publicFontsDir);
  } catch {
    /* missing dir → empty */
  }
  if (
    !fontNames.some((name) => name.endsWith('.woff2') && !name.startsWith('.'))
  ) {
    throw new NxdError(
      'failed',
      `no fonts in ${context.publicFontsDir}, run deploy first`,
    );
  }

  // the fonts copy into both the built page and the live dir
  rmSync(join(outDir, 'fonts'), { force: true, recursive: true });
  cpSync(context.publicFontsDir, join(outDir, 'fonts'), { recursive: true });
  mkdirSync(liveDir, { recursive: true });
  chmodSync(liveDir, 0o755);
  rmSync(join(liveDir, 'fonts'), { force: true, recursive: true });
  cpSync(context.publicFontsDir, join(liveDir, 'fonts'), { recursive: true });

  // chmod 755 both fonts dirs, 644 every immediate child;
  // dotfiles are skipped
  for (const directory of [join(outDir, 'fonts'), join(liveDir, 'fonts')]) {
    chmodSync(directory, 0o755);
    for (const name of readdirSync(directory)) {
      if (name.startsWith('.')) {
        continue;
      }
      chmodSync(join(directory, name), 0o644);
    }
  }
};

// the template splice: the @@TABS@@ marker is replaced by the tabs
// concatenated with NO separator; the @@CARDS@@ line is replaced by
// the card lines; output ends with \n.
const renderIndexHtml = (
  context: ServerContext,
  tabLines: string[],
  cardLines: string[],
): string => {
  const templateText = readIfExists(context.publicPageTemplate);
  if (templateText === null) {
    throw new NxdError('failed', `cannot read ${context.publicPageTemplate}`);
  }
  const templateLines = splitOutputLines(templateText);

  const tabsHtml = tabLines.join('');
  const outputLines: string[] = [];
  for (const line of templateLines) {
    if (line.includes('@@TABS@@')) {
      // function replacer: $ sequences in the tabs blob stay literal
      outputLines.push(line.replace('@@TABS@@', () => tabsHtml));
    } else if (line.includes('@@CARDS@@')) {
      outputLines.push(...cardLines);
    } else {
      outputLines.push(line);
    }
  }

  return outputLines.length === 0 ? '' : `${outputLines.join('\n')}\n`;
};

export interface BuildPublicPageResult {
  domain: string;
  live: boolean; // a live index.html existed and got install-updated
}

export const buildPublicPage = async (
  context: ServerContext,
  account: string,
  user: string,
): Promise<BuildPublicPageResult> => {
  // ROOT_DOMAIN is the page's public URL; DOMAIN is where the profile
  // downloads are served. config.env; the command passes the
  // account+user pair (default nxd public)
  const env = parseEnvironmentFile(readIfExists(context.configEnv) ?? '');
  const domain = env.ROOT_DOMAIN ?? '';
  const downloadBaseUrl = env.DOMAIN ?? '';
  // resolve the pair + the existence check; a missing store resolves
  // to no users → user not found
  const pair = requireUser(context, account, user);
  const displayUser = userKey(pair.acct, pair.user);
  const outDir = context.publicBuiltDir;
  const liveDir = dirname(context.publicIndex);

  const { cardLines, tabLines } = collectProfileCards(
    context,
    pair,
    downloadBaseUrl,
  );

  // no cards → the user has none of the four profiles
  if (cardLines.length === 0) {
    throw new NxdError('not-found', `no profiles found for ${displayUser}`);
  }

  mkdirSync(outDir, { recursive: true });

  stagePublicFonts(context, outDir, liveDir);

  const indexHtml = renderIndexHtml(context, tabLines, cardLines);
  writeFileSync(join(outDir, 'index.html'), indexHtml);
  chmodSync(outDir, 0o755);
  chmodSync(join(outDir, 'index.html'), 0o644);

  // a live index.html gets updated in place (ExecError propagates —
  // no success after a failed copy), otherwise publish stays manual
  const live = isFile(context.publicIndex);
  if (live) {
    await run(
      [
        programPaths.install,
        '-m',
        '644',
        join(outDir, 'index.html'),
        context.publicIndex,
      ],
      { runner: context.dependencies.runner },
    );
  }
  return { domain, live };
};

export interface PublicPageResult {
  domain: string;
}

export const setPublicPage = async (
  context: ServerContext,
  on: boolean,
): Promise<PublicPageResult> => {
  // ROOT_DOMAIN from config.env — the page's public URL
  const domain =
    parseEnvironmentFile(readIfExists(context.configEnv) ?? '').ROOT_DOMAIN ??
    '';
  const dir = dirname(context.publicIndex);
  if (on) {
    // the built page must exist first
    const built = join(context.publicBuiltDir, 'index.html');
    if (!isFile(built)) {
      throw new NxdError('failed', 'build the page first: build-public-page');
    }

    // create the live dir, install the page 644, dir stays 755
    mkdirSync(dir, { recursive: true });
    await run(
      [programPaths.install, '-m', '644', built, join(dir, 'index.html')],
      {
        runner: context.dependencies.runner,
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
