import { Setting, SETTINGS_ID } from '../models/Setting.js';

const SECTIONS = ['general', 'invoice', 'regional', 'display', 'inventory'];

// Reading never writes: until the first save, the schema defaults are the settings.
const load = async () => (await Setting.findById(SETTINGS_ID).populate('history.by', 'name')) ?? new Setting();
const pick = (doc) => {
  const data = doc.toObject();
  return { ...Object.fromEntries(SECTIONS.map((s) => [s, data[s]])), logo: data.logo };
};

// What every signed-in user needs to draw the app and print an invoice.
export const appSettings = async () => pick(await load());

export async function getSettings() {
  const doc = await load();
  const history = [...doc.history].reverse().slice(0, 20)
    .map((h) => ({ section: h.section, fields: h.fields, by: h.by?.name ?? '-', at: h.at }));
  return { ...pick(doc), history };
}

export const historyEntry = (section, fields, by) => ({ history: { $each: [{ section, fields, by, at: new Date() }], $slice: -100 } });

// Only the sent fields change; the others keep their values.
export async function updateSection(section, data, userId) {
  await Setting.findByIdAndUpdate(SETTINGS_ID, {
    $set: Object.fromEntries(Object.entries(data).map(([key, value]) => [`${section}.${key}`, value])),
    $push: historyEntry(section, Object.keys(data), userId),
  }, { upsert: true, runValidators: true });
  return getSettings();
}

export const ensureSettings = () => Setting.updateOne({ _id: SETTINGS_ID }, { $setOnInsert: { _id: SETTINGS_ID } }, { upsert: true });
