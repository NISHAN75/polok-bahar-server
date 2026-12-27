import mongoose from 'mongoose';

// The whole shop has exactly one settings document. Its fixed _id makes a second one impossible.
export const SETTINGS_ID = 'main';

const text = (value = '') => ({ type: String, default: value });
const flag = (value = true) => ({ type: Boolean, default: value });

const change = new mongoose.Schema({
  section: String,
  fields: [String],
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  at: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: SETTINGS_ID, enum: [SETTINGS_ID] },
  general: {
    shopNameEn: text('Polok Bahar Jewellers'), shopNameBn: text('পলক বাহার জুয়েলার্স'),
    address: text(), mobile: text(), email: text(), website: text(), description: text(),
  },
  logo: text(),
  logoPublicId: text(),
  invoice: {
    prefix: text('PB'), yearStyle: text('long'), digits: { type: Number, default: 6 },
    footerEn: text(), footerBn: text(),
    showLogo: flag(), showAddress: flag(), showPhone: flag(), showCustomer: flag(),
    paperSize: text('a4'),
  },
  regional: { defaultLanguage: text('en'), dateFormat: text('DD/MM/YYYY') },
  display: { showGrams: flag() },
  inventory: { lowStockEnabled: flag(false), lowStockThreshold: { type: Number, default: 5 }, showBreakdown: flag() },
  history: [change], // the latest 100 changes
}, { timestamps: true });

export const Setting = mongoose.model('Setting', schema);
