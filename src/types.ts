export interface CostCenter {
  id: number;
  code: string;
  name: string;
  careerName: string;
  isActive: boolean;
  createdAt: string;
}

export interface PositionedTextStyle {
  x: number; // Porcentaje horizontal (0 - 100)
  y: number; // Porcentaje vertical (0 - 100)
  w: number; // Porcentaje de ancho (10 - 100)
  fontSize: number; // Tamaño base en px sobre lienzo CR80 (388x245 o 245x388)
  color: string; // Hex color
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  visible?: boolean;
}

export interface PositionedBoxStyle {
  x: number; // Porcentaje horizontal (0 - 100)
  y: number; // Porcentaje vertical (0 - 100)
  w: number; // Porcentaje de ancho
  h: number; // Porcentaje de alto
  visible?: boolean;
  borderEnabled?: boolean;
  borderWidth?: number; // Grosor en px sobre lienzo base (0.5 - 8)
  borderColor?: string; // Hex color del marco
}

export interface BackgroundStyle {
  fit: 'cover' | 'contain';
  scale: number; // 20 - 250 (%)
  x: number; // -80 a +80 (%)
  y: number; // -80 a +80 (%)
  opacity: number; // 5 - 100 (%)
}

export interface CardLayoutConfig {
  frontBg: BackgroundStyle;
  backBg: BackgroundStyle;
  front: {
    photo: PositionedBoxStyle;
    fullName: PositionedTextStyle;
    rut: PositionedTextStyle;
    role: PositionedTextStyle;
    career: PositionedTextStyle;
    costCenter: PositionedTextStyle;
  };
  back: {
    logo: PositionedBoxStyle;
    title: PositionedTextStyle;
    body: PositionedTextStyle;
    footer: PositionedTextStyle;
    rut: PositionedTextStyle;
  };
}

export interface CardTemplate {
  id: number;
  name: string;
  orientation: 'horizontal' | 'vertical';
  primaryColor: string;
  accentColor: string;
  institutionName: string;
  subtitleText: string;
  logoUrl: string | null;
  frontBgUrl: string | null;
  backBgUrl: string | null;
  doubleSided: boolean;
  showHeaderBand: boolean;
  showFooterBand: boolean;
  backBgColor: string;
  backShowLogo: boolean;
  backTitle: string;
  backBodyText: string;
  backFooterText: string;
  layoutConfig: CardLayoutConfig;
  photoShape: 'square' | 'rounded';
  showRut: boolean;
  showCareer: boolean;
  showRole: boolean;
  showCostCenter: boolean;
  footerNote: string;
  isDefault: boolean;
  updatedAt: string;
}

export type EmissionType = 'first_issue' | 'replacement';

export interface DuplicateInfo {
  count: number;
  lastPrintedAt: string;
  lastCostCenter: string;
  lastEmissionType: string;
}

export interface CredentialDraft {
  id: string;
  fullName: string;
  displayRut: string;
  normalizedRut: string;
  career: string;
  role: string;
  costCenterName: string;
  photoUrl: string | null;
  photoFileName: string | null;
  photoRefName?: string | null;
  selected: boolean;
  emissionType: EmissionType;
  duplicateInfo: DuplicateInfo | null;
}

export interface SupplyItem {
  id: number;
  sku: string;
  name: string;
  category: 'pvc_cards' | 'zebra_ribbon';
  unit: string;
  currentStock: number;
  minStockThreshold: number;
  yieldPerUnit: number;
  printsRemainingInOpenUnit: number;
  updatedAt: string;
}

export interface SupplyMovement {
  id: number;
  supplyId: number;
  supplyName: string;
  supplyCategory: string;
  batchId: number | null;
  movementType: 'purchase_in' | 'print_out' | 'adjustment';
  quantity: number;
  cardsPrintedCount: number;
  referenceNote: string | null;
  createdAt: string;
}

export interface PrintBatchRecord {
  id: number;
  costCenterId: number;
  costCenterCode: string;
  costCenterName: string;
  careerName: string;
  emissionType: string;
  totalCards: number;
  operatorName: string;
  notes: string | null;
  printedAt: string;
}

export interface PrintedCardRecord {
  id: number;
  batchId: number;
  costCenterId: number;
  normalizedRut: string;
  displayRut: string;
  fullName: string;
  career: string;
  role: string;
  costCenterName: string;
  hasPhoto: boolean;
  emissionType: EmissionType;
  createdAt: string;
}

export interface CostCenterSummaryRow {
  costCenterId: number;
  code: string;
  name: string;
  careerName: string;
  totalCards: number;
  firstIssueCards: number;
  replacementCards: number;
  batchCount: number;
  lastPrintedAt: string | null;
}
