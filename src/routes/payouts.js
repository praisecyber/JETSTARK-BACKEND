import { Router } from 'express';
import { getDatabase } from '../db.js';
import { toObjectId, toClientDocument } from '../utils/mongo.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();

const MIN_PAYOUT = 10;

async function getBalance(db, affiliateId) {
  const [sales, payouts] = await Promise.all([
    db.collection('sales').find({ affiliate_id: affiliateId }).toArray(),
    db.collection('payouts').find({ affiliate_id: affiliateId }).toArray(),
  ]);
  const totalEarned = sales.filter((s) => s.status !== 'cancelled').reduce((s, x) => s + Number(x.commission), 0);
  const totalPaid = payouts.filter((p) => p.status === 'paid').reduce((s, x) => s + Number(x.amount), 0);
  const totalPending = payouts.filter((p) => ['requested', 'processing'].includes(p.status)).reduce((s, x) => s + Number(x.amount), 0);
  return { totalEarned, totalPaid, totalPending, available: Math.max(0, totalEarned - totalPaid - totalPending) };
}

router.get('/', authMiddleware, async (req, res) => {
  try {
    const db = getDatabase();
    const affiliateId = toObjectId(req.user.id);
    const payouts = await db.collection('payouts').find({ affiliate_id: affiliateId }).sort({ requested_at: -1 }).toArray();
    const balance = await getBalance(db, affiliateId);
    res.json({ payouts: toClientDocument(payouts), ...balance, minimumPayout: MIN_PAYOUT });
  } catch (err) {
    console.error('list payouts error:', err);
    res.status(500).json({ error: 'Unable to load payouts' });
  }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const { amount: requestedAmount, paymentMethod, paymentDetails } = req.body;
    const db = getDatabase();
    const affiliateId = toObjectId(req.user.id);
    const { available } = await getBalance(db, affiliateId);

    if (available < MIN_PAYOUT)
      return res.status(400).json({ error: `Minimum payout is $${MIN_PAYOUT}. Available: $${available.toFixed(2)}` });

    const amount = requestedAmount ? Math.min(Number(requestedAmount), available) : available;
    if (amount < MIN_PAYOUT)
      return res.status(400).json({ error: `Requested amount is below minimum payout of $${MIN_PAYOUT}` });

    const payout = {
      affiliate_id: affiliateId,
      amount,
      payment_method: paymentMethod || req.user.payment_method || 'bank',
      payment_details: paymentDetails || req.user.payout_info || {},
      status: 'requested',
      requested_at: new Date(),
      processed_at: null,
      paid_at: null,
      notes: null,
    };
    const { insertedId } = await db.collection('payouts').insertOne(payout);
    payout._id = insertedId;
    res.status(201).json({ payout: toClientDocument(payout) });
  } catch (err) {
    console.error('create payout error:', err);
    res.status(500).json({ error: 'Unable to request payout' });
  }
});

export default router;
