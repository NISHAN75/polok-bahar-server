import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import '../config/dns.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

const email = 'sales.test@polokbahar.local';

function askHidden(question) {
  let muted = false;
  const output = new Writable({ write(chunk, encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
    muted = true;
  });
}

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  if (process.argv.includes('--delete')) {
    const { deletedCount } = await User.deleteOne({ email, role: 'sales' });
    console.log(deletedCount ? 'Test sales user deleted.' : 'No test sales user found.');
  } else {
    if (await User.exists({ email })) throw new Error('Test user already exists. Delete it first.');
    const password = await askHidden('Password for test user (10+ characters, hidden): ');
    if (password.length < 10 || Buffer.byteLength(password) > 72) throw new Error('Password must be 10 to 72 characters.');
    await User.create({ name: 'Test Sales', email, password: await bcrypt.hash(password, 12), role: 'sales' });
    console.log(`Created: ${email}`);
  }
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}