import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test, { after, before } from 'node:test';
import { createDatabasePool, type DatabasePool, runMigrations } from '@pixcard/database';
import { createQueueRuntime, type QueueRuntime } from '../src/queue.js';
import { buildServer } from '../src/server.js';

let pool: DatabasePool;
let queueRuntime: QueueRuntime;
let logChunks: string[] = [];

before(async () => {
  pool = createDatabasePool();
  await runMigrations(pool);
  queueRuntime = createQueueRuntime();
});

after(async () => {
  await queueRuntime.close();
  await pool.end();
});

test('API /health and /api/v1/system/invariants report healthy Postgres, Redis, and balanced Ledger', async () => {
  logChunks = [];
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logChunks.push(chunk.toString());
      callback();
    },
  });

  const app = buildServer({ pool, queueRuntime, loggerStream: logStream });

  // Verify Pino redacts LGPD PII fields directly in structured API logs
  app.log.info(
    {
      recipientCpf: '52998224725',
      recipientWhatsapp: '+5511987654321',
      pixKey: 'maria@example.com',
      otpCode: '123456',
      orderId: 'ord_safe_1',
    },
    'PII redaction smoke check',
  );

  const healthRes = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(healthRes.statusCode, 200);
  const healthBody = healthRes.json() as {
    status: string;
    dependencies: { postgres: string; redis: string; ledgerBalanced: boolean };
  };
  assert.equal(healthBody.status, 'ok');
  assert.equal(healthBody.dependencies.postgres, 'ok');
  assert.equal(healthBody.dependencies.redis, 'ok');
  assert.equal(healthBody.dependencies.ledgerBalanced, true);

  const invRes = await app.inject({ method: 'GET', url: '/api/v1/system/invariants' });
  assert.equal(invRes.statusCode, 200);
  const invBody = invRes.json() as {
    adapterMode: string;
    currencyUnit: string;
    netPresetsCents: number[];
    defaultPlatformFeeCents: number;
    latestMigration: string;
  };
  assert.equal(invBody.adapterMode, 'mock');
  assert.equal(invBody.currencyUnit, 'BRL_INTEGER_CENTS');
  assert.deepEqual(invBody.netPresetsCents, [10000, 15000, 20000, 30000]);
  assert.equal(invBody.defaultPlatformFeeCents, 990);
  assert.equal(invBody.latestMigration, '001_initial_schema.sql');

  const allLogs = logChunks.join('\n');
  assert.equal(allLogs.includes('52998224725'), false);
  assert.equal(allLogs.includes('987654321'), false);
  assert.equal(allLogs.includes('maria@example.com'), false);
  assert.equal(allLogs.includes('123456'), false);
  assert.equal(allLogs.includes('[REDACTED]'), true);
  assert.equal(allLogs.includes('ord_safe_1'), true);

  await app.close();
});
