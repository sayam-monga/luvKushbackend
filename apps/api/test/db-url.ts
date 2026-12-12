/**
 * Test database location. Override the server with TEST_DATABASE_SERVER_URL
 * (e.g. postgresql://user:pass@host:5432); the database name is always wholesaleos_test.
 */
const server = (process.env.TEST_DATABASE_SERVER_URL ?? 'postgresql://wholesaleos:wholesaleos@localhost:5544').replace(/\/+$/, '');

export const TEST_DATABASE_URL = `${server}/wholesaleos_test`;

/** Maintenance database used to drop and recreate the test database. */
export const testAdminUrl = () => `${server}/postgres`;
