import fs from 'fs';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import {
  generateAllMermaidDiagrams,
  type GeneratedDiagram,
} from './lib/mermaidGenerators.ts';
import {
  escapeForHtmlPre,
  validateMermaidDiagram,
} from './lib/mermaidValidator.ts';
import {
  introspectRepo,
  type RepoArchitectureSnapshot,
} from './lib/repoIntrospector.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replaceMarkerBlock(
  fileContent: string,
  markerId: string,
  replacementBody: string,
  filePathForErrors: string,
): string {
  const startTag = `<!-- AUTODOC:START id="${markerId}" -->`;
  const endTag = `<!-- AUTODOC:END id="${markerId}" -->`;
  const startIdx = fileContent.indexOf(startTag);
  const endIdx = fileContent.indexOf(endTag);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(
      `Missing or malformed AUTODOC marker "${markerId}" in ${filePathForErrors}`,
    );
  }

  const before = fileContent.slice(0, startIdx + startTag.length);
  const after = fileContent.slice(endIdx);
  return `${before}\n${replacementBody}\n${after}`;
}

function renderHtmlMetricsStrip(snap: RepoArchitectureSnapshot): string {
  const widgetTile = snap.widget.enabled
    ? `            <div class="metric-cell">
              <div class="metric-val">G2 Widget</div>
              <div class="metric-label">Nearest-station Dashboard card (${snap.widget.card?.width}×${snap.widget.card?.height}) &amp; expanded view (${snap.widget.pollIntervalSeconds}s sync)</div>
            </div>`
    : `            <div class="metric-cell">
              <div class="metric-val">30-Day Login</div>
              <div class="metric-label">Encrypted phone session with silent daily NJT refresh</div>
            </div>`;

  return `          <div class="metrics-strip">
            <div class="metric-cell">
              <div class="metric-val tabular">${snap.transit.stationCount}</div>
              <div class="metric-label">NJ Transit rail stations covered across all ${snap.transit.lineCount} lines</div>
            </div>
            <div class="metric-cell">
              <div class="metric-val tabular">Next 3</div>
              <div class="metric-label">Upcoming trains across ${snap.hud.containerCount} framed ${snap.hud.width}×${snap.hud.height} HUD boxes</div>
            </div>
            <div class="metric-cell">
              <div class="metric-val">Auto GPS</div>
              <div class="metric-label">Opens to your closest station, yields to manual picks</div>
            </div>
${widgetTile}
          </div>`;
}

function renderHtmlMermaidSection(
  snap: RepoArchitectureSnapshot,
  diagrams: GeneratedDiagram[],
): string {
  const apiCount = snap.routes.filter((r) => r.path.startsWith('/api/')).length;
  const summaryMeta = `v${snap.app.version} · Even App ${snap.app.minAppVersion}+ · ${snap.transit.stationCount} stations · ${apiCount} API routes · ${snap.modules.length} runtime modules`;

  const cards = diagrams
    .map((diagram) => {
      const escapedMermaid = escapeForHtmlPre(diagram.mermaid);
      const wideClass = diagram.id === 'module-dependencies' ? ' mermaid-wide' : '';
      return `            <div class="mermaid-card" id="diagram-${escapeHtml(diagram.id)}">
              <div class="mermaid-head">
                <div>
                  <h3>${escapeHtml(diagram.title)}</h3>
                  <p>${escapeHtml(diagram.subtitle)}</p>
                </div>
                <span class="autodoc-badge">Auto-generated</span>
              </div>
              <div class="mermaid-body">
                <pre class="mermaid${wideClass}">
${escapedMermaid}
                </pre>
              </div>
            </div>`;
    })
    .join('\n\n');

  return `          <div class="autodoc-banner">
            <span class="autodoc-dot" aria-hidden="true"></span>
            <span><strong>Live Repository Diagrams</strong> · Auto-synced from source imports, routes &amp; manifests</span>
            <span class="mono autodoc-meta">${escapeHtml(summaryMeta)}</span>
          </div>

          <div class="mermaid-stack" style="margin-bottom: 24px">
${cards}
          </div>`;
}

function renderHtmlApiEndpointsCard(snap: RepoArchitectureSnapshot): string {
  const rows = snap.routes
    .map(
      (route) => `                <tr>
                  <td><code class="mono">${escapeHtml(route.method)}</code></td>
                  <td><code class="mono">${escapeHtml(route.path)}</code></td>
                  <td>${escapeHtml(route.runtimes.join(' · '))}</td>
                  <td>${escapeHtml(route.purpose)}</td>
                </tr>`,
    )
    .join('\n');

  const widgetRow = snap.widget.enabled
    ? `          <p class="autodoc-footnote">
            Dashboard Widget manifest (<code>public/widget/manifest.json</code>): polls every
            <strong>${snap.widget.pollIntervalSeconds}s</strong> · Card
            <code>${snap.widget.card?.width}×${snap.widget.card?.height}</code> (${snap.widget.card?.containerCount} containers) ·
            Expanded <code>${snap.widget.expanded?.width}×${snap.widget.expanded?.height}</code> (${snap.widget.expanded?.containerCount} containers) ·
            ${snap.widget.bindingCount} bound fields · storage keys:
            <code>${escapeHtml(snap.widget.storageKeys.join(', '))}</code>.
          </p>`
    : '';

  return `          <div class="table-wrap" style="margin-bottom: 24px">
            <table>
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Endpoint</th>
                  <th>Runtime</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
${rows}
              </tbody>
            </table>
          </div>
${widgetRow}`;
}

