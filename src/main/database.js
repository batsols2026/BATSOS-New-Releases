const Database = require('better-sqlite3');
const path = require('path');
const { app } = require('electron');

let db;
let DB_PATH;

function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}

async function initDatabase() {
  if (!DB_PATH) {
    DB_PATH = path.join(app.getPath('userData'), 'batpos.db');
  }
  db = new Database(DB_PATH);

  // Enable WAL mode for crash safety (critical for Pakistan load-shedding)
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  createSchema();
  runMigrations();   // ← safely add any columns that older DB versions are missing
  seedSampleData();

  return db;
}

/**
 * Safely add columns that may be missing from databases created by
 * an older schema version. Uses PRAGMA table_info so it never
 * errors if the column already exists.
 */
function runMigrations() {
  const addIfMissing = (table, column, definition) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    const exists = cols.some(c => c.name === column);
    if (!exists) {
      db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    }
  };

  // sale_items migrations
  addIfMissing('sale_items', 'cost_price', 'INTEGER DEFAULT 0');
  addIfMissing('sale_items', 'tax_rate',   'INTEGER DEFAULT 17');

  // variants migrations (future-proofing)
  addIfMissing('variants', 'cost_price', 'INTEGER DEFAULT 0');

  // products migrations - variant schema support
  addIfMissing('products', 'variant_schema', 'TEXT');

  // Populate variant_schema for existing products if not set
  const productsWithoutSchema = db.prepare('SELECT COUNT(*) as c FROM products WHERE variant_schema IS NULL').get().c;
  if (productsWithoutSchema > 0) {
    const defaultSchema = JSON.stringify({ dimensions: ['color', 'size'], hasVariants: true });
    db.prepare('UPDATE products SET variant_schema = ? WHERE variant_schema IS NULL').run(defaultSchema);
  }

  // sales migrations (future-proofing)
  addIfMissing('sales', 'notes',   'TEXT');
  addIfMissing('sales', 'discount', 'INTEGER DEFAULT 0');
  addIfMissing('sales', 'customer_id', 'INTEGER REFERENCES customers(id)');

  // categories migration — older schemas lacked 'active'; add it and default existing rows to 1
  addIfMissing('categories', 'active', 'INTEGER DEFAULT 1');

  // store_settings migrations
  addIfMissing('store_settings', 'receipt_printer', 'TEXT');
  addIfMissing('store_settings', 'cash_tax_rate',   'INTEGER DEFAULT 0');
  addIfMissing('store_settings', 'card_tax_rate',   'INTEGER DEFAULT 17');
  addIfMissing('store_settings', 'setup_complete',  'INTEGER DEFAULT 0');
  addIfMissing('store_settings', 'logo_base64',     'TEXT');
  addIfMissing('store_settings', 'business_type',   "TEXT DEFAULT 'retail'");
  addIfMissing('store_settings', 'allow_credit',    'INTEGER DEFAULT 1');
  addIfMissing('store_settings', 'customer_term',   "TEXT DEFAULT 'Customer'");
  addIfMissing('store_settings', 'cashier_access',  "TEXT DEFAULT '[\"ledger\"]'");
  addIfMissing('store_settings', 'gracePeriodStartedAt', 'TEXT');
  addIfMissing('store_settings', 'gracePeriodWarningsSent', 'INTEGER DEFAULT 0');
  addIfMissing('store_settings', 'lastLicenseValidation', 'TEXT');
  addIfMissing('store_settings', 'onboarding_completed', 'INTEGER DEFAULT 0');
  addIfMissing('store_settings', 'allow_partial_payments', 'INTEGER DEFAULT 1');

  // users.role CHECK only allowed admin/cashier - rebuild table to allow 'manager'
  const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql || '';
  if (usersSql.includes("'admin','cashier'") && !usersSql.includes("'manager'")) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users_new (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            name       TEXT NOT NULL,
            pin_hash   TEXT NOT NULL,
            role       TEXT NOT NULL CHECK(role IN ('admin','manager','cashier')),
            active     INTEGER DEFAULT 1,
            created_at TEXT DEFAULT (datetime('now'))
          );
          INSERT INTO users_new (id, name, pin_hash, role, active, created_at)
            SELECT id, name, pin_hash, role, active, created_at FROM users;
          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // suppliers table migrations - for payment aging tracking
  addIfMissing('suppliers', 'payment_terms_days', 'INTEGER DEFAULT 30');
  addIfMissing('suppliers', 'last_payment_date', 'TEXT');

  // purchases table migrations - for payment tracking
  addIfMissing('purchases', 'payment_status', "TEXT DEFAULT 'pending'");
  addIfMissing('purchases', 'due_date', 'TEXT');

  // Backfill cash_flow_entries for historical cash/card sales that predate the auto-entry fix.
  // Uses invoice_number as guard so this is idempotent - never double-counts.
  const backfillCount = db.prepare(`
    SELECT COUNT(*) as c FROM sales
    WHERE status = 'completed'
      AND payment_method IN ('cash', 'card')
      AND invoice_number NOT IN (
        SELECT DISTINCT notes FROM cash_flow_entries
        WHERE type = 'incoming' AND notes IS NOT NULL
      )
  `).get().c;
  if (backfillCount > 0) {
    db.prepare(`
      INSERT INTO cash_flow_entries (type, amount, source, notes, created_at)
      SELECT
        'incoming',
        total,
        CASE payment_method WHEN 'cash' THEN 'Cash Sale' ELSE 'Card Sale' END,
        invoice_number,
        created_at
      FROM sales
      WHERE status = 'completed'
        AND payment_method IN ('cash', 'card')
        AND invoice_number NOT IN (
          SELECT DISTINCT notes FROM cash_flow_entries
          WHERE type = 'incoming' AND notes IS NOT NULL
        )
    `).run();
    console.log(`[DB] Backfilled ${backfillCount} historical sales into cash_flow_entries`);
  }

  // Migrate existing void reversal entries to use source='Void Reversal' (idempotent)
  db.prepare(`
    UPDATE cash_flow_entries
    SET source = 'Void Reversal'
    WHERE type = 'outgoing'
      AND source IN ('Cash Sale', 'Card Sale')
      AND notes LIKE 'Void: FBR-%'
  `).run();

  // If users already exist (pre-wizard install), mark setup as done
  const existingUsers = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (existingUsers > 0) {
    db.prepare('UPDATE store_settings SET setup_complete = 1 WHERE id = 1 AND setup_complete = 0').run();
  }

  // Table-level migrations: create tables that were added after initial release
  db.exec(`
    CREATE TABLE IF NOT EXISTS login_attempts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id),
      attempted_at TEXT DEFAULT (datetime('now')),
      success     INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id  INTEGER REFERENCES suppliers(id),
      total_amount INTEGER NOT NULL DEFAULT 0,
      notes        TEXT,
      cashier_id   INTEGER REFERENCES users(id),
      created_at   TEXT DEFAULT (datetime('now'))
    )
  `);

  // Performance indexes — idempotent, safe to run on every startup
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id    ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_variant_id ON sale_items(variant_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_customer_id    ON ledger_transactions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_supplier_id    ON ledger_transactions(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_khata_customer_id     ON khata_transactions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_customer_id     ON sales(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_created_at      ON sales(created_at);
    CREATE INDEX IF NOT EXISTS idx_sales_cashier_id      ON sales(cashier_id);
  `);
}

function createSchema() {
  db.exec(`
    -- Store / business settings
    CREATE TABLE IF NOT EXISTS store_settings (
      id              INTEGER PRIMARY KEY,
      name            TEXT NOT NULL DEFAULT 'My Store',
      name_urdu       TEXT,
      address         TEXT,
      phone           TEXT,
      ntn             TEXT,
      strn            TEXT,
      province        TEXT DEFAULT 'Punjab',
      gst_17_rate     INTEGER DEFAULT 17,
      gst_8_rate      INTEGER DEFAULT 8,
      currency        TEXT DEFAULT 'PKR',
      receipt_footer  TEXT,
      cash_tax_rate   INTEGER DEFAULT 0,
      card_tax_rate   INTEGER DEFAULT 17,
      setup_complete  INTEGER DEFAULT 0,
      logo_base64     TEXT,
      business_type   TEXT DEFAULT 'retail',
      allow_credit    INTEGER DEFAULT 1,
      allow_partial_payments INTEGER DEFAULT 1,
      customer_term   TEXT DEFAULT 'Customer',
      cashier_access  TEXT DEFAULT '["ledger"]'
    );

    -- Product categories (populated during setup wizard)
    CREATE TABLE IF NOT EXISTS categories (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      name   TEXT NOT NULL UNIQUE,
      active INTEGER DEFAULT 1
    );

    -- Customers (For Khata/Ledger)
    CREATE TABLE IF NOT EXISTS customers (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      phone       TEXT,
      address     TEXT,
      balance     INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- Khata Payments (When customers pay off their balance)
    CREATE TABLE IF NOT EXISTS khata_transactions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      amount      INTEGER NOT NULL,
      cashier_id  INTEGER NOT NULL REFERENCES users(id),
      notes       TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- Users (PIN-based roles)
    CREATE TABLE IF NOT EXISTS users (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      pin_hash   TEXT NOT NULL,
      role       TEXT NOT NULL CHECK(role IN ('admin','manager','cashier')),
      active     INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Products
    CREATE TABLE IF NOT EXISTS products (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      name_urdu   TEXT,
      sku         TEXT UNIQUE,
      category    TEXT,
      tax_rate    INTEGER DEFAULT 17,
      active      INTEGER DEFAULT 1,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- Variants (Size x Color matrix)
    CREATE TABLE IF NOT EXISTS variants (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL REFERENCES products(id),
      size        TEXT,
      color       TEXT,
      barcode     TEXT UNIQUE,
      cost_price  INTEGER DEFAULT 0,
      sale_price  INTEGER NOT NULL,
      stock_qty   INTEGER DEFAULT 0
    );

    -- Sales (transactions)
    CREATE TABLE IF NOT EXISTS sales (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number  TEXT UNIQUE NOT NULL,
      cashier_id      INTEGER NOT NULL REFERENCES users(id),
      customer_id     INTEGER REFERENCES customers(id),
      subtotal        INTEGER NOT NULL,
      tax_amount      INTEGER NOT NULL DEFAULT 0,
      tax_rate        INTEGER NOT NULL DEFAULT 17,
      discount        INTEGER DEFAULT 0,
      total           INTEGER NOT NULL,
      payment_method  TEXT NOT NULL CHECK(payment_method IN ('cash','card','khata')),
      amount_tendered INTEGER,
      change_given    INTEGER,
      status          TEXT DEFAULT 'completed' CHECK(status IN ('completed','voided','refunded')),
      notes           TEXT,
      created_at      TEXT DEFAULT (datetime('now'))
    );

    -- Sale line items
    CREATE TABLE IF NOT EXISTS sale_items (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id     INTEGER NOT NULL REFERENCES sales(id),
      product_id  INTEGER NOT NULL REFERENCES products(id),
      variant_id  INTEGER REFERENCES variants(id),
      product_name TEXT NOT NULL,
      variant_desc TEXT,
      quantity    INTEGER NOT NULL,
      unit_price  INTEGER NOT NULL,
      cost_price  INTEGER DEFAULT 0,
      tax_rate    INTEGER DEFAULT 17,
      line_total  INTEGER NOT NULL
    );

    -- Void log (FBR compliance — non-deletable)
    CREATE TABLE IF NOT EXISTS void_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id    INTEGER NOT NULL REFERENCES sales(id),
      voided_by  INTEGER NOT NULL REFERENCES users(id),
      reason     TEXT NOT NULL,
      voided_at  TEXT DEFAULT (datetime('now'))
    );

    -- FBR invoice sequence (never reset)
    CREATE TABLE IF NOT EXISTS fbr_sequence (
      id            INTEGER PRIMARY KEY,
      last_number   INTEGER DEFAULT 0
    );

    -- Ledger core transactions (immutable audit trail)
    CREATE TABLE IF NOT EXISTS ledger_transactions (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id       INTEGER REFERENCES customers(id),
      supplier_id       INTEGER REFERENCES suppliers(id),
      sale_id           INTEGER REFERENCES sales(id),
      payment_id        INTEGER REFERENCES khata_transactions(id),
      type              TEXT NOT NULL, -- credit_sale, cash_sale, partial_payment, full_payment, refund, return, supplier_purchase, supplier_payment, expense, adjustment, penalty, installment_payment
      reference         TEXT,
      amount            INTEGER NOT NULL,
      balance_after     INTEGER, -- customer's balance after this transaction (for quick reads)
      details           TEXT,
      created_at        TEXT DEFAULT (datetime('now'))
    );

    -- General payments table (for supplier payments and other non-sale payments)
    CREATE TABLE IF NOT EXISTS payments (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id   INTEGER REFERENCES customers(id),
      supplier_id   INTEGER REFERENCES suppliers(id),
      amount        INTEGER NOT NULL,
      method        TEXT, -- cash, card, bank, transfer
      cashier_id    INTEGER REFERENCES users(id),
      notes         TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    -- Payment allocations (which ledger transactions a payment covers)
    CREATE TABLE IF NOT EXISTS payment_allocations (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id           INTEGER NOT NULL REFERENCES payments(id),
      ledger_transaction_id INTEGER NOT NULL REFERENCES ledger_transactions(id),
      amount               INTEGER NOT NULL
    );

    -- Installment plans and schedules
    CREATE TABLE IF NOT EXISTS installments (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id     INTEGER REFERENCES customers(id),
      total_amount    INTEGER NOT NULL,
      paid_amount     INTEGER DEFAULT 0,
      installments    INTEGER NOT NULL,
      frequency       TEXT NOT NULL, -- daily/weekly/monthly
      next_due_at     TEXT,
      status          TEXT DEFAULT 'active', -- active/completed/defaulted
      created_at      TEXT DEFAULT (datetime('now'))
    );

    -- Suppliers and supplier ledger
    CREATE TABLE IF NOT EXISTS suppliers (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      contact       TEXT,
      address       TEXT,
      balance       INTEGER DEFAULT 0,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    -- Supplier purchase orders (must be defined before supplier_transactions which references it)
    CREATE TABLE IF NOT EXISTS purchases (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id  INTEGER REFERENCES suppliers(id),
      total_amount INTEGER NOT NULL DEFAULT 0,
      notes        TEXT,
      cashier_id   INTEGER REFERENCES users(id),
      created_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supplier_transactions (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id    INTEGER NOT NULL REFERENCES suppliers(id),
      purchase_id    INTEGER REFERENCES purchases(id),
      type           TEXT NOT NULL, -- purchase, payment, adjustment
      amount         INTEGER NOT NULL,
      details        TEXT,
      created_at     TEXT DEFAULT (datetime('now'))
    );

    -- Cash flow entries (aggregated / manual entries)
    CREATE TABLE IF NOT EXISTS cash_flow_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      type        TEXT NOT NULL, -- incoming/outgoing
      amount      INTEGER NOT NULL,
      source      TEXT,
      notes       TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- Credit limits per customer
    CREATE TABLE IF NOT EXISTS credit_limits (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id  INTEGER NOT NULL REFERENCES customers(id) UNIQUE,
      limit_amount INTEGER NOT NULL DEFAULT 0,
      enabled      INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now'))
    );

    -- Recovery tracking
    CREATE TABLE IF NOT EXISTS recovery_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id   INTEGER REFERENCES customers(id),
      action        TEXT NOT NULL,
      performed_by  INTEGER REFERENCES users(id),
      notes         TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    -- Financial snapshots for fast dashboard reads
    CREATE TABLE IF NOT EXISTS financial_snapshots (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_at   TEXT DEFAULT (datetime('now')),
      receivables   INTEGER DEFAULT 0,
      payables      INTEGER DEFAULT 0,
      cash_in       INTEGER DEFAULT 0,
      cash_out      INTEGER DEFAULT 0
    );

    -- Audit logs for ledger actions and sensitive modifications
    CREATE TABLE IF NOT EXISTS audit_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER REFERENCES users(id),
      action        TEXT NOT NULL,
      context       TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    -- Simple notifications table (in-app)
    CREATE TABLE IF NOT EXISTS notifications (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER REFERENCES users(id),
      type          TEXT NOT NULL,
      payload       TEXT,
      read          INTEGER DEFAULT 0,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    -- Activity logs for tracking user actions and heartbeat
    CREATE TABLE IF NOT EXISTS activity_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      licenseKey    TEXT,
      storeName     TEXT,
      action        TEXT NOT NULL,
      timestamp     TEXT DEFAULT (datetime('now')),
      details       TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

  `);

  // Ensure fbr_sequence has a seed row
  const seq = db.prepare('SELECT id FROM fbr_sequence WHERE id = 1').get();
  if (!seq) {
    db.prepare('INSERT INTO fbr_sequence (id, last_number) VALUES (1, 0)').run();
  }
}

function seedSampleData() {
  // Only seed the settings row on a truly fresh install
  const settingsCount = db.prepare('SELECT COUNT(*) as c FROM store_settings').get().c;
  if (settingsCount > 0) return;

  console.log('[DB] Fresh install — setup wizard will run on first launch.');

  db.prepare(`
    INSERT INTO store_settings (id, name, setup_complete)
    VALUES (1, 'My Store', 0)
  `).run();
}

module.exports = { initDatabase, getDb };
