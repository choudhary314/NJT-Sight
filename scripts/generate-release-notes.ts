import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const REPO_WEB_URL = 'https://github.com/choudhary314/NJT-Sight';

interface CommitEntry {
  hash: string;
  shortHash: string;
  subject: string;
  category: CategoryKey;
  scope?: string;
  cleanMessage: string;
}

type CategoryKey = 'feat' | 'fix' | 'perf' | 'docs' | 'ci' | 'other';

const CATEGORY_ORDER: Array<{ key: CategoryKey; heading: string }> = [
  { key: 'feat', heading: 'Features' },
  { key: 'fix', heading: 'Fixes' },
  { key: 'perf', heading: 'Improvements' },
  { key: 'docs', heading: 'Documentation' },
  { key: 'ci', heading: 'CI & Maintenance' },
  { key: 'other', heading: 'Other Changes' },
];

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function listVersionTags(): string[] {
  const out = git(['tag', '--list', 'v*', '--sort=-v:refname']);
  if (!out) return [];
  return out
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean);
}

function findPreviousTag(currentTag: string): string | null {
  const tags = listVersionTags();
  for (const tag of tags) {
    if (tag !== currentTag) {
      return tag;
    }
  }
  return null;
}

function parseConventionalSubject(subject: string): {
  category: CategoryKey;
  scope?: string;
  cleanMessage: string;
} {
  const match = subject.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/);
  if (!match) {
    return { category: 'other', cleanMessage: subject.trim() };
  }
  const rawType = match[1].toLowerCase();
  const scope = match[2]?.trim();
  const cleanMessage = match[3].trim();

  if (rawType === 'feat') return { category: 'feat', scope, cleanMessage };
  if (rawType === 'fix') return { category: 'fix', scope, cleanMessage };
  if (rawType === 'perf' || rawType === 'refactor') {
    return { category: 'perf', scope, cleanMessage };
  }
  if (rawType === 'docs') return { category: 'docs', scope, cleanMessage };
  if (rawType === 'ci' || rawType === 'build' || rawType === 'chore') {
    return { category: 'ci', scope, cleanMessage };
  }
  return { category: 'other', scope, cleanMessage };
}

function collectCommits(rangeStart: string | null, rangeEnd: string): CommitEntry[] {
  const revRange = rangeStart ? `${rangeStart}..${rangeEnd}` : rangeEnd;
  const raw = git(['log', revRange, '--no-merges', '--format=%H%x1f%h%x1f%s']);
  if (!raw) return [];

  const entries: CommitEntry[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const [hash, shortHash, subject] = line.split('\x1f');
    if (!hash || !subject) continue;
    // Skip automated bot sync commits so release notes stay focused on real changes
    if (
      subject.startsWith('docs(auto):') ||
      subject.startsWith('docs(release):')
    ) {
      continue;
    }
    const parsed = parseConventionalSubject(subject);
    entries.push({
      hash,
      shortHash,
      subject,
      ...parsed,
    });
  }
  return entries;
}

function formatBullet(commit: CommitEntry): string {
  const scopePrefix = commit.scope ? `**${commit.scope}:** ` : '';
  const capitalized =
    commit.cleanMessage.length > 0
      ? commit.cleanMessage[0].toUpperCase() + commit.cleanMessage.slice(1)
      : commit.cleanMessage;
  return `- ${scopePrefix}${capitalized} ([\`${commit.shortHash}\`](${REPO_WEB_URL}/commit/${commit.hash}))`;
}

