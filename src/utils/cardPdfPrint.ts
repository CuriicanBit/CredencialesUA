import { jsPDF } from 'jspdf';
import {
  BackgroundStyle,
  CardTemplate,
  CostCenterSummaryRow,
  PositionedTextStyle,
  PrintBatchRecord,
} from '../types.ts';
import { CredentialPreviewData, DEFAULT_CREST_URL } from '../components/CredentialCard.tsx';
import { mergeLayoutConfig } from './templateDefaults.ts';

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function injectPrintPageSize(sizeCss: string): void {
  const styleId = 'zebra-dynamic-page-size';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@media print { @page { size: ${sizeCss}; margin: 0 !important; } }`;
}

function hexToRgb(
  hex: string,
  fallback: [number, number, number] = [166, 25, 46]
): [number, number, number] {
  const cleaned = (hex || '').trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16),
      parseInt(cleaned[1] + cleaned[1], 16),
      parseInt(cleaned[2] + cleaned[2], 16),
    ];
  }
  return fallback;
}

function lightenRgb(
  rgb: [number, number, number],
  ratio = 0.3
): [number, number, number] {
  return [
    Math.min(255, Math.round(rgb[0] + (255 - rgb[0]) * ratio)),
    Math.min(255, Math.round(rgb[1] + (255 - rgb[1]) * ratio)),
    Math.min(255, Math.round(rgb[2] + (255 - rgb[2]) * ratio)),
  ];
}

function loadImageElementDirect(src: string, withCors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (withCors) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  const isRemote =
    /^https?:\/\//i.test(src) && !src.startsWith(window.location.origin);
  if (!isRemote) {
    return loadImageElementDirect(src, false);
  }
  const direct = await loadImageElementDirect(src, true);
  if (direct) return direct;
  // Fallback por proxy same-origin para URLs sin cabeceras CORS
  return loadImageElementDirect(
    `/api/image-proxy?url=${encodeURIComponent(src)}`,
    false
  );
}

interface CroppedImageOutput {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
}

function renderCroppedImageDataUrl(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  mode: 'cover-top' | 'cover-center' | 'contain',
  radiusPx: number,
  bgHex: string | null = '#FFFFFF'
): CroppedImageOutput | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, targetW, targetH);

    if (radiusPx > 0) {
      const r = Math.min(radiusPx, targetW / 2, targetH / 2);
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(targetW - r, 0);
      ctx.arcTo(targetW, 0, targetW, r, r);
      ctx.lineTo(targetW, targetH - r);
      ctx.arcTo(targetW, targetH, targetW - r, targetH, r);
      ctx.lineTo(r, targetH);
      ctx.arcTo(0, targetH, 0, targetH - r, r);
      ctx.lineTo(0, r);
      ctx.arcTo(0, 0, r, 0, r);
      ctx.closePath();
      ctx.clip();
    }

    if (bgHex) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, targetW, targetH);
    }

    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return null;

    if (mode === 'cover-top' || mode === 'cover-center') {
      const scale = Math.max(targetW / iw, targetH / ih);
      const drawW = iw * scale;
      const drawH = ih * scale;
      const dx = (targetW - drawW) / 2;
      const dy =
        mode === 'cover-top'
          ? Math.min(0, (targetH - drawH) * 0.12)
          : (targetH - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    } else {
      const pad = Math.round(targetW * 0.04);
      const availW = targetW - pad * 2;
      const availH = targetH - pad * 2;
      const scale = Math.min(availW / iw, availH / ih);
      const drawW = iw * scale;
      const drawH = ih * scale;
      const dx = (targetW - drawW) / 2;
      const dy = (targetH - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    }

    if (radiusPx > 0 || bgHex === null) {
      return { dataUrl: canvas.toDataURL('image/png'), format: 'PNG' };
    }
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.94), format: 'JPEG' };
  } catch {
    return null;
  }
}

function renderBackgroundDataUrl(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  bg: BackgroundStyle,
  baseHex = '#FFFFFF'
): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, targetW, targetH);

    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return null;

    const baseScale =
      bg.fit === 'contain'
        ? Math.min(targetW / iw, targetH / ih)
        : Math.max(targetW / iw, targetH / ih);
    const scaleFactor = Math.max(0.2, Math.min(2.5, (bg.scale || 100) / 100));
    const drawW = iw * baseScale * scaleFactor;
    const drawH = ih * baseScale * scaleFactor;
    const centerX = targetW / 2 + ((bg.x || 0) / 100) * targetW;
    const centerY = targetH / 2 + ((bg.y || 0) / 100) * targetH;
    const dx = centerX - drawW / 2;
    const dy = centerY - drawH / 2;

    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, (bg.opacity ?? 100) / 100));
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.94);
  } catch {
    return null;
  }
}

function fitLines(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  maxLines = 12
): string[] {
  const paragraphs = String(text || '').split(/\r?\n/);
  const allLines: string[] = [];
  for (const p of paragraphs) {
    if (!p.trim()) {
      allLines.push('');
      continue;
    }
    const wrapped = doc.splitTextToSize(p, maxWidth) as string[];
    allLines.push(...wrapped);
  }
  if (allLines.length <= maxLines) return allLines;
  const sliced = allLines.slice(0, maxLines);
  const last = sliced[maxLines - 1];
  sliced[maxLines - 1] =
    last.length > 3 ? `${last.slice(0, last.length - 2).trimEnd()}…` : last;
  return sliced;
}

function drawPositionedPdfText(
  doc: jsPDF,
  text: string,
  style: PositionedTextStyle,
  pageW: number,
  pageH: number,
  baseWidthPx: number,
  isMono = false,
  maxLines = 4
) {
  if (style.visible === false || !text.trim()) return;

  // 1px en basePx equivale exactamente a (pageW / baseWidthPx) mm
  const pxToMm = pageW / baseWidthPx;
  const pxToPt = pxToMm * 2.83465;
  const fontSizePt = Math.max(4.5, style.fontSize * pxToPt);
  const fontSizeMm = fontSizePt / 2.83465;

  const boxX = (style.x / 100) * pageW;
  const boxY = (style.y / 100) * pageH;
  const boxW = Math.max(8, (style.w / 100) * pageW);

  doc.setFont(isMono ? 'courier' : 'helvetica', style.bold ? 'bold' : 'normal');
  doc.setFontSize(fontSizePt);
  doc.setTextColor(...hexToRgb(style.color, [15, 23, 42]));

  const lines = fitLines(doc, text, boxW, maxLines);
  const align = style.align || 'left';
  const anchorX =
    align === 'center'
      ? boxX + boxW / 2
      : align === 'right'
      ? boxX + boxW
      : boxX;

  const lineStepMm = fontSizeMm * 1.24;
  let yCursor = boxY + fontSizeMm * 0.92;
  for (const line of lines) {
    if (line) {
      doc.text(line, anchorX, yCursor, { align });
    }
    yCursor += lineStepMm;
  }
}

export interface GeneratedPdfResult {
  filename: string;
  blobUrl: string;
  cardCount: number;
}

export async function generateCredentialsCr80Pdf(
  cards: CredentialPreviewData[],
  template: CardTemplate,
  filePrefix = 'credenciales_ua_talca'
): Promise<GeneratedPdfResult> {
  const isHorizontal = template.orientation !== 'vertical';
  const pageW = isHorizontal ? 85.6 : 54.0;
  const pageH = isHorizontal ? 54.0 : 85.6;
  const baseWidthPx = isHorizontal ? 388 : 245;

  const doc = new jsPDF({
    orientation: isHorizontal ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageW, pageH],
    compress: true,
  });

  const layout = mergeLayoutConfig(template.orientation, template.layoutConfig);
  const primaryRgb = hexToRgb(template.primaryColor, [166, 25, 46]);
  const accentRgb = hexToRgb(template.accentColor, [30, 41, 59]);
  const subtitleRgb = lightenRgb(accentRgb, 0.35);

  // Precargar logo y fondos una sola vez
  const logoSrc = template.logoUrl || DEFAULT_CREST_URL;
  const [logoImg, frontBgImg, backBgImg] = await Promise.all([
    loadImageElement(logoSrc),
    template.frontBgUrl ? loadImageElement(template.frontBgUrl) : Promise.resolve(null),
    template.backBgUrl ? loadImageElement(template.backBgUrl) : Promise.resolve(null),
  ]);

  const logoHeaderOutput = logoImg
    ? renderCroppedImageDataUrl(logoImg, 240, 240, 'contain', 20)
    : null;
  const logoBackOutput = logoImg
    ? renderCroppedImageDataUrl(
        logoImg,
        360,
        360,
        'contain',
        0,
        null
      )
    : null;

  const bgTargetW = isHorizontal ? 1011 : 638;
  const bgTargetH = isHorizontal ? 638 : 1011;
  const frontBgDataUrl = frontBgImg
    ? renderBackgroundDataUrl(
        frontBgImg,
        bgTargetW,
        bgTargetH,
        layout.frontBg,
        '#FFFFFF'
      )
    : null;
  const backBgDataUrl = backBgImg
    ? renderBackgroundDataUrl(
        backBgImg,
        bgTargetW,
        bgTargetH,
        layout.backBg,
        template.backBgColor || '#FFFFFF'
      )
    : null;

  let pageIndex = 0;

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];

    // --- ANVERSO (FRONT) ---
    if (pageIndex > 0) {
      doc.addPage([pageW, pageH], isHorizontal ? 'landscape' : 'portrait');
    }
    pageIndex += 1;

    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, 'F');

    if (frontBgDataUrl) {
      doc.addImage(frontBgDataUrl, 'JPEG', 0, 0, pageW, pageH);
    }

    if (template.showHeaderBand) {
      const headerH = isHorizontal ? 10.6 : 11.2;
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, pageW, headerH, 'F');

      doc.setFillColor(...accentRgb);
      doc.rect(0, headerH, pageW, 0.75, 'F');

      const logoBoxSize = 7.2;
      const logoBoxX = 3.2;
      const logoBoxY = (headerH - logoBoxSize) / 2;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 0.9, 0.9, 'F');

      if (logoHeaderOutput) {
        doc.addImage(
          logoHeaderOutput.dataUrl,
          logoHeaderOutput.format,
          logoBoxX + 0.35,
          logoBoxY + 0.35,
          logoBoxSize - 0.7,
          logoBoxSize - 0.7
        );
      }

      const headerTextX = logoBoxX + logoBoxSize + 2.2;
      const headerTextW = pageW - headerTextX - 3.0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isHorizontal ? 7.0 : 5.8);
      doc.setTextColor(255, 255, 255);
      const instLine = fitLines(doc, template.institutionName, headerTextW, 1)[0] || '';
      doc.text(instLine, headerTextX, logoBoxY + 3.0);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isHorizontal ? 5.6 : 4.8);
      doc.setTextColor(...subtitleRgb);
      const subLine = fitLines(doc, template.subtitleText, headerTextW, 1)[0] || '';
      doc.text(subLine, headerTextX, logoBoxY + 5.8);
    }

    // Fotografía posicionada
    if (layout.front.photo.visible !== false) {
      const pX = (layout.front.photo.x / 100) * pageW;
      const pY = (layout.front.photo.y / 100) * pageH;
      const pW = (layout.front.photo.w / 100) * pageW;
      const pH = (layout.front.photo.h / 100) * pageH;
      const pR =
        template.photoShape === 'square' ? 0 : Math.min(3.1, pW / 2, pH / 2);

      const borderEnabled = layout.front.photo.borderEnabled !== false;
      const pxToMm = pageW / baseWidthPx;
      const borderWidthMm = borderEnabled
        ? Math.max(0.15, (layout.front.photo.borderWidth ?? 1.5) * pxToMm)
        : 0;
      const borderRgb = hexToRgb(
        layout.front.photo.borderColor || '#E2E8F0',
        [226, 232, 240]
      );

      let photoOutput: CroppedImageOutput | null = null;
      if (card.photoUrl) {
        const photoImg = await loadImageElement(card.photoUrl);
        if (photoImg) {
          const pxPerMm = 14;
          const targetW = Math.max(96, Math.round(pW * pxPerMm));
          const targetH = Math.max(96, Math.round(pH * pxPerMm));
          const radiusPx = pR * pxPerMm;
          photoOutput = renderCroppedImageDataUrl(
            photoImg,
            targetW,
            targetH,
            'cover-top',
            radiusPx,
            null
          );
        }
      }

      if (photoOutput) {
        doc.addImage(photoOutput.dataUrl, photoOutput.format, pX, pY, pW, pH);
        if (borderEnabled && borderWidthMm > 0) {
          doc.setDrawColor(...borderRgb);
          doc.setLineWidth(borderWidthMm);
          if (pR > 0) {
            doc.roundedRect(pX, pY, pW, pH, pR, pR, 'S');
          } else {
            doc.rect(pX, pY, pW, pH, 'S');
          }
        }
      } else {
        doc.setFillColor(241, 245, 249);
        if (borderEnabled && borderWidthMm > 0) {
          doc.setDrawColor(...borderRgb);
          doc.setLineWidth(borderWidthMm);
          if (pR > 0) {
            doc.roundedRect(pX, pY, pW, pH, pR, pR, 'FD');
          } else {
            doc.rect(pX, pY, pW, pH, 'FD');
          }
        } else if (pR > 0) {
          doc.roundedRect(pX, pY, pW, pH, pR, pR, 'F');
        } else {
          doc.rect(pX, pY, pW, pH, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.5);
        doc.setTextColor(148, 163, 184);
        doc.text('Sin foto', pX + pW / 2, pY + pH / 2 + 1, { align: 'center' });
      }
    }

    // Textos posicionados del Anverso
    drawPositionedPdfText(
      doc,
      card.fullName || 'Nombre de la Persona',
      layout.front.fullName,
      pageW,
      pageH,
      baseWidthPx,
      false,
      2
    );

    if (template.showRut) {
      drawPositionedPdfText(
        doc,
        `RUT ${card.displayRut || '12.345.678-9'}`,
        layout.front.rut,
        pageW,
        pageH,
        baseWidthPx,
        true,
        1
      );
    }

    if (template.showRole) {
      drawPositionedPdfText(
        doc,
        card.role || 'Cargo / Estamento',
        layout.front.role,
        pageW,
        pageH,
        baseWidthPx,
        false,
        1
      );
    }

    if (template.showCareer) {
      drawPositionedPdfText(
        doc,
        card.career || 'Carrera / Programa',
        layout.front.career,
        pageW,
        pageH,
        baseWidthPx,
        false,
        2
      );
    }

    if (template.showCostCenter) {
      drawPositionedPdfText(
        doc,
        card.costCenterName || 'Centro de Costo',
        layout.front.costCenter,
        pageW,
        pageH,
        baseWidthPx,
        false,
        1
      );
    }

    if (template.showFooterBand) {
      const footerH = 4.4;
      const footerY = pageH - footerH;
      doc.setFillColor(248, 250, 252);
      doc.rect(0, footerY, pageW, footerH, 'F');
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(0, footerY, pageW, footerY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.2);
      doc.setTextColor(100, 116, 139);
      const footerLine = fitLines(doc, template.footerNote, pageW - 12, 1)[0] || '';
      doc.text(footerLine, 3.6, footerY + 2.9);

      doc.setFillColor(...primaryRgb);
      doc.rect(pageW - 5.4, footerY + 1.3, 1.7, 1.7, 'F');
    }

    // --- REVERSO (BACK) SI ES DOBLE CARA ---
    if (template.doubleSided) {
      doc.addPage([pageW, pageH], isHorizontal ? 'landscape' : 'portrait');
      pageIndex += 1;

      const backBgRgb = hexToRgb(template.backBgColor || '#FFFFFF', [255, 255, 255]);
      doc.setFillColor(...backBgRgb);
      doc.rect(0, 0, pageW, pageH, 'F');

      if (backBgDataUrl) {
        doc.addImage(backBgDataUrl, 'JPEG', 0, 0, pageW, pageH);
      }

      if (template.backShowLogo && layout.back.logo.visible !== false && logoBackOutput) {
        const lX = (layout.back.logo.x / 100) * pageW;
        const lY = (layout.back.logo.y / 100) * pageH;
        const lW = (layout.back.logo.w / 100) * pageW;
        const lH = (layout.back.logo.h / 100) * pageH;
        const size = Math.min(lW, lH);
        const cx = lX + (lW - size) / 2;
        const cy = lY + (lH - size) / 2;
        doc.addImage(logoBackOutput.dataUrl, logoBackOutput.format, cx, cy, size, size);
      }

      drawPositionedPdfText(
        doc,
        template.backTitle || '',
        layout.back.title,
        pageW,
        pageH,
        baseWidthPx,
        false,
        2
      );

      drawPositionedPdfText(
        doc,
        template.backBodyText || '',
        layout.back.body,
        pageW,
        pageH,
        baseWidthPx,
        false,
        10
      );

      drawPositionedPdfText(
        doc,
        `RUT ${card.displayRut || '12.345.678-9'}`,
        layout.back.rut,
        pageW,
        pageH,
        baseWidthPx,
        true,
        1
      );

      drawPositionedPdfText(
        doc,
        template.backFooterText || '',
        layout.back.footer,
        pageW,
        pageH,
        baseWidthPx,
        false,
        2
      );
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `${filePrefix}_CR80_${stamp}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    filename,
    blobUrl,
    cardCount: cards.length,
  };
}

