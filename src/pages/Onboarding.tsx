import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link2, Inbox, ClipboardCheck } from 'lucide-react';
import { PageHeader } from '../components/ui';
import { LinksConvitesTab } from '../components/onboarding/LinksConvitesTab';
import { PreCadastrosTab } from '../components/onboarding/PreCadastrosTab';
import { ChecklistTab } from '../components/onboarding/ChecklistTab';
import { cn } from '../lib/utils';

type OnboardingSection = 'links' | 'pre-cadastros' | 'checklist';

const TABS: Array<{ id: OnboardingSection; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'links', label: 'Links e Convites', icon: Link2 },
  { id: 'pre-cadastros', label: 'Pré-cadastros', icon: Inbox },
  { id: 'checklist', label: 'Checklist de Documentos', icon: ClipboardCheck },
];

function parseTab(raw: string | null): OnboardingSection {
  if (raw === 'pre-cadastros' || raw === 'checklist') return raw;
  return 'links';
}

export default function Onboarding() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get('tab'));
  const [focusPreCadastroId, setFocusPreCadastroId] = useState<string | null>(null);

  const selectTab = (tab: OnboardingSection) => {
    setSearchParams({ tab }, { replace: true });
  };

  const handleOpenPreCadastro = (id: string) => {
    setFocusPreCadastroId(id);
    setSearchParams({ tab: 'pre-cadastros' }, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Onboarding"
        subtitle="Convites seguros (cadastro.moradaurbana.com.br), pré-cadastros recebidos e checklist dinâmico de documentos."
      />

      <div className="flex flex-wrap items-center gap-1 p-1 bg-gray-100 rounded-xl w-fit">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                active
                  ? 'bg-white text-[#1E2732] shadow-sm'
                  : 'text-gray-600 hover:text-[#1E2732]'
              )}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'links' && (
        <LinksConvitesTab onOpenPreCadastro={handleOpenPreCadastro} />
      )}
      {activeTab === 'pre-cadastros' && (
        <PreCadastrosTab
          focusId={focusPreCadastroId}
          onClearFocus={() => setFocusPreCadastroId(null)}
        />
      )}
      {activeTab === 'checklist' && <ChecklistTab />}
    </div>
  );
}