function renderReadmeMermaidSection(
  snap: RepoArchitectureSnapshot,
  diagrams: GeneratedDiagram[],
): string {
  const sections = diagrams.map((diagram) => {
    return `### ${diagram.title}\n\n_${diagram.subtitle}_\n\n\`\`\`mermaid\n${diagram.mermaid}\n\`\`\``;
  });

  const routeRows = snap.routes
    .map(
      (route) =>
        `| \`${route.method}\` | \`${route.path}\` | ${route.runtimes.join(', ')} | ${route.purpose} |`,
    )
    .join('\n');

  const routesTable = [
    '### Discovered API Endpoints',
    '',
    '| Method | Route | Runtime | Purpose |',
    '| :--- | :--- | :--- | :--- |',
    routeRows,
  ].join('\n');

  return [
    `> Auto-generated from the live codebase (\`v${snap.app.version}\` · \`${snap.transit.stationCount}\` stations · \`${snap.modules.length}\` TypeScript modules) via \`npm run docs:generate\`.`,
    '',
    ...sections.flatMap((block) => [block, '']),
    routesTable,
  ].join('\n');
}

function main() {
  const checkMode = process.argv.includes('--check');
  const snapshot = introspectRepo(REPO_ROOT);
  const diagrams = generateAllMermaidDiagrams(snapshot);

  // Validate every Mermaid diagram before touching any file
  const validationErrors: string[] = [];
  for (const diagram of diagrams) {
    const result = validateMermaidDiagram(diagram.id, diagram.mermaid);
    if (!result.valid) {
      validationErrors.push(...result.errors);
    }
  }
  if (validationErrors.length > 0) {
    console.error('Mermaid validation failed:');
    for (const err of validationErrors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const docsHtmlPath = path.join(REPO_ROOT, 'docs', 'index.html');
  const readmePath = path.join(REPO_ROOT, 'README.md');
  const archJsonPath = path.join(REPO_ROOT, 'docs', 'architecture.json');

  const currentHtml = fs.readFileSync(docsHtmlPath, 'utf8');
  let nextHtml = replaceMarkerBlock(
    currentHtml,
    'metrics-strip',
    renderHtmlMetricsStrip(snapshot),
    'docs/index.html',
  );
  nextHtml = replaceMarkerBlock(
    nextHtml,
    'mermaid-diagrams',
    renderHtmlMermaidSection(snapshot, diagrams),
    'docs/index.html',
  );
  nextHtml = replaceMarkerBlock(
    nextHtml,
    'api-endpoints',
    renderHtmlApiEndpointsCard(snapshot),
    'docs/index.html',
  );

  const currentReadme = fs.readFileSync(readmePath, 'utf8');
  const nextReadme = replaceMarkerBlock(
    currentReadme,
    'readme-mermaid',
    renderReadmeMermaidSection(snapshot, diagrams),
    'README.md',
  );

  const nextArchJson = `${JSON.stringify(
    {
      ...snapshot,
      diagrams: diagrams.map((d) => ({
        id: d.id,
        title: d.title,
        subtitle: d.subtitle,
        mermaid: d.mermaid,
      })),
    },
    null,
    2,
  )}\n`;

  const currentArchJson = fs.existsSync(archJsonPath)
    ? fs.readFileSync(archJsonPath, 'utf8')
    : '';

  const targets: Array<{ relPath: string; absPath: string; current: string; next: string }> = [
    { relPath: 'docs/index.html', absPath: docsHtmlPath, current: currentHtml, next: nextHtml },
    { relPath: 'README.md', absPath: readmePath, current: currentReadme, next: nextReadme },
    {
      relPath: 'docs/architecture.json',
      absPath: archJsonPath,
      current: currentArchJson,
      next: nextArchJson,
    },
  ];

  const changed = targets.filter((t) => t.current !== t.next);

  if (checkMode) {
    if (changed.length > 0) {
      console.error(
        `Documentation is out of sync with the codebase (${changed.map((c) => c.relPath).join(', ')}).`,
      );
      console.error('Run `npm run docs:generate` to update Mermaid diagrams and metadata.');
      process.exit(1);
    }
    console.log(
      `Docs check passed: ${diagrams.length} Mermaid diagrams & metadata are in sync.`,
    );
    return;
  }

  for (const target of changed) {
    fs.writeFileSync(target.absPath, target.next, 'utf8');
  }

  console.log(
    `Generated ${diagrams.length} validated Mermaid diagrams (${snapshot.modules.length} modules, ${snapshot.routes.length} routes, ${snapshot.transit.stationCount} stations).`,
  );
  if (changed.length === 0) {
    console.log('No documentation changes needed — already up to date.');
  } else {
    console.log(`Updated: ${changed.map((c) => c.relPath).join(', ')}`);
  }
}

main();