export function generateExecutiveReportPdf(params: {
  summaryRows: CostCenterSummaryRow[];
  recentBatches: PrintBatchRecord[];
  totalCards: number;
  firstIssueTotal: number;
  replacementTotal: number;
}): { filename: string; blobUrl: string } {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const pageW = doc.internal.pageSize.getWidth();
  let y = 16;

  doc.setFillColor(166, 25, 46);
  doc.rect(14, y, pageW - 28, 2, 'F');
  y += 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('Universidad Autónoma de Chile — Sede Talca', 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Respaldo contable de credenciales impresas · Emitido el ${new Date().toLocaleDateString('es-CL')}`,
    14,
    y
  );
  y += 9;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, y, pageW - 28, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL CREDENCIALES', 20, y + 6);
  doc.text('PRIMERAS EMISIONES', 82, y + 6);
  doc.text('REPOSICIONES', 146, y + 6);

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(String(params.totalCards), 20, y + 13);
  doc.text(String(params.firstIssueTotal), 82, y + 13);
  doc.text(String(params.replacementTotal), 146, y + 13);
  y += 26;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Desglose por Centro de Costo y Carrera', 14, y);
  y += 5;

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, pageW - 28, 7, 'F');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Código', 16, y + 4.8);
  doc.text('Centro de Costo', 42, y + 4.8);
  doc.text('1ª Emis.', 138, y + 4.8, { align: 'right' });
  doc.text('Repos.', 158, y + 4.8, { align: 'right' });
  doc.text('Total', 178, y + 4.8, { align: 'right' });
  doc.text('Lotes', 198, y + 4.8, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  for (const row of params.summaryRows) {
    if (y > 255) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(51, 65, 85);
    doc.text(row.code, 16, y + 4);
    doc.setTextColor(15, 23, 42);
    const nameStr = fitLines(doc, `${row.name} (${row.careerName})`, 82, 1)[0] || '';
    doc.text(nameStr, 42, y + 4);
    doc.text(String(row.firstIssueCards), 138, y + 4, { align: 'right' });
    doc.text(String(row.replacementCards), 158, y + 4, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(String(row.totalCards), 178, y + 4, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(String(row.batchCount), 198, y + 4, { align: 'right' });

    doc.setDrawColor(241, 245, 249);
    doc.line(14, y + 6.5, pageW - 14, y + 6.5);
    y += 7.5;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `respaldo_centros_costo_ua_talca_${stamp}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return { filename, blobUrl };
}
