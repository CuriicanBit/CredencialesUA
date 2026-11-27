import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextFunction, Request, Response } from 'express';
import { db, ensureSchemaReady, withDbRetry } from '../db/index.ts';
import { appSettings } from '../db/schema.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface PrintRoomRequest extends Request {
  dbUserId?: number;
  operatorLabel?: string;
}

const ADMIN_PASSCODE_KEY = 'admin_passcode_hash';
const ADMIN_SESSION_SECRET_KEY = 'admin_session_secret';
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas

let cachedOperator: { id: number; displayName: string } | null = null;
let cachedSessionSecret: string | null = null;

export const printRoomSession = async (
  req: PrintRoomRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    await ensureSchemaReady();
    if (!cachedOperator) {
      const dbUser = await withDbRetry(() =>
        getOrCreateUser(
          'sala-impresion-ua-talca',
          'credenciales-talca@uautonoma.cl',
          'Sala de Impresión · Sede Talca'
        )
      );
      cachedOperator = {
        id: dbUser.id,
        displayName: dbUser.displayName || 'Sala de Impresión · Sede Talca',
      };
    }
    req.dbUserId = cachedOperator.id;
    req.operatorLabel = cachedOperator.displayName;
    next();
  } catch (error) {
    cachedOperator = null;
    console.error('Error resolving print room operator:', error);
    return res
      .status(500)
      .json({ error: 'No se pudo conectar o inicializar la base de datos.' });
  }
};

function hashPasscodeScrypt(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasscodeScrypt(passcode: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(passcode, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a, 'utf8').digest();
  const dbHash = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(da, dbHash);
}

async function getSessionSigningSecret(): Promise<string> {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedSessionSecret) return cachedSessionSecret;

  await ensureSchemaReady();
  const existing = await withDbRetry(() =>
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, ADMIN_SESSION_SECRET_KEY))
  );
  if (existing.length > 0 && existing[0].value) {
    cachedSessionSecret = existing[0].value;
    return cachedSessionSecret;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  await withDbRetry(() =>
    db
      .insert(appSettings)
      .values({ key: ADMIN_SESSION_SECRET_KEY, value: generated })
      .onConflictDoNothing({ target: appSettings.key })
  );

  const reread = await withDbRetry(() =>
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, ADMIN_SESSION_SECRET_KEY))
  );
  cachedSessionSecret = reread[0]?.value || generated;
  return cachedSessionSecret;
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  envControlled: boolean;
}> {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return { configured: true, envControlled: true };
  }
  await ensureSchemaReady();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, ADMIN_PASSCODE_KEY))
  );
  return {
    configured: rows.length > 0 && Boolean(rows[0].value),
    envControlled: false,
  };
}

export async function claimInitialAdminPasscode(passcode: string): Promise<boolean> {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return false;
  }
  await ensureSchemaReady();
  const hashed = hashPasscodeScrypt(passcode);
  const inserted = await withDbRetry(() =>
    db
      .insert(appSettings)
      .values({ key: ADMIN_PASSCODE_KEY, value: hashed })
      .onConflictDoNothing({ target: appSettings.key })
      .returning()
  );
  return inserted.length > 0;
}

export async function verifyAdminPasscode(passcode: string): Promise<boolean> {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return timingSafeCompareStrings(passcode, envPass);
  }
  await ensureSchemaReady();
  const rows = await withDbRetry(() =>
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, ADMIN_PASSCODE_KEY))
  );
  if (rows.length === 0 || !rows[0].value) {
    return false;
  }
  return verifyPasscodeScrypt(passcode, rows[0].value);
}

export async function updateAdminPasscode(newPasscode: string): Promise<void> {
  await ensureSchemaReady();
  const hashed = hashPasscodeScrypt(newPasscode);
  await withDbRetry(() =>
    db
      .insert(appSettings)
      .values({
        key: ADMIN_PASSCODE_KEY,
        value: hashed,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: hashed, updatedAt: new Date() },
      })
  );
}

export async function signAdminToken(): Promise<string> {
  const secret = await getSessionSigningSecret();
  const payload = {
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export async function verifyAdminToken(token: string): Promise<boolean> {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  try {
    const secret = await getSessionSigningSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return false;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return false;

    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { role?: string; exp?: number };
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export async function isRequestAdminAuthorized(req: Request): Promise<boolean> {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  return verifyAdminToken(token);
}

export const requireAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const ok = await isRequestAdminAuthorized(req);
    if (!ok) {
      return res.status(401).json({
        error: 'Acceso restringido. Ingresa la clave de administración.',
      });
    }
    next();
  } catch (error) {
    console.error('Admin verification error:', error);
    return res
      .status(500)
      .json({ error: 'No se pudo verificar el acceso administrativo.' });
  }
};
