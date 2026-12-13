import { env } from '../config/env.js';
import * as auth from '../services/auth.service.js';

const cookieName = 'pb_refresh';
const cookieOptions = () => ({
  httpOnly: true,
  secure: env.nodeEnv === 'production' || env.cookieSameSite === 'none',
  sameSite: env.cookieSameSite,
  path: '/api/v1/auth',
});

function send(res, { user, accessToken, refreshToken, remember }) {
  // Without maxAge the browser drops the cookie when it closes.
  res.cookie(cookieName, refreshToken, { ...cookieOptions(), ...(remember && { maxAge: env.refreshDays * 86400000 }) });
  res.json({ success: true, accessToken, user });
}

export const login = async (req, res) => send(res, await auth.login(req.body));

export async function refresh(req, res) {
  send(res, await auth.refresh(req.cookies[cookieName] ?? ''));
}

export async function logout(req, res) {
  await auth.logout(req.cookies[cookieName] ?? '');
  res.clearCookie(cookieName, cookieOptions()).json({ success: true });
}

export const me = (req, res) => res.json({ success: true, user: auth.publicUser(req.user) });