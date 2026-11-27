import 'dotenv/config';
import express from 'express';
import dns from 'node:dns/promises';
import { createServer as createHttpServer } from 'node:http';
import net from 'node:net';
import path from 'path';
import { and, desc, eq, gte, inArray, lte, or, ilike, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  cardTemplates,
  costCenters,
  printBatches,
  printedCards,
  suppliesInventory,
  supplyMovements,
} from './src/db/schema.ts';
import {
  PrintRoomRequest,
  claimInitialAdminPasscode,
  getAdminAuthStatus,
  isRequestAdminAuthorized,
  printRoomSession,
  requireAdmin,
  signAdminToken,
  updateAdminPasscode,
  verifyAdminPasscode,
} from './src/middleware/auth.ts';
import { normalizeRut } from './src/utils/rut.ts';
import {
  getDefaultLayoutConfig,
  mergeLayoutConfig,
} from './src/utils/templateDefaults.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '20mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/favicon.ico', (_req, res) => {
  res.redirect(302, '/assets/aistudio/images_999af511.png');
});

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.startsWith('::ffff:127.') ||
    lower.startsWith('::ffff:10.') ||
    lower.startsWith('::ffff:169.254.') ||
    lower.startsWith('::ffff:192.168.')
  ) {
    return true;
  }
  return false;
}

app.get('/api/image-proxy', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({ error: 'URL requerida.' });
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'URL inválida.' });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return res.status(400).json({ error: 'Solo se permiten URLs http o https.' });
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      (net.isIP(hostname) && isPrivateOrReservedIp(hostname))
    ) {
      return res.status(403).json({ error: 'Host no permitido.' });
    }

    if (!net.isIP(hostname)) {
      const records = await dns.lookup(hostname, { all: true }).catch(() => []);
      if (records.length === 0 || records.some((r) => isPrivateOrReservedIp(r.address))) {
        return res.status(403).json({ error: 'Destino no permitido.' });
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(timeout);

    if (!upstream.ok) {
      return res.status(502).json({ error: 'No se pudo obtener la imagen.' });
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return res.status(415).json({ error: 'El recurso no corresponde a una imagen.' });
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'La imagen supera el límite de 10 MB.' });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch {
    res.status(502).json({ error: 'No se pudo cargar la imagen remota.' });
  }
});

function serializeTemplate(row: typeof cardTemplates.$inferSelect) {
  const orientation = row.orientation === 'vertical' ? 'vertical' : 'horizontal';
  return {
    ...row,
    orientation,
    photoShape: row.photoShape === 'square' ? 'square' : 'rounded',
    layoutConfig: mergeLayoutConfig(orientation, row.layoutJson),
  };
}

function buildTemplatePayload(body: Record<string, unknown>) {
  const orientation = body.orientation === 'vertical' ? 'vertical' : 'horizontal';
  const photoShape = body.photoShape === 'square' ? 'square' : 'rounded';
  const layoutConfig = mergeLayoutConfig(orientation, body.layoutConfig ?? body.layoutJson);

  return {
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : 'Plantilla UA Talca',
    orientation,
    primaryColor:
      typeof body.primaryColor === 'string' && body.primaryColor.trim()
        ? body.primaryColor.trim().slice(0, 20)
        : '#A6192E',
    accentColor:
      typeof body.accentColor === 'string' && body.accentColor.trim()
        ? body.accentColor.trim().slice(0, 20)
        : '#1E293B',
    institutionName:
      typeof body.institutionName === 'string'
        ? body.institutionName.slice(0, 120)
        : 'Universidad Autónoma de Chile',
    subtitleText:
      typeof body.subtitleText === 'string'
        ? body.subtitleText.slice(0, 80)
        : 'Sede Talca · Credencial Oficial',
    logoUrl: typeof body.logoUrl === 'string' && body.logoUrl ? body.logoUrl : null,
    frontBgUrl:
      typeof body.frontBgUrl === 'string' && body.frontBgUrl ? body.frontBgUrl : null,
    backBgUrl:
      typeof body.backBgUrl === 'string' && body.backBgUrl ? body.backBgUrl : null,
    doubleSided: body.doubleSided !== undefined ? Boolean(body.doubleSided) : true,
    showHeaderBand:
      body.showHeaderBand !== undefined ? Boolean(body.showHeaderBand) : true,
    showFooterBand:
      body.showFooterBand !== undefined ? Boolean(body.showFooterBand) : true,
    backBgColor:
      typeof body.backBgColor === 'string' && body.backBgColor.trim()
        ? body.backBgColor.trim().slice(0, 20)
        : '#FFFFFF',
    backShowLogo:
      body.backShowLogo !== undefined ? Boolean(body.backShowLogo) : true,
    backTitle:
      typeof body.backTitle === 'string'
        ? body.backTitle.slice(0, 120)
        : 'Credencial Universitaria · Sede Talca',
    backBodyText:
      typeof body.backBodyText === 'string'
        ? body.backBodyText.slice(0, 800)
        : 'Esta credencial es personal e intransferible y acredita vinculación vigente con la Universidad Autónoma de Chile.',
    backFooterText:
      typeof body.backFooterText === 'string'
        ? body.backFooterText.slice(0, 140)
        : 'Universidad Autónoma de Chile · Sede Talca',
    layoutJson: JSON.stringify(layoutConfig),
    photoShape,
    showRut: body.showRut !== undefined ? Boolean(body.showRut) : true,
    showCareer: body.showCareer !== undefined ? Boolean(body.showCareer) : true,
    showRole: body.showRole !== undefined ? Boolean(body.showRole) : true,
    showCostCenter:
      body.showCostCenter !== undefined ? Boolean(body.showCostCenter) : true,
    footerNote:
      typeof body.footerNote === 'string'
        ? body.footerNote.slice(0, 140)
        : 'Duc in Altum · Uso personal e intransferible',
  };
}

