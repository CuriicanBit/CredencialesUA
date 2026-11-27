import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  ImagePlus,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  CardTemplate,
  CostCenter,
  CredentialDraft,
  DuplicateInfo,
  EmissionType,
  SupplyItem,
} from '../types.ts';
import {
  ColumnMapping,
  SpreadsheetPresetId,
  detectColumnMapping,
  extractFileBasename,
  formatRutDisplay,
  normalizeRut,
  toSpanishTitleCase,
} from '../utils/rut.ts';
import { apiPost } from '../lib/api.ts';
import {
  GeneratedPdfResult,
  generateCredentialsCr80Pdf,
  injectPrintPageSize,
  isEmbeddedIframe,
} from '../utils/cardPdfPrint.ts';
import { CredentialCard } from './CredentialCard.tsx';

interface BatchWizardProps {
  template: CardTemplate;
  costCenters: CostCenter[];
  supplies: SupplyItem[];
  operatorDefaultName: string;
  onBatchCommitted: () => Promise<void>;
  onGoToReports: () => void;
}

type WizardStep = 1 | 2 | 3;
type FilterTab = 'all' | 'ready' | 'missing_photo' | 'duplicates';

export function BatchWizard({
  template,
  costCenters,
  supplies,
  operatorDefaultName,
  onBatchCommitted,
  onGoToReports,
}: BatchWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);

  // Step 1: Files & Parsing
  const [excelFileName, setExcelFileName] = useState<string | null>(null);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    firstName: '',
    lastName: '',
    rut: '',
    career: '',
    role: '',
    costCenter: '',
    photoRef: '',
  });
  const [detectedPreset, setDetectedPreset] =
    useState<SpreadsheetPresetId>('custom');
  const [showColumnMapper, setShowColumnMapper] = useState(false);

  // Photo lookup maps: normalizedRut -> { url, fileName } and basename -> { url, fileName }
  const [photoMap, setPhotoMap] = useState<
    Record<string, { url: string; fileName: string }>
  >({});
  const [photoBasenameMap, setPhotoBasenameMap] = useState<
    Record<string, { url: string; fileName: string }>
  >({});
  const [photoCount, setPhotoCount] = useState(0);

  // Parsed drafts + duplicate metadata
  const [drafts, setDrafts] = useState<CredentialDraft[]>([]);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);

  // Step 2: Review (solo lectura de plantilla predeterminada)
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');

  // Step 3: Print & Commit
  const [selectedCostCenterId, setSelectedCostCenterId] = useState<number>(
    costCenters[0]?.id ?? 0
  );
  const [operatorName, setOperatorName] = useState(operatorDefaultName);
  const [batchNotes, setBatchNotes] = useState('');
  const [deductSupplies, setDeductSupplies] = useState(true);
  const [pvcSupplyId, setPvcSupplyId] = useState<number>(
    supplies.find((s) => s.category === 'pvc_cards')?.id ?? 0
  );
  const [ribbonSupplyId, setRibbonSupplyId] = useState<number>(
    supplies.find((s) => s.category === 'zebra_ribbon')?.id ?? 0
  );
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [committedBatchId, setCommittedBatchId] = useState<number | null>(null);
  const [committedCount, setCommittedCount] = useState<number>(0);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);
  const [sandboxNotice, setSandboxNotice] = useState(false);

  // Keep default costCenterId / supplies synced when loaded
  React.useEffect(() => {
    if (!selectedCostCenterId && costCenters.length > 0) {
      setSelectedCostCenterId(costCenters[0].id);
    }
  }, [costCenters, selectedCostCenterId]);

  React.useEffect(() => {
    if (!pvcSupplyId) {
      const found = supplies.find((s) => s.category === 'pvc_cards');
      if (found) setPvcSupplyId(found.id);
    }
    if (!ribbonSupplyId) {
      const found = supplies.find((s) => s.category === 'zebra_ribbon');
      if (found) setRibbonSupplyId(found.id);
    }
  }, [supplies, pvcSupplyId, ribbonSupplyId]);

  const buildDrafts = async (
    rows: Record<string, unknown>[],
    colMap: ColumnMapping,
    photosByRut: Record<string, { url: string; fileName: string }>,
    photosByName: Record<string, { url: string; fileName: string }>
  ) => {
    const built: CredentialDraft[] = rows
      .map((row, idx): CredentialDraft | null => {
        const rawRut = String(row[colMap.rut] ?? '').trim();
        const normRut = normalizeRut(rawRut);
        const firstPart = colMap.firstName
          ? String(row[colMap.firstName] ?? '').trim()
          : '';
        const lastPart = colMap.lastName
          ? String(row[colMap.lastName] ?? '').trim()
          : '';
        const combinedName = [firstPart, lastPart].filter(Boolean).join(' ').trim();
        if (!combinedName && !normRut) return null;

        const rawPhotoRef = colMap.photoRef
          ? String(row[colMap.photoRef] ?? '').trim()
          : '';
        const photoBase = extractFileBasename(rawPhotoRef);
        const photoRefRut = photoBase ? normalizeRut(photoBase) : '';

        const photoEntry =
          (photoBase ? photosByName[photoBase] : undefined) ||
          (photoRefRut ? photosByRut[photoRefRut] : undefined) ||
          (normRut ? photosByRut[normRut] : undefined);

        return {
          id: `draft-${idx}-${normRut || idx}`,
          fullName: combinedName || 'Sin nombre registrado',
          displayRut: normRut ? formatRutDisplay(normRut) : rawRut || 'Sin RUT',
          normalizedRut: normRut,
          career: colMap.career ? String(row[colMap.career] ?? '').trim() : '',
          role: colMap.role ? String(row[colMap.role] ?? '').trim() : 'Titular',
          costCenterName: colMap.costCenter
            ? String(row[colMap.costCenter] ?? '').trim()
            : '',
          photoUrl: photoEntry?.url ?? null,
          photoFileName: photoEntry?.fileName ?? null,
          photoRefName: photoBase || null,
          selected: true,
          emissionType: 'first_issue',
          duplicateInfo: null,
        };
      })
      .filter((d): d is CredentialDraft => d !== null);

    setDrafts(built);
    if (built.length > 0) {
      setActiveCardId(built[0].id);
    }

    // Intentar auto-seleccionar el Centro de Costo según columna Centro de Costo o CarreraOFacultad
    const firstHint =
      built.find((b) => b.costCenterName)?.costCenterName ||
      built.find((b) => b.career)?.career;
    if (firstHint && costCenters.length > 0) {
      const normHint = firstHint
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const matchedCc = costCenters.find((c) => {
        const cName = c.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const cCareer = c.careerName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return (
          cName.includes(normHint) ||
          cCareer.includes(normHint) ||
          normHint.includes(cCareer) ||
          c.code.toLowerCase() === normHint
        );
      });
      if (matchedCc) {
        setSelectedCostCenterId(matchedCc.id);
      }
    }

    // Consultar duplicados en PostgreSQL por RUT normalizado
    const rutsToCheck = built.map((b) => b.normalizedRut).filter(Boolean);
    if (rutsToCheck.length > 0) {
      setCheckingDuplicates(true);
      try {
        const res = await apiPost<{ duplicates: Record<string, DuplicateInfo> }>(
          '/api/cards/check-duplicates',
          { ruts: rutsToCheck }
        );
        setDrafts((prev) =>
          prev.map((item) => {
            const dup = res.duplicates[item.normalizedRut] ?? null;
            return {
              ...item,
              duplicateInfo: dup,
              emissionType: dup ? 'replacement' : item.emissionType,
            };
          })
        );
      } catch (err) {
        console.error('Error checking duplicates:', err);
      } finally {
        setCheckingDuplicates(false);
      }
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelFileName(file.name);
    setCommittedBatchId(null);

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
    });

    if (jsonRows.length === 0) {
      setRawHeaders([]);
      setRawRows([]);
      setDrafts([]);
      return;
    }

    const headers = Object.keys(jsonRows[0]);
    const { mapping: detected, preset } = detectColumnMapping(headers);
    setRawHeaders(headers);
    setRawRows(jsonRows);
    setMapping(detected);
    setDetectedPreset(preset);

    if (!detected.firstName || !detected.rut) {
      setShowColumnMapper(true);
    } else {
      setShowColumnMapper(false);
    }

    await buildDrafts(jsonRows, detected, photoMap, photoBasenameMap);
  };

  const handlePhotosUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const nextRutMap: Record<string, { url: string; fileName: string }> = {
      ...photoMap,
    };
    const nextNameMap: Record<string, { url: string; fileName: string }> = {
      ...photoBasenameMap,
    };

    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const baseLower = file.name.trim().toLowerCase();
      nextNameMap[baseLower] = { url: objectUrl, fileName: file.name };

      const norm = normalizeRut(file.name);
      if (norm) {
        nextRutMap[norm] = { url: objectUrl, fileName: file.name };
      }
    });

    setPhotoMap(nextRutMap);
    setPhotoBasenameMap(nextNameMap);
    setPhotoCount(Object.keys(nextNameMap).length);

    if (drafts.length > 0) {
      setDrafts((prev) =>
        prev.map((item) => {
          const refRut = item.photoRefName ? normalizeRut(item.photoRefName) : '';
          const matched =
            (item.photoRefName ? nextNameMap[item.photoRefName] : undefined) ||
            (refRut ? nextRutMap[refRut] : undefined) ||
            nextRutMap[item.normalizedRut];

          if (matched) {
            return {
              ...item,
              photoUrl: matched.url,
              photoFileName: matched.fileName,
            };
          }
          return item;
        })
      );
    }
  };

  const handleLoadDemoBatch = async () => {
    setCommittedBatchId(null);
    setExcelFileName('nomina_secretarias_kinesiologia_demo.xlsx');
    const demoPhotosByRut: Record<string, { url: string; fileName: string }> = {
      '204518903': {
        url: '/src/assets/images/demo_portrait_one_1795549032875.jpg',
        fileName: '204518903.JPG',
      },
      '149081227': {
        url: '/src/assets/images/demo_portrait_two_1795549032775.jpg',
        fileName: '149081227.JPG',
      },
      '207891234': {
        url: '/src/assets/images/demo_portrait_three_1795549033380.jpg',
        fileName: '207891234.JPG',
      },
    };
    const demoPhotosByName: Record<string, { url: string; fileName: string }> = {
      '204518903.jpg': demoPhotosByRut['204518903'],
      '149081227.jpg': demoPhotosByRut['149081227'],
      '207891234.jpg': demoPhotosByRut['207891234'],
    };

    // Formato clásico popularizado por las secretarías (Nombre, Apellidos, Rut, Funcion, CarreraOFacultad, RutaFoto)
    const demoRows: Record<string, unknown>[] = [
      {
        Nombre: 'VALENTINA PAZ',
        Apellidos: 'ROJAS MORALES',
        Rut: '20.451.890-3',
        Funcion: 'ESTUDIANTE',
        CarreraOFacultad: 'INGENIERÍA CIVIL INFORMÁTICA',
        RutaFoto: '204518903.JPG',
      },
      {
        Nombre: 'RODRIGO ALEJANDRO',
        Apellidos: 'PÉREZ TAPIA',
        Rut: '14.908.122-7',
        Funcion: 'DOCENTE TITULAR',
        CarreraOFacultad: 'INGENIERÍA CIVIL INFORMÁTICA',
        RutaFoto: '149081227.JPG',
      },
      {
        Nombre: 'FRANCISCA BELÉN',
        Apellidos: 'CONTRERAS DÍAZ',
        Rut: '20.789.123-4',
        Funcion: 'INTERNA',
        CarreraOFacultad: 'KINESIOLOGÍA',
        RutaFoto: '207891234.JPG',
      },
      {
        Nombre: 'TOMÁS FELIPE',
        Apellidos: 'FUENTES VALLEJOS',
        Rut: '20.519.095-3',
        Funcion: 'INTERNO',
        CarreraOFacultad: 'KINESIOLOGÍA',
        RutaFoto: '205190953.JPG',
      },
    ];

    const headers = Object.keys(demoRows[0]);
    const { mapping: detected, preset } = detectColumnMapping(headers);
    setRawHeaders(headers);
    setRawRows(demoRows);
    setMapping(detected);
    setDetectedPreset(preset);
    setPhotoMap(demoPhotosByRut);
    setPhotoBasenameMap(demoPhotosByName);
    setPhotoCount(Object.keys(demoPhotosByName).length);
    await buildDrafts(demoRows, detected, demoPhotosByRut, demoPhotosByName);
  };

  const handleDownloadSampleExcel = () => {
    const defaultCcCode = costCenters[0]?.code || 'TAL-SAL-02';
    const sampleData = [
      {
        NombreCompleto: 'Tomás Felipe Fuentes Vallejos',
        Rut: '20.519.095-3',
        Funcion: 'Interno',
        Carrera: 'Kinesiología',
        CentroDeCosto: defaultCcCode,
      },
      {
        NombreCompleto: 'Javiera Antonia Caroca Cerda',
        Rut: '21.370.301-3',
        Funcion: 'Interna',
        Carrera: 'Kinesiología',
        CentroDeCosto: defaultCcCode,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);

    const instructionsData = [
      {
        Campo: 'NombreCompleto',
        Descripcion: 'Nombres y apellidos juntos en formato legible (ej: Tomás Felipe Fuentes Vallejos).',
      },
      {
        Campo: 'Rut',
        Descripcion: 'RUT con o sin puntos y guión. Las fotos .jpg se cruzan automáticamente por RUT.',
      },
      {
        Campo: 'Funcion',
        Descripcion: 'Rol o cargo en la credencial (ej: Estudiante, Interno, Interna, Docente, Administrativo).',
      },
      {
        Campo: 'Carrera',
        Descripcion: 'Carrera, facultad o unidad a mostrar en la credencial.',
      },
      {
        Campo: 'CentroDeCosto',
        Descripcion: 'Código o nombre del Centro de Costo de Sede Talca (ver códigos activos abajo).',
      },
      ...costCenters.map((c) => ({
        Campo: `Código ${c.code}`,
        Descripcion: `${c.name} (${c.careerName})`,
      })),
    ];
    const wsGuide = XLSX.utils.json_to_sheet(instructionsData);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Nomina_Optima');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Instrucciones_y_Centros');
    XLSX.writeFile(wb, 'plantilla_optima_ua_talca.xlsx');
  };

  const handleSinglePhotoAttach = (draftId: string, file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? { ...d, photoUrl: objectUrl, photoFileName: file.name }
          : d
      )
    );
    setActiveCardId(draftId);
  };

  const handleMappingChange = async (
    field: keyof ColumnMapping,
    headerName: string
  ) => {
    const next = { ...mapping, [field]: headerName };
    setMapping(next);
    setDetectedPreset('custom');
    if (rawRows.length > 0) {
      await buildDrafts(rawRows, next, photoMap, photoBasenameMap);
    }
  };

  const handleNormalizeAllTitleCase = () => {
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        fullName: toSpanishTitleCase(d.fullName),
        career: toSpanishTitleCase(d.career),
        role: toSpanishTitleCase(d.role),
      }))
    );
  };

  // Summary metrics
  const stats = useMemo(() => {
    const total = drafts.length;
    const withPhoto = drafts.filter((d) => Boolean(d.photoUrl)).length;
    const missingPhoto = total - withPhoto;
    const duplicates = drafts.filter((d) => Boolean(d.duplicateInfo)).length;
    const selected = drafts.filter((d) => d.selected).length;
    return { total, withPhoto, missingPhoto, duplicates, selected };
  }, [drafts]);

  const filteredDrafts = useMemo(() => {
    return drafts.filter((item) => {
      if (filterTab === 'ready' && !item.photoUrl) return false;
      if (filterTab === 'missing_photo' && item.photoUrl) return false;
      if (filterTab === 'duplicates' && !item.duplicateInfo) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const normQ = normalizeRut(searchTerm);
        const matchText =
          item.fullName.toLowerCase().includes(q) ||
          item.displayRut.toLowerCase().includes(q) ||
          (normQ && item.normalizedRut.includes(normQ)) ||
          item.career.toLowerCase().includes(q);
        if (!matchText) return false;
      }
      return true;
    });
  }, [drafts, filterTab, searchTerm]);

  const selectedCards = useMemo(
    () => drafts.filter((d) => d.selected),
    [drafts]
  );

  const activeCard = useMemo(
    () =>
      drafts.find((d) => d.id === activeCardId) ??
      filteredDrafts[0] ??
      drafts[0] ??
      null,
    [drafts, activeCardId, filteredDrafts]
  );

  const selectedCenter = costCenters.find((c) => c.id === selectedCostCenterId);
  const selectedPvc = supplies.find((s) => s.id === pvcSupplyId);
  const selectedRibbon = supplies.find((s) => s.id === ribbonSupplyId);

  const handleDownloadCr80Pdf = async () => {
    if (selectedCards.length === 0) return;
    setGeneratingPdf(true);
    setCommitError(null);
    try {
      if (generatedPdf?.blobUrl) {
        URL.revokeObjectURL(generatedPdf.blobUrl);
      }
      const cardsPayload = selectedCards.map((c) => ({
        fullName: c.fullName,
        displayRut: c.displayRut,
        career: c.career || selectedCenter?.careerName || '',
        role: c.role,
        costCenterName: c.costCenterName || selectedCenter?.name || '',
        photoUrl: c.photoUrl,
      }));
      const result = await generateCredentialsCr80Pdf(cardsPayload, template);
      setGeneratedPdf(result);
    } catch (error) {
      console.error('Error al generar PDF CR80:', error);
      setCommitError('No se pudo generar el archivo PDF CR80.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePrintCards = async () => {
    const isVert = template.orientation === 'vertical';
    if (isEmbeddedIframe()) {
      setSandboxNotice(true);
      await handleDownloadCr80Pdf();
      return;
    }
    injectPrintPageSize(isVert ? '54mm 85.6mm' : '85.6mm 54mm');
    window.print();
  };

  const handleCommitBatch = async () => {
    setCommitError(null);
    if (!selectedCostCenterId) {
      setCommitError('Selecciona un Centro de Costo para imputar este lote.');
      return;
    }
    if (selectedCards.length === 0) {
      setCommitError('Debes seleccionar al menos una tarjeta para registrar.');
      return;
    }

    setCommitting(true);
    try {
      const created = await apiPost<{ id: number; totalCards: number }>(
        '/api/batches',
        {
          costCenterId: selectedCostCenterId,
          templateId: template.id,
          operatorName,
          notes: batchNotes,
          deductSupplies,
          pvcSupplyId: pvcSupplyId || undefined,
          ribbonSupplyId: ribbonSupplyId || undefined,
          cards: selectedCards.map((c) => ({
            fullName: c.fullName,
            displayRut: c.displayRut,
            normalizedRut: c.normalizedRut,
            career: c.career || selectedCenter?.careerName || '',
            role: c.role || 'Titular',
            costCenterName:
              c.costCenterName || selectedCenter?.name || 'Centro de Costo',
            hasPhoto: Boolean(c.photoUrl),
            emissionType: c.emissionType,
          })),
        }
      );

      setCommittedBatchId(created.id);
      setCommittedCount(created.totalCards);
      await onBatchCommitted();
    } catch (error: unknown) {
      setCommitError(
        error instanceof Error
          ? error.message
          : 'No se pudo registrar el lote de impresión.'
      );
    } finally {
      setCommitting(false);
    }
  };

  const resetWizard = () => {
    if (generatedPdf?.blobUrl) {
      URL.revokeObjectURL(generatedPdf.blobUrl);
    }
    setStep(1);
    setExcelFileName(null);
    setRawHeaders([]);
    setRawRows([]);
    setDrafts([]);
    setPhotoMap({});
    setPhotoBasenameMap({});
    setPhotoCount(0);
    setDetectedPreset('custom');
    setShowColumnMapper(false);
    setCommittedBatchId(null);
    setBatchNotes('');
    setCommitError(null);
    setGeneratedPdf(null);
    setSandboxNotice(false);
  };

  return (
    <>
      <div className="no-print space-y-6">
        {/* Indicador paso a paso limpio y humano */}
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-2 sm:gap-6 overflow-x-auto">
              {[
                { num: 1 as WizardStep, title: '1. Cargar Excel y Fotos' },
                { num: 2 as WizardStep, title: '2. Revisar nómina' },
                { num: 3 as WizardStep, title: '3. Imprimir y Registrar' },
              ].map((s, idx) => {
                const isActive = step === s.num;
                const isDone = step > s.num || (s.num === 3 && committedBatchId !== null);
                const canClick =
                  s.num === 1 || (s.num >= 2 && drafts.length > 0);
                return (
                  <React.Fragment key={s.num}>
                    <button
                      type="button"
                      disabled={!canClick}
                      onClick={() => canClick && setStep(s.num)}
                      className={`inline-flex items-center gap-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isActive
                          ? 'text-[#A6192E] font-semibold'
                          : isDone
                          ? 'text-emerald-700'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-semibold tabular-nums ${
                          isActive
                            ? 'bg-[#A6192E] text-white'
                            : isDone
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.num}
                      </span>
                      <span>{s.title}</span>
                    </button>
                    {idx < 2 && (
                      <div className="hidden sm:block w-8 h-px bg-slate-200 shrink-0" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {drafts.length > 0 && (
              <div className="text-xs text-slate-600 flex items-center gap-2 whitespace-nowrap shrink-0 tabular-nums">
                <span>{stats.withPhoto} con foto</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    stats.missingPhoto > 0 ? 'text-amber-700 font-medium' : ''
                  }
                >
                  {stats.missingPhoto} sin foto
                </span>
                {stats.duplicates > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">
                      {stats.duplicates} ya emitidas antes
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* PASO 1: CARGAR EXCEL Y FOTOS */}
        {step === 1 && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
                  Prepara un nuevo lote de credenciales
                </h1>
                <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                  Selecciona la nómina desde tu pendrive o equipo y la carpeta de
                  fotografías nombradas con el RUT. El cruce es automático, sin
                  importar puntos ni guiones.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadSampleExcel}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Planilla óptima (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleLoadDemoBatch}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#A6192E] bg-slate-100 hover:bg-slate-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Cargar lote de demostración
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* Tarjeta A: Excel / CSV */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Paso 1A · Nómina de personas
                      </p>
                      <h2 className="text-lg font-semibold text-slate-900 mt-1">
                        Archivo Excel o CSV
                      </h2>
                    </div>
                    <FileSpreadsheet className="w-6 h-6 text-[#A6192E] shrink-0" />
                  </div>
                  <p className="text-sm text-slate-600 mt-2">
                    Pre-mapeado para la planilla clásica de secretarías (
                    <span className="font-mono text-xs text-slate-800">
                      Nombre, Apellidos, Rut, Funcion, CarreraOFacultad, RutaFoto
                    </span>
                    ) y para la nueva{' '}
                    <span className="font-medium text-slate-800">
                      Planilla óptima UA Talca
                    </span>
                    .
                  </p>
                </div>

                <label className="mt-6 flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-xl p-8 bg-slate-50/70 hover:bg-slate-100/70 hover:border-[#A6192E] transition-colors cursor-pointer text-center">
                  <FileSpreadsheet className="w-8 h-8 text-slate-500 mb-2" />
                  <span className="text-sm font-medium text-slate-900">
                    {excelFileName
                      ? excelFileName
                      : 'Haz clic para seleccionar archivo Excel'}
                  </span>
                  <span className="text-xs text-slate-500 mt-1">
                    {drafts.length > 0
                      ? `${drafts.length} registros leídos correctamente`
                      : 'Desde tu pendrive, carpeta Descargas o Escritorio'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelUpload}
                    className="hidden"
                  />
                </label>

                {rawHeaders.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 truncate">
                      {detectedPreset === 'classic_secretaries'
                        ? 'Formato detectado: Planilla clásica de secretarías'
                        : detectedPreset === 'optimal_ua'
                        ? 'Formato detectado: Planilla óptima UA Talca'
                        : `Columnas: ${mapping.firstName || '—'} · ${mapping.rut || '—'}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowColumnMapper((v) => !v)}
                      className="inline-flex items-center gap-1 text-[#A6192E] font-medium hover:underline cursor-pointer whitespace-nowrap shrink-0 ml-2"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {showColumnMapper ? 'Ocultar mapeo' : 'Ajustar columnas'}
                    </button>
                  </div>
                )}

                {showColumnMapper && rawHeaders.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'firstName', label: 'Nombre (o Nombre completo)' },
                        { key: 'lastName', label: 'Apellidos (si viene separado)' },
                        { key: 'rut', label: 'RUT / Identificador' },
                        { key: 'role', label: 'Función / Cargo' },
                        { key: 'career', label: 'Carrera o Facultad' },
                        { key: 'costCenter', label: 'Centro de Costo (opcional)' },
                        { key: 'photoRef', label: 'RutaFoto (opcional)' },
                      ] as const
                    ).map((f) => (
                      <div key={f.key}>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {f.label}
                        </label>
                        <select
                          value={mapping[f.key]}
                          onChange={(e) =>
                            handleMappingChange(f.key, e.target.value)
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#A6192E]"
                        >
                          <option value="">— No incluida —</option>
                          {rawHeaders.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Tarjeta B: Carpeta o fotos JPG */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Paso 1B · Carpeta de fotografías
                      </p>
                      <h2 className="text-lg font-semibold text-slate-900 mt-1">
                        Fotos en formato .jpg
                      </h2>
                    </div>
                    <FolderOpen className="w-6 h-6 text-[#0F2942] shrink-0" />
                  </div>
                  <p className="text-sm text-slate-600 mt-2">
                    Cada fotografía debe llevar el RUT como nombre de archivo.
                    Ejemplos compatibles:{' '}
                    <span className="font-mono text-xs text-slate-800">
                      18456789-k.jpg
                    </span>{' '}
                    o{' '}
                    <span className="font-mono text-xs text-slate-800">
                      18.456.789-K.jpg
                    </span>
                    .
                  </p>
                </div>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-xl p-6 bg-slate-50/70 hover:bg-slate-100/70 hover:border-[#0F2942] transition-colors cursor-pointer text-center">
                    <FolderOpen className="w-7 h-7 text-slate-500 mb-2" />
                    <span className="text-sm font-medium text-slate-900">
                      Seleccionar carpeta completa
                    </span>
                    <span className="text-xs text-slate-500 mt-1">
                      Carga todas las fotos de una vez
                    </span>
                    <input
                      type="file"
                      // @ts-expect-error webkitdirectory es estándar en Chromium/Edge de escritorio
                      webkitdirectory=""
                      directory=""
                      multiple
                      accept="image/*"
                      onChange={handlePhotosUpload}
                      className="hidden"
                    />
                  </label>

                  <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-xl p-6 bg-slate-50/70 hover:bg-slate-100/70 hover:border-[#0F2942] transition-colors cursor-pointer text-center">
                    <ImagePlus className="w-7 h-7 text-slate-500 mb-2" />
                    <span className="text-sm font-medium text-slate-900">
                      Seleccionar archivos .jpg
                    </span>
                    <span className="text-xs text-slate-500 mt-1">
                      Elige una o varias imágenes
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/jpg,image/png"
                      onChange={handlePhotosUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span className="tabular-nums">
                    {photoCount > 0
                      ? `${photoCount} fotografías indexadas por RUT`
                      : 'Aún no se han cargado fotografías'}
                  </span>
                  {photoCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoMap({});
                        setPhotoBasenameMap({});
                        setPhotoCount(0);
                        setDrafts((prev) =>
                          prev.map((d) => ({
                            ...d,
                            photoUrl: null,
                            photoFileName: null,
                          }))
                        );
                      }}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Limpiar fotos
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Barra de resultado de cruce y avance al Paso 2 */}
            {drafts.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Cruce completado: {stats.withPhoto} tarjetas listas{' '}
                      {stats.missingPhoto > 0
                        ? `· ${stats.missingPhoto} sin foto encontrada`
                        : '· Todas con fotografía'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {checkingDuplicates
                      ? 'Consultando historial de impresiones previas...'
                      : stats.duplicates > 0
                      ? `Se detectaron ${stats.duplicates} personas que ya recibieron credencial anteriormente (marcadas como Reposición sugerida).`
                      : 'Puedes revisar los nombres, adjuntar fotos faltantes y confirmar la selección en el siguiente paso.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Revisar nómina y vista previa</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* PASO 2: REVISAR Y PERSONALIZAR */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Revisa las tarjetas y su vista previa
                </h1>
                <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
                  {stats.selected} seleccionadas para imprimir · {stats.withPhoto} con
                  foto · {stats.missingPhoto} sin foto
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Volver a carga
                </button>
                <button
                  type="button"
                  disabled={stats.selected === 0}
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Continuar a impresión ({stats.selected})</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Columna izquierda: Nómina editable */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Barra de filtros y búsqueda */}
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: `Todas (${stats.total})` },
                        { id: 'ready', label: `Listas (${stats.withPhoto})` },
                        {
                          id: 'missing_photo',
                          label: `Sin foto (${stats.missingPhoto})`,
                        },
                        {
                          id: 'duplicates',
                          label: `Previas (${stats.duplicates})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilterTab(tab.id)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          filterTab === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={handleNormalizeAllTitleCase}
                      title="Convierte textos en MAYÚSCULAS a Formato Título legible"
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Aa Formato Título
                    </button>
                    <div className="relative flex-1 sm:w-48">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar nombre o RUT..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#A6192E]"
                      />
                    </div>
                  </div>
                </div>

                {/* Tabla compacta */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-3 w-10">
                          <input
                            type="checkbox"
                            checked={
                              drafts.length > 0 && drafts.every((d) => d.selected)
                            }
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setDrafts((prev) =>
                                prev.map((d) => ({ ...d, selected: checked }))
                              );
                            }}
                            className="rounded border-slate-300 text-[#0F2942]"
                          />
                        </th>
                        <th className="py-2.5 px-3">Persona y RUT</th>
                        <th className="py-2.5 px-3">Carrera / Cargo</th>
                        <th className="py-2.5 px-3">Foto</th>
                        <th className="py-2.5 px-3">Emisión</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredDrafts.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="py-10 text-center text-sm text-slate-500"
                          >
                            No hay registros que coincidan con este filtro.
                          </td>
                        </tr>
                      ) : (
                        filteredDrafts.map((item) => {
                          const isCurrent = activeCard?.id === item.id;
                          return (
                            <tr
                              key={item.id}
                              onClick={() => setActiveCardId(item.id)}
                              className={`transition-colors cursor-pointer ${
                                isCurrent ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                              }`}
                            >
                              <td
                                className="py-3 px-3 align-top"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={item.selected}
                                  onChange={(e) =>
                                    setDrafts((prev) =>
                                      prev.map((d) =>
                                        d.id === item.id
                                          ? { ...d, selected: e.target.checked }
                                          : d
                                      )
                                    )
                                  }
                                  className="mt-1 rounded border-slate-300 text-[#0F2942]"
                                />
                              </td>
                              <td className="py-3 px-3 align-top">
                                <input
                                  type="text"
                                  value={item.fullName}
                                  onChange={(e) =>
                                    setDrafts((prev) =>
                                      prev.map((d) =>
                                        d.id === item.id
                                          ? { ...d, fullName: e.target.value }
                                          : d
                                      )
                                    )
                                  }
                                  className="w-full font-medium text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F2942] focus:bg-white rounded px-1.5 py-0.5 -ml-1.5 text-sm focus:outline-none"
                                />
                                <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                                  {item.displayRut}
                                </div>
                                {item.duplicateInfo && (
                                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-700 font-medium">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Impresa el{' '}
                                      {new Date(
                                        item.duplicateInfo.lastPrintedAt
                                      ).toLocaleDateString('es-CL')}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 align-top">
                                <input
                                  type="text"
                                  value={item.career}
                                  placeholder="Carrera o área"
                                  onChange={(e) =>
                                    setDrafts((prev) =>
                                      prev.map((d) =>
                                        d.id === item.id
                                          ? { ...d, career: e.target.value }
                                          : d
                                      )
                                    )
                                  }
                                  className="w-full text-xs text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F2942] focus:bg-white rounded px-1.5 py-0.5 -ml-1.5 focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={item.role}
                                  placeholder="Cargo"
                                  onChange={(e) =>
                                    setDrafts((prev) =>
                                      prev.map((d) =>
                                        d.id === item.id
                                          ? { ...d, role: e.target.value }
                                          : d
                                      )
                                    )
                                  }
                                  className="w-full text-xs text-slate-500 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F2942] focus:bg-white rounded px-1.5 py-0.5 -ml-1.5 mt-0.5 focus:outline-none"
                                />
                              </td>
                              <td
                                className="py-3 px-3 align-top"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {item.photoUrl ? (
                                  <div className="flex items-center gap-2">
                                    <img
                                      src={item.photoUrl}
                                      alt={item.fullName}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-9 rounded-md object-cover object-top border border-slate-200 shrink-0"
                                    />
                                    <label className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap">
                                      Cambiar
                                      <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                          const f = e.target.files?.[0];
                                          if (f) handleSinglePhotoAttach(item.id, f);
                                        }}
                                        className="hidden"
                                      />
                                    </label>
                                  </div>
                                ) : (
                                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100/70 cursor-pointer whitespace-nowrap">
                                    <UserX className="w-3.5 h-3.5 shrink-0" />
                                    <span>Subir foto</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) handleSinglePhotoAttach(item.id, f);
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                )}
                              </td>
                              <td
                                className="py-3 px-3 align-top"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <select
                                  value={item.emissionType}
                                  onChange={(e) =>
                                    setDrafts((prev) =>
                                      prev.map((d) =>
                                        d.id === item.id
                                          ? {
                                              ...d,
                                              emissionType: e.target
                                                .value as EmissionType,
                                            }
                                          : d
                                      )
                                    )
                                  }
                                  className="text-xs px-2 py-1 bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-[#0F2942]"
                                >
                                  <option value="first_issue">Primera emisión</option>
                                  <option value="replacement">Reposición</option>
                                </select>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Columna derecha: Vista previa oficial (solo lectura de plantilla predeterminada) */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 lg:sticky lg:top-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Vista previa física (CR80)
                    </h3>
                    <p className="text-xs text-slate-500">
                      {activeCard
                        ? `Mostrando: ${activeCard.fullName}`
                        : 'Selecciona una persona de la lista'}
                    </p>
                  </div>
                  {template.doubleSided && (
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewSide('front')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          previewSide === 'front'
                            ? 'bg-white text-slate-900 shadow-xs'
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
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Reverso
                      </button>
                    </div>
                  )}
                </div>

                <div className="py-6 px-4 bg-[#F1F4F8] rounded-xl border border-slate-200/80 flex items-center justify-center min-h-[280px]">
                  {activeCard && (
                    <CredentialCard
                      data={{
                        fullName: activeCard.fullName,
                        displayRut: activeCard.displayRut,
                        career: activeCard.career,
                        role: activeCard.role,
                        costCenterName:
                          activeCard.costCenterName ||
                          selectedCenter?.name ||
                          'Centro de Costo',
                        photoUrl: activeCard.photoUrl,
                      }}
                      template={template}
                      side={previewSide}
                      mode="preview"
                      scale={template.orientation === 'vertical' ? 0.92 : 0.95}
                    />
                  )}
                </div>

                <p className="text-xs text-slate-500 flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span>Plantilla oficial: <strong className="text-slate-700">{template.name}</strong></span>
                  <span>{template.doubleSided ? 'Impresión a 2 caras' : 'Solo anverso'}</span>
                </p>
              </div>
            </div>
          </div>
        )}

        {/* PASO 3: IMPRIMIR Y REGISTRAR */}
        {step === 3 && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Imprimir credenciales y registrar consumo
                </h1>
                <p className="text-sm text-slate-600 mt-0.5">
                  Envía las {selectedCards.length} credenciales a la impresora de
                  tarjetas y registra el lote en el Centro de Costo correspondiente.
                </p>
              </div>
              {!committedBatchId && (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Volver a revisión
                </button>
              )}
            </div>

            {committedBatchId ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl">
                <div className="flex items-start gap-4">
                  <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <UserCheck className="w-6 h-6" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-xl font-bold text-slate-900">
                      Lote #{committedBatchId} registrado con éxito
                    </h2>
                    <p className="text-sm text-slate-600">
                      Se registraron{' '}
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {committedCount} credenciales
                      </span>{' '}
                      imputadas a{' '}
                      <span className="font-semibold text-slate-900">
                        {selectedCenter?.name}
                      </span>{' '}
                      y se actualizó el inventario de insumos.
                    </p>
                    <div className="pt-4 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handlePrintCards}
                        disabled={generatingPdf}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-4 h-4" />
                        {generatingPdf ? 'Generando PDF...' : 'Imprimir / PDF CR80'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadCr80Pdf}
                        disabled={generatingPdf}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <FileDown className="w-4 h-4" />
                        Descargar PDF CR80
                      </button>
                      <button
                        type="button"
                        onClick={onGoToReports}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200/70 cursor-pointer whitespace-nowrap"
                      >
                        Ver reporte de centros de costo
                      </button>
                      <button
                        type="button"
                        onClick={resetWizard}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Iniciar nuevo lote
                      </button>
                    </div>
                    {(generatedPdf || sandboxNotice) && (
                      <div className="mt-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700">
                        {generatedPdf && (
                          <p className="font-medium text-slate-900">
                            PDF CR80 listo ({generatedPdf.cardCount} tarjetas):{' '}
                            <a
                              href={generatedPdf.blobUrl}
                              download={generatedPdf.filename}
                              className="text-[#A6192E] underline font-semibold"
                            >
                              {generatedPdf.filename}
                            </a>
                          </p>
                        )}
                        {sandboxNotice && (
                          <p className="text-slate-600 leading-relaxed">
                            En la vista previa integrada el navegador restringe el cuadro directo de impresión, por eso se generó el PDF exacto CR80 (1 tarjeta por página). Para imprimir directo sin descargar archivo,{' '}
                            <a
                              href={window.location.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#A6192E] font-medium underline"
                            >
                              abre la app en una pestaña directa
                              <ExternalLink className="w-3 h-3" />
                            </a>
                            .
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Configuración final del lote */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <h2 className="text-base font-semibold text-slate-900">
                    1. Asignación de Centro de Costo e Insumos
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                        Centro de Costo al que se cargan las impresiones
                      </label>
                      <select
                        value={selectedCostCenterId}
                        onChange={(e) =>
                          setSelectedCostCenterId(Number(e.target.value))
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2942]"
                      >
                        {costCenters.length === 0 && (
                          <option value={0}>
                            Sin centros de costo (carga demo o crea uno)
                          </option>
                        )}
                        {costCenters
                          .filter((c) => c.isActive)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} · {c.name}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Nombre de quien imprime (opcional)
                      </label>
                      <input
                        type="text"
                        value={operatorName}
                        onChange={(e) => setOperatorName(e.target.value)}
                        placeholder="Ej: Secretaría Ingeniería"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F2942]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Observación del lote (opcional)
                    </label>
                    <input
                      type="text"
                      value={batchNotes}
                      onChange={(e) => setBatchNotes(e.target.value)}
                      placeholder="Ej: Alumnos nuevos cohorte 2026 o reposición extravíos"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F2942]"
                    />
                  </div>

                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deductSupplies}
                        onChange={(e) => setDeductSupplies(e.target.checked)}
                        className="rounded border-slate-300 text-[#0F2942]"
                      />
                      <span>
                        Descontar automáticamente tarjetas PVC y cinta de color del
                        inventario
                      </span>
                    </label>

                    {deductSupplies && supplies.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Stock de Tarjetas PVC
                          </label>
                          <select
                            value={pvcSupplyId}
                            onChange={(e) => setPvcSupplyId(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                          >
                            {supplies
                              .filter((s) => s.category === 'pvc_cards')
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.currentStock} disp.)
                                </option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Cinta / Cartucho de impresión en uso
                          </label>
                          <select
                            value={ribbonSupplyId}
                            onChange={(e) =>
                              setRibbonSupplyId(Number(e.target.value))
                            }
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                          >
                            {supplies
                              .filter((s) => s.category === 'zebra_ribbon')
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.printsRemainingInOpenUnit} imp. en
                                  uso)
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {commitError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {commitError}
                    </div>
                  )}
                </div>

                {/* Resumen y Botones de Acción */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <h2 className="text-base font-semibold text-slate-900">
                    2. Impresión y Confirmación
                  </h2>

                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between py-2 border-b border-slate-100">
                      <span className="text-slate-600">Tarjetas en este lote</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {selectedCards.length} credenciales
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-slate-100">
                      <span className="text-slate-600">Primeras emisiones</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {
                          selectedCards.filter(
                            (c) => c.emissionType === 'first_issue'
                          ).length
                        }
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-slate-100">
                      <span className="text-slate-600">Reposiciones</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {
                          selectedCards.filter(
                            (c) => c.emissionType === 'replacement'
                          ).length
                        }
                      </span>
                    </div>
                    {deductSupplies && selectedPvc && (
                      <div className="flex justify-between py-2 border-b border-slate-100">
                        <span className="text-slate-600">
                          PVC restantes tras imprimir
                        </span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">
                          {Math.max(
                            0,
                            selectedPvc.currentStock - selectedCards.length
                          )}{' '}
                          tarjetas
                        </span>
                      </div>
                    )}
                    {deductSupplies && selectedRibbon && (
                      <div className="flex justify-between py-2">
                        <span className="text-slate-600">
                          Cartucho en impresora
                        </span>
                        <span className="font-mono tabular-nums text-xs text-slate-700">
                          {selectedRibbon.printsRemainingInOpenUnit} imp. disp.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 space-y-2.5">
                    <button
                      type="button"
                      onClick={handlePrintCards}
                      disabled={generatingPdf}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-4 h-4" />
                      {generatingPdf
                        ? 'Generando PDF calibrado CR80...'
                        : '1. Imprimir tarjetas (CR80)'}
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadCr80Pdf}
                      disabled={generatingPdf}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Descargar PDF listo para imprimir (
                      {template.orientation === 'vertical'
                        ? '54 × 85,6 mm'
                        : '85,6 × 54 mm'}
                      )
                    </button>

                    <button
                      type="button"
                      onClick={handleCommitBatch}
                      disabled={committing || !selectedCostCenterId}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[#A6192E] hover:bg-[#8B1426] disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {committing
                        ? 'Registrando lote...'
                        : '2. Confirmar y Registrar Impresión'}
                    </button>
                  </div>

                  {(generatedPdf || sandboxNotice) && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700">
                      {generatedPdf && (
                        <p className="font-medium text-slate-900">
                          PDF CR80 listo ({generatedPdf.cardCount} tarjetas):{' '}
                          <a
                            href={generatedPdf.blobUrl}
                            download={generatedPdf.filename}
                            className="text-[#A6192E] underline font-semibold"
                          >
                            {generatedPdf.filename}
                          </a>
                        </p>
                      )}
                      {sandboxNotice && (
                        <p className="text-slate-600 leading-relaxed">
                          En la vista previa integrada el navegador restringe el cuadro directo de impresión, por eso se generó el PDF exacto CR80 (1 tarjeta por página). Para imprimir directo sin descargar archivo,{' '}
                          <a
                            href={window.location.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#A6192E] font-medium underline"
                          >
                            abre la app en una pestaña directa
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          .
                        </p>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-slate-500 leading-relaxed">
                    Consejo para impresora Zebra: En el diálogo de impresión elige{' '}
                    <span className="font-medium text-slate-700">Márgenes: Ninguno</span>,{' '}
                    <span className="font-medium text-slate-700">Escala: 100%</span> (o{' '}
                    <span className="font-medium text-slate-700">Predeterminado</span>) y en
                    impresión a dos caras ajusta{' '}
                    <span className="font-medium text-slate-700">Borde largo / corto</span>{' '}
                    según requiera tu modelo Zebra ZC300. Luego presiona{' '}
                    <span className="font-medium text-slate-700">
                      Confirmar y Registrar Impresión
                    </span>{' '}
                    para guardar el respaldo contable.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Hoja oculta en pantalla y calibrada al milímetro CR80 para impresión física (Anverso + Reverso) */}
      <div className="hidden print-only-sheet">
        {selectedCards.map((card) => {
          const cardData = {
            fullName: card.fullName,
            displayRut: card.displayRut,
            career: card.career || selectedCenter?.careerName || '',
            role: card.role,
            costCenterName: card.costCenterName || selectedCenter?.name || '',
            photoUrl: card.photoUrl,
          };
          return (
            <React.Fragment key={`print-${card.id}`}>
              <div className="zebra-card-page">
                <CredentialCard
                  data={cardData}
                  template={template}
                  side="front"
                  mode="print"
                />
              </div>
              {template.doubleSided && (
                <div className="zebra-card-page">
                  <CredentialCard
                    data={cardData}
                    template={template}
                    side="back"
                    mode="print"
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </>
  );
}
