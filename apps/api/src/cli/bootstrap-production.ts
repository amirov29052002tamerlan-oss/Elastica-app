// First start on an empty production database (docs/release.md), run once after the migrations:
//
//   node dist/cli/bootstrap-production.js --owner-phone +77XXXXXXXXX --owner-name "Имя Фамилия"
//   ... --no-studio   only the owner and the goals: the rest comes from the Altegio import
//   ... --check       changes nothing, prints what is still missing before the launch
//
// Creates the owner, the client goals and the studio's branches, halls, class types, trainers and
// weekly schedule. No demo clients, prices or legal texts. A repeat changes nothing: the owner is
// created only while there is none, the studio only while there are no branches.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { normalizePhone } from '@elastica/shared';
import { AppModule } from '../app.module.js';
import { ENV, type Env } from '../config/env.js';
import { ScheduleService } from '../modules/schedule/schedule.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { bootstrapStudio, launchProblems } from '../studio/bootstrap-studio.js';

process.env.JOBS_ENABLED = 'false'; // a one-off run: no background jobs

const args = process.argv.slice(2);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
let code = 0;
try {
  const prisma = app.get(PrismaService);
  const env = app.get<Env>(ENV);
  if (!args.includes('--check')) {
    const rawPhone = value('--owner-phone');
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !phone) throw new Error('--owner-phone: expected +7XXXXXXXXXX');
    const [firstName, ...rest] = (value('--owner-name') ?? '').trim().split(/\s+/);
    const done = await bootstrapStudio(prisma, {
      qrEncKey: env.QR_SECRET_ENC_KEY,
      owner: phone
        ? { phone, firstName: firstName || null, lastName: rest.join(' ') || null }
        : null,
      withStudio: !args.includes('--no-studio'),
    });
    const sessions = await app.get(ScheduleService).generateFromTemplates();
    console.warn('Created:', { ...done, sessions });
  }
  const problems = await launchProblems(prisma, env);
  console.warn(problems.length ? '\nBefore the launch:' : '\nReady for the launch.');
  for (const p of problems) console.warn(`  - ${p}`);
} catch (e) {
  console.error(`Failed: ${e instanceof Error ? e.message : String(e)}`);
  code = 1;
} finally {
  await app.close();
}
process.exit(code);
