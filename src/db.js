import { MongoClient } from 'mongodb';

let client;
let database;

export async function connectToDatabase() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/jetbrack';
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  database = client.db(process.env.MONGODB_DB || undefined);

  await Promise.all([
    database.collection('profiles').createIndex({ email: 1 }, { unique: true }),
    database.collection('affiliate_links').createIndex({ code: 1 }, { unique: true }),
    database.collection('affiliate_links').createIndex({ affiliate_id: 1, created_at: -1 }),
    database.collection('affiliate_links').createIndex({ affiliate_id: 1, product_id: 1 }),
    database.collection('sales').createIndex({ affiliate_id: 1, created_at: -1 }),
    database.collection('payouts').createIndex({ affiliate_id: 1, requested_at: -1 }),
    database.collection('products').createIndex({ status: 1, sales_count: -1 }),
    database.collection('products').createIndex({ vendor_id: 1 }),
    database.collection('click_events').createIndex({ link_code: 1, created_at: -1 }),
    database.collection('notifications').createIndex({ user_id: 1, read: 1, created_at: -1 }),
  ]);

  return database;
}

export function getDatabase() {
  if (!database) throw new Error('MongoDB is not connected');
  return database;
}
