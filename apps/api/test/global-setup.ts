import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL, testAdminUrl } from './db-url';

/**
 * Creates a fresh test database and applies migrations. Never touches the dev database.
 * Talks to Postgres directly (no Docker exec), so it works with the docker-compose database,
 * a locally installed Postgres, or a CI service container.
 */
export default async function () {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const admin = new PrismaClient({ datasourceUrl: testAdminUrl() });
  try {
    await admin.$executeRawUnsafe('DROP DATABASE IF EXISTS wholesaleos_test WITH (FORCE)');
    await admin.$executeRawUnsafe('CREATE DATABASE wholesaleos_test');
  } finally {
    await admin.$disconnect();
  }
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, stdio: 'ignore' });
}
