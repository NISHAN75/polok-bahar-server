export function validateEnv(source) {
  const errors = [];
  const nodeEnv = source.NODE_ENV || 'development';
  const port = Number(source.PORT || 5000);
  const mongoUri = source.MONGODB_URI?.trim() ?? '';
  const clientOrigins = (source.CLIENT_URL ?? '').split(',').map((v) => v.trim().replace(/\/$/, '')).filter(Boolean);

  if (!['development', 'production', 'test'].includes(nodeEnv)) errors.push('NODE_ENV must be development, production or test');
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('PORT must be a number from 1 to 65535');
  if (!/^mongodb(\+srv)?:\/\/.+/.test(mongoUri)) errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv:// (set it in server/.env)');
  if (!clientOrigins.length || !clientOrigins.every((v) => /^https?:\/\/[^/*]+$/.test(v))) errors.push('CLIENT_URL must be one or more origins, separated by commas');

  if (errors.length) {
    console.error(`Configuration error:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  return Object.freeze({ nodeEnv, port, mongoUri, clientOrigins });
}
