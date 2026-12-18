import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  fetchLiveCommunityCatalog,
  resolveLibretroBoxartUrl,
  groupCatalogByGame,
} = require('../electron/decompCatalog');

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes('--dry-run'),
    allowEmpty: argv.includes('--allow-empty'),
    out: 'catalog/decomp-catalog.json',
  };
  const outIdx = argv.indexOf('--out');
  if (outIdx >= 0 && argv[outIdx + 1]) {
    args.out = argv[outIdx + 1];
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log('[build-decomp-catalog] Fetching open community decomp/recomp sources...');
  const rawItems = await fetchLiveCommunityCatalog();
  const enriched = rawItems.map((item) => ({
    ...item,
    coverUrl: item.coverUrl || resolveLibretroBoxartUrl(item.console, item.title),
  }));

  console.log(`[build-decomp-catalog] Collected ${enriched.length} unique port entries.`);
  if (!args.allowEmpty && enriched.length < 20) {
    throw new Error(`Catalog item count too low (${enriched.length}); aborting overwrite.`);
  }

  const grouped = groupCatalogByGame(enriched, {});
  const payload = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    count: enriched.length,
    groupedCount: grouped.length,
    items: enriched,
    gamesMeta: {},
  };

  if (args.dryRun) {
    console.log(
      `[build-decomp-catalog] Dry run complete (${grouped.length} grouped games). Sample:`,
      JSON.stringify(enriched[0] || null, null, 2)
    );
    return;
  }

  const outPath = path.resolve(process.cwd(), args.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`[build-decomp-catalog] Wrote ${outPath}`);
}

main().catch((err) => {
  console.error('[build-decomp-catalog] Error:', err?.message || err);
  process.exit(1);
});
