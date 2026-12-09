import { execSync } from 'child_process';

/** Creates a fresh test database and applies migrations. Never touches the dev database. */
export default async function () {
  const url = 'postgresql://wholesaleos:wholesaleos@localhost:5544/wholesaleos_test';
  process.env.DATABASE_URL = url;
  execSync(`docker compose -f ../../infrastructure/docker/docker-compose.yml exec -T postgres psql -U wholesaleos -c "DROP DATABASE IF EXISTS wholesaleos_test WITH (FORCE)" -c "CREATE DATABASE wholesaleos_test"`, { stdio: 'ignore' });
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'ignore' });
}
