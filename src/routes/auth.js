import { Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

function issueToken(userId) {
  return jwt.sign({ userId: userId.toHexString?.() ?? String(userId) }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

router.post('/signup', async (req, res) => {
  try {
    const { email: rawEmail, password, fullName, role = 'affiliate', paymentMethod } = req.body;
    if (!rawEmail?.trim() || !password || !fullName?.trim())
      return res.status(400).json({ error: 'Email, password and full name are required' });
    if (!['affiliate', 'vendor'].includes(role))
      return res.status(400).json({ error: 'Role must be affiliate or vendor' });

    const email = rawEmail.trim().toLowerCase();
    const profiles = getDatabase().collection('profiles');
    if (await profiles.findOne({ email }, { projection: { _id: 1 } }))
      return res.status(409).json({ error: 'An account with this email already exists' });

    const doc = {
      email,
      password_hash: await bcrypt.hash(password, 12),
      full_name: fullName.trim(),
      role,
      avatar_url: null,
      bio: '',
      website: '',
      payment_method: paymentMethod || null,
      payout_info: {},
      total_earned: 0,
      total_withdrawn: 0,
      created_at: new Date(),
      updated_at: new Date(),
    };
    const { insertedId } = await profiles.insertOne(doc);
    doc._id = insertedId;
    res.status(201).json({ token: issueToken(insertedId), profile: toClientDocument(doc) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'An account with this email already exists' });
    console.error('signup error:', err);
    res.status(500).json({ error: 'Unable to create account' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email: rawEmail, password } = req.body;
    if (!rawEmail?.trim() || !password)
      return res.status(400).json({ error: 'Email and password are required' });
    const profile = await getDatabase().collection('profiles').findOne({ email: rawEmail.trim().toLowerCase() });
    if (!profile || !(await bcrypt.compare(password, profile.password_hash)))
      return res.status(401).json({ error: 'Invalid email or password' });
    res.json({ token: issueToken(profile._id), profile: toClientDocument(profile) });
  } catch (err) {
    console.error('login error:', err);
    res.status(500).json({ error: 'Unable to log in' });
  }
});

router.get('/me', authMiddleware, (req, res) => {
  res.json({ profile: req.user });
});

router.patch('/profile', authMiddleware, async (req, res) => {
  try {
    const { fullName, bio, website, avatarUrl, payoutInfo, paymentMethod } = req.body;
    const update = { updated_at: new Date() };
    if (fullName) update.full_name = String(fullName).trim();
    if (bio !== undefined) update.bio = String(bio);
    if (website !== undefined) update.website = String(website);
    if (avatarUrl !== undefined) update.avatar_url = avatarUrl;
    if (payoutInfo !== undefined) update.payout_info = payoutInfo;
    if (paymentMethod !== undefined) update.payment_method = paymentMethod;

    const result = await getDatabase().collection('profiles').findOneAndUpdate(
      { _id: toObjectId(req.user.id) },
      { $set: update },
      { returnDocument: 'after' }
    );
    res.json({ profile: toClientDocument(result) });
  } catch (err) {
    console.error('profile update error:', err);
    res.status(500).json({ error: 'Unable to update profile' });
  }
});

router.post('/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword)
      return res.status(400).json({ error: 'Current and new passwords are required' });
    const doc = await getDatabase().collection('profiles').findOne({ _id: toObjectId(req.user.id) });
    if (!(await bcrypt.compare(currentPassword, doc.password_hash)))
      return res.status(401).json({ error: 'Current password is incorrect' });
    const hash = await bcrypt.hash(newPassword, 12);
    await getDatabase().collection('profiles').updateOne({ _id: toObjectId(req.user.id) }, { $set: { password_hash: hash } });
    res.json({ success: true });
  } catch (err) {
    console.error('change password error:', err);
    res.status(500).json({ error: 'Unable to change password' });
  }
});

export default router;
