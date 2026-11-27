import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  KeyRound,
  Layers,
  Lock,
  Package,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { CardTemplate, CostCenter } from '../types.ts';
import { apiGet, apiPost, setAdminToken } from '../lib/api.ts';
import { TemplateStudioView } from './TemplateStudioView.tsx';
import { CostCentersReportsView } from './CostCentersReportsView.tsx';
import { SuppliesInventoryView } from './SuppliesInventoryView.tsx';

export type AdminSection = 'templates' | 'reports' | 'supplies';

interface AdminStatusResponse {
  configured: boolean;
  envControlled: boolean;
  unlocked: boolean;
}

interface AdminConsoleViewProps {
  activeDefaultTemplate: CardTemplate;
  costCenters: CostCenter[];
  initialSection?: AdminSection;
  isUnlocked: boolean;
  onUnlockedChange: (unlocked: boolean) => void;
  onDataChanged: () => Promise<void>;
}

export function AdminConsoleView({
  activeDefaultTemplate,
  costCenters,
  initialSection = 'templates',
  isUnlocked,
  onUnlockedChange,
  onDataChanged,
}: AdminConsoleViewProps) {
  const [section, setSection] = useState<AdminSection>(initialSection);
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Setup inicial
  const [setupPass, setSetupPass] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Login
  const [loginPass, setLoginPass] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Cambio de clave inline
  const [showChangePass, setShowChangePass] = useState(false);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [changeNotice, setChangeNotice] = useState<string | null>(null);
  const [changeError, setChangeError] = useState<string | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const loadStatus = async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const res = await apiGet<AdminStatusResponse>('/api/admin/status');
      setStatus(res);
      if (res.unlocked !== isUnlocked) {
        onUnlockedChange(res.unlocked);
      }
    } catch (err: unknown) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar el estado de administración.'
      );
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = setupPass.trim();
    if (trimmed.length < 4) {
      setAuthError('La clave debe tener al menos 4 caracteres.');
      return;
    }
    if (trimmed !== setupConfirm.trim()) {
      setAuthError('Las claves ingresadas no coinciden.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await apiPost<{ token: string }>('/api/admin/setup', {
        passcode: trimmed,
      });
      setAdminToken(res.token);
      setStatus({ configured: true, envControlled: false, unlocked: true });
      setSetupPass('');
      setSetupConfirm('');
      onUnlockedChange(true);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la clave inicial.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = loginPass.trim();
    if (!trimmed) {
      setAuthError('Ingresa la clave de administración.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await apiPost<{ token: string }>('/api/admin/login', {
        passcode: trimmed,
      });
      setAdminToken(res.token);
      setLoginPass('');
      setStatus((prev) => (prev ? { ...prev, unlocked: true } : prev));
      onUnlockedChange(true);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Clave incorrecta.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLock = () => {
    setAdminToken(null);
    setShowChangePass(false);
    setAuthError(null);
    setStatus((prev) => (prev ? { ...prev, unlocked: false } : prev));
    onUnlockedChange(false);
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangeError(null);
    setChangeNotice(null);
    const nextTrimmed = newPass.trim();
    if (nextTrimmed.length < 4) {
      setChangeError('La nueva clave debe tener al menos 4 caracteres.');
      return;
    }
    if (nextTrimmed !== confirmNewPass.trim()) {
      setChangeError('La confirmación no coincide con la nueva clave.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await apiPost<{ ok: boolean; token: string }>(
        '/api/admin/change-passcode',
        {
          currentPasscode: currentPass.trim(),
          newPasscode: nextTrimmed,
        }
      );
      setAdminToken(res.token);
      setCurrentPass('');
      setNewPass('');
      setConfirmNewPass('');
      setChangeNotice('Clave de administración actualizada correctamente.');
      setShowChangePass(false);
    } catch (err: unknown) {
      setChangeError(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la clave.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
        Verificando acceso administrativo...
      </div>
    );
  }

  if (statusError) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 flex items-center justify-between gap-4">
        <p className="text-sm text-red-700">{statusError}</p>
        <button
          type="button"
          onClick={loadStatus}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!status?.configured) {
    return (
      <div className="max-w-md mx-auto py-8">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#A6192E]" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Configurar clave de Administración
              </h1>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Define una clave única para restringir la edición de plantillas,
                centros de costo, reportes e insumos. La impresión diaria y
                reimpresión seguirán disponibles sin clave.
              </p>
            </div>
          </div>

          <form onSubmit={handleInitialSetup} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nueva clave de administración
              </label>
              <input
                type="password"
                value={setupPass}
                onChange={(e) => setSetupPass(e.target.value)}
                placeholder="Mínimo 4 caracteres"
                autoComplete="new-password"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A6192E]/20 focus:border-[#A6192E]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirmar clave
              </label>
              <input
                type="password"
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Repite la clave"
                autoComplete="new-password"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A6192E]/20 focus:border-[#A6192E]"
              />
            </div>

            {authError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#A6192E] hover:bg-[#8B1426] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {authSubmitting ? 'Guardando clave...' : 'Guardar clave y entrar'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <div className="max-w-md mx-auto py-8">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Administración · Acceso restringido
              </h1>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Área reservada para configurar plantillas institucionales,
                centros de costo, reportes e inventario de insumos.
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Clave de administración
              </label>
              <input
                type="password"
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                placeholder="Ingresa la clave administrativa"
                autoComplete="current-password"
                autoFocus
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A6192E]/20 focus:border-[#A6192E]"
              />
            </div>

            {authError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#A6192E] hover:bg-[#8B1426] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              <span>{authSubmitting ? 'Verificando...' : 'Desbloquear Administración'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const tabs: {
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'templates', label: 'Plantillas', icon: Layers },
    { id: 'reports', label: 'Centros y Reportes', icon: BarChart3 },
    { id: 'supplies', label: 'Insumos', icon: Package },
  ];

  return (
    <div className="space-y-6">
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#A6192E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!status.envControlled && (
            <button
              type="button"
              onClick={() => {
                setShowChangePass((v) => !v);
                setChangeError(null);
                setChangeNotice(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Cambiar clave</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleLock}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Bloquear acceso</span>
          </button>
        </div>
      </div>

      {changeNotice && (
        <div className="no-print bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl px-4 py-3">
          {changeNotice}
        </div>
      )}

      {showChangePass && !status.envControlled && (
        <form
          onSubmit={handleChangePasscode}
          className="no-print bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Clave actual
            </label>
            <input
              type="password"
              value={currentPass}
              onChange={(e) => setCurrentPass(e.target.value)}
              autoComplete="current-password"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nueva clave
            </label>
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              autoComplete="new-password"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Confirmar nueva clave
            </label>
            <input
              type="password"
              value={confirmNewPass}
              onChange={(e) => setConfirmNewPass(e.target.value)}
              autoComplete="new-password"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={authSubmitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#A6192E] hover:bg-[#8B1426] rounded-lg cursor-pointer disabled:opacity-60"
            >
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => setShowChangePass(false)}
              className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          {changeError && (
            <p className="sm:col-span-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {changeError}
            </p>
          )}
        </form>
      )}

      {section === 'templates' && (
        <TemplateStudioView
          activeDefaultTemplate={activeDefaultTemplate}
          onDefaultTemplateChanged={onDataChanged}
        />
      )}

      {section === 'reports' && (
        <CostCentersReportsView
          costCenters={costCenters}
          onCostCentersUpdated={onDataChanged}
        />
      )}

      {section === 'supplies' && (
        <SuppliesInventoryView onSuppliesChanged={onDataChanged} />
      )}
    </div>
  );
}
