import { createClient } from '@libsql/client';
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load local .env automatically if present (Node 22+)
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // ignore if already loaded
  }
}

function findDatabaseUrl() {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.NEON_DATABASE_URL,
    ...Object.entries(process.env)
      .filter(([k]) => /(?:DATABASE|POSTGRES)_URL$/i.test(k))
      .map(([, v]) => v),
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
}

const rawDbUrl = findDatabaseUrl();
export const isPostgres = /^postgres(ql)?:\/\//i.test(rawDbUrl);

let pgPool = null;
let libsqlClient = null;

if (isPostgres) {
  pgPool = new pg.Pool({
    connectionString: rawDbUrl,
    ssl: rawDbUrl.includes('localhost') ? false : { rejectUnauthorized: false },
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 15000,
  });
  pgPool.on('error', (err) => {
    console.warn('[PG Pool] Idle client error (auto-recovering):', err.message);
  });
} else if (rawDbUrl) {
  libsqlClient = createClient({
    url: rawDbUrl,
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  });
} else {
  const dataDir = process.env.VERCEL ? '/tmp/rover-data' : path.resolve(__dirname, '../data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'rover.db');
  libsqlClient = createClient({ url: `file:${dbPath}` });
}

function normalizeRow(row) {
  if (!row) return null;
  const obj = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'bigint') obj[k] = Number(v);
    else if (v instanceof Date) obj[k] = v.toISOString();
    else obj[k] = v;
  }
  return obj;
}

/**
 * Translate SQLite-style SQL (? placeholders, datetime('now'), INSERT OR IGNORE) to PostgreSQL.
 */
function translateSqlForPostgres(sql, { returningId = false } = {}) {
  let out = sql.replace(/datetime\('now'\)/gi, 'CURRENT_TIMESTAMP');

  const isInsertOrIgnore = /^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(out);
  if (isInsertOrIgnore) {
    out = out.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO');
    out = `${out.trim().replace(/;$/, '')} ON CONFLICT DO NOTHING`;
  }

  let idx = 0;
  out = out.replace(/\?/g, () => `$${++idx}`);

  if (returningId && /^\s*INSERT\s+INTO/i.test(out) && !/\bRETURNING\b/i.test(out)) {
    out = `${out.trim().replace(/;$/, '')} RETURNING id`;
  }

  return out;
}

const db = {
  async get(sql, args = []) {
    if (isPostgres) {
      const res = await pgPool.query(translateSqlForPostgres(sql), args);
      return res.rows.length > 0 ? normalizeRow(res.rows[0]) : null;
    }
    const res = await libsqlClient.execute({ sql, args });
    return res.rows.length > 0 ? normalizeRow(res.rows[0]) : null;
  },

  async all(sql, args = []) {
    if (isPostgres) {
      const res = await pgPool.query(translateSqlForPostgres(sql), args);
      return res.rows.map(normalizeRow);
    }
    const res = await libsqlClient.execute({ sql, args });
    return res.rows.map(normalizeRow);
  },

  async run(sql, args = []) {
    if (isPostgres) {
      const pgSql = translateSqlForPostgres(sql, { returningId: true });
      const res = await pgPool.query(pgSql, args);
      const id = res.rows?.[0]?.id;
      return {
        lastInsertRowid: id !== undefined ? Number(id) : 0,
        changes: res.rowCount ?? 0,
      };
    }
    const res = await libsqlClient.execute({ sql, args });
    return {
      lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
      changes: res.rowsAffected ?? 0,
    };
  },

  async exec(sql) {
    if (isPostgres) {
      return pgPool.query(sql);
    }
    return libsqlClient.executeMultiple(sql);
  },
};

export function generateApiKey() {
  return `rvr_${crypto.randomBytes(18).toString('hex')}`;
}

