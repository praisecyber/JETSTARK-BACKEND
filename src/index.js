import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import { connectToDatabase } from './db.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import linkRoutes from './routes/links.js';
import salesRoutes from './routes/sales.js';
import payoutRoutes from './routes/payouts.js';
import statsRoutes from './routes/stats.js';
import notificationRoutes from './routes/notifications.js';

const app = express();
const PORT = process.env.PORT || 3001;
let databaseReady = false;

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:4173')
  .split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '10mb' }));

// Request logger
app.use((req, _res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});

// Health check
app.get('/api/health', (_req, res) => {
  res.status(databaseReady ? 200 : 503).json({
    status: databaseReady ? 'ok' : 'degraded',
    database: databaseReady ? 'connected' : 'disconnected',
    version: '2.0.0',
  });
});

// Click redirect (placed before /api prefix so it's at /r/:code)
app.use('/r', linkRoutes);

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/links', linkRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/payouts', payoutRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/notifications', notificationRoutes);

// Error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

async function start() {
  if (!process.env.JWT_SECRET) throw new Error('Missing JWT_SECRET in backend/.env');

  app.listen(PORT, () => {
    console.log(`\n🚀 JetStark API v2.0 running at http://localhost:${PORT}`);
    console.log(`   Allowed origins: ${allowedOrigins.join(', ')}`);
  });

  try {
    await connectToDatabase();
    databaseReady = true;
    console.log('✅ Connected to MongoDB');
  } catch (err) {
    console.error('⚠️  MongoDB connection failed — database routes unavailable:', err.message);
  }
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exitCode = 1;
});
