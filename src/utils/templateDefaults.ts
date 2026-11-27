import { BackgroundStyle, CardLayoutConfig } from '../types.ts';

export const DEFAULT_BACKGROUND_STYLE: BackgroundStyle = {
  fit: 'cover',
  scale: 100,
  x: 0,
  y: 0,
  opacity: 100,
};

export function getDefaultLayoutConfig(
  orientation: 'horizontal' | 'vertical'
): CardLayoutConfig {
  if (orientation === 'vertical') {
    return {
      frontBg: { ...DEFAULT_BACKGROUND_STYLE },
      backBg: { ...DEFAULT_BACKGROUND_STYLE },
      front: {
        photo: {
          x: 28,
          y: 18,
          w: 44,
          h: 32,
          visible: true,
          borderEnabled: true,
          borderWidth: 1.5,
          borderColor: '#E2E8F0',
        },
        fullName: {
          x: 8,
          y: 53,
          w: 84,
          fontSize: 13.5,
          color: '#0F172A',
          bold: true,
          align: 'center',
          visible: true,
        },
        rut: {
          x: 8,
          y: 63,
          w: 84,
          fontSize: 10.5,
          color: '#334155',
          bold: true,
          align: 'center',
          visible: true,
        },
        role: {
          x: 8,
          y: 70,
          w: 84,
          fontSize: 10.5,
          color: '#A6192E',
          bold: true,
          align: 'center',
          visible: true,
        },
        career: {
          x: 8,
          y: 76,
          w: 84,
          fontSize: 9.5,
          color: '#475569',
          bold: false,
          align: 'center',
          visible: true,
        },
        costCenter: {
          x: 8,
          y: 84,
          w: 84,
          fontSize: 8.5,
          color: '#64748B',
          bold: false,
          align: 'center',
          visible: true,
        },
      },
      back: {
        logo: { x: 37, y: 8, w: 26, h: 16, visible: true },
        title: {
          x: 8,
          y: 28,
          w: 84,
          fontSize: 11,
          color: '#0F172A',
          bold: true,
          align: 'center',
          visible: true,
        },
        body: {
          x: 9,
          y: 38,
          w: 82,
          fontSize: 8.5,
          color: '#334155',
          bold: false,
          align: 'center',
          visible: true,
        },
        rut: {
          x: 8,
          y: 74,
          w: 84,
          fontSize: 9,
          color: '#475569',
          bold: true,
          align: 'center',
          visible: false,
        },
        footer: {
          x: 8,
          y: 88,
          w: 84,
          fontSize: 7.5,
          color: '#64748B',
          bold: false,
          align: 'center',
          visible: true,
        },
      },
    };
  }

  return {
    frontBg: { ...DEFAULT_BACKGROUND_STYLE },
    backBg: { ...DEFAULT_BACKGROUND_STYLE },
    front: {
      photo: {
        x: 4.5,
        y: 27,
        w: 24,
        h: 47,
        visible: true,
        borderEnabled: true,
        borderWidth: 1.5,
        borderColor: '#E2E8F0',
      },
      fullName: {
        x: 32.5,
        y: 28,
        w: 63,
        fontSize: 13.5,
        color: '#0F172A',
        bold: true,
        align: 'left',
        visible: true,
      },
      rut: {
        x: 32.5,
        y: 44,
        w: 63,
        fontSize: 10.5,
        color: '#334155',
        bold: true,
        align: 'left',
        visible: true,
      },
      role: {
        x: 32.5,
        y: 54,
        w: 63,
        fontSize: 10.5,
        color: '#A6192E',
        bold: true,
        align: 'left',
        visible: true,
      },
      career: {
        x: 32.5,
        y: 63,
        w: 63,
        fontSize: 9.5,
        color: '#475569',
        bold: false,
        align: 'left',
        visible: true,
      },
      costCenter: {
        x: 32.5,
        y: 76,
        w: 63,
        fontSize: 8.5,
        color: '#64748B',
        bold: false,
        align: 'left',
        visible: true,
      },
    },
    back: {
      logo: { x: 42, y: 9, w: 16, h: 24, visible: true },
      title: {
        x: 8,
        y: 36,
        w: 84,
        fontSize: 11,
        color: '#0F172A',
        bold: true,
        align: 'center',
        visible: true,
      },
      body: {
        x: 10,
        y: 47,
        w: 80,
        fontSize: 8.5,
        color: '#334155',
        bold: false,
        align: 'center',
        visible: true,
      },
      rut: {
        x: 8,
        y: 74,
        w: 84,
        fontSize: 9,
        color: '#475569',
        bold: true,
        align: 'center',
        visible: false,
      },
      footer: {
        x: 8,
        y: 86,
        w: 84,
        fontSize: 7.5,
        color: '#64748B',
        bold: false,
        align: 'center',
        visible: true,
      },
    },
  };
}

export function mergeLayoutConfig(
  orientation: 'horizontal' | 'vertical',
  raw: unknown
): CardLayoutConfig {
  const defaults = getDefaultLayoutConfig(orientation);
  if (!raw) return defaults;

  let parsed: Partial<CardLayoutConfig> | null = null;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as Partial<CardLayoutConfig>;
    } catch {
      parsed = null;
    }
  } else if (typeof raw === 'object') {
    parsed = raw as Partial<CardLayoutConfig>;
  }

  if (!parsed) return defaults;

  return {
    frontBg: { ...defaults.frontBg, ...(parsed.frontBg ?? {}) },
    backBg: { ...defaults.backBg, ...(parsed.backBg ?? {}) },
    front: {
      photo: { ...defaults.front.photo, ...(parsed.front?.photo ?? {}) },
      fullName: { ...defaults.front.fullName, ...(parsed.front?.fullName ?? {}) },
      rut: { ...defaults.front.rut, ...(parsed.front?.rut ?? {}) },
      role: { ...defaults.front.role, ...(parsed.front?.role ?? {}) },
      career: { ...defaults.front.career, ...(parsed.front?.career ?? {}) },
      costCenter: { ...defaults.front.costCenter, ...(parsed.front?.costCenter ?? {}) },
    },
    back: {
      logo: { ...defaults.back.logo, ...(parsed.back?.logo ?? {}) },
      title: { ...defaults.back.title, ...(parsed.back?.title ?? {}) },
      body: { ...defaults.back.body, ...(parsed.back?.body ?? {}) },
      rut: { ...defaults.back.rut, ...(parsed.back?.rut ?? {}) },
      footer: { ...defaults.back.footer, ...(parsed.back?.footer ?? {}) },
    },
  };
}

export async function readAndOptimizeCardImage(
  file: File,
  maxDimension = 1280
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== 'string') {
        reject(new Error('Formato de imagen inválido.'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, maxDimension / Math.max(iw, ih));
        const targetW = Math.max(1, Math.round(iw * scale));
        const targetH = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const isPng = file.type === 'image/png';
        resolve(canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.92));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
