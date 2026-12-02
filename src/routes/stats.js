import { Router } from 'express';
import { getDatabase } from '../db.js';
import { toObjectId } from '../utils/mongo.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

router.get('/', authMiddleware, async (req, res) => {
  try {
    const db = getDatabase();
    const affiliateId = toObjectId(req.user.id);

    const [links, sales, payouts] = await Promise.all([
      db.collection('affiliate_links').countDocuments({ affiliate_id: affiliateId }),
      db.collection('sales').find({ affiliate_id: affiliateId }).toArray(),
      db.collection('payouts').find({ affiliate_id: affiliateId, status: 'paid' }).toArray(),
    ]);

    const totalClicks = await db.collection('affiliate_links')
      .aggregate([{ $match: { affiliate_id: affiliateId } }, { $group: { _id: null, total: { $sum: '$clicks' } } }])
      .toArray();

    const earnings = sales.filter((s) => s.status === 'paid').reduce((s, x) => s + Number(x.commission), 0);
    const pending = sales.filter((s) => s.status === 'pending').reduce((s, x) => s + Number(x.commission), 0);
    const withdrawn = payouts.reduce((s, x) => s + Number(x.amount), 0);
    const clicks = totalClicks[0]?.total || 0;
    const conversionRate = clicks > 0 ? ((sales.length / clicks) * 100).toFixed(1) : '0.0';

    // Last 7 days earnings
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const recentSales = sales.filter((s) => new Date(s.created_at) >= sevenDaysAgo);
    const dailyEarnings = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      dailyEarnings[d.toISOString().split('T')[0]] = 0;
    }
    for (const s of recentSales) {
      const day = new Date(s.created_at).toISOString().split('T')[0];
      if (day in dailyEarnings) dailyEarnings[day] += Number(s.commission);
    }

    res.json({
      stats: {
        earnings, pending, withdrawn, links, sales: sales.length,
        clicks, conversionRate, available: earnings - withdrawn,
      },
      chart: { dailyEarnings },
    });
  } catch (err) {
    console.error('stats error:', err);
    res.status(500).json({ error: 'Unable to load stats' });
  }
});

// Vendor stats
router.get('/vendor', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'vendor') return res.status(403).json({ error: 'Vendor only' });
    const db = getDatabase();
    const vendorId = toObjectId(req.user.id);

    const [products, salesData] = await Promise.all([
      db.collection('products').find({ vendor_id: vendorId }).toArray(),
      db.collection('sales').find({ vendor_id: vendorId }).toArray(),
    ]);

    const totalRevenue = salesData.reduce((s, x) => s + Number(x.amount), 0);
    const totalCommissionPaid = salesData.reduce((s, x) => s + Number(x.commission), 0);
    const activeProducts = products.filter((p) => p.status === 'active').length;

    res.json({
      stats: {
        products: products.length,
        activeProducts,
        totalSales: salesData.length,
        totalRevenue,
        totalCommissionPaid,
        netRevenue: totalRevenue - totalCommissionPaid,
      },
    });
  } catch (err) {
    res.status(500).json({ error: 'Unable to load vendor stats' });
  }
});

export default router;
