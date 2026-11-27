import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const costCenters = pgTable('cost_centers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  careerName: text('career_name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cardTemplates = pgTable('card_templates', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  orientation: text('orientation').notNull().default('horizontal'), // 'horizontal' | 'vertical'
  primaryColor: text('primary_color').notNull().default('#A6192E'),
  accentColor: text('accent_color').notNull().default('#1E293B'),
  institutionName: text('institution_name').notNull().default('Universidad Autónoma de Chile'),
  subtitleText: text('subtitle_text').notNull().default('Sede Talca · Credencial Oficial'),
  logoUrl: text('logo_url'),
  frontBgUrl: text('front_bg_url'),
  backBgUrl: text('back_bg_url'),
  doubleSided: boolean('double_sided').notNull().default(true),
  showHeaderBand: boolean('show_header_band').notNull().default(true),
  showFooterBand: boolean('show_footer_band').notNull().default(true),
  backBgColor: text('back_bg_color').notNull().default('#FFFFFF'),
  backShowLogo: boolean('back_show_logo').notNull().default(true),
  backTitle: text('back_title')
    .notNull()
    .default('Credencial Universitaria · Sede Talca'),
  backBodyText: text('back_body_text')
    .notNull()
    .default(
      'Esta credencial es personal e intransferible y acredita vinculación vigente con la Universidad Autónoma de Chile.\n\nEn caso de extravío, entregar en Portería Central o Dirección Académica · Av. 5 Poniente 1670, Talca.'
    ),
  backFooterText: text('back_footer_text')
    .notNull()
    .default('Universidad Autónoma de Chile · Sede Talca'),
  layoutJson: text('layout_json'),
  photoShape: text('photo_shape').notNull().default('rounded'), // 'square' | 'rounded'
  showRut: boolean('show_rut').notNull().default(true),
  showCareer: boolean('show_career').notNull().default(true),
  showRole: boolean('show_role').notNull().default(true),
  showCostCenter: boolean('show_cost_center').notNull().default(true),
  footerNote: text('footer_note')
    .notNull()
    .default('Duc in Altum · Uso personal e intransferible'),
  isDefault: boolean('is_default').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const printBatches = pgTable('print_batches', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  costCenterId: integer('cost_center_id')
    .references(() => costCenters.id)
    .notNull(),
  templateId: integer('template_id').references(() => cardTemplates.id),
  emissionType: text('emission_type').notNull().default('first_issue'), // 'first_issue' | 'replacement' | 'mixed'
  totalCards: integer('total_cards').notNull(),
  operatorName: text('operator_name').notNull(),
  notes: text('notes'),
  printedAt: timestamp('printed_at').defaultNow().notNull(),
});

export const printedCards = pgTable(
  'printed_cards',
  {
    id: serial('id').primaryKey(),
    batchId: integer('batch_id')
      .references(() => printBatches.id, { onDelete: 'cascade' })
      .notNull(),
    costCenterId: integer('cost_center_id')
      .references(() => costCenters.id)
      .notNull(),
    normalizedRut: text('normalized_rut').notNull(),
    displayRut: text('display_rut').notNull(),
    fullName: text('full_name').notNull(),
    career: text('career').notNull(),
    role: text('role').notNull(),
    costCenterName: text('cost_center_name').notNull(),
    hasPhoto: boolean('has_photo').notNull().default(false),
    emissionType: text('emission_type').notNull().default('first_issue'), // 'first_issue' | 'replacement'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('printed_cards_normalized_rut_idx').on(table.normalizedRut)]
);

export const suppliesInventory = pgTable('supplies_inventory', {
  id: serial('id').primaryKey(),
  sku: text('sku').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // 'pvc_cards' | 'zebra_ribbon'
  unit: text('unit').notNull(), // 'tarjetas' | 'cartuchos'
  currentStock: integer('current_stock').notNull().default(0),
  minStockThreshold: integer('min_stock_threshold').notNull().default(100),
  yieldPerUnit: integer('yield_per_unit').notNull().default(1),
  printsRemainingInOpenUnit: integer('prints_remaining_in_open_unit')
    .notNull()
    .default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const supplyMovements = pgTable('supply_movements', {
  id: serial('id').primaryKey(),
  supplyId: integer('supply_id')
    .references(() => suppliesInventory.id, { onDelete: 'cascade' })
    .notNull(),
  batchId: integer('batch_id').references(() => printBatches.id, {
    onDelete: 'set null',
  }),
  userId: integer('user_id').references(() => users.id),
  movementType: text('movement_type').notNull(), // 'purchase_in' | 'print_out' | 'adjustment'
  quantity: integer('quantity').notNull(),
  cardsPrintedCount: integer('cards_printed_count').notNull().default(0),
  referenceNote: text('reference_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  printBatches: many(printBatches),
}));

export const costCentersRelations = relations(costCenters, ({ many }) => ({
  printBatches: many(printBatches),
  printedCards: many(printedCards),
}));

export const printBatchesRelations = relations(printBatches, ({ one, many }) => ({
  operator: one(users, {
    fields: [printBatches.userId],
    references: [users.id],
  }),
  costCenter: one(costCenters, {
    fields: [printBatches.costCenterId],
    references: [costCenters.id],
  }),
  template: one(cardTemplates, {
    fields: [printBatches.templateId],
    references: [cardTemplates.id],
  }),
  cards: many(printedCards),
}));

export const printedCardsRelations = relations(printedCards, ({ one }) => ({
  batch: one(printBatches, {
    fields: [printedCards.batchId],
    references: [printBatches.id],
  }),
  costCenter: one(costCenters, {
    fields: [printedCards.costCenterId],
    references: [costCenters.id],
  }),
}));

export const suppliesRelations = relations(suppliesInventory, ({ many }) => ({
  movements: many(supplyMovements),
}));

export const supplyMovementsRelations = relations(supplyMovements, ({ one }) => ({
  supply: one(suppliesInventory, {
    fields: [supplyMovements.supplyId],
    references: [suppliesInventory.id],
  }),
  batch: one(printBatches, {
    fields: [supplyMovements.batchId],
    references: [printBatches.id],
  }),
}));