async function ensureDefaultTemplate() {
  const existing = await db
    .select()
    .from(cardTemplates)
    .orderBy(desc(cardTemplates.isDefault), cardTemplates.id);
  if (existing.length > 0) {
    if (!existing.some((t) => t.isDefault)) {
      const promoted = (
        await db
          .update(cardTemplates)
          .set({ isDefault: true })
          .where(eq(cardTemplates.id, existing[0].id))
          .returning()
      )[0];
      return serializeTemplate(promoted);
    }
    return serializeTemplate(existing[0]);
  }
  const inserted = await db
    .insert(cardTemplates)
    .values({
      name: 'UA Talca Oficial',
      orientation: 'horizontal',
      primaryColor: '#A6192E',
      accentColor: '#1E293B',
      institutionName: 'Universidad Autónoma de Chile',
      subtitleText: 'Sede Talca · Credencial Oficial',
      logoUrl: null,
      frontBgUrl: null,
      backBgUrl: null,
      doubleSided: true,
      showHeaderBand: true,
      showFooterBand: true,
      backBgColor: '#FFFFFF',
      backShowLogo: true,
      backTitle: 'Credencial Universitaria · Sede Talca',
      backBodyText:
        'Esta credencial es personal e intransferible y acredita vinculación vigente con la Universidad Autónoma de Chile.\n\nEn caso de extravío, entregar en Portería Central o Dirección Académica · Av. 5 Poniente 1670, Talca.',
      backFooterText: 'Universidad Autónoma de Chile · Sede Talca',
      layoutJson: JSON.stringify(getDefaultLayoutConfig('horizontal')),
      photoShape: 'rounded',
      showRut: true,
      showCareer: true,
      showRole: true,
      showCostCenter: true,
      footerNote: 'Duc in Altum · Uso personal e intransferible',
      isDefault: true,
    })
    .returning();
  return serializeTemplate(inserted[0]);
}

// Bootstrap initial state for authenticated operator
app.get('/api/bootstrap', printRoomSession, async (_req: PrintRoomRequest, res) => {
  try {
    const defaultTemplate = await ensureDefaultTemplate();
    const [centers, supplies, batches, cardsCountResult] = await Promise.all([
      db.select().from(costCenters).orderBy(costCenters.name),
      db.select().from(suppliesInventory).orderBy(suppliesInventory.category, suppliesInventory.name),
      db
        .select({
          id: printBatches.id,
          costCenterId: printBatches.costCenterId,
          costCenterCode: costCenters.code,
          costCenterName: costCenters.name,
          careerName: costCenters.careerName,
          emissionType: printBatches.emissionType,
          totalCards: printBatches.totalCards,
          operatorName: printBatches.operatorName,
          notes: printBatches.notes,
          printedAt: printBatches.printedAt,
        })
        .from(printBatches)
        .innerJoin(costCenters, eq(printBatches.costCenterId, costCenters.id))
        .orderBy(desc(printBatches.printedAt))
        .limit(20),
      db.select({ count: sql<number>`count(*)::int` }).from(printedCards),
    ]);

    res.json({
      template: defaultTemplate,
      costCenters: centers,
      supplies,
      recentBatches: batches,
      totalPrintedCards: cardsCountResult[0]?.count ?? 0,
      hasData: centers.length > 0 || supplies.length > 0,
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: 'No se pudo cargar la configuración inicial.' });
  }
});

// Admin authentication & passcode management endpoints
app.get('/api/admin/status', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const [status, unlocked] = await Promise.all([
      getAdminAuthStatus(),
      isRequestAdminAuthorized(req),
    ]);
    res.json({ ...status, unlocked });
  } catch (error) {
    console.error('Admin status error:', error);
    res.status(500).json({ error: 'No se pudo consultar el estado de administración.' });
  }
});

app.post('/api/admin/setup', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const status = await getAdminAuthStatus();
    if (status.envControlled) {
      return res.status(409).json({
        error: 'La clave administrativa está controlada por configuración del servidor.',
      });
    }
    if (status.configured) {
      return res.status(409).json({
        error: 'La clave administrativa ya fue configurada.',
      });
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      return res.status(400).json({
        error: 'La clave debe tener entre 4 y 64 caracteres.',
      });
    }

    const claimed = await claimInitialAdminPasscode(passcode);
    if (!claimed) {
      return res.status(409).json({
        error: 'La clave administrativa ya fue configurada.',
      });
    }

    const token = await signAdminToken();
    res.status(201).json({ token });
  } catch (error) {
    console.error('Admin setup error:', error);
    res.status(500).json({ error: 'No se pudo configurar la clave de administración.' });
  }
});

app.post('/api/admin/login', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const status = await getAdminAuthStatus();
    if (!status.configured) {
      return res.status(409).json({
        error: 'Aún no se ha configurado la clave de administración.',
      });
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      return res.status(400).json({ error: 'Ingresa la clave de administración.' });
    }

    const ok = await verifyAdminPasscode(passcode);
    if (!ok) {
      return res.status(401).json({ error: 'Clave de administración incorrecta.' });
    }

    const token = await signAdminToken();
    res.json({ token });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'No se pudo verificar la clave de administración.' });
  }
});

