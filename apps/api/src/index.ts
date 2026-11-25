import { buildServer } from './server.js';

const port = Number(process.env.API_PORT ?? 3100);
const host = process.env.API_HOST ?? '0.0.0.0';

const app = buildServer();

async function start(): Promise<void> {
  try {
    await app.listen({ port, host });
    app.log.info({ port, host }, 'PixCard API listening');
  } catch (err) {
    app.log.error({ err }, 'Failed to start PixCard API');
    process.exit(1);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    app.log.info({ signal }, 'Shutting down PixCard API');
    await app.close();
    process.exit(0);
  });
}

void start();
