import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

let dbInstance: Database.Database | null = null;

export function getDb(customPath?: string): Database.Database {
  if (dbInstance && !customPath) return dbInstance;

  const dbPath = customPath ?? config.databasePath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  initSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL CHECK (diet IN ('jain', 'veg', 'eggetarian', 'nonveg')),
      allergens_json TEXT NOT NULL DEFAULT '[]',
      default_budget REAL NOT NULL DEFAULT 500,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      raw_description TEXT NOT NULL,
      injection_detected INTEGER NOT NULL DEFAULT 0,
      security_notice TEXT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL,
      price_band INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level INTEGER NOT NULL,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      price INTEGER NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg_type ON dishes(veg_type);

    CREATE TABLE IF NOT EXISTS carts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT REFERENCES restaurants(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL REFERENCES dishes(id),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      added_at TEXT NOT NULL,
      PRIMARY KEY (user_id, dish_id)
    );

    CREATE TABLE IF NOT EXISTS order_confirmations (
      confirmation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      cart_hash TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      taxes REAL NOT NULL,
      total REAL NOT NULL,
      eta_minutes INTEGER NOT NULL,
      distance_km REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      requires_high_value_ack INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      restaurant_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
      delivery_address TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      taxes REAL NOT NULL,
      total REAL NOT NULL,
      eta_minutes INTEGER NOT NULL,
      status_history_json TEXT NOT NULL,
      confirmation_id TEXT NOT NULL,
      placed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL,
      dish_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'block')),
      source TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      traces_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id);

    CREATE TABLE IF NOT EXISTS group_orders (
      code TEXT PRIMARY KEY,
      host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      host_name TEXT NOT NULL,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IMPORTED', 'CLOSED')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_code TEXT NOT NULL REFERENCES group_orders(code) ON DELETE CASCADE,
      participant_name TEXT NOT NULL,
      dish_id TEXT NOT NULL REFERENCES dishes(id),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      added_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_group_items_code ON group_order_items(group_code);
  `);

  // Safe migration for existing SQLite DBs created before chat_sessions existed
  const cols = db.prepare(`PRAGMA table_info(chat_messages)`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'session_id')) {
    db.exec(`ALTER TABLE chat_messages ADD COLUMN session_id TEXT`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_chat_session ON chat_messages(session_id)`);
}