app.post(
  '/api/admin/change-passcode',
  printRoomSession,
  requireAdmin,
  async (req: PrintRoomRequest, res) => {
    try {
      const status = await getAdminAuthStatus();
      if (status.envControlled) {
        return res.status(400).json({
          error:
            'La clave está definida mediante variable de entorno (ADMIN_PASSCODE) y no se puede cambiar desde aquí.',
        });
      }

      const currentPasscode =
        typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
      const newPasscode =
        typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';

      if (!currentPasscode || !(await verifyAdminPasscode(currentPasscode))) {
        return res.status(401).json({ error: 'La clave actual es incorrecta.' });
      }
      if (newPasscode.length < 4 || newPasscode.length > 64) {
        return res.status(400).json({
          error: 'La nueva clave debe tener entre 4 y 64 caracteres.',
        });
      }

      await updateAdminPasscode(newPasscode);
      const token = await signAdminToken();
      res.json({ ok: true, token });
    } catch (error) {
      console.error('Admin change passcode error:', error);
      res.status(500).json({ error: 'No se pudo actualizar la clave de administración.' });
    }
  }
);

// Seed realistic institutional data into PostgreSQL
app.post('/api/seed', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const [centerCountRes, supplyCountRes] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(costCenters),
      db.select({ count: sql<number>`count(*)::int` }).from(suppliesInventory),
    ]);
    const hasExistingData =
      (centerCountRes[0]?.count ?? 0) > 0 || (supplyCountRes[0]?.count ?? 0) > 0;
    if (hasExistingData && !(await isRequestAdminAuthorized(req))) {
      return res.status(401).json({
        error: 'Acceso restringido. Ingresa la clave de administración.',
      });
    }

    const userId = req.dbUserId!;
    const operatorName = req.operatorLabel || 'Sala de Impresión';

    await db.transaction(async (tx) => {
      const existingCenters = await tx.select().from(costCenters);
      let centers = existingCenters;

      if (existingCenters.length === 0) {
        centers = await tx
          .insert(costCenters)
          .values([
            {
              code: 'TAL-ING-01',
              name: 'Facultad de Ingeniería · Talca',
              careerName: 'Ingeniería Civil Informática',
              isActive: true,
            },
            {
              code: 'TAL-SAL-02',
              name: 'Facultad de Ciencias de la Salud · Talca',
              careerName: 'Enfermería y Kinesiología',
              isActive: true,
            },
            {
              code: 'TAL-ADM-03',
              name: 'Facultad de Administración y Negocios · Talca',
              careerName: 'Ingeniería Comercial',
              isActive: true,
            },
            {
              code: 'TAL-DER-04',
              name: 'Facultad de Derecho · Talca',
              careerName: 'Derecho',
              isActive: true,
            },
            {
              code: 'TAL-EDU-05',
              name: 'Facultad de Educación · Talca',
              careerName: 'Pedagogía y Dirección Académica',
              isActive: true,
            },
          ])
          .returning();
      }

      const existingSupplies = await tx.select().from(suppliesInventory);
      let supplies = existingSupplies;
      if (existingSupplies.length === 0) {
        supplies = await tx
          .insert(suppliesInventory)
          .values([
            {
              sku: 'PVC-CR80-30MIL',
              name: 'Tarjetas PVC Blancas CR80 (30 mil)',
              category: 'pvc_cards',
              unit: 'tarjetas',
              currentStock: 420,
              minStockThreshold: 150,
              yieldPerUnit: 1,
              printsRemainingInOpenUnit: 0,
            },
            {
              sku: 'ZEBRA-800300-250LA',
              name: 'Cinta Color Zebra ZC300 YMCKO (250 imp.)',
              category: 'zebra_ribbon',
              unit: 'cartuchos',
              currentStock: 3,
              minStockThreshold: 2,
              yieldPerUnit: 250,
              printsRemainingInOpenUnit: 175,
            },
            {
              sku: 'ZEBRA-800300-301LA',
              name: 'Cinta Monocromática Negra Zebra (1000 imp.)',
              category: 'zebra_ribbon',
              unit: 'cartuchos',
              currentStock: 2,
              minStockThreshold: 1,
              yieldPerUnit: 1000,
              printsRemainingInOpenUnit: 840,
            },
          ])
          .returning();

        for (const sup of supplies) {
          await tx.insert(supplyMovements).values({
            supplyId: sup.id,
            userId,
            movementType: 'purchase_in',
            quantity: sup.currentStock,
            cardsPrintedCount: 0,
            referenceNote: 'Inventario inicial de sala de impresión',
          });
        }
      }

      const existingBatches = await tx.select().from(printBatches);
      if (existingBatches.length === 0 && centers.length >= 3) {
        const template = await ensureDefaultTemplate();

        const now = new Date();
        const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

        const batch1 = (
          await tx
            .insert(printBatches)
            .values({
              userId,
              costCenterId: centers[0].id,
              templateId: template.id,
              emissionType: 'first_issue',
              totalCards: 4,
              operatorName,
              notes: 'Cohorte ingreso primer semestre Ingeniería',
              printedAt: daysAgo(12),
            })
            .returning()
        )[0];

        await tx.insert(printedCards).values([
          {
            batchId: batch1.id,
            costCenterId: centers[0].id,
            normalizedRut: '204518903',
            displayRut: '20.451.890-3',
            fullName: 'Valentina Paz Rojas Morales',
            career: 'Ingeniería Civil Informática',
            role: 'Estudiante',
            costCenterName: centers[0].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(12),
          },
          {
            batchId: batch1.id,
            costCenterId: centers[0].id,
            normalizedRut: '198765432',
            displayRut: '19.876.543-2',
            fullName: 'Matías Ignacio Fuentes Silva',
            career: 'Ingeniería Civil Informática',
            role: 'Estudiante',
            costCenterName: centers[0].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(12),
          },
          {
            batchId: batch1.id,
            costCenterId: centers[0].id,
            normalizedRut: '21123456K',
            displayRut: '21.123.456-K',
            fullName: 'Camila Andrea Soto Vega',
            career: 'Ingeniería Civil Informática',
            role: 'Estudiante',
            costCenterName: centers[0].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(12),
          },
          {
            batchId: batch1.id,
            costCenterId: centers[0].id,
            normalizedRut: '149081227',
            displayRut: '14.908.122-7',
            fullName: 'Rodrigo Alejandro Pérez Tapia',
            career: 'Ingeniería Civil Informática',
            role: 'Docente Titular',
            costCenterName: centers[0].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(12),
          },
        ]);

        const batch2 = (
          await tx
            .insert(printBatches)
            .values({
              userId,
              costCenterId: centers[1].id,
              templateId: template.id,
              emissionType: 'first_issue',
              totalCards: 3,
              operatorName,
              notes: 'Prácticas clínicas campos hospitalarios',
              printedAt: daysAgo(5),
            })
            .returning()
        )[0];

        await tx.insert(printedCards).values([
          {
            batchId: batch2.id,
            costCenterId: centers[1].id,
            normalizedRut: '207891234',
            displayRut: '20.789.123-4',
            fullName: 'Francisca Belén Contreras Díaz',
            career: 'Enfermería y Obstetricia',
            role: 'Interna Clínica',
            costCenterName: centers[1].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(5),
          },
          {
            batchId: batch2.id,
            costCenterId: centers[1].id,
            normalizedRut: '203345678',
            displayRut: '20.334.567-8',
            fullName: 'Sebastián Eduardo Muñoz Araya',
            career: 'Enfermería y Obstetricia',
            role: 'Estudiante',
            costCenterName: centers[1].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(5),
          },
          {
            batchId: batch2.id,
            costCenterId: centers[1].id,
            normalizedRut: '176543219',
            displayRut: '17.654.321-9',
            fullName: 'Carolina Isabel Bravo Núñez',
            career: 'Enfermería y Obstetricia',
            role: 'Coordinadora Clínica',
            costCenterName: centers[1].name,
            hasPhoto: true,
            emissionType: 'first_issue',
            createdAt: daysAgo(5),
          },
        ]);

        const batch3 = (
          await tx
            .insert(printBatches)
            .values({
              userId,
              costCenterId: centers[2].id,
              templateId: template.id,
              emissionType: 'replacement',
              totalCards: 2,
              operatorName,
              notes: 'Reposición por extravío de credenciales',
              printedAt: daysAgo(2),
            })
            .returning()
        )[0];

        await tx.insert(printedCards).values([
          {
            batchId: batch3.id,
            costCenterId: centers[2].id,
            normalizedRut: '195554441',
            displayRut: '19.555.444-1',
            fullName: 'Tomás Ignacio Herrera Lagos',
            career: 'Ingeniería Comercial',
            role: 'Estudiante',
            costCenterName: centers[2].name,
            hasPhoto: true,
            emissionType: 'replacement',
            createdAt: daysAgo(2),
          },
          {
            batchId: batch3.id,
            costCenterId: centers[2].id,
            normalizedRut: '162223338',
            displayRut: '16.222.333-8',
            fullName: 'Daniela Alejandra Navarro Pizarro',
            career: 'Ingeniería Comercial',
            role: 'Secretaria Académica',
            costCenterName: centers[2].name,
            hasPhoto: true,
            emissionType: 'replacement',
            createdAt: daysAgo(2),
          },
        ]);
      }
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Seed error:', error);
    res.status(500).json({ error: 'No se pudieron cargar los datos de demostración.' });
  }
});

