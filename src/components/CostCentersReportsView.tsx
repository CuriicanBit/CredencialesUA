import React, { useEffect, useState } from 'react';
import {
  Download,
  FileDown,
  Plus,
  Printer,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import {
  CostCenter,
  CostCenterSummaryRow,
  PrintBatchRecord,
} from '../types.ts';
import { apiGet, apiPatch, apiPost } from '../lib/api.ts';
import {
  generateExecutiveReportPdf,
  injectPrintPageSize,
  isEmbeddedIframe,
} from '../utils/cardPdfPrint.ts';

interface CostCentersReportsViewProps {
  costCenters: CostCenter[];
  onCostCentersUpdated: () => Promise<void>;
}

type PeriodPreset = 'all' | 'month' | 'quarter' | 'semester' | 'custom';

interface ReportResponse {
  summaryRows: CostCenterSummaryRow[];
  recentBatches: PrintBatchRecord[];
  totalCards: number;
  firstIssueTotal: number;
  replacementTotal: number;
}

export function CostCentersReportsView({
  costCenters,
  onCostCentersUpdated,
}: CostCentersReportsViewProps) {
  const [preset, setPreset] = useState<PeriodPreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Nuevo centro de costo
  const [showNewForm, setShowNewForm] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCareer, setNewCareer] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchReport = async (fromVal: string, toVal: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (fromVal) params.set('from', fromVal);
      if (toVal) params.set('to', toVal);
      const qs = params.toString();
      const data = await apiGet<ReportResponse>(
        `/api/reports/summary${qs ? `?${qs}` : ''}`
      );
      setReport(data);
    } catch (err) {
      console.error('Report fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const now = new Date();
    const toStr = now.toISOString().slice(0, 10);
    if (preset === 'all') {
      fetchReport('', '');
    } else if (preset === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      const fromStr = d.toISOString().slice(0, 10);
      setFromDate(fromStr);
      setToDate(toStr);
      fetchReport(fromStr, toStr);
    } else if (preset === 'quarter') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 3);
      const fromStr = d.toISOString().slice(0, 10);
      setFromDate(fromStr);
      setToDate(toStr);
      fetchReport(fromStr, toStr);
    } else if (preset === 'semester') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 6);
      const fromStr = d.toISOString().slice(0, 10);
      setFromDate(fromStr);
      setToDate(toStr);
      fetchReport(fromStr, toStr);
    }
  }, [preset]);

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'Código',
      'Centro de Costo',
      'Carrera',
      'Primeras Emisiones',
      'Reposiciones',
      'Total Tarjetas',
      'Lotes',
      'Última Impresión',
    ];
    const rows = report.summaryRows.map((r) => [
      r.code,
      `"${r.name.replace(/"/g, '""')}"`,
      `"${r.careerName.replace(/"/g, '""')}"`,
      r.firstIssueCards,
      r.replacementCards,
      r.totalCards,
      r.batchCount,
      r.lastPrintedAt
        ? new Date(r.lastPrintedAt).toLocaleDateString('es-CL')
        : 'Sin registros',
    ]);
    const csv = [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte_centros_costo_ua_talca_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadExecutivePdf = () => {
    if (!report) return;
    generateExecutiveReportPdf({
      summaryRows: report.summaryRows,
      recentBatches: report.recentBatches,
      totalCards: report.totalCards,
      firstIssueTotal: report.firstIssueTotal,
      replacementTotal: report.replacementTotal,
    });
  };

  const handlePrintExecutiveReport = () => {
    if (isEmbeddedIframe()) {
      handleDownloadExecutivePdf();
      return;
    }
    injectPrintPageSize('letter portrait; margin: 14mm');
    window.print();
  };

  const handleCreateCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    try {
      await apiPost('/api/cost-centers', {
        code: newCode,
        name: newName,
        careerName: newCareer,
      });
      setNewCode('');
      setNewName('');
      setNewCareer('');
      setShowNewForm(false);
      await onCostCentersUpdated();
      await fetchReport(
        preset === 'all' ? '' : fromDate,
        preset === 'all' ? '' : toDate
      );
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo crear el centro de costo.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (center: CostCenter) => {
    try {
      await apiPatch(`/api/cost-centers/${center.id}`, {
        isActive: !center.isActive,
      });
      await onCostCentersUpdated();
    } catch (err) {
      console.error('Toggle active error:', err);
    }
  };

  const maxCards = Math.max(
    1,
    ...(report?.summaryRows.map((r) => r.totalCards) ?? [1])
  );

  return (
    <div className="space-y-8">
      {/* Encabezado ejecutivo */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Consumo por Centro de Costo y Carrera
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Respaldo contable de credenciales emitidas en Sede Talca para
            justificar compras de tarjetas PVC y cintas de impresión.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV (Excel)
          </button>
          <button
            type="button"
            onClick={handleDownloadExecutivePdf}
            disabled={!report}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Descargar PDF
          </button>
          <button
            type="button"
            onClick={handlePrintExecutiveReport}
            disabled={!report}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir respaldo / PDF
          </button>
        </div>
      </div>

      {/* Filtro de período */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Todo el historial' },
              { id: 'month', label: 'Este mes' },
              { id: 'quarter', label: 'Últimos 3 meses' },
              { id: 'semester', label: 'Último semestre' },
              { id: 'custom', label: 'Rango personalizado' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                preset === p.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={() => fetchReport(fromDate, toDate)}
              className="px-3 py-1.5 bg-[#0F2942] text-white font-medium rounded-lg cursor-pointer whitespace-nowrap"
            >
              Aplicar
            </button>
          </div>
        )}
      </div>

      {/* Tira de 4 indicadores */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total credenciales impresas',
            value: report?.totalCards ?? 0,
            sub: 'Tarjetas PVC consumidas',
          },
          {
            label: 'Primeras emisiones',
            value: report?.firstIssueTotal ?? 0,
            sub: 'Ingresos nuevos / cohortes',
          },
          {
            label: 'Reposiciones',
            value: report?.replacementTotal ?? 0,
            sub: 'Extravíos o reimpresiones',
          },
          {
            label: 'Centros de costo activos',
            value: costCenters.filter((c) => c.isActive).length,
            sub: `${costCenters.length} registrados en catálogo`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-slate-200 rounded-xl p-5"
          >
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {loading ? '—' : kpi.value}
            </p>
            <p className="text-xs text-slate-500 mt-1">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Tabla de desglose por Centro de Costo */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Desglose por Centro de Costo y Carrera
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Conteo consolidado de tarjetas plásticas e impresiones por unidad
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-5">Código</th>
                <th className="py-3 px-5">Centro de Costo / Carrera</th>
                <th className="py-3 px-5 text-right">1ª Emisión</th>
                <th className="py-3 px-5 text-right">Reposición</th>
                <th className="py-3 px-5 text-right">Total tarjetas</th>
                <th className="py-3 px-5 w-44">Participación</th>
                <th className="py-3 px-5 text-right">Última emisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Calculando resumen por centro de costo...
                  </td>
                </tr>
              ) : !report || report.summaryRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No hay centros de costo registrados aún.
                  </td>
                </tr>
              ) : (
                report.summaryRows.map((row) => {
                  const pct = Math.round((row.totalCards / maxCards) * 100);
                  return (
                    <tr
                      key={row.costCenterId}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-5 font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                        {row.code}
                      </td>
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-slate-900">{row.name}</p>
                        <p className="text-xs text-slate-500">{row.careerName}</p>
                      </td>
                      <td className="py-3.5 px-5 text-right tabular-nums text-slate-700">
                        {row.firstIssueCards}
                      </td>
                      <td className="py-3.5 px-5 text-right tabular-nums text-slate-700">
                        {row.replacementCards}
                      </td>
                      <td className="py-3.5 px-5 text-right font-semibold tabular-nums text-slate-900">
                        {row.totalCards}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full bg-[#0F2942] rounded-full"
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {row.lastPrintedAt
                          ? new Date(row.lastPrintedAt).toLocaleDateString('es-CL')
                          : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Historial de Lotes Recientes */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Historial reciente de lotes impresos
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-5">Lote</th>
                <th className="py-3 px-5">Fecha y hora</th>
                <th className="py-3 px-5">Centro de Costo</th>
                <th className="py-3 px-5">Responsable</th>
                <th className="py-3 px-5">Observación</th>
                <th className="py-3 px-5 text-right">Tarjetas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {!report || report.recentBatches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Aún no se han registrado lotes de impresión.
                  </td>
                </tr>
              ) : (
                report.recentBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-700 tabular-nums">
                      #{b.id}
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {new Date(b.printedAt).toLocaleString('es-CL', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-3 px-5">
                      <p className="text-sm font-medium text-slate-900">
                        {b.costCenterName}
                      </p>
                      <p className="text-xs text-slate-500">{b.costCenterCode}</p>
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-700">
                      {b.operatorName}
                    </td>
                    <td className="py-3 px-5 text-xs text-slate-500">
                      {b.notes || '—'}
                    </td>
                    <td className="py-3 px-5 text-right font-semibold tabular-nums text-slate-900">
                      {b.totalCards}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Catálogo de Centros de Costo (no se imprime en reporte ejecutivo) */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Catálogo oficial de Centros de Costo
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mantén las carreras y unidades normalizadas para evitar errores de tipeo
              en los reportes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo centro de costo
          </button>
        </div>

        {showNewForm && (
          <form
            onSubmit={handleCreateCenter}
            className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Código único
              </label>
              <input
                type="text"
                required
                placeholder="Ej: CC-ARQ-06"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nombre Centro de Costo
              </label>
              <input
                type="text"
                required
                placeholder="Ej: Facultad de Arquitectura"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Carrera / Área asociada
              </label>
              <input
                type="text"
                required
                placeholder="Ej: Arquitectura"
                value={newCareer}
                onChange={(e) => setNewCareer(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-1.5 text-sm font-medium text-white bg-[#0F2942] rounded-lg hover:bg-[#173B5E] cursor-pointer whitespace-nowrap"
              >
                {creating ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
            {formError && (
              <p className="sm:col-span-4 text-xs text-red-700 font-medium">
                {formError}
              </p>
            )}
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {costCenters.map((c) => (
            <div
              key={c.id}
              className="py-3 flex items-center justify-between gap-4"
            >
              <div>
                <p className="text-sm font-medium text-slate-900">
                  <span className="font-mono text-xs text-slate-500 mr-2">
                    {c.code}
                  </span>
                  {c.name}
                </p>
                <p className="text-xs text-slate-500">{c.careerName}</p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleActive(c)}
                className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  c.isActive ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                {c.isActive ? (
                  <>
                    <ToggleRight className="w-5 h-5" />
                    Activo
                  </>
                ) : (
                  <>
                    <ToggleLeft className="w-5 h-5" />
                    Inactivo
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
