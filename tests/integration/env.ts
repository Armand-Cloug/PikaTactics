export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'mysql://pika:pika-dev-password@127.0.0.1:3307/pika_tactics_test';
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380/1';

if (!/test/.test(new URL(TEST_DATABASE_URL).pathname)) {
  throw new Error('TEST_DATABASE_URL doit désigner une base dont le nom contient "test".');
}