// Cost Centers endpoints
app.get('/api/cost-centers', printRoomSession, async (_req: PrintRoomRequest, res) => {
  try {
    const rows = await db.select().from(costCenters).orderBy(costCenters.name);
    res.json(rows);
  } catch (error) {
    console.error('Get cost centers error:', error);
    res.status(500).json({ error: 'Error al consultar centros de costo.' });
  }
});

app.post('/api/cost-centers', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const { code, name, careerName } = req.body ?? {};
    if (
      typeof code !== 'string' ||
      typeof name !== 'string' ||
      typeof careerName !== 'string' ||
      !code.trim() ||
      !name.trim() ||
      !careerName.trim()
    ) {
      return res.status(400).json({ error: 'Código, nombre y carrera son obligatorios.' });
    }

    const created = await db
      .insert(costCenters)
      .values({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        careerName: careerName.trim(),
        isActive: true,
      })
      .returning();

    res.status(201).json(created[0]);
  } catch (error: unknown) {
    console.error('Create cost center error:', error);
    const msg =
      error && typeof error === 'object' && 'code' in error && error.code === '23505'
        ? 'Ya existe un centro de costo con ese código.'
        : 'No se pudo crear el centro de costo.';
    res.status(400).json({ error: msg });
  }
});

app.patch('/api/cost-centers/:id', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido.' });
    }
    const { name, careerName, isActive } = req.body ?? {};
    const updates: Partial<{ name: string; careerName: string; isActive: boolean }> = {};
    if (typeof name === 'string' && name.trim()) updates.name = name.trim();
    if (typeof careerName === 'string' && careerName.trim())
      updates.careerName = careerName.trim();
    if (typeof isActive === 'boolean') updates.isActive = isActive;

    const updated = await db
      .update(costCenters)
      .set(updates)
      .where(eq(costCenters.id, id))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Centro de costo no encontrado.' });
    }
    res.json(updated[0]);
  } catch (error) {
    console.error('Update cost center error:', error);
    res.status(500).json({ error: 'No se pudo actualizar el centro de costo.' });
  }
});

// Template library endpoints (Admin studio)
app.get('/api/templates', printRoomSession, requireAdmin, async (_req: PrintRoomRequest, res) => {
  try {
    await ensureDefaultTemplate();
    const rows = await db
      .select()
      .from(cardTemplates)
      .orderBy(desc(cardTemplates.isDefault), cardTemplates.id);
    res.json(rows.map(serializeTemplate));
  } catch (error) {
    console.error('List templates error:', error);
    res.status(500).json({ error: 'No se pudieron cargar las plantillas.' });
  }
});

