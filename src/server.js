import { env } from './config/env.js';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { logger } from './utils/logger.js';
import dns from 'node:dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const server = createApp(env).listen(env.port, (error) => {
  if (error) {
    logger.error('Server failed to start', error);
    process.exit(1);
  }
  logger.info(`API listening on port ${env.port} (${env.nodeEnv})`);
  connectDB(env.mongoUri);
});

let shuttingDown = false;
async function shutdown(reason, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${reason}: shutting down`);
  setTimeout(() => process.exit(1), 10000).unref();
  server.close();
  await disconnectDB().catch((error) => logger.error('Disconnect failed', error));
  process.exit(code);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (error) => {
  logger.error('Unhandled rejection', error);
  shutdown('unhandledRejection', 1);
});
