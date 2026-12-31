// Altegio import from the command line (CLAUDE.md «Интеграция с Altegio»), the same as the
// «Altegio» page of the admin:
//
//   pnpm --filter @elastica/api altegio:import              dry run: report only, writes nothing
//   pnpm --filter @elastica/api altegio:import --apply <id> apply, after the dry run <id>
//   node dist/cli/altegio-import.js [...]                   the same in the production image
//
// Applying needs settings.altegio_mode = import. Prints the counts and the problems (stderr).
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ALTEGIO_IMPORT_ENTITIES, type AltegioImportReport } from '@elastica/shared';
import { AppModule } from '../app.module.js';
import { AltegioImportService } from '../modules/integrations/altegio/import/import.service.js';

process.env.JOBS_ENABLED = 'false'; // a one-off run: no background jobs

const args = process.argv.slice(2);
const applyIdx = args.indexOf('--apply');
const dryRunId = applyIdx >= 0 ? args[applyIdx + 1] : undefined;
if (applyIdx >= 0 && !dryRunId) {
  console.error('Usage: altegio-import [--dry-run] [--apply <dry run id>]');
  process.exit(2);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
let code = 0;
try {
  const importer = app.get(AltegioImportService);
  const run = await importer.start({ dryRun: !dryRunId, actorId: null, dryRunId });
  console.warn(`${dryRunId ? 'Import' : 'Dry run'} ${run.id}…`);
  print(await importer.execute(run.id));
  if (!dryRunId) console.warn(`\nApply with: altegio-import --apply ${run.id}`);
} catch (e) {
  const err = e as { code?: string; message?: string; details?: unknown };
  console.error(`Failed: ${err.code ?? ''} ${err.message ?? e}`, err.details ?? '');
  code = 1;
} finally {
  await app.close();
}
process.exit(code);

function print(r: AltegioImportReport) {
  const cols = ['total', 'created', 'linked', 'updated', 'unchanged', 'skipped'] as const;
  console.warn(['entity'.padEnd(16), ...cols.map((c) => c.padStart(9))].join(''));
  for (const e of ALTEGIO_IMPORT_ENTITIES) {
    console.warn(
      [e.padEnd(16), ...cols.map((c) => String(r.counts[e]?.[c] ?? 0).padStart(9))].join(''),
    );
  }
  if (r.changedSinceDryRun)
    console.warn('Altegio data changed since the dry run: check the counts.');
  console.warn(`Problems: ${r.problemsTotal}, requests to Altegio: ${r.requests}`);
  for (const p of r.problems) {
    console.warn(
      `  ${p.entity} ${p.altegioId}: ${p.code}${p.label ? ` (${p.label})` : ''}${p.detail ? ` ${p.detail}` : ''}`,
    );
  }
}