app.post('/api/templates', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const payload = buildTemplatePayload(body);
    const makeDefault = Boolean(body.isDefault);

    const created = await db.transaction(async (tx) => {
      if (makeDefault) {
        await tx.update(cardTemplates).set({ isDefault: false });
      }
      const inserted = await tx
        .insert(cardTemplates)
        .values({
          ...payload,
          isDefault: makeDefault,
          updatedAt: new Date(),
        })
        .returning();
      return inserted[0];
    });

    res.status(201).json(serializeTemplate(created));
  } catch (error) {
    console.error('Create template error:', error);
    res.status(500).json({ error: 'No se pudo crear la plantilla.' });
  }
});

app.put('/api/templates/:id', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de plantilla inválido.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const payload = buildTemplatePayload(body);
    const makeDefault = body.isDefault === true;

    const updated = await db.transaction(async (tx) => {
      if (makeDefault) {
        await tx.update(cardTemplates).set({ isDefault: false });
      }
      return tx
        .update(cardTemplates)
        .set({
          ...payload,
          ...(body.isDefault !== undefined ? { isDefault: Boolean(body.isDefault) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(cardTemplates.id, id))
        .returning();
    });

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Plantilla no encontrada.' });
    }
    res.json(serializeTemplate(updated[0]));
  } catch (error) {
    console.error('Update template error:', error);
    res.status(500).json({ error: 'No se pudo guardar la plantilla.' });
  }
});

app.post(
  '/api/templates/:id/set-default',
  printRoomSession,
  requireAdmin,
  async (req: PrintRoomRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID de plantilla inválido.' });
      }

      const updated = await db.transaction(async (tx) => {
        const target = await tx
          .select()
          .from(cardTemplates)
          .where(eq(cardTemplates.id, id));
        if (target.length === 0) return null;

        await tx.update(cardTemplates).set({ isDefault: false });
        const saved = await tx
          .update(cardTemplates)
          .set({ isDefault: true, updatedAt: new Date() })
          .where(eq(cardTemplates.id, id))
          .returning();
        return saved[0] ?? null;
      });

      if (!updated) {
        return res.status(404).json({ error: 'Plantilla no encontrada.' });
      }
      res.json(serializeTemplate(updated));
    } catch (error) {
      console.error('Set default template error:', error);
      res.status(500).json({ error: 'No se pudo establecer la plantilla predeterminada.' });
    }
  }
);

app.delete('/api/templates/:id', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de plantilla inválido.' });
    }

    const all = await db.select().from(cardTemplates);
    const target = all.find((t) => t.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Plantilla no encontrada.' });
    }
    if (target.isDefault) {
      return res.status(400).json({
        error:
          'No puedes eliminar la plantilla predeterminada activa. Selecciona otra como predeterminada primero.',
      });
    }
    if (all.length <= 1) {
      return res.status(400).json({
        error: 'Debe existir al menos una plantilla registrada.',
      });
    }

    await db.delete(cardTemplates).where(eq(cardTemplates.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete template error:', error);
    res.status(500).json({ error: 'No se pudo eliminar la plantilla.' });
  }
});

// Anti-duplicate check across printed_cards
app.post('/api/cards/check-duplicates', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const ruts = Array.isArray(req.body?.ruts) ? req.body.ruts : [];
    const normalizedList: string[] = Array.from(
      new Set(
        ruts
          .filter((r: unknown): r is string => typeof r === 'string')
          .map((r: string) => normalizeRut(r))
          .filter((r: string) => r.length >= 2)
      )
    );

    if (normalizedList.length === 0) {
      return res.json({ duplicates: {} });
    }

    const existing = await db
      .select()
      .from(printedCards)
      .where(inArray(printedCards.normalizedRut, normalizedList))
      .orderBy(desc(printedCards.createdAt));

    const duplicates: Record<
      string,
      { count: number; lastPrintedAt: string; lastCostCenter: string; lastEmissionType: string }
    > = {};

    for (const row of existing) {
      if (!duplicates[row.normalizedRut]) {
        duplicates[row.normalizedRut] = {
          count: 1,
          lastPrintedAt: row.createdAt.toISOString(),
          lastCostCenter: row.costCenterName,
          lastEmissionType: row.emissionType,
        };
      } else {
        duplicates[row.normalizedRut].count += 1;
      }
    }

    res.json({ duplicates });
  } catch (error) {
    console.error('Duplicate check error:', error);
    res.status(500).json({ error: 'No se pudo verificar el historial de duplicados.' });
  }
});

const ACCENT_SRC = 'áàäâãéèëêíìïîóòöôõúùüûñç';
const ACCENT_DST = 'aaaaaeeeeiiiiooooouuuunc';

function foldSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[,;()]+/g, ' ')
    .trim();
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function foldedColumn(
  col:
    | typeof printedCards.fullName
    | typeof printedCards.career
    | typeof printedCards.role
    | typeof printedCards.costCenterName
) {
  return sql`translate(lower(${col}), ${ACCENT_SRC}, ${ACCENT_DST})`;
}

