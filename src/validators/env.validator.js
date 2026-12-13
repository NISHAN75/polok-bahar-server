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

  const accessSecret = source.JWT_ACCESS_SECRET ?? '';
  const refreshSecret = source.JWT_REFRESH_SECRET ?? '';
  const accessTtl = source.ACCESS_TOKEN_TTL || '15m';
  const refreshDays = Number(source.REFRESH_TOKEN_DAYS || 7);
  const cookieSameSite = source.COOKIE_SAMESITE || 'strict';
  if (accessSecret.length < 32 || refreshSecret.length < 32 || accessSecret === refreshSecret) errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be two different values of 32+ characters');
  if (!/^\d+[smh]$/.test(accessTtl)) errors.push('ACCESS_TOKEN_TTL must look like 15m');
  if (!Number.isInteger(refreshDays) || refreshDays < 1 || refreshDays > 30) errors.push('REFRESH_TOKEN_DAYS must be 1 to 30');
  if (!['strict', 'lax', 'none'].includes(cookieSameSite)) errors.push('COOKIE_SAMESITE must be strict, lax or none');

  if (errors.length) {
    console.error(`Configuration error:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  return Object.freeze({ nodeEnv, port, mongoUri, clientOrigins, accessSecret, refreshSecret, accessTtl, refreshDays, cookieSameSite });
}