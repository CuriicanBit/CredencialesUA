/**
 * Normaliza un RUT o identificador chileno eliminando puntos, guiones,
 * espacios y unificando la letra verificadora en mayúscula.
 * Ej: "18.456.789-k" -> "18456789K"
 *     "18.456.789-K.jpg" -> "18456789K"
 */
export function normalizeRut(raw: string): string {
  if (!raw) return '';
  const cleaned = raw
    .trim()
    .replace(/\.[a-zA-Z0-9]{2,5}$/, '') // quita extensión si viene de archivo
    .replace(/[^0-9kK]/g, '')
    .toUpperCase();
  return cleaned;
}

/**
 * Formatea un RUT normalizado con puntos y guión para visualización elegante.
 * Ej: "18456789K" -> "18.456.789-K"
 */
export function formatRutDisplay(raw: string): string {
  const norm = normalizeRut(raw);
  if (norm.length < 2) return raw.trim();
  const body = norm.slice(0, -1);
  const dv = norm.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

/**
 * Extrae el nombre de archivo en minúsculas desde una ruta tipo "C:\fotos\205190953.JPG" o "205190953.JPG"
 */
export function extractFileBasename(rawPath: string): string {
  if (!rawPath) return '';
  const parts = rawPath.trim().split(/[/\\]/);
  return (parts[parts.length - 1] || '').trim().toLowerCase();
}

/**
 * Convierte texto en MAYÚSCULAS (como suele venir de planillas universitarias) a Formato Título legible.
 * Mantiene conectores cortos en minúscula cuando están en medio.
 */
export function toSpanishTitleCase(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const connectors = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'en']);
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word, idx) => {
      if (idx > 0 && connectors.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export type SpreadsheetPresetId = 'classic_secretaries' | 'optimal_ua' | 'custom';

export interface ColumnMapping {
  firstName: string;
  lastName: string;
  rut: string;
  career: string;
  role: string;
  costCenter: string;
  photoRef: string;
}

const COLUMN_SYNONYMS: Record<keyof ColumnMapping, string[]> = {
  firstName: [
    'nombre completo',
    'nombrecompleto',
    'nombre',
    'nombres',
    'estudiante',
    'persona',
    'funcionario',
    'titular',
    'full name',
    'name',
  ],
  lastName: ['apellidos', 'apellido', 'apellido paterno', 'last name', 'surname'],
  rut: ['rut', 'run', 'dni', 'cedula', 'identificador', 'id', 'documento'],
  career: [
    'carreraofacultad',
    'carrera o facultad',
    'carrera',
    'facultad',
    'programa',
    'especialidad',
    'area',
    'unidad',
    'career',
    'departamento',
  ],
  role: ['funcion', 'cargo', 'rol', 'estamento', 'tipo', 'perfil', 'role'],
  costCenter: [
    'centrodecosto',
    'centro de costo',
    'centro costo',
    'cc',
    'centro_costo',
    'sede',
    'cost center',
  ],
  photoRef: [
    'rutafoto',
    'ruta foto',
    'foto',
    'archivo foto',
    'archivofoto',
    'imagen',
    'photo',
  ],
};

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

export function detectColumnMapping(headers: string[]): {
  mapping: ColumnMapping;
  preset: SpreadsheetPresetId;
} {
  const mapping: ColumnMapping = {
    firstName: '',
    lastName: '',
    rut: '',
    career: '',
    role: '',
    costCenter: '',
    photoRef: '',
  };

  for (const field of Object.keys(COLUMN_SYNONYMS) as (keyof ColumnMapping)[]) {
    const synonyms = COLUMN_SYNONYMS[field];
    // Evitar que 'nombre completo' o 'nombre' capture 'apellidos'
    const exactMatch = headers.find((h) => synonyms.includes(normalizeHeader(h)));
    if (exactMatch) {
      mapping[field] = exactMatch;
      continue;
    }
    const partialMatch = headers.find((h) => {
      const nh = normalizeHeader(h);
      if (field === 'firstName' && nh.includes('apellido')) return false;
      return synonyms.some((syn) => nh.includes(syn));
    });
    if (partialMatch) {
      mapping[field] = partialMatch;
    }
  }

  // Detectar si coincide con la planilla clásica de secretarías o la óptima UA
  const normalizedSet = new Set(headers.map(normalizeHeader));
  const isClassic =
    normalizedSet.has('nombre') &&
    normalizedSet.has('apellidos') &&
    normalizedSet.has('rut') &&
    (normalizedSet.has('funcion') || normalizedSet.has('carreraofacultad') || normalizedSet.has('rutafoto'));

  const isOptimal =
    (normalizedSet.has('nombrecompleto') || normalizedSet.has('nombre completo')) &&
    normalizedSet.has('rut') &&
    (normalizedSet.has('centrodecosto') || normalizedSet.has('centro de costo'));

  const preset: SpreadsheetPresetId = isClassic
    ? 'classic_secretaries'
    : isOptimal
    ? 'optimal_ua'
    : 'custom';

  return { mapping, preset };
}
