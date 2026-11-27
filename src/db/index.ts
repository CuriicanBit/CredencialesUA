import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _schemaReadyPromise: Promise<void> | undefined;
}

function buildPoolConfig() {
  const rawDatabaseUrl = process.env.DATABASE_URL?.trim();
  if (rawDatabaseUrl) {
    let connectionString = rawDatabaseUrl;
    let useSsl = false;
    try {
      const parsed = new URL(rawDatabaseUrl);
      const sslMode = parsed.searchParams.get('sslmode');
      if (sslMode && sslMode !== 'disable') {
        useSsl = true;
      }
      if (parsed.hostname.includes('neon.tech')) {
        useSsl = true;
      }
      // channel_binding=require puede fallar en drivers JS puros sobre SCRAM; TLS ya protege la conexión
      parsed.searchParams.delete('channel_binding');
      connectionString = parsed.toString();
    } catch {
      useSsl = rawDatabaseUrl.includes('sslmode=require') || rawDatabaseUrl.includes('neon.tech');
    }

    return {
      connectionString,
      ...(useSsl ? { ssl: { rejectUnauthorized: true } } : {}),
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };
  }

  return {
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max: 5,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  };
}

export function isTransientDbError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === 'object' && current !== null) {
      const code = 'code' in current ? String((current as { code?: unknown }).code ?? '') : '';
      const msg =
        current instanceof Error
          ? current.message
          : 'message' in current
          ? String((current as { message?: unknown }).message ?? '')
          : '';
      if (
        code === 'ECONNRESET' ||
        code === 'EPIPE' ||
        code === 'ETIMEDOUT' ||
        code === '57P01' ||
        code === '08000' ||
        code === '08003' ||
        code === '08006' ||
        /Connection terminated|terminating connection|ECONNRESET|socket hang up/i.test(msg)
      ) {
        return true;
      }
      current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
    } else {
      break;
    }
  }
  return false;
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (!isTransientDbError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 250));
    }
  }
  throw lastError;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const created = new Pool(buildPoolConfig());

    created.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });

    // Reintento automático ante cortes transitorios de conexión (p. ej. wake-up de Neon)
    const rawQuery = created.query.bind(created) as (...args: unknown[]) => Promise<unknown>;
    created.query = ((...args: unknown[]) => {
      const hasCallback = typeof args[args.length - 1] === 'function';
      if (hasCallback) {
        return rawQuery(...args);
      }
      return withDbRetry(() => rawQuery(...args));
    }) as typeof created.query;

    global._postgresPool = created;
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });

export async function ensureSchemaReady(): Promise<void> {
  if (!global._schemaReadyPromise) {
    global._schemaReadyPromise = (async () => {
      await withDbRetry(() =>
        pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL,
          display_name TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS cost_centers (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          career_name TEXT NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS card_templates (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          orientation TEXT NOT NULL DEFAULT 'horizontal',
          primary_color TEXT NOT NULL DEFAULT '#A6192E',
          accent_color TEXT NOT NULL DEFAULT '#1E293B',
          institution_name TEXT NOT NULL DEFAULT 'Universidad Autónoma de Chile',
          subtitle_text TEXT NOT NULL DEFAULT 'Sede Talca · Credencial Oficial',
          logo_url TEXT,
          front_bg_url TEXT,
          back_bg_url TEXT,
          double_sided BOOLEAN NOT NULL DEFAULT TRUE,
          show_header_band BOOLEAN NOT NULL DEFAULT TRUE,
          show_footer_band BOOLEAN NOT NULL DEFAULT TRUE,
          back_bg_color TEXT NOT NULL DEFAULT '#FFFFFF',
          back_show_logo BOOLEAN NOT NULL DEFAULT TRUE,
          back_title TEXT NOT NULL DEFAULT 'Credencial Universitaria · Sede Talca',
          back_body_text TEXT NOT NULL DEFAULT 'Esta credencial es personal e intransferible y acredita vinculación vigente con la Universidad Autónoma de Chile.',
          back_footer_text TEXT NOT NULL DEFAULT 'Universidad Autónoma de Chile · Sede Talca',
          layout_json TEXT,
          photo_shape TEXT NOT NULL DEFAULT 'rounded',
          show_rut BOOLEAN NOT NULL DEFAULT TRUE,
          show_career BOOLEAN NOT NULL DEFAULT TRUE,
          show_role BOOLEAN NOT NULL DEFAULT TRUE,
          show_cost_center BOOLEAN NOT NULL DEFAULT TRUE,
          footer_note TEXT NOT NULL DEFAULT 'Duc in Altum · Uso personal e intransferible',
          is_default BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS front_bg_url TEXT;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_bg_url TEXT;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS double_sided BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS show_header_band BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS show_footer_band BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_bg_color TEXT NOT NULL DEFAULT '#FFFFFF';
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_show_logo BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_title TEXT NOT NULL DEFAULT 'Credencial Universitaria · Sede Talca';
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_body_text TEXT NOT NULL DEFAULT 'Esta credencial es personal e intransferible y acredita vinculación vigente con la Universidad Autónoma de Chile.';
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS back_footer_text TEXT NOT NULL DEFAULT 'Universidad Autónoma de Chile · Sede Talca';
        ALTER TABLE card_templates ADD COLUMN IF NOT EXISTS layout_json TEXT;

        CREATE TABLE IF NOT EXISTS print_batches (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id),
          cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id),
          template_id INTEGER REFERENCES card_templates(id),
          emission_type TEXT NOT NULL DEFAULT 'first_issue',
          total_cards INTEGER NOT NULL,
          operator_name TEXT NOT NULL,
          notes TEXT,
          printed_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS printed_cards (
          id SERIAL PRIMARY KEY,
          batch_id INTEGER NOT NULL REFERENCES print_batches(id) ON DELETE CASCADE,
          cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id),
          normalized_rut TEXT NOT NULL,
          display_rut TEXT NOT NULL,
          full_name TEXT NOT NULL,
          career TEXT NOT NULL,
          role TEXT NOT NULL,
          cost_center_name TEXT NOT NULL,
          has_photo BOOLEAN NOT NULL DEFAULT FALSE,
          emission_type TEXT NOT NULL DEFAULT 'first_issue',
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS printed_cards_normalized_rut_idx
          ON printed_cards (normalized_rut);

        CREATE TABLE IF NOT EXISTS supplies_inventory (
          id SERIAL PRIMARY KEY,
          sku TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          unit TEXT NOT NULL,
          current_stock INTEGER NOT NULL DEFAULT 0,
          min_stock_threshold INTEGER NOT NULL DEFAULT 100,
          yield_per_unit INTEGER NOT NULL DEFAULT 1,
          prints_remaining_in_open_unit INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS supply_movements (
          id SERIAL PRIMARY KEY,
          supply_id INTEGER NOT NULL REFERENCES supplies_inventory(id) ON DELETE CASCADE,
          batch_id INTEGER REFERENCES print_batches(id) ON DELETE SET NULL,
          user_id INTEGER REFERENCES users(id),
          movement_type TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          cards_printed_count INTEGER NOT NULL DEFAULT 0,
          reference_note TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `)
      );
    })().catch((err) => {
      global._schemaReadyPromise = undefined;
      throw err;
    });
  }

  return global._schemaReadyPromise;
}
