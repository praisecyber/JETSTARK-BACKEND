import jwt from 'jsonwebtoken';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';

export async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'No token provided' });
  const token = header.substring(7);
  let userId;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    userId = toObjectId(decoded.userId);
  } catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
  if (!userId) return res.status(401).json({ error: 'Invalid session' });
  try {
    const profile = await getDatabase().collection('profiles').findOne({ _id: userId });
    if (!profile) return res.status(401).json({ error: 'Invalid session' });
    req.user = toClientDocument(profile);
    next();
  } catch (err) { next(err); }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthenticated' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
    next();
  };
}