// Quick search for single-card reprinting (accent-insensitive & flexible RUT matching)
app.get('/api/cards/search', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const folded = foldSearchText(rawQ);
    const tokens = folded.split(/\s+/).filter(Boolean).slice(0, 8);
    const wholeRutQuery = rawQ.replace(/[^0-9kK]/g, '').toUpperCase();
    const isPureRutLike =
      tokens.length > 0 && /^[0-9kK.\-\s]+$/.test(rawQ) && /\d/.test(rawQ);

    let whereCondition;
    if (isPureRutLike && wholeRutQuery.length >= 1) {
      const rutPattern = `%${escapeLikePattern(wholeRutQuery)}%`;
      whereCondition = sql`${printedCards.normalizedRut} LIKE ${rutPattern} ESCAPE '\\'`;
    } else if (tokens.length > 0) {
      const tokenClauses = tokens.map((token) => {
        const pattern = `%${escapeLikePattern(token)}%`;
        const perFieldMatches = [
          sql`${foldedColumn(printedCards.fullName)} LIKE ${pattern} ESCAPE '\\'`,
          sql`${foldedColumn(printedCards.career)} LIKE ${pattern} ESCAPE '\\'`,
          sql`${foldedColumn(printedCards.role)} LIKE ${pattern} ESCAPE '\\'`,
          sql`${foldedColumn(printedCards.costCenterName)} LIKE ${pattern} ESCAPE '\\'`,
          sql`lower(${printedCards.displayRut}) LIKE ${pattern} ESCAPE '\\'`,
        ];

        const tokenRut = token.replace(/[^0-9kK]/g, '').toUpperCase();
        if (tokenRut.length >= 1 && /\d/.test(token)) {
          const rutPattern = `%${escapeLikePattern(tokenRut)}%`;
          perFieldMatches.push(
            sql`${printedCards.normalizedRut} LIKE ${rutPattern} ESCAPE '\\'`
          );
        }

        return or(...perFieldMatches)!;
      });
      whereCondition = and(...tokenClauses);
    }

    const rows = whereCondition
      ? await db
          .select()
          .from(printedCards)
          .where(whereCondition)
          .orderBy(desc(printedCards.createdAt))
          .limit(50)
      : await db
          .select()
          .from(printedCards)
          .orderBy(desc(printedCards.createdAt))
          .limit(25);

    res.json(rows);
  } catch (error) {
    console.error('Card search error:', error);
    res.status(500).json({ error: 'Error al buscar credenciales emitidas.' });
  }
});

// Commit printed batch & deduct supplies atomically
app.post('/api/batches', printRoomSession, async (req: PrintRoomRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const {
      costCenterId,
      templateId,
      operatorName,
      notes,
      cards,
      deductSupplies = true,
      pvcSupplyId,
      ribbonSupplyId,
    } = req.body ?? {};

    const ccId = Number(costCenterId);
    if (!Number.isInteger(ccId) || ccId <= 0) {
      return res.status(400).json({ error: 'Selecciona un Centro de Costo válido.' });
    }
    if (!Array.isArray(cards) || cards.length === 0) {
      return res.status(400).json({ error: 'El lote debe incluir al menos una tarjeta.' });
    }

    const validCards = cards.filter(
      (c: unknown): c is {
        fullName: string;
        displayRut: string;
        normalizedRut: string;
        career: string;
        role: string;
        costCenterName: string;
        hasPhoto: boolean;
        emissionType: string;
      } =>
        Boolean(c && typeof c === 'object' && 'fullName' in c && 'displayRut' in c)
    );

    if (validCards.length === 0) {
      return res.status(400).json({ error: 'No hay tarjetas válidas en el lote.' });
    }

    const firstCount = validCards.filter((c) => c.emissionType !== 'replacement').length;
    const replacementCount = validCards.length - firstCount;
    const batchEmissionType =
      replacementCount === 0
        ? 'first_issue'
        : firstCount === 0
        ? 'replacement'
        : 'mixed';

    const result = await db.transaction(async (tx) => {
      const centerRows = await tx
        .select()
        .from(costCenters)
        .where(eq(costCenters.id, ccId));
      if (centerRows.length === 0) {
        throw new Error('CENTER_NOT_FOUND');
      }
      const center = centerRows[0];

      const insertedBatch = (
        await tx
          .insert(printBatches)
          .values({
            userId,
            costCenterId: ccId,
            templateId: typeof templateId === 'number' ? templateId : null,
            emissionType: batchEmissionType,
            totalCards: validCards.length,
            operatorName:
              typeof operatorName === 'string' && operatorName.trim()
                ? operatorName.trim()
                : req.operatorLabel || 'Sala de Impresión',
            notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
          })
          .returning()
      )[0];

      await tx.insert(printedCards).values(
        validCards.map((card) => ({
          batchId: insertedBatch.id,
          costCenterId: ccId,
          normalizedRut: normalizeRut(card.normalizedRut || card.displayRut),
          displayRut: String(card.displayRut).trim(),
          fullName: String(card.fullName).trim(),
          career: String(card.career || center.careerName).trim(),
          role: String(card.role || 'Titular').trim(),
          costCenterName: String(card.costCenterName || center.name).trim(),
          hasPhoto: Boolean(card.hasPhoto),
          emissionType: card.emissionType === 'replacement' ? 'replacement' : 'first_issue',
        }))
      );

      if (deductSupplies) {
        const total = validCards.length;

        // Deduct PVC cards
        const pvcRows = pvcSupplyId
          ? await tx
              .select()
              .from(suppliesInventory)
              .where(eq(suppliesInventory.id, Number(pvcSupplyId)))
          : await tx
              .select()
              .from(suppliesInventory)
              .where(eq(suppliesInventory.category, 'pvc_cards'))
              .limit(1);

        if (pvcRows.length > 0) {
          const pvc = pvcRows[0];
          const nextStock = Math.max(0, pvc.currentStock - total);
          await tx
            .update(suppliesInventory)
            .set({ currentStock: nextStock, updatedAt: new Date() })
            .where(eq(suppliesInventory.id, pvc.id));

          await tx.insert(supplyMovements).values({
            supplyId: pvc.id,
            batchId: insertedBatch.id,
            userId,
            movementType: 'print_out',
            quantity: total,
            cardsPrintedCount: total,
            referenceNote: `Lote #${insertedBatch.id} · ${center.code}`,
          });
        }

        // Deduct Zebra ribbon prints (handles open cartridge + unopened cartridges)
        const ribbonRows = ribbonSupplyId
          ? await tx
              .select()
              .from(suppliesInventory)
              .where(eq(suppliesInventory.id, Number(ribbonSupplyId)))
          : await tx
              .select()
              .from(suppliesInventory)
              .where(eq(suppliesInventory.category, 'zebra_ribbon'))
              .limit(1);

        if (ribbonRows.length > 0) {
          const ribbon = ribbonRows[0];
          const yieldPer = Math.max(1, ribbon.yieldPerUnit);
          let remainingOpen = ribbon.printsRemainingInOpenUnit;
          let sealedStock = ribbon.currentStock;
          let cartridgesOpened = 0;

          if (remainingOpen >= total) {
            remainingOpen -= total;
          } else {
            let needed = total - remainingOpen;
            const additionalCartridges = Math.ceil(needed / yieldPer);
            cartridgesOpened = Math.min(sealedStock, additionalCartridges);
            sealedStock = Math.max(0, sealedStock - cartridgesOpened);
            const capacityAdded = cartridgesOpened * yieldPer;
            remainingOpen = Math.max(0, capacityAdded - needed);
          }

          await tx
            .update(suppliesInventory)
            .set({
              currentStock: sealedStock,
              printsRemainingInOpenUnit: remainingOpen,
              updatedAt: new Date(),
            })
            .where(eq(suppliesInventory.id, ribbon.id));

          await tx.insert(supplyMovements).values({
            supplyId: ribbon.id,
            batchId: insertedBatch.id,
            userId,
            movementType: 'print_out',
            quantity: cartridgesOpened,
            cardsPrintedCount: total,
            referenceNote: `Consumo ${total} imp. · Lote #${insertedBatch.id} (${center.code})`,
          });
        }
      }

      return insertedBatch;
    });

    res.status(201).json(result);
  } catch (error: unknown) {
    console.error('Commit batch error:', error);
    if (error instanceof Error && error.message === 'CENTER_NOT_FOUND') {
      return res.status(404).json({ error: 'El Centro de Costo seleccionado no existe.' });
    }
    res.status(500).json({ error: 'No se pudo registrar el lote de impresión.' });
  }
});

