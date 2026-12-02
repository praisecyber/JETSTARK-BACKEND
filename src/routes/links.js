import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

async function withProduct(db, link) {
  const product = link.product_id
    ? await db.collection('products').findOne({ _id: link.product_id instanceof Object ? link.product_id : toObjectId(link.product_id) })
    : null;
  return toClientDocument({ ...link, product });
}

// Get all affiliate links for current user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const db = getDatabase();
    const links = await db.collection('affiliate_links')
      .find({ affiliate_id: toObjectId(req.user.id) })
      .sort({ created_at: -1 })
      .toArray();
    res.json({ links: await Promise.all(links.map((l) => withProduct(db, l))) });
  } catch (err) {
    console.error('list links error:', err);
    res.status(500).json({ error: 'Unable to load affiliate links' });
  }
});

// Generate affiliate link
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { productId } = req.body;
    if (!productId) return res.status(400).json({ error: 'productId is required' });
    const productObjId = toObjectId(productId);
    if (!productObjId) return res.status(400).json({ error: 'Invalid product ID' });

    const db = getDatabase();
    const product = await db.collection('products').findOne({ _id: productObjId, status: 'active' });
    if (!product) return res.status(404).json({ error: 'Product not found or inactive' });

    // Check if link already exists for this affiliate+product
    const existing = await db.collection('affiliate_links').findOne({
      affiliate_id: toObjectId(req.user.id),
      product_id: productObjId,
    });
    if (existing) {
      return res.json({ link: toClientDocument({ ...existing, product }) });
    }

    const code = randomBytes(6).toString('hex');
    const link = {
      affiliate_id: toObjectId(req.user.id),
      product_id: productObjId,
      code,
      clicks: 0,
      conversions: 0,
      earnings: 0,
      created_at: new Date(),
    };
    const { insertedId } = await db.collection('affiliate_links').insertOne(link);
    link._id = insertedId;
    res.status(201).json({ link: toClientDocument({ ...link, product }) });
  } catch (err) {
    console.error('create link error:', err);
    res.status(500).json({ error: 'Unable to generate affiliate link' });
  }
});

// Public: track click and redirect
router.get('/r/:code', async (req, res) => {
  try {
    const db = getDatabase();
    const link = await db.collection('affiliate_links').findOne({ code: req.params.code });
    if (!link) return res.status(404).json({ error: 'Link not found' });

    // Increment click counter
    await db.collection('affiliate_links').updateOne({ _id: link._id }, { $inc: { clicks: 1 } });

    // Log click event for analytics
    await db.collection('click_events').insertOne({
      link_id: link._id,
      link_code: req.params.code,
      product_id: link.product_id,
      affiliate_id: link.affiliate_id,
      ip: req.ip,
      ua: req.headers['user-agent'],
      ref: req.headers.referer || null,
      created_at: new Date(),
    });

    const product = await db.collection('products').findOne({ _id: link.product_id });
    const redirectUrl = product?.landing_url || `${process.env.FRONTEND_URL || 'http://localhost:5173'}/products/${product?.id}`;
    res.redirect(302, redirectUrl);
  } catch (err) {
    res.status(500).json({ error: 'Redirect failed' });
  }
});

// Delete affiliate link
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid link ID' });
    const result = await getDatabase().collection('affiliate_links').deleteOne({
      _id: id,
      affiliate_id: toObjectId(req.user.id),
    });
    if (!result.deletedCount) return res.status(404).json({ error: 'Link not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Unable to delete link' });
  }
});

// Get click analytics for a link
router.get('/:id/analytics', authMiddleware, async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid link ID' });
    const db = getDatabase();
    const link = await db.collection('affiliate_links').findOne({ _id: id, affiliate_id: toObjectId(req.user.id) });
    if (!link) return res.status(404).json({ error: 'Link not found' });

    // Last 7 days click breakdown
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const events = await db.collection('click_events')
      .find({ link_id: id, created_at: { $gte: sevenDaysAgo } })
      .toArray();

    const dailyClicks = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      dailyClicks[d.toISOString().split('T')[0]] = 0;
    }
    for (const e of events) {
      const day = e.created_at.toISOString().split('T')[0];
      if (day in dailyClicks) dailyClicks[day]++;
    }

    res.json({ analytics: { totalClicks: link.clicks, dailyClicks } });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load analytics' });
  }
});

export default router;
