import { Router } from 'express';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const router = Router();

// Public: list marketplace products
router.get('/', async (req, res) => {
  try {
    const { category, search, limit, sort = 'popular', minCommission } = req.query;
    const filter = { status: 'active' };
    if (category && category !== 'all') filter.category = category;
    if (search) filter.title = { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (minCommission) filter.commission_rate = { $gte: Number(minCommission) };

    const sortMap = {
      popular: { sales_count: -1 },
      newest: { created_at: -1 },
      commission: { commission_rate: -1 },
      rating: { rating: -1 },
    };
    const sortOpt = sortMap[sort] || sortMap.popular;

    const parsedLimit = Math.min(Number.parseInt(limit, 10) || 50, 100);
    const products = await getDatabase().collection('products')
      .find(filter)
      .sort(sortOpt)
      .limit(parsedLimit)
      .toArray();

    res.json({ products: toClientDocument(products) });
  } catch (err) {
    console.error('list products error:', err);
    res.status(500).json({ error: 'Unable to load products' });
  }
});

// Public: get single product
router.get('/:id', async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid product ID' });
    const product = await getDatabase().collection('products').findOne({ _id: id });
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: toClientDocument(product) });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load product' });
  }
});

// Vendor: list own products
router.get('/vendor/mine', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const products = await getDatabase().collection('products')
      .find({ vendor_id: toObjectId(req.user.id) })
      .sort({ created_at: -1 })
      .toArray();
    res.json({ products: toClientDocument(products) });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load your products' });
  }
});

// Vendor: create product
router.post('/', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const { title, description, category, price, commissionRate, imageUrl, landingUrl, tags } = req.body;
    if (!title?.trim() || !description?.trim() || !category || !price || !commissionRate)
      return res.status(400).json({ error: 'Title, description, category, price and commission rate are required' });

    const validCategories = ['digital', 'physical', 'course', 'software', 'ebook', 'saas', 'finance', 'health'];
    if (!validCategories.includes(category))
      return res.status(400).json({ error: 'Invalid category' });

    const doc = {
      vendor_id: toObjectId(req.user.id),
      title: title.trim(),
      description: description.trim(),
      category,
      price: Number(price),
      commission_rate: Math.min(Math.max(Number(commissionRate), 1), 90),
      image_url: imageUrl || null,
      landing_url: landingUrl || null,
      tags: Array.isArray(tags) ? tags.slice(0, 10) : [],
      status: 'pending',
      sales_count: 0,
      clicks_count: 0,
      rating: 0,
      review_count: 0,
      created_at: new Date(),
      updated_at: new Date(),
    };
    const { insertedId } = await getDatabase().collection('products').insertOne(doc);
    doc._id = insertedId;
    res.status(201).json({ product: toClientDocument(doc) });
  } catch (err) {
    console.error('create product error:', err);
    res.status(500).json({ error: 'Unable to create product' });
  }
});

// Vendor: update product
router.patch('/:id', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid product ID' });
    const { title, description, category, price, commissionRate, imageUrl, landingUrl, status, tags } = req.body;
    const update = { updated_at: new Date() };
    if (title) update.title = String(title).trim();
    if (description) update.description = String(description).trim();
    if (category) update.category = category;
    if (price) update.price = Number(price);
    if (commissionRate) update.commission_rate = Math.min(Math.max(Number(commissionRate), 1), 90);
    if (imageUrl !== undefined) update.image_url = imageUrl;
    if (landingUrl !== undefined) update.landing_url = landingUrl;
    if (status && ['active', 'paused'].includes(status)) update.status = status;
    if (tags) update.tags = Array.isArray(tags) ? tags.slice(0, 10) : [];

    const result = await getDatabase().collection('products').findOneAndUpdate(
      { _id: id, vendor_id: toObjectId(req.user.id) },
      { $set: update },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: toClientDocument(result) });
  } catch (err) {
    console.error('update product error:', err);
    res.status(500).json({ error: 'Unable to update product' });
  }
});

// Vendor: delete product
router.delete('/:id', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid product ID' });
    const result = await getDatabase().collection('products').deleteOne({ _id: id, vendor_id: toObjectId(req.user.id) });
    if (!result.deletedCount) return res.status(404).json({ error: 'Product not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Unable to delete product' });
  }
});

export default router;
