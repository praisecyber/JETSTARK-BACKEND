import { Router } from 'express';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const router = Router();

// Affiliate: get own sales
router.get('/', authMiddleware, async (req, res) => {
  try {
    const db = getDatabase();
    const { status, limit = 50, page = 1 } = req.query;
    const filter = { affiliate_id: toObjectId(req.user.id) };
    if (status && status !== 'all') filter.status = status;

    const skip = (Number(page) - 1) * Number(limit);
    const [sales, total] = await Promise.all([
      db.collection('sales').find(filter).sort({ created_at: -1 }).skip(skip).limit(Number(limit)).toArray(),
      db.collection('sales').countDocuments(filter),
    ]);

    const salesWithProducts = await Promise.all(sales.map(async (sale) => ({
      ...sale,
      product: await db.collection('products').findOne({ _id: sale.product_id }),
    })));

    const allSales = await db.collection('sales').find({ affiliate_id: toObjectId(req.user.id) }).toArray();
    const stats = {
      total_commission: allSales.reduce((s, x) => s + Number(x.commission), 0),
      pending: allSales.filter((x) => x.status === 'pending').reduce((s, x) => s + Number(x.commission), 0),
      paid: allSales.filter((x) => x.status === 'paid').reduce((s, x) => s + Number(x.commission), 0),
      count: allSales.length,
    };

    res.json({ sales: toClientDocument(salesWithProducts), stats, total, page: Number(page) });
  } catch (err) {
    console.error('list sales error:', err);
    res.status(500).json({ error: 'Unable to load sales' });
  }
});

// Vendor: record a sale (called by vendor's checkout integration)
router.post('/record', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const { linkCode, productId, amount, customerEmail } = req.body;
    if (!linkCode || !productId || !amount) return res.status(400).json({ error: 'linkCode, productId and amount are required' });

    const db = getDatabase();
    const link = await db.collection('affiliate_links').findOne({ code: linkCode });
    if (!link) return res.status(404).json({ error: 'Affiliate link not found' });

    const product = await db.collection('products').findOne({ _id: toObjectId(productId) });
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const commission = (Number(amount) * product.commission_rate) / 100;
    const sale = {
      affiliate_id: link.affiliate_id,
      vendor_id: toObjectId(req.user.id),
      product_id: toObjectId(productId),
      affiliate_link_id: link._id,
      amount: Number(amount),
      commission,
      customer_email: customerEmail || null,
      status: 'pending',
      created_at: new Date(),
    };
    const { insertedId } = await db.collection('sales').insertOne(sale);
    sale._id = insertedId;

    // Update link stats
    await db.collection('affiliate_links').updateOne(link._id, { $inc: { conversions: 1, earnings: commission } });
    // Update product sales count
    await db.collection('products').updateOne({ _id: toObjectId(productId) }, { $inc: { sales_count: 1 } });

    // Create notification for affiliate
    await db.collection('notifications').insertOne({
      user_id: link.affiliate_id,
      type: 'new_sale',
      title: 'New sale commission',
      message: `You earned $${commission.toFixed(2)} commission from a sale of ${product.title}`,
      read: false,
      created_at: new Date(),
    });

    res.status(201).json({ sale: toClientDocument(sale) });
  } catch (err) {
    console.error('record sale error:', err);
    res.status(500).json({ error: 'Unable to record sale' });
  }
});

// Vendor: get sales for own products
router.get('/vendor', authMiddleware, requireRole('vendor'), async (req, res) => {
  try {
    const db = getDatabase();
    const products = await db.collection('products').find({ vendor_id: toObjectId(req.user.id) }, { projection: { _id: 1 } }).toArray();
    const productIds = products.map((p) => p._id);
    const sales = await db.collection('sales').find({ product_id: { $in: productIds } }).sort({ created_at: -1 }).limit(100).toArray();
    res.json({ sales: toClientDocument(sales) });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load vendor sales' });
  }
});

export default router;
