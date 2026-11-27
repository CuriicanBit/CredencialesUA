import React from 'react';
import { User } from 'lucide-react';
import { CardTemplate, PositionedTextStyle } from '../types.ts';
import { mergeLayoutConfig } from '../utils/templateDefaults.ts';

export const DEFAULT_CREST_URL =
  '/src/assets/images/ua_talca_crest_1795549683236.jpg';

export interface CredentialPreviewData {
  fullName: string;
  displayRut: string;
  career: string;
  role: string;
  costCenterName: string;
  photoUrl: string | null;
}

export type FrontElementKey =
  | 'photo'
  | 'fullName'
  | 'rut'
  | 'role'
  | 'career'
  | 'costCenter';

export type BackElementKey = 'logo' | 'title' | 'body' | 'rut' | 'footer';
export type CardElementKey = FrontElementKey | BackElementKey;

interface CredentialCardProps {
  data: CredentialPreviewData;
  template: CardTemplate;
  side?: 'front' | 'back';
  mode?: 'preview' | 'print';
  scale?: number;
  interactive?: boolean;
  selectedElement?: CardElementKey | null;
  onElementPointerDown?: (
    e: React.PointerEvent<HTMLDivElement>,
    key: CardElementKey
  ) => void;
}

export function CredentialCard({
  data,
  template,
  side = 'front',
  mode = 'preview',
  scale = 1,
  interactive = false,
  selectedElement = null,
  onElementPointerDown,
}: CredentialCardProps) {
  const isHorizontal = template.orientation !== 'vertical';
  const logoSrc = template.logoUrl || DEFAULT_CREST_URL;
  const layout = mergeLayoutConfig(template.orientation, template.layoutConfig);

  // Dimensiones base en píxeles equivalentes a proporción exacta CR80 (85.6mm x 54mm)
  const widthPx = isHorizontal ? 388 : 245;
  const heightPx = isHorizontal ? 245 : 388;

  const containerStyle: React.CSSProperties =
    mode === 'print'
      ? {
          width: '100%',
          height: '100%',
        }
      : {
          width: `${widthPx * scale}px`,
          height: `${heightPx * scale}px`,
        };

  const printUnit = (px: number): string =>
    mode === 'print' ? `calc(${px} * 100vw / ${widthPx})` : `${px}px`;

  const rootInnerStyle: React.CSSProperties =
    mode === 'print'
      ? {
          width: '100%',
          height: '100%',
          fontSize: printUnit(isHorizontal ? 13.5 : 13),
        }
      : {
          width: `${widthPx}px`,
          height: `${heightPx}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        };

  const photoBorderRadius =
    template.photoShape === 'square' ? '0px' : printUnit(14);

  const makeInteractiveBoxProps = (key: CardElementKey) => {
    if (!interactive) return {};
    const isSelected = selectedElement === key;
    return {
      onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        onElementPointerDown?.(e, key);
      },
      className: `cursor-move transition-shadow ${
        isSelected
          ? `ring-2 ring-[#A6192E] ring-offset-1 ${key === 'photo' ? '' : 'bg-white/15'}`
          : 'hover:ring-1 hover:ring-[#A6192E]/60'
      }`,
    };
  };

  const renderPositionedText = (
    key: CardElementKey,
    styleCfg: PositionedTextStyle,
    text: string,
    extraStyle?: React.CSSProperties,
    extraClassName?: string
  ) => {
    if (styleCfg.visible === false) return null;
    const interactiveProps = makeInteractiveBoxProps(key);

    return (
      <div
        key={key}
        {...interactiveProps}
        style={{
          position: 'absolute',
          left: `${styleCfg.x}%`,
          top: `${styleCfg.y}%`,
          width: `${styleCfg.w}%`,
          color: styleCfg.color,
          fontSize: printUnit(styleCfg.fontSize),
          fontWeight: styleCfg.bold ? 700 : 400,
          textAlign: styleCfg.align || 'left',
          lineHeight: 1.24,
          whiteSpace: 'pre-line',
          wordBreak: 'break-word',
          zIndex: 20,
          ...extraStyle,
        }}
        className={`${interactiveProps.className ?? ''} ${extraClassName ?? ''}`}
      >
        {text}
      </div>
    );
  };

  if (side === 'back') {
    const back = layout.back;
    const backBgUrl = template.backBgUrl;
    return (
      <div style={containerStyle} className="relative overflow-hidden select-none">
        <div
          style={{
            ...rootInnerStyle,
            backgroundColor: template.backBgColor || '#FFFFFF',
          }}
          className={`relative text-slate-900 overflow-hidden ${
            mode === 'preview'
              ? 'rounded-xl border border-slate-200 shadow-sm'
              : ''
          }`}
        >
          {backBgUrl && (
            <img
              src={backBgUrl}
              alt="Fondo reverso"
              referrerPolicy="no-referrer"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: '100%',
                height: '100%',
                objectFit: layout.backBg.fit,
                transform: `translate(-50%, -50%) translate(${layout.backBg.x}%, ${layout.backBg.y}%) scale(${layout.backBg.scale / 100})`,
                opacity: Math.max(0.05, Math.min(1, layout.backBg.opacity / 100)),
              }}
              className="pointer-events-none"
            />
          )}

          {/* Escudo institucional en reverso */}
          {template.backShowLogo && back.logo.visible !== false && (
            <div
              {...makeInteractiveBoxProps('logo')}
              style={{
                position: 'absolute',
                left: `${back.logo.x}%`,
                top: `${back.logo.y}%`,
                width: `${back.logo.w}%`,
                height: `${back.logo.h}%`,
                zIndex: 20,
              }}
              className={`flex items-center justify-center p-1 ${
                makeInteractiveBoxProps('logo').className ?? ''
              }`}
            >
              <img
                src={logoSrc}
                alt="Logo institucional"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-full object-contain pointer-events-none"
              />
            </div>
          )}

          {renderPositionedText(
            'title',
            back.title,
            template.backTitle || 'Credencial Universitaria · Sede Talca'
          )}

          {renderPositionedText(
            'body',
            back.body,
            template.backBodyText || ''
          )}

          {renderPositionedText(
            'rut',
            back.rut,
            `RUT ${data.displayRut || '12.345.678-9'}`,
            { fontFamily: 'var(--font-mono)' }
          )}

          {renderPositionedText(
            'footer',
            back.footer,
            template.backFooterText || ''
          )}
        </div>
      </div>
    );
  }

  // ANVERSO (FRONT)
  const front = layout.front;
  const frontBgUrl = template.frontBgUrl;

  return (
    <div style={containerStyle} className="relative overflow-hidden select-none">
      <div
        style={rootInnerStyle}
        className={`relative bg-white text-slate-900 overflow-hidden ${
          mode === 'preview'
            ? 'rounded-xl border border-slate-200 shadow-sm'
            : ''
        }`}
      >
        {/* Imagen de fondo personalizada (si existe) */}
        {frontBgUrl && (
          <img
            src={frontBgUrl}
            alt="Fondo anverso"
            referrerPolicy="no-referrer"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: '100%',
              height: '100%',
              objectFit: layout.frontBg.fit,
              transform: `translate(-50%, -50%) translate(${layout.frontBg.x}%, ${layout.frontBg.y}%) scale(${layout.frontBg.scale / 100})`,
              opacity: Math.max(0.05, Math.min(1, layout.frontBg.opacity / 100)),
            }}
            className="pointer-events-none"
          />
        )}

        {/* Banda superior institucional opcional */}
        {template.showHeaderBand && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 10,
            }}
          >
            <div
              style={{
                backgroundColor: template.primaryColor,
                paddingLeft: printUnit(14),
                paddingRight: printUnit(14),
                paddingTop: printUnit(8),
                paddingBottom: printUnit(8),
                gap: printUnit(10),
              }}
              className="flex items-center text-white"
            >
              <div
                style={{
                  width: printUnit(28),
                  height: printUnit(28),
                  borderRadius: printUnit(4),
                  padding: printUnit(2),
                }}
                className="bg-white flex items-center justify-center shrink-0 overflow-hidden"
              >
                <img
                  src={logoSrc}
                  alt="Logo institucional"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  style={{ fontSize: printUnit(10.5) }}
                  className="font-semibold leading-tight truncate tracking-tight"
                >
                  {template.institutionName}
                </p>
                <p
                  style={{
                    color: template.accentColor,
                    fontSize: printUnit(9),
                    marginTop: printUnit(2),
                  }}
                  className="font-medium leading-tight truncate brightness-125"
                >
                  {template.subtitleText}
                </p>
              </div>
            </div>
            <div
              style={{
                backgroundColor: template.accentColor,
                height: printUnit(3),
              }}
              className="w-full"
            />
          </div>
        )}

        {/* Fotografía posicionable */}
        {front.photo.visible !== false && (() => {
          const photoBorderEnabled = front.photo.borderEnabled !== false;
          const rawBorderWidth = Math.max(0.5, Math.min(8, front.photo.borderWidth ?? 1.5));
          const photoBorderColor = front.photo.borderColor || '#E2E8F0';
          return (
            <div
              {...makeInteractiveBoxProps('photo')}
              style={{
                position: 'absolute',
                left: `${front.photo.x}%`,
                top: `${front.photo.y}%`,
                width: `${front.photo.w}%`,
                height: `${front.photo.h}%`,
                borderRadius: photoBorderRadius,
                borderStyle: photoBorderEnabled ? 'solid' : 'none',
                borderWidth: photoBorderEnabled ? printUnit(rawBorderWidth) : '0px',
                borderColor: photoBorderEnabled ? photoBorderColor : 'transparent',
                backgroundColor: data.photoUrl ? 'transparent' : '#F1F5F9',
                boxSizing: 'border-box',
                overflow: 'hidden',
                zIndex: 20,
              }}
              className={`flex items-center justify-center ${
                makeInteractiveBoxProps('photo').className ?? ''
              }`}
            >
              {data.photoUrl ? (
                <img
                  src={data.photoUrl}
                  alt={data.fullName}
                  referrerPolicy="no-referrer"
                  className="block w-full h-full object-cover object-top pointer-events-none"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-400 px-2 text-center">
                  <User className="w-7 h-7 stroke-[1.5]" />
                  <span style={{ fontSize: printUnit(8) }} className="mt-1 font-medium">
                    Sin foto
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Textos posicionables del anverso */}
        {renderPositionedText(
          'fullName',
          front.fullName,
          data.fullName || 'Nombre de la Persona'
        )}

        {template.showRut &&
          renderPositionedText(
            'rut',
            front.rut,
            `RUT ${data.displayRut || '12.345.678-9'}`,
            { fontFamily: 'var(--font-mono)' }
          )}

        {template.showRole &&
          renderPositionedText(
            'role',
            front.role,
            data.role || 'Cargo / Estamento'
          )}

        {template.showCareer &&
          renderPositionedText(
            'career',
            front.career,
            data.career || 'Carrera / Programa'
          )}

        {template.showCostCenter &&
          renderPositionedText(
            'costCenter',
            front.costCenter,
            data.costCenterName || 'Centro de Costo'
          )}

        {/* Pie de credencial opcional */}
        {template.showFooterBand && (
          <div
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              zIndex: 10,
              paddingLeft: printUnit(14),
              paddingRight: printUnit(14),
              paddingTop: printUnit(4),
              paddingBottom: printUnit(4),
              fontSize: printUnit(8),
            }}
            className="bg-slate-50/95 border-t border-slate-100 flex items-center justify-between text-slate-500"
          >
            <span className="truncate">{template.footerNote}</span>
            <span
              style={{
                backgroundColor: template.primaryColor,
                width: printUnit(8),
                height: printUnit(8),
              }}
              className="rounded-xs shrink-0 ml-2"
            />
          </div>
        )}
      </div>
    </div>
  );
}