// Cost center reports & breakdown
app.get('/api/reports/summary', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const fromParam = typeof req.query.from === 'string' ? req.query.from : '';
    const toParam = typeof req.query.to === 'string' ? req.query.to : '';

    const conditions = [];
    if (fromParam) {
      const fromDate = new Date(`${fromParam}T00:00:00.000Z`);
      if (!Number.isNaN(fromDate.getTime())) {
        conditions.push(gte(printedCards.createdAt, fromDate));
      }
    }
    if (toParam) {
      const toDate = new Date(`${toParam}T23:59:59.999Z`);
      if (!Number.isNaN(toDate.getTime())) {
        conditions.push(lte(printedCards.createdAt, toDate));
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [centers, cards, batches] = await Promise.all([
      db.select().from(costCenters).orderBy(costCenters.name),
      whereClause
        ? db.select().from(printedCards).where(whereClause).orderBy(desc(printedCards.createdAt))
        : db.select().from(printedCards).orderBy(desc(printedCards.createdAt)),
      db
        .select({
          id: printBatches.id,
          costCenterId: printBatches.costCenterId,
          costCenterCode: costCenters.code,
          costCenterName: costCenters.name,
          careerName: costCenters.careerName,
          emissionType: printBatches.emissionType,
          totalCards: printBatches.totalCards,
          operatorName: printBatches.operatorName,
          notes: printBatches.notes,
          printedAt: printBatches.printedAt,
        })
        .from(printBatches)
        .innerJoin(costCenters, eq(printBatches.costCenterId, costCenters.id))
        .orderBy(desc(printBatches.printedAt))
        .limit(100),
    ]);

    const byCenterMap = new Map<
      number,
      {
        costCenterId: number;
        code: string;
        name: string;
        careerName: string;
        totalCards: number;
        firstIssueCards: number;
        replacementCards: number;
        batchIds: Set<number>;
        lastPrintedAt: string | null;
      }
    >();

    for (const c of centers) {
      byCenterMap.set(c.id, {
        costCenterId: c.id,
        code: c.code,
        name: c.name,
        careerName: c.careerName,
        totalCards: 0,
        firstIssueCards: 0,
        replacementCards: 0,
        batchIds: new Set<number>(),
        lastPrintedAt: null,
      });
    }

    for (const card of cards) {
      const entry = byCenterMap.get(card.costCenterId);
      if (entry) {
        entry.totalCards += 1;
        if (card.emissionType === 'replacement') {
          entry.replacementCards += 1;
        } else {
          entry.firstIssueCards += 1;
        }
        entry.batchIds.add(card.batchId);
        const iso = card.createdAt.toISOString();
        if (!entry.lastPrintedAt || iso > entry.lastPrintedAt) {
          entry.lastPrintedAt = iso;
        }
      }
    }

    const summaryRows = Array.from(byCenterMap.values()).map((entry) => ({
      costCenterId: entry.costCenterId,
      code: entry.code,
      name: entry.name,
      careerName: entry.careerName,
      totalCards: entry.totalCards,
      firstIssueCards: entry.firstIssueCards,
      replacementCards: entry.replacementCards,
      batchCount: entry.batchIds.size,
      lastPrintedAt: entry.lastPrintedAt,
    }));

    res.json({
      summaryRows,
      recentBatches: batches,
      totalCards: cards.length,
      firstIssueTotal: cards.filter((c) => c.emissionType !== 'replacement').length,
      replacementTotal: cards.filter((c) => c.emissionType === 'replacement').length,
    });
  } catch (error) {
    console.error('Report summary error:', error);
    res.status(500).json({ error: 'No se pudo generar el resumen por centro de costo.' });
  }
});

