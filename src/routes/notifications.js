import { Router } from 'express';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

router.get('/', authMiddleware, async (req, res) => {
  try {
    const db = getDatabase();
    const userId = toObjectId(req.user.id);
    const notifications = await db.collection('notifications')
      .find({ user_id: userId })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();
    const unread = await db.collection('notifications').countDocuments({ user_id: userId, read: false });
    res.json({ notifications: toClientDocument(notifications), unread });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load notifications' });
  }
});

router.patch('/read-all', authMiddleware, async (req, res) => {
  try {
    await getDatabase().collection('notifications').updateMany(
      { user_id: toObjectId(req.user.id), read: false },
      { $set: { read: true } }
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Unable to mark notifications read' });
  }
});

router.patch('/:id/read', authMiddleware, async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid notification ID' });
    await getDatabase().collection('notifications').updateOne(
      { _id: id, user_id: toObjectId(req.user.id) },
      { $set: { read: true } }
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Unable to mark notification read' });
  }
});

export default router;
