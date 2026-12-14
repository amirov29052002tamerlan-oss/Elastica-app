import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { loadEnv } from '../../src/config/env.js';
import { seed } from './seed.js';

const env = loadEnv();
if (env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== '1') {
  console.error('Refusing to seed: NODE_ENV=production. The seed wipes all data.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
try {
  const summary = await seed(prisma, { qrEncKey: env.QR_SECRET_ENC_KEY });
  console.warn('Seed done:', summary);
} finally {
  await prisma.$disconnect();
}
