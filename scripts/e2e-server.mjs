import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGmsrqServer } from '../dist/server.mjs';

const port = 48055;
const dataDir = resolve('.tmp', 'e2e-data');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

const app = createGmsrqServer({
  dataDir,
  staticDir: resolve('dist', 'client'),
});

await new Promise((resolveListen, reject) => {
  app.server.once('error', reject);
  app.server.listen(port, '127.0.0.1', () => resolveListen());
});

console.log(`Quanah Tracker E2E server: http://127.0.0.1:${port}`);

const shutdown = () => {
  app.server.closeAllConnections?.();
  app.server.close(() => {
    app.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
