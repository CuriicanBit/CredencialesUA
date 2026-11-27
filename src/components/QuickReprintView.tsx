import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileDown,
  ImagePlus,
  Printer,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { CardTemplate, CostCenter, PrintedCardRecord } from '../types.ts';
import { apiGet, apiPost } from '../lib/api.ts';
import {
  GeneratedPdfResult,
  generateCredentialsCr80Pdf,
  injectPrintPageSize,
  isEmbeddedIframe,
} from '../utils/cardPdfPrint.ts';
import { CredentialCard } from './CredentialCard.tsx';

interface QuickReprintViewProps {
  template: CardTemplate;
  costCenters: CostCenter[];
  operatorDefaultName: string;
  onBatchCommitted: () => Promise<void>;
}

export function QuickReprintView({
  template,
  costCenters,
  operatorDefaultName,
  onBatchCommitted,
}: QuickReprintViewProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PrintedCardRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCard, setSelectedCard] = useState<PrintedCardRecord | null>(
    null
  );
  const [overridePhotoUrl, setOverridePhotoUrl] = useState<string | null>(null);
  const [costCenterId, setCostCenterId] = useState<number>(
    costCenters[0]?.id ?? 0
  );
  const [reprintNote, setReprintNote] = useState('Reposición rápida en sala');
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);
  const [sandboxNotice, setSandboxNotice] = useState(false);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');

  const searchReqIdRef = useRef(0);
  const didMountSearchRef = useRef(false);

  const runSearch = async (q: string) => {
    const reqId = ++searchReqIdRef.current;
    setLoading(true);
    try {
      const data = await apiGet<PrintedCardRecord[]>(
        `/api/cards/search?q=${encodeURIComponent(q)}`
      );
      if (reqId !== searchReqIdRef.current) return;
      setResults(data);
      if (data.length > 0 && !selectedCard) {
        setSelectedCard(data[0]);
        setCostCenterId(data[0].costCenterId);
      }
    } catch (err) {
      if (reqId === searchReqIdRef.current) {
        console.error('Search error:', err);
      }
    } finally {
      if (reqId === searchReqIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!didMountSearchRef.current) {
      didMountSearchRef.current = true;
      runSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      runSearch(query);
    }, 240);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const handleSelectPerson = (record: PrintedCardRecord) => {
    setSelectedCard(record);
    setCostCenterId(record.costCenterId);
    setOverridePhotoUrl(null);
    setSavedSuccess(false);
    setErrorMsg(null);
  };

  const handleDownloadSinglePdf = async () => {
    if (!selectedCard) return;
    setGeneratingPdf(true);
    setErrorMsg(null);
    try {
      if (generatedPdf?.blobUrl) {
        URL.revokeObjectURL(generatedPdf.blobUrl);
      }
      const result = await generateCredentialsCr80Pdf(
        [
          {
            fullName: selectedCard.fullName,
            displayRut: selectedCard.displayRut,
            career: selectedCard.career,
            role: selectedCard.role,
            costCenterName: selectedCard.costCenterName,
            photoUrl: overridePhotoUrl,
          },
        ],
        template,
        `reimpresion_${selectedCard.normalizedRut}`
      );
      setGeneratedPdf(result);
    } catch (err) {
      console.error('Error al generar PDF CR80:', err);
      setErrorMsg('No se pudo generar el archivo PDF CR80.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePrintSingle = async () => {
    if (!selectedCard) return;
    const isVert = template.orientation === 'vertical';
    if (isEmbeddedIframe()) {
      setSandboxNotice(true);
      await handleDownloadSinglePdf();
      return;
    }
    injectPrintPageSize(isVert ? '54mm 85.6mm' : '85.6mm 54mm');
    window.print();
  };

  const handleRegisterReprint = async () => {
    if (!selectedCard) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiPost('/api/batches', {
        costCenterId: costCenterId || selectedCard.costCenterId,
        templateId: template.id,
        operatorName: operatorDefaultName,
        notes: reprintNote,
        deductSupplies: true,
        cards: [
          {
            fullName: selectedCard.fullName,
            displayRut: selectedCard.displayRut,
            normalizedRut: selectedCard.normalizedRut,
            career: selectedCard.career,
            role: selectedCard.role,
            costCenterName: selectedCard.costCenterName,
            hasPhoto: Boolean(overridePhotoUrl) || selectedCard.hasPhoto,
            emissionType: 'replacement',
          },
        ],
      });
      setSavedSuccess(true);
      await onBatchCommitted();
      await runSearch(query);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo registrar la reposición.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="no-print space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Búsqueda rápida y reimpresión unitaria
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Encuentra a cualquier persona por RUT o nombre para reimprimir su
            credencial en segundos sin necesidad de volver a cargar el archivo Excel.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Lista de búsqueda */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(query);
              }}
              className="p-4 border-b border-slate-200 flex items-center gap-3"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar por nombre, apellido, RUT (con o sin puntos) o carrera..."
                  className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#0F2942]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Buscar
              </button>
            </form>

            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {loading ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Buscando historial de credenciales...
                </div>
              ) : results.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No se encontraron credenciales emitidas para esta búsqueda.
                </div>
              ) : (
                results.map((row) => {
                  const active = selectedCard?.id === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => handleSelectPerson(row)}
                      className={`w-full text-left px-5 py-3.5 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                        active ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {row.fullName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          <span className="font-mono tabular-nums text-slate-700">
                            {row.displayRut}
                          </span>
                          {' · '}
                          {row.career}
                          {' · '}
                          {row.costCenterName}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-medium text-slate-700">
                          {row.emissionType === 'replacement'
                            ? 'Reposición'
                            : 'Primera emisión'}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {new Date(row.createdAt).toLocaleDateString('es-CL')}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Vista previa y reimpresión */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            {selectedCard ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Reimpresión individual
                    </h2>
                    <p className="text-xs text-slate-500">
                      Se registrará como reposición en el Centro de Costo
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/70 rounded-lg cursor-pointer whitespace-nowrap shrink-0">
                    <ImagePlus className="w-3.5 h-3.5" />
                    Adjuntar foto
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setOverridePhotoUrl(URL.createObjectURL(f));
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="py-5 px-4 bg-[#F1F4F8] rounded-xl border border-slate-200/80 flex flex-col items-center justify-center w-full gap-3">
                    {template.doubleSided && (
                      <div className="flex items-center gap-1 p-1 bg-white/80 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setPreviewSide('front')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            previewSide === 'front'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          Anverso
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewSide('back')}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            previewSide === 'back'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          Reverso
                        </button>
                      </div>
                    )}
                    <CredentialCard
                      data={{
                        fullName: selectedCard.fullName,
                        displayRut: selectedCard.displayRut,
                        career: selectedCard.career,
                        role: selectedCard.role,
                        costCenterName: selectedCard.costCenterName,
                        photoUrl: overridePhotoUrl,
                      }}
                      template={template}
                      side={previewSide}
                      mode="preview"
                      scale={0.92}
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Centro de Costo imputado
                    </label>
                    <select
                      value={costCenterId}
                      onChange={(e) => setCostCenterId(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    >
                      {costCenters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Motivo de reposición
                    </label>
                    <input
                      type="text"
                      value={reprintNote}
                      onChange={(e) => setReprintNote(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    {errorMsg}
                  </p>
                )}

                {savedSuccess && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 font-medium">
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Reposición registrada y descontada del inventario.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handlePrintSingle}
                    disabled={generatingPdf}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200/70 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4" />
                    {generatingPdf ? 'Generando PDF...' : 'Imprimir 1 tarjeta'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRegisterReprint}
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#A6192E] hover:bg-[#8B1426] disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {saving ? 'Registrando...' : 'Registrar reposición'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadSinglePdf}
                  disabled={generatingPdf}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Descargar PDF CR80 individual
                </button>

                {(generatedPdf || sandboxNotice) && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                    {generatedPdf && (
                      <p className="font-medium text-slate-900">
                        PDF listo:{' '}
                        <a
                          href={generatedPdf.blobUrl}
                          download={generatedPdf.filename}
                          className="text-[#A6192E] underline"
                        >
                          {generatedPdf.filename}
                        </a>
                      </p>
                    )}
                    {sandboxNotice && (
                      <p>
                        Vista previa integrada: se descargó el PDF CR80. Para imprimir directo,{' '}
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#A6192E] underline font-medium"
                        >
                          abre en pestaña directa
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        .
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="py-16 text-center text-sm text-slate-500">
                Selecciona una persona de la lista para previsualizar y reimprimir su
                credencial.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Impresión 1 tarjeta (Anverso + Reverso si es 2 caras) */}
      {selectedCard && (
        <div className="hidden print-only-sheet">
          <div className="zebra-card-page">
            <CredentialCard
              data={{
                fullName: selectedCard.fullName,
                displayRut: selectedCard.displayRut,
                career: selectedCard.career,
                role: selectedCard.role,
                costCenterName: selectedCard.costCenterName,
                photoUrl: overridePhotoUrl,
              }}
              template={template}
              side="front"
              mode="print"
            />
          </div>
          {template.doubleSided && (
            <div className="zebra-card-page">
              <CredentialCard
                data={{
                  fullName: selectedCard.fullName,
                  displayRut: selectedCard.displayRut,
                  career: selectedCard.career,
                  role: selectedCard.role,
                  costCenterName: selectedCard.costCenterName,
                  photoUrl: overridePhotoUrl,
                }}
                template={template}
                side="back"
                mode="print"
              />
            </div>
          )}
        </div>
      )}
    </>
  );
}
