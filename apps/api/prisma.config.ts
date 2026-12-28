import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // The setup account. Only database updates use it, never the running server.
  datasource: { url: process.env.DATABASE_SETUP_URL ?? '' }
});
