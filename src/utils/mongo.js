import { ObjectId } from 'mongodb';

export function toObjectId(id) {
  if (!id) return null;
  try { return new ObjectId(String(id)); } catch { return null; }
}

function transformDoc(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  if (Array.isArray(doc)) return doc.map(transformDoc);
  const out = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k === '_id') { out.id = v instanceof ObjectId ? v.toHexString() : String(v); continue; }
    if (k === 'password_hash') continue;
    if (v instanceof ObjectId) { out[k] = v.toHexString(); continue; }
    if (v instanceof Date) { out[k] = v.toISOString(); continue; }
    if (Array.isArray(v)) { out[k] = v.map(transformDoc); continue; }
    if (v && typeof v === 'object' && !(v instanceof ObjectId)) { out[k] = transformDoc(v); continue; }
    out[k] = v;
  }
  return out;
}

export function toClientDocument(doc) {
  return transformDoc(doc);
}
