import { getDbStatus } from '../config/db.js';

export function getHealth(req, res) {
  const database = getDbStatus();
  const healthy = database === 'connected';
  res.set('Cache-Control', 'no-store').status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? 'ok' : 'degraded',
    application: 'Polok Bahar Jewellers API',
    timestamp: new Date().toISOString(),
    database,
  });
}