export function formatDateLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const POSTGRES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS rover_accounts (
    id SERIAL PRIMARY KEY,
    account_key TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT DEFAULT '',
    color TEXT NOT NULL DEFAULT '#10b981',
    api_key TEXT UNIQUE NOT NULL,
    imap_enabled INTEGER DEFAULT 0,
    imap_host TEXT DEFAULT 'imap.gmail.com',
    imap_port INTEGER DEFAULT 993,
    imap_secure INTEGER DEFAULT 1,
    imap_user TEXT DEFAULT '',
    imap_password TEXT DEFAULT '',
    imap_mailbox TEXT DEFAULT 'INBOX',
    last_sync_at TEXT,
    last_sync_status TEXT,
    last_sync_message TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES rover_accounts(id) ON DELETE CASCADE,
    external_id TEXT,
    dog_name TEXT NOT NULL,
    dog_breed TEXT DEFAULT '',
    dog_age TEXT DEFAULT '',
    dog_weight TEXT DEFAULT '',
    owner_name TEXT NOT NULL DEFAULT 'Unknown Owner',
    owner_phone TEXT DEFAULT '',
    service_type TEXT DEFAULT 'Boarding',
    status TEXT DEFAULT 'confirmed',
    start_date TEXT NOT NULL,
    start_time TEXT DEFAULT '09:00',
    end_date TEXT NOT NULL,
    end_time TEXT DEFAULT '18:00',
    total_price DOUBLE PRECISION DEFAULT 0,
    currency TEXT DEFAULT 'USD',
    feeding_notes TEXT DEFAULT '',
    medication_notes TEXT DEFAULT '',
    special_notes TEXT DEFAULT '',
    needs_pickup INTEGER DEFAULT 0,
    source TEXT DEFAULT 'manual',
    raw_email_subject TEXT DEFAULT '',
    raw_email_snippet TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(account_id, external_id)
  );

  CREATE TABLE IF NOT EXISTS notification_channels (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    config_json TEXT NOT NULL DEFAULT '{}',
    last_test_at TEXT,
    last_test_status TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reminder_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    dropoff_lead_minutes_json TEXT DEFAULT '[1440, 120, 30]',
    pickup_lead_minutes_json TEXT DEFAULT '[120, 30]',
    daily_digest_enabled INTEGER DEFAULT 1,
    daily_digest_time TEXT DEFAULT '08:00',
    last_digest_date TEXT,
    timezone TEXT DEFAULT 'America/Chicago'
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id SERIAL PRIMARY KEY,
    booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
    account_id INTEGER REFERENCES rover_accounts(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    remind_at TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    auto_key TEXT UNIQUE,
    sent_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS notification_logs (
    id SERIAL PRIMARY KEY,
    reminder_id INTEGER REFERENCES reminders(id) ON DELETE SET NULL,
    channel_id INTEGER REFERENCES notification_channels(id) ON DELETE SET NULL,
    channel_name TEXT,
    channel_type TEXT,
    title TEXT,
    message TEXT,
    status TEXT NOT NULL,
    response_text TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(start_date, end_date);
  CREATE INDEX IF NOT EXISTS idx_bookings_account ON bookings(account_id);
  CREATE INDEX IF NOT EXISTS idx_reminders_status_time ON reminders(status, remind_at);
`;

const SQLITE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS rover_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_key TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT DEFAULT '',
    color TEXT NOT NULL DEFAULT '#10b981',
    api_key TEXT UNIQUE NOT NULL,
    imap_enabled INTEGER DEFAULT 0,
    imap_host TEXT DEFAULT 'imap.gmail.com',
    imap_port INTEGER DEFAULT 993,
    imap_secure INTEGER DEFAULT 1,
    imap_user TEXT DEFAULT '',
    imap_password TEXT DEFAULT '',
    imap_mailbox TEXT DEFAULT 'INBOX',
    last_sync_at TEXT,
    last_sync_status TEXT,
    last_sync_message TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES rover_accounts(id) ON DELETE CASCADE,
    external_id TEXT,
    dog_name TEXT NOT NULL,
    dog_breed TEXT DEFAULT '',
    dog_age TEXT DEFAULT '',
    dog_weight TEXT DEFAULT '',
    owner_name TEXT NOT NULL DEFAULT 'Unknown Owner',
    owner_phone TEXT DEFAULT '',
    service_type TEXT DEFAULT 'Boarding',
    status TEXT DEFAULT 'confirmed',
    start_date TEXT NOT NULL,
    start_time TEXT DEFAULT '09:00',
    end_date TEXT NOT NULL,
    end_time TEXT DEFAULT '18:00',
    total_price REAL DEFAULT 0,
    currency TEXT DEFAULT 'USD',
    feeding_notes TEXT DEFAULT '',
    medication_notes TEXT DEFAULT '',
    special_notes TEXT DEFAULT '',
    needs_pickup INTEGER DEFAULT 0,
    source TEXT DEFAULT 'manual',
    raw_email_subject TEXT DEFAULT '',
    raw_email_snippet TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(account_id, external_id)
  );

  CREATE TABLE IF NOT EXISTS notification_channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    config_json TEXT NOT NULL DEFAULT '{}',
    last_test_at TEXT,
    last_test_status TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminder_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    dropoff_lead_minutes_json TEXT DEFAULT '[1440, 120, 30]',
    pickup_lead_minutes_json TEXT DEFAULT '[120, 30]',
    daily_digest_enabled INTEGER DEFAULT 1,
    daily_digest_time TEXT DEFAULT '08:00',
    last_digest_date TEXT,
    timezone TEXT DEFAULT 'America/Chicago'
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
    account_id INTEGER REFERENCES rover_accounts(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    remind_at TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    auto_key TEXT UNIQUE,
    sent_at TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notification_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reminder_id INTEGER REFERENCES reminders(id) ON DELETE SET NULL,
    channel_id INTEGER REFERENCES notification_channels(id) ON DELETE SET NULL,
    channel_name TEXT,
    channel_type TEXT,
    title TEXT,
    message TEXT,
    status TEXT NOT NULL,
    response_text TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(start_date, end_date);
  CREATE INDEX IF NOT EXISTS idx_bookings_account ON bookings(account_id);
  CREATE INDEX IF NOT EXISTS idx_reminders_status_time ON reminders(status, remind_at);
`;

let initPromise = null;

export function initDatabase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await db.exec(isPostgres ? POSTGRES_SCHEMA : SQLITE_SCHEMA);
    // Safe migration for existing databases: add needs_pickup column if missing
    try {
      await db.run(
        isPostgres
          ? 'ALTER TABLE bookings ADD COLUMN IF NOT EXISTS needs_pickup INTEGER DEFAULT 0'
          : 'ALTER TABLE bookings ADD COLUMN needs_pickup INTEGER DEFAULT 0'
      );
    } catch {
      // Column already exists
    }
    await db.run('INSERT OR IGNORE INTO reminder_settings (id) VALUES (1)');

    const countRow = await db.get('SELECT COUNT(*) as cnt FROM rover_accounts');
    if (!countRow || Number(countRow.cnt) === 0) {
      await db.run(
        'INSERT INTO rover_accounts (account_key, name, email, color, api_key, imap_host, imap_port) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['rover-1', 'Rover 账号 1', '', '#10b981', generateApiKey(), 'imap.gmail.com', 993]
      );

      await db.run(
        'INSERT INTO rover_accounts (account_key, name, email, color, api_key, imap_host, imap_port) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['rover-2', 'Rover 账号 2', '', '#6366f1', generateApiKey(), 'imap.gmail.com', 993]
      );

      await db.run(
        'INSERT INTO rover_accounts (account_key, name, email, color, api_key, imap_host, imap_port) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['rover-3', 'Rover 账号 3', '', '#f59e0b', generateApiKey(), 'imap.gmail.com', 993]
      );
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export default db;
