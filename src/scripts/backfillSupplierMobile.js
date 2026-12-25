// Fills mobileKey for suppliers saved before it existed. Safe to run more than once.
import mongoose from 'mongoose';
import '../config/dns.js';
import { env } from '../config/env.js';
import { Supplier } from '../models/Supplier.js';
import { normalizeMobile } from '../utils/mobile.js';

await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
await Supplier.init();
const old = await Supplier.find({ mobileKey: null }).sort({ createdAt: 1 });
for (const s of old) {
  try {
    await Supplier.updateOne({ _id: s._id }, { mobileKey: normalizeMobile(s.mobile) });
    console.log(`OK: ${s.name} ${s.mobile}`);
  } catch (error) {
    if (error.code !== 11000) throw error;
    console.log(`DUPLICATE, change this number by hand: ${s.name} ${s.mobile}`);
  }
}
await mongoose.disconnect();