// Supplies & movements endpoints
app.get('/api/supplies', printRoomSession, requireAdmin, async (_req: PrintRoomRequest, res) => {
  try {
    const [supplies, movements] = await Promise.all([
      db.select().from(suppliesInventory).orderBy(suppliesInventory.category, suppliesInventory.name),
      db
        .select({
          id: supplyMovements.id,
          supplyId: supplyMovements.supplyId,
          supplyName: suppliesInventory.name,
          supplyCategory: suppliesInventory.category,
          batchId: supplyMovements.batchId,
          movementType: supplyMovements.movementType,
          quantity: supplyMovements.quantity,
          cardsPrintedCount: supplyMovements.cardsPrintedCount,
          referenceNote: supplyMovements.referenceNote,
          createdAt: supplyMovements.createdAt,
        })
        .from(supplyMovements)
        .innerJoin(suppliesInventory, eq(supplyMovements.supplyId, suppliesInventory.id))
        .orderBy(desc(supplyMovements.createdAt))
        .limit(50),
    ]);

    res.json({ supplies, movements });
  } catch (error) {
    console.error('Supplies get error:', error);
    res.status(500).json({ error: 'No se pudo consultar el inventario de insumos.' });
  }
});

app.post('/api/supplies', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const { sku, name, category, unit, currentStock, minStockThreshold, yieldPerUnit } =
      req.body ?? {};

    if (typeof sku !== 'string' || !sku.trim() || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'SKU y nombre del insumo son obligatorios.' });
    }

    const cat = category === 'zebra_ribbon' ? 'zebra_ribbon' : 'pvc_cards';
    const qty = Math.max(0, Number(currentStock) || 0);
    const min = Math.max(0, Number(minStockThreshold) || 10);
    const yld = Math.max(1, Number(yieldPerUnit) || (cat === 'zebra_ribbon' ? 250 : 1));

    const created = await db.transaction(async (tx) => {
      const inserted = (
        await tx
          .insert(suppliesInventory)
          .values({
            sku: sku.trim().toUpperCase(),
            name: name.trim(),
            category: cat,
            unit: typeof unit === 'string' && unit.trim() ? unit.trim() : cat === 'zebra_ribbon' ? 'cartuchos' : 'tarjetas',
            currentStock: qty,
            minStockThreshold: min,
            yieldPerUnit: yld,
            printsRemainingInOpenUnit: cat === 'zebra_ribbon' && qty > 0 ? yld : 0,
          })
          .returning()
      )[0];

      if (qty > 0) {
        await tx.insert(supplyMovements).values({
          supplyId: inserted.id,
          userId,
          movementType: 'purchase_in',
          quantity: qty,
          cardsPrintedCount: 0,
          referenceNote: 'Alta de insumo en inventario',
        });
      }
      return inserted;
    });

    res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Create supply error:', error);
    const msg =
      error && typeof error === 'object' && 'code' in error && error.code === '23505'
        ? 'Ya existe un insumo con ese código SKU.'
        : 'No se pudo registrar el nuevo insumo.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/supplies/:id/movements', printRoomSession, requireAdmin, async (req: PrintRoomRequest, res) => {
  try {
    const userId = req.dbUserId!;
    const supplyId = Number(req.params.id);
    if (!Number.isInteger(supplyId) || supplyId <= 0) {
      return res.status(400).json({ error: 'ID de insumo inválido.' });
    }

    const { movementType, quantity, referenceNote } = req.body ?? {};
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty === 0) {
      return res.status(400).json({ error: 'Ingresa una cantidad válida distinta de cero.' });
    }

    const type =
      movementType === 'adjustment'
        ? 'adjustment'
        : movementType === 'print_out'
        ? 'print_out'
        : 'purchase_in';

    const updatedSupply = await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(suppliesInventory)
        .where(eq(suppliesInventory.id, supplyId));
      if (rows.length === 0) {
        throw new Error('SUPPLY_NOT_FOUND');
      }
      const item = rows[0];

      let nextStock = item.currentStock;
      if (type === 'purchase_in') {
        nextStock = item.currentStock + Math.abs(Math.round(qty));
      } else if (type === 'print_out') {
        nextStock = Math.max(0, item.currentStock - Math.abs(Math.round(qty)));
      } else {
        nextStock = Math.max(0, item.currentStock + Math.round(qty));
      }

      const saved = (
        await tx
          .update(suppliesInventory)
          .set({ currentStock: nextStock, updatedAt: new Date() })
          .where(eq(suppliesInventory.id, supplyId))
          .returning()
      )[0];

      await tx.insert(supplyMovements).values({
        supplyId,
        userId,
        movementType: type,
        quantity: Math.round(qty),
        cardsPrintedCount: 0,
        referenceNote:
          typeof referenceNote === 'string' && referenceNote.trim()
            ? referenceNote.trim()
            : type === 'purchase_in'
            ? 'Ingreso por compra / reposición'
            : 'Ajuste manual de inventario',
      });

      return saved;
    });

    res.json(updatedSupply);
  } catch (error: unknown) {
    console.error('Supply movement error:', error);
    if (error instanceof Error && error.message === 'SUPPLY_NOT_FOUND') {
      return res.status(404).json({ error: 'Insumo no encontrado.' });
    }
    res.status(500).json({ error: 'No se pudo actualizar el stock del insumo.' });
  }
});

async function startServer() {
  const httpServer = createHttpServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Credenciales UA Talca server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;
