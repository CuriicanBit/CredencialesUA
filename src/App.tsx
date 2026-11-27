import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Sparkles, Unlock } from 'lucide-react';
import { apiGet, apiPost, setOnAdminUnauthorized } from './lib/api.ts';
import {
  CardTemplate,
  CostCenter,
  PrintBatchRecord,
  SupplyItem,
} from './types.ts';
import { BatchWizard } from './components/BatchWizard.tsx';
import { QuickReprintView } from './components/QuickReprintView.tsx';
import {
  AdminConsoleView,
  AdminSection,
} from './components/AdminConsoleView.tsx';
import { DEFAULT_CREST_URL } from './components/CredentialCard.tsx';

type AppTab = 'wizard' | 'reprint' | 'admin';

interface BootstrapPayload {
  template: CardTemplate;
  costCenters: CostCenter[];
  supplies: SupplyItem[];
  recentBatches: PrintBatchRecord[];
  totalPrintedCards: number;
  hasData: boolean;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('wizard');
  const [adminSection, setAdminSection] = useState<AdminSection>('templates');
  const [adminUnlocked, setAdminUnlocked] = useState(false);

  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [template, setTemplate] = useState<CardTemplate | null>(null);

  useEffect(() => {
    setOnAdminUnauthorized(() => {
      setAdminUnlocked(false);
    });
    return () => setOnAdminUnauthorized(null);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const data = await apiGet<BootstrapPayload>('/api/bootstrap');
      setBootstrap(data);
      setTemplate(data.template);
    } catch (err: unknown) {
      setDataError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la información del estudio.'
      );
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await apiPost('/api/seed');
      await loadBootstrap();
    } catch (err) {
      console.error('Seed error:', err);
    } finally {
      setSeeding(false);
    }
  };

  const navItems: { id: AppTab; label: string }[] = [
    { id: 'wizard', label: 'Nuevo Lote' },
    { id: 'reprint', label: 'Reimpresión' },
    { id: 'admin', label: 'Administración' },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex flex-col">
      {/* Top Bar Contract: exactamente 3 zonas en 1 sola fila */}
      <header className="no-print h-16 bg-white border-b border-slate-200 px-6 lg:px-10 flex items-center justify-between gap-8 sticky top-0 z-30">
        {/* Zona 1: Emblema + Wordmark único */}
        <button
          type="button"
          onClick={() => setActiveTab('wizard')}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src={DEFAULT_CREST_URL}
            alt="Escudo Universidad Autónoma de Chile"
            referrerPolicy="no-referrer"
            className="w-7 h-7 object-contain shrink-0"
          />
          <span>Credenciales UA Talca</span>
        </button>

        {/* Zona 2: Navegación principal (operación diaria + Administración protegida) */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#A6192E] text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.id === 'admin' &&
                  (adminUnlocked ? (
                    <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                  ))}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zona 3: 1 acción principal */}
        <div className="flex items-center shrink-0">
          {bootstrap && !bootstrap.hasData ? (
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A6192E] hover:bg-[#8B1426] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{seeding ? 'Cargando...' : 'Cargar datos demo'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('wizard')}
              className="px-4 py-2 text-xs font-medium text-white bg-[#A6192E] hover:bg-[#8B1426] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Nuevo lote
            </button>
          )}
        </div>
      </header>

      {/* Navegación móvil compacta */}
      <div className="no-print md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-[#A6192E] text-white'
                : 'text-slate-600 bg-slate-100'
            }`}
          >
            {item.id === 'admin' &&
              (adminUnlocked ? (
                <Unlock className="w-3 h-3" />
              ) : (
                <Lock className="w-3 h-3" />
              ))}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-8 space-y-6">
        {/* Invitación inicial amigable si aún no hay centros de costo ni insumos */}
        {bootstrap && !bootstrap.hasData && (
          <div className="no-print bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Catálogo inicial de Sede Talca listo para configurar
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Carga las facultades, centros de costo, insumos iniciales e
                historial de ejemplo en un clic, o agrégalos desde Administración.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#A6192E] rounded-lg hover:bg-[#8B1426] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? 'Cargando datos...' : 'Cargar datos de demostración'}
            </button>
          </div>
        )}

        {dataError && (
          <div className="no-print bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-4 text-sm text-red-700">
            <span>{dataError}</span>
            <button
              type="button"
              onClick={loadBootstrap}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-red-200 rounded-lg cursor-pointer"
            >
              Reintentar
            </button>
          </div>
        )}

        {loadingData && !bootstrap ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
            Preparando estudio de credenciales...
          </div>
        ) : (
          template &&
          bootstrap && (
            <>
              {activeTab === 'wizard' && (
                <BatchWizard
                  template={template}
                  costCenters={bootstrap.costCenters}
                  supplies={bootstrap.supplies}
                  operatorDefaultName="Sala de Impresión · Sede Talca"
                  onBatchCommitted={loadBootstrap}
                  onGoToReports={() => {
                    setAdminSection('reports');
                    setActiveTab('admin');
                  }}
                />
              )}

              {activeTab === 'reprint' && (
                <QuickReprintView
                  template={template}
                  costCenters={bootstrap.costCenters}
                  operatorDefaultName="Sala de Impresión · Sede Talca"
                  onBatchCommitted={loadBootstrap}
                />
              )}

              {activeTab === 'admin' && (
                <AdminConsoleView
                  activeDefaultTemplate={template}
                  costCenters={bootstrap.costCenters}
                  initialSection={adminSection}
                  isUnlocked={adminUnlocked}
                  onUnlockedChange={setAdminUnlocked}
                  onDataChanged={loadBootstrap}
                />
              )}
            </>
          )
        )}
      </main>
    </div>
  );
}

