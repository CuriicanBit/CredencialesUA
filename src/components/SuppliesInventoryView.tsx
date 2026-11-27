import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  PackagePlus,
  Plus,
} from 'lucide-react';
import { SupplyItem, SupplyMovement } from '../types.ts';
import { apiGet, apiPost } from '../lib/api.ts';

interface SuppliesInventoryViewProps {
  onSuppliesChanged: () => Promise<void>;
}

interface SuppliesResponse {
  supplies: SupplyItem[];
  movements: SupplyMovement[];
}

export function SuppliesInventoryView({
  onSuppliesChanged,
}: SuppliesInventoryViewProps) {
  const [data, setData] = useState<SuppliesResponse>({
    supplies: [],
    movements: [],
  });
  const [loading, setLoading] = useState(true);

  // Registro de compra / reposición
  const [restockTarget, setRestockTarget] = useState<SupplyItem | null>(null);
  const [restockQty, setRestockQty] = useState('100');
  const [restockNote, setRestockNote] = useState('Ingreso por orden de compra');
  const [submittingMove, setSubmittingMove] = useState(false);

  // Nuevo SKU
  const [showNewSku, setShowNewSku] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'pvc_cards' | 'zebra_ribbon'>(
    'pvc_cards'
  );
  const [initialStock, setInitialStock] = useState('200');
  const [minThreshold, setMinThreshold] = useState('100');
  const [yieldPerUnit, setYieldPerUnit] = useState('1');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSupplies = async () => {
    setLoading(true);
    try {
      const res = await apiGet<SuppliesResponse>('/api/supplies');
      setData(res);
    } catch (err) {
      console.error('Load supplies error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSupplies();
  }, []);

  const handleRegisterMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    setSubmittingMove(true);
    setErrorMsg(null);
    try {
      await apiPost(`/api/supplies/${restockTarget.id}/movements`, {
        movementType: 'purchase_in',
        quantity: Number(restockQty),
        referenceNote: restockNote,
      });
      setRestockTarget(null);
      await loadSupplies();
      await onSuppliesChanged();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo registrar el ingreso.'
      );
    } finally {
      setSubmittingMove(false);
    }
  };

  const handleCreateSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmittingMove(true);
    try {
      await apiPost('/api/supplies', {
        sku,
        name,
        category,
        unit: category === 'zebra_ribbon' ? 'cartuchos' : 'tarjetas',
        currentStock: Number(initialStock),
        minStockThreshold: Number(minThreshold),
        yieldPerUnit: category === 'zebra_ribbon' ? Number(yieldPerUnit) : 1,
      });
      setShowNewSku(false);
      setSku('');
      setName('');
      await loadSupplies();
      await onSuppliesChanged();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo agregar el insumo.'
      );
    } finally {
      setSubmittingMove(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Inventario de Insumos de Impresión
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Control de tarjetas PVC en blanco, cintas de tinta y capacidad
            restante para planificar reposiciones a tiempo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewSku((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Agregar insumo
        </button>
      </div>

      {showNewSku && (
        <form
          onSubmit={handleCreateSupply}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">
            Nuevo artículo de inventario
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tipo de insumo
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as 'pvc_cards' | 'zebra_ribbon';
                  setCategory(val);
                  setYieldPerUnit(val === 'zebra_ribbon' ? '250' : '1');
                  setMinThreshold(val === 'zebra_ribbon' ? '2' : '150');
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                <option value="pvc_cards">Tarjetas PVC en blanco</option>
                <option value="zebra_ribbon">Cinta / Cartucho de impresión</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Código / SKU de repuesto
              </label>
              <input
                type="text"
                required
                placeholder="Ej: YMCKO-250-CR80"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Descripción
              </label>
              <input
                type="text"
                required
                placeholder="Ej: Cinta Color YMCKO 250 imp."
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Stock inicial
              </label>
              <input
                type="number"
                min={0}
                required
                value={initialStock}
                onChange={(e) => setInitialStock(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alerta de stock mínimo
              </label>
              <input
                type="number"
                min={0}
                required
                value={minThreshold}
                onChange={(e) => setMinThreshold(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            {category === 'zebra_ribbon' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rendimiento (impresiones por cinta)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={yieldPerUnit}
                  onChange={(e) => setYieldPerUnit(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
            )}
          </div>
          {errorMsg && (
            <p className="text-xs text-red-700 font-medium">{errorMsg}</p>
          )}
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={submittingMove}
              className="px-4 py-2 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer"
            >
              Guardar insumo
            </button>
            <button
              type="button"
              onClick={() => setShowNewSku(false)}
              className="px-3 py-2 text-sm text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* Tarjetas de stock actual */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Cargando inventario de insumos...
        </div>
      ) : data.supplies.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No hay insumos registrados. Agrega un insumo o carga los datos de
          demostración desde el inicio.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {data.supplies.map((item) => {
            const isLow = item.currentStock <= item.minStockThreshold;
            const totalEstimatedPrints =
              item.category === 'zebra_ribbon'
                ? item.currentStock * item.yieldPerUnit +
                  item.printsRemainingInOpenUnit
                : item.currentStock;

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-500">
                      {item.sku}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        isLow ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {isLow ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Stock bajo
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Stock normal
                        </>
                      )}
                    </span>
                  </div>

                  <h2 className="text-base font-semibold text-slate-900 mt-1.5 leading-snug">
                    {item.name}
                  </h2>

                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-3xl font-bold text-slate-900 tabular-nums">
                      {item.currentStock}
                    </span>
                    <span className="text-sm text-slate-500">
                      {item.unit} selladas
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-xs text-slate-600 tabular-nums">
                    {item.category === 'zebra_ribbon' && (
                      <p>
                        En impresora ahora:{' '}
                        <span className="font-medium text-slate-900">
                          {item.printsRemainingInOpenUnit} impresiones restantes
                        </span>
                      </p>
                    )}
                    <p>
                      Capacidad total estimada:{' '}
                      <span className="font-semibold text-slate-900">
                        ~{totalEstimatedPrints} credenciales
                      </span>
                    </p>
                    <p className="text-slate-500">
                      Umbral mínimo de alerta: {item.minStockThreshold} {item.unit}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setRestockTarget(item);
                    setRestockQty(item.category === 'zebra_ribbon' ? '2' : '250');
                    setRestockNote('Ingreso por compra / reposición');
                    setErrorMsg(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#0F2942] bg-slate-100 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <PackagePlus className="w-4 h-4" />
                  Registrar compra / ingreso
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal inline de reposición */}
      {restockTarget && (
        <div className="bg-white border border-slate-300 rounded-xl p-6 max-w-xl space-y-4 shadow-sm">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Registrar ingreso: {restockTarget.name}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Stock actual: {restockTarget.currentStock} {restockTarget.unit}
            </p>
          </div>
          <form onSubmit={handleRegisterMovement} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cantidad que ingresa ({restockTarget.unit})
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Referencia / Factura / OC
                </label>
                <input
                  type="text"
                  value={restockNote}
                  onChange={(e) => setRestockNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            {errorMsg && (
              <p className="text-xs text-red-700 font-medium">{errorMsg}</p>
            )}
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={submittingMove}
                className="px-4 py-2 text-sm font-medium text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] cursor-pointer"
              >
                {submittingMove ? 'Guardando...' : 'Confirmar ingreso'}
              </button>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="px-3 py-2 text-sm text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Historial de movimientos */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Últimos movimientos de inventario
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-5">Fecha</th>
                <th className="py-3 px-5">Insumo</th>
                <th className="py-3 px-5">Tipo</th>
                <th className="py-3 px-5">Detalle</th>
                <th className="py-3 px-5 text-right">Variación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.movements.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Sin movimientos registrados aún.
                  </td>
                </tr>
              ) : (
                data.movements.map((m) => {
                  const isPurchase = m.movementType === 'purchase_in';
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(m.createdAt).toLocaleString('es-CL', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-5 font-medium text-slate-900">
                        {m.supplyName}
                      </td>
                      <td className="py-3 px-5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            isPurchase ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          {isPurchase ? (
                            <>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              Ingreso / Compra
                            </>
                          ) : (
                            <>
                              <ArrowDownRight className="w-3.5 h-3.5" />
                              Consumo por impresión
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-xs text-slate-600">
                        {m.referenceNote || '—'}
                      </td>
                      <td className="py-3 px-5 text-right font-mono text-xs font-semibold tabular-nums">
                        {isPurchase
                          ? `+${m.quantity}`
                          : m.cardsPrintedCount > 0
                          ? `-${m.cardsPrintedCount} imp.`
                          : `-${m.quantity}`}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
