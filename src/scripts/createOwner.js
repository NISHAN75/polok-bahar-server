import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import '../config/dns.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

function ask(question, hidden = false) {
  let muted = false;
  const output = new Writable({ write(chunk, encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
    muted = hidden;
  });
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  await User.init();
  if (await User.exists({ role: 'owner' })) throw new Error('An owner account already exists.');

  const name = (process.env.OWNER_NAME || await ask('Owner name: ')).trim();
  const email = (process.env.OWNER_EMAIL || await ask('Owner email: ')).trim().toLowerCase();
  let password = process.env.OWNER_PASSWORD;
  if (!password) {
    password = await ask('Password (10+ characters, hidden): ', true);
    if (password !== await ask('Repeat password: ', true)) throw new Error('Passwords do not match.');
  }
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('A name and a valid email are required.');
  if (password.length < 10 || Buffer.byteLength(password) > 72) throw new Error('Password must be 10 to 72 characters.');

  await User.create({ name, email, password: await bcrypt.hash(password, 12), role: 'owner' });
  console.log('Owner account created.');
} catch (error) {
  console.error(`Owner not created: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}