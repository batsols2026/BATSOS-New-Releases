const Database = require('better-sqlite3');
const path = require('path');
const { app } = require('electron');
const { buildDefaultPermissions } = require('./permissions');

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
  // A restore chosen in Settings is swapped in here, before the database is opened.
  require('./backup').applyPendingRestore(DB_PATH);
  db = new Database(DB_PATH);

  // Enable WAL mode for crash safety (critical for Pakistan load-shedding)
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  createSchema();
  runMigrations();   // ← safely add any columns that older DB versions are missing
  seedSampleData();

  return db;
}

function closeDatabase() {
  if (!db) return;
  try {
    if (db.open) {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
    }
  } catch (e) {
    console.error('[DB] Close failed:', e.message);
  }
  db = null;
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

  // ── BATSOS 3.0 additions ──────────────────────────────────────────
  // Regional / tax / access settings
  addIfMissing('store_settings', 'role_permissions', 'TEXT');
  addIfMissing('store_settings', 'require_shift',    'INTEGER DEFAULT 0');
  addIfMissing('store_settings', 'currency_code',    'TEXT');
  addIfMissing('store_settings', 'tax_label',        'TEXT');
  addIfMissing('store_settings', 'tax_id_label',     'TEXT');
  addIfMissing('store_settings', 'tax_id2_label',    'TEXT');
  addIfMissing('store_settings', 'country',          'TEXT');
  addIfMissing('store_settings', 'region',           'TEXT');
  addIfMissing('store_settings', 'invoice_prefix',   'TEXT');

  // Existing (already set up) shops keep their Pakistan defaults and FBR- numbering.
  db.prepare(`
    UPDATE store_settings SET
      currency_code  = COALESCE(currency_code, 'PKR'),
      tax_label      = COALESCE(tax_label, 'GST'),
      tax_id_label   = COALESCE(tax_id_label, 'NTN'),
      tax_id2_label  = COALESCE(tax_id2_label, 'STRN'),
      country        = COALESCE(country, 'Pakistan'),
      region         = COALESCE(region, province),
      invoice_prefix = COALESCE(invoice_prefix, 'FBR-')
    WHERE setup_complete = 1 AND (currency_code IS NULL OR invoice_prefix IS NULL OR tax_label IS NULL)
  `).run();

  // Products: units of measure + reorder level
  addIfMissing('products', 'unit',          "TEXT DEFAULT 'pcs'");
  addIfMissing('products', 'allow_decimal', 'INTEGER DEFAULT 0');
  addIfMissing('products', 'reorder_level', 'REAL DEFAULT 5');

  // Sales: shift link
  addIfMissing('sales', 'shift_id', 'INTEGER');

  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      variant_id    INTEGER NOT NULL REFERENCES variants(id),
      product_id    INTEGER REFERENCES products(id),
      change_qty    REAL NOT NULL,
      balance_after REAL,
      reason        TEXT NOT NULL,
      reference     TEXT,
      notes         TEXT,
      user_id       INTEGER REFERENCES users(id),
      created_at    TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON stock_movements(variant_id);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id);

    CREATE TABLE IF NOT EXISTS staff (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      phone         TEXT,
      national_id   TEXT,
      address       TEXT,
      designation   TEXT,
      salary_type   TEXT DEFAULT 'monthly' CHECK(salary_type IN ('monthly','daily','hourly')),
      salary_amount INTEGER DEFAULT 0,
      joining_date  TEXT,
      user_id       INTEGER REFERENCES users(id),
      active        INTEGER DEFAULT 1,
      notes         TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id   INTEGER NOT NULL REFERENCES staff(id),
      date       TEXT NOT NULL,
      status     TEXT NOT NULL CHECK(status IN ('present','absent','half_day','leave','holiday','late')),
      check_in   TEXT,
      check_out  TEXT,
      notes      TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(staff_id, date)
    );

    CREATE TABLE IF NOT EXISTS leaves (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id    INTEGER NOT NULL REFERENCES staff(id),
      type        TEXT NOT NULL,
      start_date  TEXT NOT NULL,
      end_date    TEXT NOT NULL,
      days        REAL NOT NULL,
      paid        INTEGER DEFAULT 1,
      reason      TEXT,
      status      TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      decided_by  INTEGER REFERENCES users(id),
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_payments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id   INTEGER NOT NULL REFERENCES staff(id),
      type       TEXT NOT NULL CHECK(type IN ('salary','advance','bonus','deduction')),
      amount     INTEGER NOT NULL,
      period     TEXT,
      method     TEXT DEFAULT 'cash',
      notes      TEXT,
      paid_by    INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER NOT NULL REFERENCES users(id),
      opened_at     TEXT DEFAULT (datetime('now')),
      opening_float INTEGER DEFAULT 0,
      closed_at     TEXT,
      closed_by     INTEGER REFERENCES users(id),
      counted_cash  INTEGER,
      expected_cash INTEGER,
      variance      INTEGER,
      notes         TEXT,
      status        TEXT DEFAULT 'open' CHECK(status IN ('open','closed'))
    );

    CREATE TABLE IF NOT EXISTS sale_returns (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id       INTEGER NOT NULL REFERENCES sales(id),
      return_number TEXT UNIQUE NOT NULL,
      user_id       INTEGER REFERENCES users(id),
      shift_id      INTEGER,
      refund_method TEXT NOT NULL CHECK(refund_method IN ('cash','card','credit')),
      total         INTEGER NOT NULL,
      reason        TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sale_return_items (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      return_id     INTEGER NOT NULL REFERENCES sale_returns(id),
      sale_item_id  INTEGER NOT NULL REFERENCES sale_items(id),
      variant_id    INTEGER REFERENCES variants(id),
      quantity      REAL NOT NULL,
      amount        INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date        ON attendance(date);
    CREATE INDEX IF NOT EXISTS idx_staff_payments_staff   ON staff_payments(staff_id);
    CREATE INDEX IF NOT EXISTS idx_sale_returns_sale      ON sale_returns(sale_id);
    CREATE INDEX IF NOT EXISTS idx_sale_return_items_item ON sale_return_items(sale_item_id);
  `);

  // Every login account gets a linked staff profile (Staff module owns user management now)
  db.prepare(`
    INSERT INTO staff (name, designation, user_id, active)
    SELECT u.name,
           CASE u.role WHEN 'admin' THEN 'Owner / Admin' WHEN 'manager' THEN 'Manager' ELSE 'Cashier' END,
           u.id, u.active
    FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM staff s WHERE s.user_id = u.id)
  `).run();

  // Role permissions: seed from the legacy cashier_access setting
  const permRow = db.prepare('SELECT role_permissions, cashier_access, allow_credit FROM store_settings WHERE id = 1').get();
  if (permRow && !permRow.role_permissions) {
    db.prepare('UPDATE store_settings SET role_permissions = ? WHERE id = 1')
      .run(JSON.stringify(buildDefaultPermissions(permRow.cashier_access)));
  }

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
    CREATE INDEX IF NOT EXISTS idx_sales_shift_id        ON sales(shift_id);
    CREATE INDEX IF NOT EXISTS idx_variants_product_id   ON variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_cash_flow_notes       ON cash_flow_entries(notes);
    CREATE INDEX IF NOT EXISTS idx_cash_flow_created_at  ON cash_flow_entries(created_at);
    CREATE INDEX IF NOT EXISTS idx_shifts_user_status    ON shifts(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_login_attempts_user   ON login_attempts(user_id, attempted_at);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON stock_movements(created_at);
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
    INSERT INTO store_settings (id, name, setup_complete, cash_tax_rate, card_tax_rate, role_permissions)
    VALUES (1, 'My Store', 0, 0, 0, ?)
  `).run(JSON.stringify(buildDefaultPermissions('["ledger"]')));
}

module.exports = { initDatabase, getDb, closeDatabase };
