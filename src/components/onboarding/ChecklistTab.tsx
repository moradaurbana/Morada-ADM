import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  ACTIVE_ONBOARDING_TYPES,
  type OnboardingChecklistItem,
  type TipoFichaOnboarding,
} from '../../types/onboarding';
import { ErrorState, SkeletonTable } from '../ui';
import { cn } from '../../lib/utils';

function slugifyId(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || `doc_${Date.now()}`;
}

export function ChecklistTab() {
  const { canOperate } = useAuth();
  const [selectedTipo, setSelectedTipo] = useState<TipoFichaOnboarding>('venda_comprador');
  const [allChecklists, setAllChecklists] = useState<
    Record<string, OnboardingChecklistItem[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [newLabel, setNewLabel] = useState('');

  const getAuthHeaders = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada.');
    return { Authorization: `Bearer ${token}` };
  };

  const loadChecklists = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/onboarding/checklists', { headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao carregar checklists.');
      setAllChecklists(data.checklists || {});
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar checklists.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChecklists();
  }, [loadChecklists]);

  const currentItems = allChecklists[selectedTipo] || [];

  const setCurrentItems = (next: OnboardingChecklistItem[]) => {
    setAllChecklists((prev) => ({ ...prev, [selectedTipo]: next }));
    setFeedback(null);
  };

  const handleAdd = () => {
    const label = newLabel.trim();
    if (label.length < 2) return;
    let id = slugifyId(label);
    if (currentItems.some((i) => i.id === id)) {
      id = `${id}_${currentItems.length + 1}`;
    }
    setCurrentItems([
      ...currentItems,
      {
        id,
        label,
        placeholderTexto: '',
        descricao: '',
        obrigatorio: true,
        ordem: currentItems.length + 1,
        ativo: true,
        exigeTexto: false,
        exigeArquivo: true,
      },
    ]);
    setNewLabel('');
  };

  const handleUpdate = (index: number, patch: Partial<OnboardingChecklistItem>) => {
    setCurrentItems(
      currentItems.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= currentItems.length) return;
    const copy = [...currentItems];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    setCurrentItems(copy.map((item, i) => ({ ...item, ordem: i + 1 })));
  };

  const handleRemove = (index: number) => {
    setCurrentItems(
      currentItems
        .filter((_, i) => i !== index)
        .map((item, i) => ({ ...item, ordem: i + 1 }))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/onboarding/checklists/${selectedTipo}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ itens: currentItems }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao salvar checklist.');
      setAllChecklists((prev) => ({
        ...prev,
        [selectedTipo]: Array.isArray(data.itens) ? data.itens : currentItems,
      }));
      setFeedback({ type: 'success', text: 'Checklist salvo com sucesso.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao salvar checklist.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg">
          {ACTIVE_ONBOARDING_TYPES.map((t) => (
            <button
              key={t.tipoFicha}
              type="button"
              onClick={() => {
                setSelectedTipo(t.tipoFicha);
                setFeedback(null);
              }}
              className={cn(
                'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                selectedTipo === t.tipoFicha
                  ? 'bg-white text-[#1E2732] shadow-sm'
                  : 'text-gray-600 hover:text-[#1E2732]'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canOperate && (
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E2732] text-white text-xs font-semibold hover:bg-[#1E2732]/90 disabled:opacity-50 cursor-pointer"
          >
            <Save size={14} />
            {saving ? 'Salvando...' : 'Salvar checklist'}
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={cn(
            'flex items-center gap-2 px-4 py-3 rounded-xl text-sm border',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          )}
        >
          <AlertCircle size={16} className="shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={4} cols={3} />
      ) : error ? (
        <ErrorState title="Erro ao carregar checklist" message={error} onRetry={() => void loadChecklists()} />
      ) : (
        <div className="space-y-3">
          {currentItems.map((item, idx) => (
            <div
              key={item.id}
              className="bg-white rounded-xl border border-gray-200 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[200px] space-y-2">
                  <input
                    type="text"
                    disabled={!canOperate}
                    value={item.label}
                    onChange={(e) => handleUpdate(idx, { label: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-[#1E2732] disabled:bg-gray-50"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      disabled={!canOperate}
                      value={item.descricao}
                      onChange={(e) => handleUpdate(idx, { descricao: e.target.value })}
                      placeholder="Instrução curta para o cliente"
                      className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-700 disabled:bg-gray-50"
                    />
                    <input
                      type="text"
                      disabled={!canOperate}
                      value={item.placeholderTexto}
                      onChange={(e) => handleUpdate(idx, { placeholderTexto: e.target.value })}
                      placeholder="Placeholder do campo de texto"
                      className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-700 disabled:bg-gray-50"
                    />
                  </div>
                </div>

                {canOperate && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Mover para cima"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === currentItems.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Mover para baixo"
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(idx)}
                      className="p-2 rounded-lg text-red-500 hover:bg-red-50 cursor-pointer"
                      aria-label="Remover documento"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-gray-100 text-xs text-[#1E2732]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={item.obrigatorio}
                    onChange={(e) => handleUpdate(idx, { obrigatorio: e.target.checked })}
                    className="rounded accent-[#F47B20]"
                  />
                  Obrigatório
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={item.exigeArquivo}
                    onChange={(e) => handleUpdate(idx, { exigeArquivo: e.target.checked })}
                    className="rounded accent-[#F47B20]"
                  />
                  Exigir arquivo
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canOperate}
                    checked={item.exigeTexto}
                    onChange={(e) => handleUpdate(idx, { exigeTexto: e.target.checked })}
                    className="rounded accent-[#F47B20]"
                  />
                  Exigir preenchimento de texto
                </label>
              </div>
            </div>
          ))}

          {canOperate && (
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder="Nome do novo documento (ex.: Procuração, Certidão negativa)"
                className="flex-1 px-3.5 py-2.5 rounded-lg border border-gray-300 bg-white text-sm"
              />
              <button
                type="button"
                onClick={handleAdd}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#F47B20] text-white text-sm font-semibold hover:bg-[#e06e19] cursor-pointer whitespace-nowrap"
              >
                <Plus size={16} />
                Adicionar documento
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
