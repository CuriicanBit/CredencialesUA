import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import {
  BackgroundStyle,
  CardLayoutConfig,
  CardTemplate,
  PositionedBoxStyle,
  PositionedTextStyle,
} from '../types.ts';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api.ts';
import {
  DEFAULT_BACKGROUND_STYLE,
  getDefaultLayoutConfig,
  readAndOptimizeCardImage,
} from '../utils/templateDefaults.ts';
import {
  BackElementKey,
  CardElementKey,
  CredentialCard,
  CredentialPreviewData,
  DEFAULT_CREST_URL,
  FrontElementKey,
} from './CredentialCard.tsx';

interface TemplateStudioViewProps {
  activeDefaultTemplate: CardTemplate;
  onDefaultTemplateChanged: () => Promise<void>;
}

const SAMPLE_CARD: CredentialPreviewData = {
  fullName: 'Tomás Felipe Fuentes Vallejos',
  displayRut: '20.519.095-3',
  role: 'Interno',
  career: 'Kinesiología',
  costCenterName: 'Facultad de Ciencias de la Salud · Talca',
  photoUrl: '/src/assets/images/demo_portrait_one_1795549032875.jpg',
};

const TEXT_COLOR_SWATCHES = [
  { label: 'Grafito oscuro', color: '#0F172A' },
  { label: 'Blanco', color: '#FFFFFF' },
  { label: 'Rojo UA', color: '#A6192E' },
  { label: 'Dorado', color: '#B48A3E' },
  { label: 'Gris medio', color: '#475569' },
];

const FRONT_ELEMENTS: { key: FrontElementKey; label: string }[] = [
  { key: 'photo', label: 'Foto' },
  { key: 'fullName', label: 'Nombre' },
  { key: 'rut', label: 'RUT' },
  { key: 'role', label: 'Cargo / Función' },
  { key: 'career', label: 'Carrera' },
  { key: 'costCenter', label: 'Centro de Costo' },
];

const BACK_ELEMENTS: { key: BackElementKey; label: string }[] = [
  { key: 'logo', label: 'Escudo' },
  { key: 'title', label: 'Título reverso' },
  { key: 'body', label: 'Texto normativo' },
  { key: 'rut', label: 'RUT reverso' },
  { key: 'footer', label: 'Pie reverso' },
];