function buildMarkdownReleaseNotes(params: {
  version: string;
  tag: string;
  previousTag: string | null;
  dateIso: string;
  minAppVersion: string;
  minSdkVersion: string;
  hasWidget: boolean;
  appChangelog: string;
  commits: CommitEntry[];
  sha256Text?: string;
  includeChecksums: boolean;
}): string {
  const {
    version,
    tag,
    previousTag,
    dateIso,
    minAppVersion,
    minSdkVersion,
    hasWidget,
    appChangelog,
    commits,
    sha256Text,
    includeChecksums,
  } = params;

  const lines: string[] = [
    `## [${version}] - ${dateIso}`,
    '',
    `> **Even Realities G2** · Min Even App \`${minAppVersion}\` · Min SDK \`${minSdkVersion}\`${hasWidget ? ' · Includes G2 Dashboard Widget' : ''}`,
    '',
  ];

  if (commits.length === 0) {
    lines.push(appChangelog || `Release ${tag}.`, '');
  } else {
    for (const { key, heading } of CATEGORY_ORDER) {
      const matching = commits.filter((c) => c.category === key);
      if (matching.length === 0) continue;
      lines.push(`### ${heading}`, '');
      for (const commit of matching) {
        lines.push(formatBullet(commit));
      }
      lines.push('');
    }
  }

  if (includeChecksums && sha256Text && sha256Text.trim()) {
    lines.push(
      '### Artifact Checksums (SHA-256)',
      '',
      '```text',
      sha256Text.trim(),
      '```',
      '',
    );
  }

  if (previousTag) {
    lines.push(
      `**Full Changelog:** [\`${previousTag}...${tag}\`](${REPO_WEB_URL}/compare/${previousTag}...${tag})`,
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

function buildEvenHubChangelog(params: {
  version: string;
  appChangelog: string;
  commits: CommitEntry[];
}): string {
  const { version, appChangelog, commits } = params;
  const userFacing = commits.filter(
    (c) => c.category === 'feat' || c.category === 'fix' || c.category === 'perf',
  );

  if (userFacing.length === 0) {
    const fallback = appChangelog.trim() || `NJT Sight v${version}`;
    return fallback.slice(0, 500);
  }

  const header = `v${version}: `;
  const items: string[] = [];
  let length = header.length;

  for (const commit of userFacing) {
    const prefix = commit.scope ? `${commit.scope}: ` : '';
    const entry = `${prefix}${commit.cleanMessage}`;
    const separator = items.length === 0 ? '' : '; ';
    if (length + separator.length + entry.length > 495) {
      break;
    }
    items.push(entry);
    length += separator.length + entry.length;
  }

  const combined =
    items.length > 0 ? `${header}${items.join('; ')}` : appChangelog.trim() || `NJT Sight v${version}`;
  return combined.slice(0, 500);
}

function updateChangelogFile(changelogPath: string, version: string, sectionMarkdown: string): boolean {
  const header = [
    '# Changelog',
    '',
    'All notable changes to **NJT Sight** are documented in this file. Release sections are automatically generated on each version bump.',
    '',
  ].join('\n');

  const existing = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, 'utf8')
    : header;

  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existingSectionRe = new RegExp(
    `^## \\[${escapedVersion}\\][\\s\\S]*?(?=^## \\[|$)`,
    'm',
  );

  let next: string;
  if (existingSectionRe.test(existing)) {
    next = existing.replace(existingSectionRe, `${sectionMarkdown.trim()}\n\n`);
  } else {
    const firstSectionIdx = existing.search(/^## \[/m);
    if (firstSectionIdx === -1) {
      next = `${existing.trimEnd()}\n\n${sectionMarkdown.trim()}\n`;
    } else {
      const before = existing.slice(0, firstSectionIdx).trimEnd();
      const after = existing.slice(firstSectionIdx).trimStart();
      next = `${before}\n\n${sectionMarkdown.trim()}\n\n${after}`;
    }
  }

  const normalized = `${next.trimEnd()}\n`;
  if (existing === normalized) return false;
  fs.writeFileSync(changelogPath, normalized, 'utf8');
  return true;
}

function main() {
  const appJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'app.json'), 'utf8'),
  ) as {
    version: string;
    min_app_version: string;
    min_sdk_version: string;
    changelog?: string;
  };

  const version = getArgValue('--version') ?? appJson.version;
  const tag = `v${version}`;
  const rangeEnd = getArgValue('--to') ?? 'HEAD';
  const previousTag = getArgValue('--from') ?? findPreviousTag(tag);
  const outPath = getArgValue('--out');
  const evenHubOutPath = getArgValue('--evenhub-out');
  const sha256File = getArgValue('--sha256-file');
  const updateChangelog = process.argv.includes('--update-changelog');

  const dateIso = git(['log', '-1', '--format=%cs', rangeEnd]) || new Date().toISOString().slice(0, 10);
  const commits = collectCommits(previousTag, rangeEnd);
  const hasWidget = fs.existsSync(path.join(REPO_ROOT, 'public', 'widget', 'manifest.json'));
  const sha256Text =
    sha256File && fs.existsSync(sha256File)
      ? fs.readFileSync(sha256File, 'utf8')
      : undefined;

  const releaseNotesMd = buildMarkdownReleaseNotes({
    version,
    tag,
    previousTag,
    dateIso,
    minAppVersion: appJson.min_app_version,
    minSdkVersion: appJson.min_sdk_version,
    hasWidget,
    appChangelog: appJson.changelog ?? '',
    commits,
    sha256Text,
    includeChecksums: true,
  });

  const changelogSectionMd = buildMarkdownReleaseNotes({
    version,
    tag,
    previousTag,
    dateIso,
    minAppVersion: appJson.min_app_version,
    minSdkVersion: appJson.min_sdk_version,
    hasWidget,
    appChangelog: appJson.changelog ?? '',
    commits,
    includeChecksums: false,
  });

  const evenHubChangelog = buildEvenHubChangelog({
    version,
    appChangelog: appJson.changelog ?? '',
    commits,
  });

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, releaseNotesMd, 'utf8');
  }

  if (evenHubOutPath) {
    fs.mkdirSync(path.dirname(path.resolve(evenHubOutPath)), { recursive: true });
    fs.writeFileSync(evenHubOutPath, `${evenHubChangelog}\n`, 'utf8');
  }

  if (updateChangelog) {
    const changelogPath = path.join(REPO_ROOT, 'CHANGELOG.md');
    const changed = updateChangelogFile(changelogPath, version, changelogSectionMd);
    console.log(
      changed
        ? `Updated CHANGELOG.md for v${version} (${commits.length} commits since ${previousTag ?? 'start'}).`
        : `CHANGELOG.md already up to date for v${version}.`,
    );
  }

  if (!outPath && !evenHubOutPath && !updateChangelog) {
    process.stdout.write(releaseNotesMd);
  } else {
    console.log(
      `Generated release notes for ${tag} (${commits.length} commits since ${previousTag ?? 'initial commit'}; Even Hub changelog: ${evenHubChangelog.length}/500 chars).`,
    );
  }
}

main();
