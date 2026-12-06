import 'dotenv/config';
import { prisma } from '../shared/prisma';
import { seedChannelProviders } from '../prisma/seeds/channel-providers.seed';

async function main() {
  await seedChannelProviders(prisma);
  console.log('Channel catalog seeded successfully.');
}

main()
  .catch((error) => {
    console.error('[Catalog Seed] Failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