export function TemplateStudioView({
  activeDefaultTemplate,
  onDefaultTemplateChanged,
}: TemplateStudioViewProps) {
  const [templates, setTemplates] = useState<CardTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<CardTemplate>(activeDefaultTemplate);
  const [editingSide, setEditingSide] = useState<'front' | 'back'>('front');
  const [selectedEl, setSelectedEl] = useState<CardElementKey>('fullName');

  const [saving, setSaving] = useState(false);
  const [settingDefault, setSettingDefault] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    key: CardElementKey;
    side: 'front' | 'back';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const loadTemplates = async (selectId?: number) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiGet<CardTemplate[]>('/api/templates');
      setTemplates(list);
      const chosen =
        (selectId ? list.find((t) => t.id === selectId) : null) ??
        list.find((t) => t.isDefault) ??
        list[0];
      if (chosen) {
        setDraft(chosen);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudieron cargar las plantillas.'
      );
    } finally {
      setLoading(false);
    }
  };

  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    loadTemplates();
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const flashNotice = (msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  };

  const handleSelectSide = (side: 'front' | 'back') => {
    setEditingSide(side);
    setSelectedEl(side === 'front' ? 'fullName' : 'title');
  };

  const updateLayoutElement = (
    side: 'front' | 'back',
    key: CardElementKey,
    patch: Partial<PositionedTextStyle & PositionedBoxStyle>
  ) => {
    setDraft((prev) => {
      const nextLayout: CardLayoutConfig = {
        ...prev.layoutConfig,
        front: { ...prev.layoutConfig.front },
        back: { ...prev.layoutConfig.back },
      };
      if (side === 'front' && key in nextLayout.front) {
        const fk = key as FrontElementKey;
        nextLayout.front = {
          ...nextLayout.front,
          [fk]: { ...nextLayout.front[fk], ...patch },
        };
      } else if (side === 'back' && key in nextLayout.back) {
        const bk = key as BackElementKey;
        nextLayout.back = {
          ...nextLayout.back,
          [bk]: { ...nextLayout.back[bk], ...patch },
        };
      }
      return { ...prev, layoutConfig: nextLayout };
    });
  };

  const updateBgStyle = (
    side: 'front' | 'back',
    patch: Partial<BackgroundStyle>
  ) => {
    setDraft((prev) => {
      const bgKey = side === 'front' ? 'frontBg' : 'backBg';
      return {
        ...prev,
        layoutConfig: {
          ...prev.layoutConfig,
          [bgKey]: {
            ...prev.layoutConfig[bgKey],
            ...patch,
          },
        },
      };
    });
  };

  const renderBackgroundControls = (side: 'front' | 'back') => {
    const urlField = side === 'front' ? 'frontBgUrl' : 'backBgUrl';
    const bgUrl = side === 'front' ? draft.frontBgUrl : draft.backBgUrl;
    const bgStyle =
      side === 'front' ? draft.layoutConfig.frontBg : draft.layoutConfig.backBg;

    return (
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              Imagen de fondo · {side === 'front' ? 'Anverso' : 'Reverso'}
            </p>
            <p className="text-[11px] text-slate-500">
              Pega una URL pública (se guarda solo el enlace en Neon) o sube un archivo.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {bgUrl && (
              <button
                type="button"
                onClick={() => setDraft({ ...draft, [urlField]: null })}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 hover:text-red-600 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Quitar
              </button>
            )}
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer">
              <ImageIcon className="w-3.5 h-3.5" />
              Subir archivo
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadImageField(urlField, f);
                }}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            URL de la imagen de fondo
          </label>
          <input
            type="text"
            value={bgUrl && !bgUrl.startsWith('data:') ? bgUrl : ''}
            onChange={(e) =>
              setDraft({
                ...draft,
                [urlField]: e.target.value.trim() ? e.target.value : null,
              })
            }
            placeholder={
              bgUrl?.startsWith('data:')
                ? 'Archivo local cargado (pega una URL aquí para reemplazarlo)'
                : 'https://ejemplo.cl/credencial_fondo.png'
            }
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#A6192E]"
          />
        </div>

        {bgUrl && (
          <div className="pt-2 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-white border border-slate-200 rounded-md">
                {(
                  [
                    { id: 'cover', label: 'Llenar tarjeta' },
                    { id: 'contain', label: 'Imagen completa' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => updateBgStyle(side, { fit: mode.id })}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                      bgStyle.fit === mode.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  updateBgStyle(side, { ...DEFAULT_BACKGROUND_STYLE })
                }
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restablecer encuadre
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                  <span>Opacidad / Transparencia</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {bgStyle.opacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={bgStyle.opacity}
                  onChange={(e) =>
                    updateBgStyle(side, { opacity: Number(e.target.value) })
                  }
                  className="w-full accent-[#A6192E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                  <span>Tamaño / Escala</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {bgStyle.scale}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={250}
                  step={5}
                  value={bgStyle.scale}
                  onChange={(e) =>
                    updateBgStyle(side, { scale: Number(e.target.value) })
                  }
                  className="w-full accent-[#A6192E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                  <span>Posición horizontal (X)</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {bgStyle.x > 0 ? `+${bgStyle.x}%` : `${bgStyle.x}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-80}
                  max={80}
                  step={2}
                  value={bgStyle.x}
                  onChange={(e) =>
                    updateBgStyle(side, { x: Number(e.target.value) })
                  }
                  className="w-full accent-[#A6192E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                  <span>Posición vertical (Y)</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {bgStyle.y > 0 ? `+${bgStyle.y}%` : `${bgStyle.y}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-80}
                  max={80}
                  step={2}
                  value={bgStyle.y}
                  onChange={(e) =>
                    updateBgStyle(side, { y: Number(e.target.value) })
                  }
                  className="w-full accent-[#A6192E]"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Drag & Drop directo sobre la vista previa CR80
  const handleElementPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    key: CardElementKey
  ) => {
    setSelectedEl(key);
    const current =
      editingSide === 'front'
        ? draft.layoutConfig.front[key as FrontElementKey]
        : draft.layoutConfig.back[key as BackElementKey];
    if (!current) return;

    dragStateRef.current = {
      key,
      side: editingSide,
      startX: e.clientX,
      startY: e.clientY,
      origX: current.x,
      origY: current.y,
    };
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const box = canvasRef.current;
      if (!drag || !box) return;
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const deltaXPct = ((e.clientX - drag.startX) / rect.width) * 100;
      const deltaYPct = ((e.clientY - drag.startY) / rect.height) * 100;

      const nextX = Math.max(0, Math.min(92, Math.round((drag.origX + deltaXPct) * 2) / 2));
      const nextY = Math.max(0, Math.min(92, Math.round((drag.origY + deltaYPct) * 2) / 2));
      updateLayoutElement(drag.side, drag.key, { x: nextX, y: nextY });
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handleUploadImageField = async (
    field: 'frontBgUrl' | 'backBgUrl' | 'logoUrl',
    file: File
  ) => {
    try {
      const optimized = await readAndOptimizeCardImage(
        file,
        field === 'logoUrl' ? 600 : 1280
      );
      setDraft((prev) => ({
        ...prev,
        [field]: optimized,
        // Al cargar un fondo completo, sugerimos mantener visibilidad limpia
      }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo procesar la imagen.'
      );
    }
  };

  const handleSaveChanges = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const saved = await apiPut<CardTemplate>(`/api/templates/${draft.id}`, draft);
      setDraft(saved);
      setTemplates((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      if (saved.isDefault) {
        await onDefaultTemplateChanged();
      }
      flashNotice('Cambios guardados en la plantilla.');
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo guardar la plantilla.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTemplate = async (duplicateCurrent: boolean) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const base = duplicateCurrent
        ? {
            ...draft,
            name: `${draft.name} (Copia)`,
            isDefault: false,
          }
        : {
            ...draft,
            name: `Nueva plantilla ${templates.length + 1}`,
            frontBgUrl: null,
            backBgUrl: null,
            layoutConfig: getDefaultLayoutConfig(draft.orientation),
            isDefault: false,
          };
      const created = await apiPost<CardTemplate>('/api/templates', base);
      await loadTemplates(created.id);
      flashNotice('Nueva plantilla creada.');
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo crear la plantilla.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: number) => {
    setSettingDefault(true);
    setErrorMsg(null);
    try {
      // Primero guardamos los cambios si corresponde al borrador actual
      if (id === draft.id) {
        await apiPut<CardTemplate>(`/api/templates/${draft.id}`, draft);
      }
      const updated = await apiPost<CardTemplate>(`/api/templates/${id}/set-default`);
      await loadTemplates(updated.id);
      await onDefaultTemplateChanged();
      flashNotice(`"${updated.name}" ahora es la plantilla predeterminada para secretarías.`);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo marcar como predeterminada.'
      );
    } finally {
      setSettingDefault(false);
    }
  };

  const handleDeleteTemplate = async (id: number) => {
    setErrorMsg(null);
    try {
      await apiDelete(`/api/templates/${id}`);
      await loadTemplates();
      flashNotice('Plantilla eliminada.');
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo eliminar la plantilla.'
      );
    }
  };

  const activeSideElements =
    editingSide === 'front' ? FRONT_ELEMENTS : BACK_ELEMENTS;

  const isBoxElement =
    (editingSide === 'front' && selectedEl === 'photo') ||
    (editingSide === 'back' && selectedEl === 'logo');

  const selectedConfig =
    editingSide === 'front'
      ? draft.layoutConfig.front[selectedEl as FrontElementKey]
      : draft.layoutConfig.back[selectedEl as BackElementKey];

  const isHorizontal = draft.orientation !== 'vertical';
  const canvasScale = isHorizontal ? 1.15 : 0.92;
  const previewW = (isHorizontal ? 388 : 245) * canvasScale;
  const previewH = (isHorizontal ? 245 : 388) * canvasScale;

  return (
    <div className="space-y-6">
      {/* Encabezado de Administración de Plantillas */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#A6192E] tracking-wide uppercase">
            Configuración de diseño estandarizado
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
            Estudio de Plantillas Doble Cara (CR80)
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Diseña el anverso y reverso oficial, carga imágenes de fondo y posiciona
            los textos. Solo la plantilla marcada como{' '}
            <span className="font-semibold text-slate-800">Predeterminada</span>{' '}
            estará disponible para que las secretarías impriman.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleCreateTemplate(false)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nueva plantilla
          </button>
          <button
            type="button"
            onClick={() => handleCreateTemplate(true)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplicar actual
          </button>
          <button
            type="button"
            onClick={handleSaveChanges}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Guardando...' : 'Guardar plantilla'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs font-medium flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs font-medium">
          {errorMsg}
        </div>
      )}

      {/* Selector horizontal de plantillas guardadas */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#A6192E]" />
            Plantillas guardadas ({templates.length})
          </span>
          <span className="text-xs text-slate-500">
            Haz clic en una plantilla para editarla o dejarla predeterminada
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-2">Cargando plantillas...</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {templates.map((t) => {
              const isEditing = t.id === draft.id;
              return (
                <div
                  key={t.id}
                  onClick={() => setDraft(t)}
                  className={`p-3 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                    isEditing
                      ? 'border-[#A6192E] bg-red-50/30'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {t.name}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {t.orientation === 'vertical' ? 'Vertical' : 'Horizontal'} ·{' '}
                        {t.doubleSided ? '2 caras' : '1 cara'}
                      </p>
                    </div>
                    {t.isDefault && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 shrink-0">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        Predeterminada
                      </span>
                    )}
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!t.isDefault ? (
                      <button
                        type="button"
                        onClick={() => handleSetDefault(t.id)}
                        disabled={settingDefault}
                        className="text-[11px] font-medium text-[#A6192E] hover:underline cursor-pointer"
                      >
                        Usar como predeterminada
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-700 font-medium">
                        Activa en sala
                      </span>
                    )}

                    {!t.isDefault && templates.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(t.id)}
                        title="Eliminar plantilla"
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Área principal: Lienzo interactivo izquierda + Controles derecha */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna izquierda: Lienzo interactivo Anverso / Reverso */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5 lg:sticky lg:top-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => handleSelectSide('front')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  editingSide === 'front'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Anverso (Frente)
              </button>
              <button
                type="button"
                onClick={() => handleSelectSide('back')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  editingSide === 'back'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Reverso (Contracara)
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.doubleSided}
                onChange={(e) =>
                  setDraft({ ...draft, doubleSided: e.target.checked })
                }
                className="rounded border-slate-300 text-[#A6192E]"
              />
              <span>Impresión a 2 caras</span>
            </label>
          </div>

          <div className="py-6 px-4 bg-[#F1F4F8] rounded-xl border border-slate-200/80 flex flex-col items-center justify-center min-h-[320px]">
            <div
              ref={canvasRef}
              style={{ width: `${previewW}px`, height: `${previewH}px` }}
              className="relative"
            >
              <CredentialCard
                data={SAMPLE_CARD}
                template={draft}
                side={editingSide}
                mode="preview"
                scale={canvasScale}
                interactive
                selectedElement={selectedEl}
                onElementPointerDown={handleElementPointerDown}
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-4 text-center">
              Arrastra cualquier texto, foto o escudo directamente sobre la tarjeta
              para ubicarlo donde necesites.
            </p>
          </div>

          {/* Vista en miniatura de la otra cara */}
          {draft.doubleSided && (
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  {editingSide === 'front'
                    ? 'Vista previa del Reverso (Contracara)'
                    : 'Vista previa del Anverso (Frente)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Haz clic en la miniatura para cambiar de cara
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleSelectSide(editingSide === 'front' ? 'back' : 'front')
                }
                className="cursor-pointer hover:opacity-90 transition-opacity"
              >
                <CredentialCard
                  data={SAMPLE_CARD}
                  template={draft}
                  side={editingSide === 'front' ? 'back' : 'front'}
                  mode="preview"
                  scale={isHorizontal ? 0.42 : 0.32}
                />
              </button>
            </div>
          )}
        </div>

        {/* Columna derecha: Configuración general, Fondo y Posición/Color de elementos */}
        <div className="lg:col-span-6 space-y-5">
          {/* Bloque 1: Identidad de la plantilla y formato */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                1. Propiedades de la plantilla
              </h2>
              {!draft.isDefault && (
                <button
                  type="button"
                  onClick={() => handleSetDefault(draft.id)}
                  disabled={settingDefault}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100/80 cursor-pointer whitespace-nowrap"
                >
                  <Star className="w-3.5 h-3.5" />
                  Dejar como predeterminada
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre de la plantilla
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#A6192E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Orientación CR80
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['horizontal', 'vertical'] as const).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() => {
                        const base = getDefaultLayoutConfig(ori);
                        setDraft({
                          ...draft,
                          orientation: ori,
                          layoutConfig: {
                            ...base,
                            frontBg: draft.layoutConfig.frontBg,
                            backBg: draft.layoutConfig.backBg,
                          },
                        });
                      }}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer ${
                        draft.orientation === ori
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {ori === 'horizontal' ? 'Horizontal' : 'Vertical'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Esquinas de fotografía
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'rounded', label: 'Suavizada (curva)' },
                      { id: 'square', label: 'Recta (90°)' },
                    ] as const
                  ).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setDraft({ ...draft, photoShape: sh.id })}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer ${
                        draft.photoShape === sh.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Marco alrededor de la fotografía (grosor y color) */}
              {(() => {
                const photoCfg = draft.layoutConfig.front.photo;
                const borderEnabled = photoCfg.borderEnabled !== false;
                const borderWidth = Math.max(0.5, Math.min(8, photoCfg.borderWidth ?? 1.5));
                const borderColor = photoCfg.borderColor || '#E2E8F0';
                return (
                  <div className="sm:col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          Marco de fotografía
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Sigue automáticamente las esquinas{' '}
                          {draft.photoShape === 'square' ? 'rectas (90°)' : 'suavizadas (curvas)'}.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={borderEnabled}
                          onChange={(e) =>
                            updateLayoutElement('front', 'photo', {
                              borderEnabled: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-[#A6192E]"
                        />
                        <span>Mostrar marco</span>
                      </label>
                    </div>

                    {borderEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 items-center">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                            <span>Grosor del marco</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-800">
                              {borderWidth} px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={8}
                            step={0.5}
                            value={borderWidth}
                            onChange={(e) =>
                              updateLayoutElement('front', 'photo', {
                                borderWidth: Number(e.target.value),
                              })
                            }
                            className="w-full accent-[#A6192E]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1.5">
                            Color del marco
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[
                              { label: 'Gris suave', color: '#E2E8F0' },
                              { label: 'Blanco', color: '#FFFFFF' },
                              { label: 'Rojo UA', color: '#A6192E' },
                              { label: 'Grafito', color: '#0F172A' },
                              { label: 'Dorado', color: '#B48A3E' },
                            ].map((sw) => (
                              <button
                                key={sw.color}
                                type="button"
                                onClick={() =>
                                  updateLayoutElement('front', 'photo', {
                                    borderColor: sw.color,
                                  })
                                }
                                title={sw.label}
                                className={`w-6 h-6 rounded-md border cursor-pointer ${
                                  borderColor.toLowerCase() === sw.color.toLowerCase()
                                    ? 'ring-2 ring-[#A6192E] ring-offset-1 border-slate-900'
                                    : 'border-slate-300'
                                }`}
                                style={{ backgroundColor: sw.color }}
                              />
                            ))}
                            <label className="inline-flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 rounded-md text-xs text-slate-700 cursor-pointer">
                              <input
                                type="color"
                                value={borderColor}
                                onChange={(e) =>
                                  updateLayoutElement('front', 'photo', {
                                    borderColor: e.target.value,
                                  })
                                }
                                className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                              />
                              <span className="font-mono text-[11px]">
                                {borderColor}
                              </span>
                            </label>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Bloque 2: Imagen de fondo y estructura de la cara activa */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              2. Fondo y estructura ·{' '}
              {editingSide === 'front' ? 'Anverso' : 'Reverso'}
            </h2>

            {editingSide === 'front' ? (
              <>
                {renderBackgroundControls('front')}

                {/* Mostrar bandas superior/pie */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showHeaderBand}
                      onChange={(e) =>
                        setDraft({ ...draft, showHeaderBand: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#A6192E]"
                    />
                    <span>Mostrar banda superior y logo</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showFooterBand}
                      onChange={(e) =>
                        setDraft({ ...draft, showFooterBand: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#A6192E]"
                    />
                    <span>Mostrar barra inferior (pie)</span>
                  </label>
                </div>

                {draft.showHeaderBand && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Color banda superior
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.primaryColor}
                          onChange={(e) =>
                            setDraft({ ...draft, primaryColor: e.target.value })
                          }
                          className="w-8 h-8 rounded border border-slate-200 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={draft.institutionName}
                          onChange={(e) =>
                            setDraft({ ...draft, institutionName: e.target.value })
                          }
                          placeholder="Institución"
                          className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Subtítulo y color acento
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.accentColor}
                          onChange={(e) =>
                            setDraft({ ...draft, accentColor: e.target.value })
                          }
                          className="w-8 h-8 rounded border border-slate-200 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={draft.subtitleText}
                          onChange={(e) =>
                            setDraft({ ...draft, subtitleText: e.target.value })
                          }
                          placeholder="Subtítulo"
                          className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {draft.showFooterBand && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Texto de barra inferior
                    </label>
                    <input
                      type="text"
                      value={draft.footerNote}
                      onChange={(e) =>
                        setDraft({ ...draft, footerNote: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                )}

                {/* Escudo institucional */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={draft.logoUrl || DEFAULT_CREST_URL}
                        alt="Escudo"
                        className="w-7 h-7 object-contain bg-white rounded border border-slate-200 p-0.5"
                      />
                      <span className="text-xs text-slate-600 truncate">
                        {draft.logoUrl ? 'Logo personalizado' : 'Escudo UA Talca'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {draft.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, logoUrl: null })}
                          className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          Restaurar
                        </button>
                      )}
                      <label className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50">
                        Subir logo
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadImageField('logoUrl', f);
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={
                      draft.logoUrl && !draft.logoUrl.startsWith('data:')
                        ? draft.logoUrl
                        : ''
                    }
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        logoUrl: e.target.value.trim() ? e.target.value : null,
                      })
                    }
                    placeholder="O pega URL del escudo institucional (https://...)"
                    className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                  />
                </div>
              </>
            ) : (
              <>
                {renderBackgroundControls('back')}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.backBgColor}
                      onChange={(e) =>
                        setDraft({ ...draft, backBgColor: e.target.value })
                      }
                      className="w-8 h-8 rounded border border-slate-200 cursor-pointer"
                    />
                    <span className="text-xs text-slate-700">
                      Color de fondo base del reverso
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.backShowLogo}
                      onChange={(e) =>
                        setDraft({ ...draft, backShowLogo: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#A6192E]"
                    />
                    <span>Mostrar escudo en reverso</span>
                  </label>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Título del reverso
                    </label>
                    <input
                      type="text"
                      value={draft.backTitle}
                      onChange={(e) =>
                        setDraft({ ...draft, backTitle: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Texto informativo / condiciones de uso
                    </label>
                    <textarea
                      rows={3}
                      value={draft.backBodyText}
                      onChange={(e) =>
                        setDraft({ ...draft, backBodyText: e.target.value })
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pie del reverso
                    </label>
                    <input
                      type="text"
                      value={draft.backFooterText}
                      onChange={(e) =>
                        setDraft({ ...draft, backFooterText: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Bloque 3: Posición, tamaño y color del elemento seleccionado */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                3. Posición y color de textos ({editingSide === 'front' ? 'Anverso' : 'Reverso'})
              </h2>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    layoutConfig: getDefaultLayoutConfig(draft.orientation),
                  })
                }
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restablecer posiciones
              </button>
            </div>

            {/* Selector rápido de elemento */}
            <div className="flex flex-wrap gap-1.5">
              {activeSideElements.map((item) => {
                const active = selectedEl === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelectedEl(item.key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A6192E] text-white border-[#A6192E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {selectedConfig && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Editando:{' '}
                    {activeSideElements.find((e) => e.key === selectedEl)?.label}
                  </span>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedConfig.visible !== false}
                      onChange={(e) => {
                        const visible = e.target.checked;
                        updateLayoutElement(editingSide, selectedEl, { visible });
                        // Sincroniza flags globales si es un campo del anverso
                        if (editingSide === 'front') {
                          if (selectedEl === 'rut')
                            setDraft((p) => ({ ...p, showRut: visible }));
                          if (selectedEl === 'role')
                            setDraft((p) => ({ ...p, showRole: visible }));
                          if (selectedEl === 'career')
                            setDraft((p) => ({ ...p, showCareer: visible }));
                          if (selectedEl === 'costCenter')
                            setDraft((p) => ({ ...p, showCostCenter: visible }));
                        }
                      }}
                      className="rounded border-slate-300 text-[#A6192E]"
                    />
                    <span>Visible</span>
                  </label>
                </div>

                {/* Coordenadas X, Y, Ancho (+ Alto si es caja) */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Posición X (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      step={0.5}
                      value={selectedConfig.x}
                      onChange={(e) =>
                        updateLayoutElement(editingSide, selectedEl, {
                          x: Number(e.target.value),
                        })
                      }
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Posición Y (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      step={0.5}
                      value={selectedConfig.y}
                      onChange={(e) =>
                        updateLayoutElement(editingSide, selectedEl, {
                          y: Number(e.target.value),
                        })
                      }
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Ancho (%)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      step={1}
                      value={selectedConfig.w}
                      onChange={(e) =>
                        updateLayoutElement(editingSide, selectedEl, {
                          w: Number(e.target.value),
                        })
                      }
                      className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                    />
                  </div>
                  {isBoxElement && 'h' in selectedConfig && (
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Alto (%)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={90}
                        step={1}
                        value={selectedConfig.h}
                        onChange={(e) =>
                          updateLayoutElement(editingSide, selectedEl, {
                            h: Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                      />
                    </div>
                  )}
                </div>

                {editingSide === 'front' && selectedEl === 'photo' && (
                  <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                    Marco:{' '}
                    <span className="font-medium text-slate-700">
                      {draft.layoutConfig.front.photo.borderEnabled !== false
                        ? `${
                            draft.photoShape === 'square' ? 'Recto' : 'Suavizado'
                          } · ${draft.layoutConfig.front.photo.borderWidth ?? 1.5} px`
                        : 'Sin marco'}
                    </span>{' '}
                    (configurable en el paso 1 arriba).
                  </p>
                )}

                {/* Tipografía y color si es texto */}
                {!isBoxElement && 'fontSize' in selectedConfig && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Tamaño ({selectedConfig.fontSize} px)
                        </label>
                        <input
                          type="range"
                          min={6.5}
                          max={20}
                          step={0.5}
                          value={selectedConfig.fontSize}
                          onChange={(e) =>
                            updateLayoutElement(editingSide, selectedEl, {
                              fontSize: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#A6192E]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Alineación
                        </label>
                        <div className="grid grid-cols-3 gap-1 p-0.5 bg-white border border-slate-200 rounded-md">
                          {(
                            [
                              { id: 'left', icon: AlignLeft },
                              { id: 'center', icon: AlignCenter },
                              { id: 'right', icon: AlignRight },
                            ] as const
                          ).map((al) => {
                            const Icon = al.icon;
                            return (
                              <button
                                key={al.id}
                                type="button"
                                onClick={() =>
                                  updateLayoutElement(editingSide, selectedEl, {
                                    align: al.id,
                                  })
                                }
                                className={`py-1 flex items-center justify-center rounded cursor-pointer ${
                                  (selectedConfig.align || 'left') === al.id
                                    ? 'bg-slate-900 text-white'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-1.5">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedConfig.bold)}
                            onChange={(e) =>
                              updateLayoutElement(editingSide, selectedEl, {
                                bold: e.target.checked,
                              })
                            }
                            className="rounded border-slate-300 text-[#A6192E]"
                          />
                          <span>Negrita</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1.5">
                        Color del texto
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {TEXT_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.color}
                            type="button"
                            onClick={() =>
                              updateLayoutElement(editingSide, selectedEl, {
                                color: sw.color,
                              })
                            }
                            title={sw.label}
                            className={`w-6 h-6 rounded-md border cursor-pointer ${
                              selectedConfig.color.toLowerCase() ===
                              sw.color.toLowerCase()
                                ? 'ring-2 ring-[#A6192E] ring-offset-1 border-slate-900'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: sw.color }}
                          />
                        ))}
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs text-slate-700 cursor-pointer">
                          <input
                            type="color"
                            value={selectedConfig.color}
                            onChange={(e) =>
                              updateLayoutElement(editingSide, selectedEl, {
                                color: e.target.value,
                              })
                            }
                            className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                          />
                          <span className="font-mono text-[11px]">
                            {selectedConfig.color}
                          </span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Barra inferior de guardado y confirmación directa */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {notice ? (
                <p className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{notice}</span>
                </p>
              ) : errorMsg ? (
                <p className="text-xs font-medium text-red-600">{errorMsg}</p>
              ) : (
                <p className="text-xs text-slate-500">
                  Editando: <span className="font-semibold text-slate-800">{draft.name}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!draft.isDefault && (
                <button
                  type="button"
                  onClick={() => handleSetDefault(draft.id)}
                  disabled={settingDefault || saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100/80 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Star className="w-3.5 h-3.5" />
                  {settingDefault ? 'Aplicando...' : 'Dejar predeterminada'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveChanges}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
