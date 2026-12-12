import { TEST_DATABASE_URL } from './db-url';
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-0123456789';
// Tests fire many requests from one IP; lift the general limit (auth limit still applies per route)
process.env.RATE_LIMIT_PER_MIN = '100000';
process.env.AUTH_RATE_LIMIT_PER_MIN = '100000';
process.env.NODE_ENV = 'test';
// Existing suites pack by product code; the strict-sticker suite turns this off to test the real rule
process.env.ALLOW_LOOSE_PICKS = 'true';
