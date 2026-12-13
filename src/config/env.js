import 'dotenv/config';
import { validateEnv } from '../validators/env.validator.js';
export const env = validateEnv(process.env);
