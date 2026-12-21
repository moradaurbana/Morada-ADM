import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileText,
  Landmark,
  Loader2,
  ShieldAlert,
  Trash2,
  Upload,
  AlertCircle,
  Search,
} from 'lucide-react';
import { LOGOS } from '../constants/images';
import {
  type EnderecoOnboarding,
  type ImovelInfoVendedor,
  type OnboardingChecklistItem,
  type OnboardingRouteConfig,
  type ParticipanteOnboarding,
} from '../types/onboarding';
import {
  fetchAddressByCep,
  formatBytes,
  isValidCpf,
  isValidEmail,
  maskCep,
  maskCpf,
  maskPhone,
  maskRg,
  onlyDigits,
} from '../lib/onboardingMasks';
import { PublicStepper, type StepItem } from '../components/onboarding/PublicStepper';
import { DocumentUploadCard } from '../components/onboarding/DocumentUploadCard';
import { cn } from '../lib/utils';

interface PublicOnboardingProps {
  route: OnboardingRouteConfig;
}

const EMPTY_ENDERECO: EnderecoOnboarding = {
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  estado: '',
};

function createEmptyParticipante(): ParticipanteOnboarding {
  return {
    nomeCompleto: '',
    rg: '',
    cpf: '',
    estadoCivil: '',
    regimeCasamento: '',
    profissao: '',
    nacionalidade: 'Brasileira',
    telefoneResidencial: '',
    telefoneComercial: '',
    celularWhatsapp: '',
    email: '',
    endereco: { ...EMPTY_ENDERECO },
    dadosBancarios: {
      banco: '',
      agencia: '',
      conta: '',
      tipoConta: 'Corrente',
      pix: '',
    },
    usarMesmoEndereco: true,
  };
}

const ESTADOS_CIVIS = [
  'Solteiro(a)',
  'Casado(a)',
  'União estável',
  'Divorciado(a)',
  'Separado(a)',
  'Viúvo(a)',
];

const REGIMES_CASAMENTO = [
  'Comunhão parcial de bens',
  'Comunhão universal de bens',
  'Separação total de bens',
  'Separação obrigatória de bens',
  'Participação final nos aquestos',
];

const UFS = [
  'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
  'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO',
];

const inputCls =
  'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-[#D3D7DE] text-[15px] text-[#1E2732] placeholder:text-[#7B8491]/70 focus:border-[#F47B20] focus:outline-none transition-colors';
const labelCls = 'block text-xs font-medium text-[#7B8491] mb-1.5';

function requiresRegime(estadoCivil: string): boolean {
  return estadoCivil === 'Casado(a)' || estadoCivil === 'União estável';
}

export default function PublicOnboarding({ route }: PublicOnboardingProps) {
  const token = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('t') || '').trim();
  }, []);

  const [logoError, setLogoError] = useState(false);
  const [validating, setValidating] = useState(true);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<OnboardingChecklistItem[]>([]);
  const [limits, setLimits] = useState({ maxFileMb: 10, maxTotalMb: 30 });
  const [expiraEm, setExpiraEm] = useState<string>('');

  const [currentStep, setCurrentStep] = useState(1);
  const [titular, setTitular] = useState<ParticipanteOnboarding>(createEmptyParticipante);
  const [possuiSegundo, setPossuiSegundo] = useState<boolean | null>(null);
  const [segundo, setSegundo] = useState<ParticipanteOnboarding>(createEmptyParticipante);
  const [imovelInfo, setImovelInfo] = useState<ImovelInfoVendedor>({
    sqlIptu: '',
    iptuExercicio: String(new Date().getFullYear()),
    matriculaNumero: '',
    matriculaCartorio: '',
  });
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');

  const [docTextos, setDocTextos] = useState<Record<string, string>>({});
  const [docFiles, setDocFiles] = useState<Record<string, File[]>>({});
  const [outrosFiles, setOutrosFiles] = useState<File[]>([]);
  const outrosInputRef = useRef<HTMLInputElement | null>(null);

  const [cepLoadingTitular, setCepLoadingTitular] = useState(false);
  const [cepLoadingSegundo, setCepLoadingSegundo] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [docErrors, setDocErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    protocolo: string;
    recebidoEm: string;
    emailEnviado: boolean;
  } | null>(null);

  const steps: StepItem[] = [
    { id: 1, label: 'Seus Dados', shortLabel: 'Dados' },
    {
      id: 2,
      label: route.categoria === 'venda' ? '2ª Pessoa' : 'Cônjuge',
      shortLabel: '2ª Pessoa',
    },
    { id: 3, label: 'Complementares', shortLabel: 'Extras' },
    { id: 4, label: 'Documentos', shortLabel: 'Docs' },
  ];

  useEffect(() => {
    document.title = `${route.tituloPublico} — Morada Urbana`;
  }, [route.tituloPublico]);

  useEffect(() => {
    let active = true;
    const validate = async () => {
      if (!route.ativo) {
        setTokenError('Este formulário ainda não está disponível.');
        setValidating(false);
        return;
      }
      if (!token) {
        setTokenError(
          'Link de acesso incompleto. Solicite o link completo enviado pela Morada Urbana no WhatsApp.'
        );
        setValidating(false);
        return;
      }

      try {
        const resp = await fetch(
          `/api/public/onboarding/validate?t=${encodeURIComponent(token)}&tipo=${encodeURIComponent(
            route.tipoFicha
          )}`
        );
        const data = await resp.json().catch(() => ({}));
        if (!active) return;
        if (!resp.ok || !data?.valid) {
          setTokenError(
            data?.message || 'Este link é inválido, já foi utilizado ou expirou.'
          );
          return;
        }
        setChecklist(Array.isArray(data.checklist) ? data.checklist : []);
        if (data.limits) setLimits(data.limits);
        if (data.expiraEm) setExpiraEm(String(data.expiraEm));
        if (data.destinatarioNome) {
          setTitular((prev) =>
            prev.nomeCompleto ? prev : { ...prev, nomeCompleto: String(data.destinatarioNome) }
          );
        }
      } catch {
        if (!active) return;
        setTokenError('Não foi possível validar o link agora. Verifique sua conexão e tente novamente.');
      } finally {
        if (active) setValidating(false);
      }
    };
    void validate();
    return () => {
      active = false;
    };
  }, [token, route.ativo, route.tipoFicha]);

  const scrollTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCepLookup = async (target: 'titular' | 'segundo', rawCep: string) => {
    const digits = onlyDigits(rawCep);
    if (digits.length !== 8) return;
    if (target === 'titular') setCepLoadingTitular(true);
    else setCepLoadingSegundo(true);

    const addr = await fetchAddressByCep(digits);

    if (target === 'titular') {
      setCepLoadingTitular(false);
      if (addr) {
        setTitular((prev) => ({
          ...prev,
          endereco: {
            ...prev.endereco,
            logradouro: addr.logradouro || prev.endereco.logradouro,
            bairro: addr.bairro || prev.endereco.bairro,
            cidade: addr.cidade || prev.endereco.cidade,
            estado: addr.estado || prev.endereco.estado,
          },
        }));
      }
    } else {
      setCepLoadingSegundo(false);
      if (addr) {
        setSegundo((prev) => ({
          ...prev,
          endereco: {
            ...prev.endereco,
            logradouro: addr.logradouro || prev.endereco.logradouro,
            bairro: addr.bairro || prev.endereco.bairro,
            cidade: addr.cidade || prev.endereco.cidade,
            estado: addr.estado || prev.endereco.estado,
          },
        }));
      }
    }
  };

  const validateParticipante = (p: ParticipanteOnboarding, prefix: string, checkAddr = true): string | null => {
    if (p.nomeCompleto.trim().length < 3) return `${prefix}: informe o nome completo.`;
    if (!isValidCpf(p.cpf)) return `${prefix}: informe um CPF válido.`;
    if (onlyDigits(p.celularWhatsapp).length < 10)
      return `${prefix}: informe um celular/WhatsApp válido com DDD.`;
    if (!isValidEmail(p.email)) return `${prefix}: informe um e-mail válido.`;
    if (checkAddr && onlyDigits(p.endereco.cep).length < 8)
      return `${prefix}: informe um CEP válido.`;
    if (checkAddr && !p.endereco.logradouro.trim())
      return `${prefix}: informe o logradouro do endereço.`;
    if (checkAddr && !p.endereco.cidade.trim())
      return `${prefix}: informe a cidade.`;
    return null;
  };

  const validateStep = (step: number): boolean => {
    setStepError(null);
    setDocErrors({});

    if (step === 1) {
      const err = validateParticipante(titular, 'Seus dados', true);
      if (err) {
        setStepError(err);
        return false;
      }
      return true;
    }

    if (step === 2) {
      if (possuiSegundo === null) {
        setStepError(`Informe se haverá ${route.papelSegundoParticipante}.`);
        return false;
      }
      if (possuiSegundo) {
        const err = validateParticipante(
          segundo,
          route.papelSegundoParticipante,
          !segundo.usarMesmoEndereco
        );
        if (err) {
          setStepError(err);
          return false;
        }
      }
      return true;
    }

    if (step === 3) {
      if (route.destacaBanco) {
        const b = titular.dadosBancarios;
        const hasAnyBank = Boolean(
          b?.banco?.trim() || b?.agencia?.trim() || b?.conta?.trim() || b?.pix?.trim()
        );
        if (!hasAnyBank) {
          setStepError(
            'Informe os dados bancários (Banco/Agência/Conta ou chave PIX) para recebimento.'
          );
          return false;
        }
      }
      return true;
    }

    if (step === 4) {
      const errs: Record<string, string> = {};
      for (const item of checklist) {
        if (!item.obrigatorio) continue;
        const files = docFiles[item.id] || [];
        const txt = (docTextos[item.id] || '').trim();
        if (item.exigeArquivo && files.length === 0) {
          errs[item.id] = 'Anexe pelo menos uma foto ou PDF.';
        } else if (item.exigeTexto && !txt) {
          errs[item.id] = 'Preencha as informações solicitadas acima.';
        }
      }
      if (Object.keys(errs).length > 0) {
        setDocErrors(errs);
        setStepError('Conclua os documentos obrigatórios destacados abaixo.');
        return false;
      }
      return true;
    }

    return true;
  };

  const handleNext = () => {
    if (!validateStep(currentStep)) return;
    setCurrentStep((s) => Math.min(4, s + 1));
    scrollTop();
  };

  const handleBack = () => {
    setStepError(null);
    setCurrentStep((s) => Math.max(1, s - 1));
    scrollTop();
  };

  const addValidatedFiles = (current: File[], incoming: FileList | null): File[] => {
    if (!incoming || incoming.length === 0) return current;
    const allowedExt = /\.(pdf|jpg|jpeg|png|webp)$/i;
    const maxBytes = limits.maxFileMb * 1024 * 1024;
    const next = [...current];

    for (const file of Array.from(incoming)) {
      if (!allowedExt.test(file.name) && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        setStepError(`Formato não aceito: "${file.name}". Use PDF, JPG, PNG ou WEBP.`);
        continue;
      }
      if (file.size > maxBytes) {
        setStepError(`"${file.name}" ultrapassa o limite de ${limits.maxFileMb} MB.`);
        continue;
      }
      next.push(file);
    }
    return next;
  };

  const handleAddChecklistFiles = (itemId: string, incoming: FileList | null) => {
    setStepError(null);
    setDocErrors((prev) => {
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
    setDocFiles((prev) => ({
      ...prev,
      [itemId]: addValidatedFiles(prev[itemId] || [], incoming),
    }));
  };

  const handleRemoveChecklistFile = (itemId: string, idx: number) => {
    setDocFiles((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] || []).filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async () => {
    if (!validateStep(4)) return;

    const docFileLists = Object.values(docFiles) as File[][];
    const allFilesCount =
      docFileLists.reduce((acc, list) => acc + list.length, 0) + outrosFiles.length;
    const allFilesBytes =
      docFileLists
        .flat()
        .reduce((acc, f) => acc + f.size, 0) +
      outrosFiles.reduce((acc, f) => acc + f.size, 0);

    if (allFilesBytes > limits.maxTotalMb * 1024 * 1024) {
      setStepError(
        `O total dos anexos (${formatBytes(allFilesBytes)}) ultrapassa ${limits.maxTotalMb} MB.`
      );
      return;
    }

    setSubmitting(true);
    setStepError(null);

    try {
      const formData = new FormData();
      const payload = {
        token,
        tipoFicha: route.tipoFicha,
        website: websiteHoneypot,
        titular,
        possuiSegundoParticipante: Boolean(possuiSegundo),
        segundoParticipante: possuiSegundo
          ? {
              ...segundo,
              endereco: segundo.usarMesmoEndereco ? { ...titular.endereco } : segundo.endereco,
            }
          : null,
        imovelInfo: route.incluiImovel ? imovelInfo : null,
        documentosTexto: checklist.map((item) => ({
          checklistItemId: item.id,
          textoInformado: (docTextos[item.id] || '').trim(),
        })),
      };

      formData.append('payload', JSON.stringify(payload));
      for (const item of checklist) {
        const files = docFiles[item.id] || [];
        for (const f of files) {
          formData.append(`doc_${item.id}`, f);
        }
      }
      for (const f of outrosFiles) {
        formData.append('outros_documentos', f);
      }

      const resp = await fetch('/api/public/onboarding/submit', {
        method: 'POST',
        body: formData,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Não foi possível enviar sua ficha.');
      }
      setSubmitResult({
        protocolo: String(data.protocolo || ''),
        recebidoEm: String(data.recebidoEm || new Date().toISOString()),
        emailEnviado: Boolean(data.emailEnviado),
      });
      scrollTop();
    } catch (err: any) {
      setStepError(
        err?.message ||
          `Falha ao enviar (${allFilesCount} arquivo(s)). Tente novamente em instantes.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderEnderecoFields = (
    endereco: EnderecoOnboarding,
    onChange: (next: EnderecoOnboarding) => void,
    loadingCep: boolean,
    onCepBlurOrComplete: (cep: string) => void
  ) => (
    <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
      <div className="sm:col-span-2">
        <label className={labelCls}>CEP *</label>
        <div className="relative">
          <input
            type="text"
            inputMode="numeric"
            value={endereco.cep}
            onChange={(e) => {
              const masked = maskCep(e.target.value);
              onChange({ ...endereco, cep: masked });
              if (onlyDigits(masked).length === 8) {
                void onCepBlurOrComplete(masked);
              }
            }}
            placeholder="00000-000"
            className={cn(inputCls, 'pr-10 tabular-nums')}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7B8491]">
            {loadingCep ? (
              <Loader2 size={16} className="animate-spin text-[#F47B20]" />
            ) : (
              <Search size={15} />
            )}
          </span>
        </div>
      </div>

      <div className="sm:col-span-4">
        <label className={labelCls}>Logradouro *</label>
        <input
          type="text"
          value={endereco.logradouro}
          onChange={(e) => onChange({ ...endereco, logradouro: e.target.value })}
          placeholder="Rua, avenida ou alameda"
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-2">
        <label className={labelCls}>Número</label>
        <input
          type="text"
          value={endereco.numero}
          onChange={(e) => onChange({ ...endereco, numero: e.target.value })}
          placeholder="Ex.: 120"
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-4">
        <label className={labelCls}>Complemento</label>
        <input
          type="text"
          value={endereco.complemento}
          onChange={(e) => onChange({ ...endereco, complemento: e.target.value })}
          placeholder="Apto, bloco, sala"
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-2">
        <label className={labelCls}>Bairro</label>
        <input
          type="text"
          value={endereco.bairro}
          onChange={(e) => onChange({ ...endereco, bairro: e.target.value })}
          placeholder="Bairro"
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-3">
        <label className={labelCls}>Cidade *</label>
        <input
          type="text"
          value={endereco.cidade}
          onChange={(e) => onChange({ ...endereco, cidade: e.target.value })}
          placeholder="Cidade"
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-1">
        <label className={labelCls}>UF</label>
        <select
          value={endereco.estado}
          onChange={(e) => onChange({ ...endereco, estado: e.target.value })}
          className={inputCls}
        >
          <option value="">UF</option>
          {UFS.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const renderParticipanteForm = (
    data: ParticipanteOnboarding,
    setData: React.Dispatch<React.SetStateAction<ParticipanteOnboarding>>,
    isSegundo: boolean
  ) => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label className={labelCls}>Nome completo *</label>
          <input
            type="text"
            autoComplete="name"
            value={data.nomeCompleto}
            onChange={(e) => setData((p) => ({ ...p, nomeCompleto: e.target.value }))}
            placeholder="Nome completo conforme documento"
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>CPF *</label>
          <input
            type="text"
            inputMode="numeric"
            value={data.cpf}
            onChange={(e) => setData((p) => ({ ...p, cpf: maskCpf(e.target.value) }))}
            placeholder="000.000.000-00"
            className={cn(inputCls, 'tabular-nums')}
          />
        </div>

        <div>
          <label className={labelCls}>RG</label>
          <input
            type="text"
            value={data.rg}
            onChange={(e) => setData((p) => ({ ...p, rg: maskRg(e.target.value) }))}
            placeholder="00.000.000-0 SSP/SP"
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>Estado civil</label>
          <select
            value={data.estadoCivil}
            onChange={(e) => setData((p) => ({ ...p, estadoCivil: e.target.value }))}
            className={inputCls}
          >
            <option value="">Selecione</option>
            {ESTADOS_CIVIS.map((ec) => (
              <option key={ec} value={ec}>
                {ec}
              </option>
            ))}
          </select>
        </div>

        {requiresRegime(data.estadoCivil) && (
          <div>
            <label className={labelCls}>Regime de casamento</label>
            <select
              value={data.regimeCasamento}
              onChange={(e) => setData((p) => ({ ...p, regimeCasamento: e.target.value }))}
              className={inputCls}
            >
              <option value="">Selecione</option>
              {REGIMES_CASAMENTO.map((rg) => (
                <option key={rg} value={rg}>
                  {rg}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className={labelCls}>Profissão</label>
          <input
            type="text"
            value={data.profissao}
            onChange={(e) => setData((p) => ({ ...p, profissao: e.target.value }))}
            placeholder="Ex.: Engenheiro(a), Advogado(a)"
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>Nacionalidade</label>
          <input
            type="text"
            value={data.nacionalidade}
            onChange={(e) => setData((p) => ({ ...p, nacionalidade: e.target.value }))}
            placeholder="Brasileira"
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>Celular / WhatsApp *</label>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={data.celularWhatsapp}
            onChange={(e) => setData((p) => ({ ...p, celularWhatsapp: maskPhone(e.target.value) }))}
            placeholder="(11) 90000-0000"
            className={cn(inputCls, 'tabular-nums')}
          />
        </div>

        <div>
          <label className={labelCls}>E-mail *</label>
          <input
            type="email"
            autoComplete="email"
            value={data.email}
            onChange={(e) => setData((p) => ({ ...p, email: e.target.value }))}
            placeholder="voce@exemplo.com"
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>Telefone residencial</label>
          <input
            type="tel"
            inputMode="tel"
            value={data.telefoneResidencial}
            onChange={(e) =>
              setData((p) => ({ ...p, telefoneResidencial: maskPhone(e.target.value) }))
            }
            placeholder="(11) 0000-0000"
            className={cn(inputCls, 'tabular-nums')}
          />
        </div>

        <div>
          <label className={labelCls}>Telefone comercial</label>
          <input
            type="tel"
            inputMode="tel"
            value={data.telefoneComercial}
            onChange={(e) =>
              setData((p) => ({ ...p, telefoneComercial: maskPhone(e.target.value) }))
            }
            placeholder="(11) 0000-0000"
            className={cn(inputCls, 'tabular-nums')}
          />
        </div>
      </div>

      {/* Endereço */}
      <div className="pt-5 border-t border-[#D3D7DE]/70">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-[#1E2732]">Endereço completo</h3>
          {isSegundo && (
            <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(data.usarMesmoEndereco)}
                onChange={(e) =>
                  setData((p) => ({ ...p, usarMesmoEndereco: e.target.checked }))
                }
                className="w-4 h-4 rounded accent-[#F47B20]"
              />
              <span className="text-sm text-[#1E2732]">Usar o mesmo endereço</span>
            </label>
          )}
        </div>

        {isSegundo && data.usarMesmoEndereco ? (
          <p className="text-sm text-[#7B8491] bg-[#F4F4F9] rounded-xl px-4 py-3">
            Será utilizado o mesmo endereço informado na etapa anterior.
          </p>
        ) : (
          renderEnderecoFields(
            data.endereco,
            (next) => setData((p) => ({ ...p, endereco: next })),
            isSegundo ? cepLoadingSegundo : cepLoadingTitular,
            (cep) => handleCepLookup(isSegundo ? 'segundo' : 'titular', cep)
          )
        )}
      </div>
    </div>
  );

  const formattedExpiry = expiraEm
    ? (() => {
        try {
          return new Date(expiraEm).toLocaleDateString('pt-BR');
        } catch {
          return '';
        }
      })()
    : '';

  return (
    <div className="min-h-screen bg-[#F4F4F9] text-[#1E2732] flex flex-col">
      {/* Cabeçalho compacto */}
      <header className="bg-white/95 backdrop-blur-md border-b border-[#D3D7DE] sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white border border-[#D3D7DE]/80 flex items-center justify-center overflow-hidden shrink-0">
              {!logoError ? (
                <img
                  src={LOGOS.logo}
                  alt="Morada Urbana"
                  className="w-full h-full object-contain p-0.5"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <Building2 size={18} className="text-[#F47B20]" />
              )}
            </div>
            <span className="text-sm sm:text-[15px] font-semibold text-[#1E2732] truncate">
              Morada Urbana Consultoria Imobiliária
            </span>
          </div>
          {!submitResult && !tokenError && !validating && (
            <span className="text-xs font-medium text-[#7B8491] tabular-nums whitespace-nowrap shrink-0">
              Etapa {currentStep}/4
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {/* Loading */}
        {validating && (
          <div className="bg-white rounded-2xl border border-[#D3D7DE] p-10 text-center">
            <Loader2 size={28} className="animate-spin text-[#F47B20] mx-auto mb-3" />
            <p className="text-sm font-medium text-[#1E2732]">Validando seu link seguro...</p>
            <p className="text-xs text-[#7B8491] mt-1">Aguarde apenas um instante.</p>
          </div>
        )}

        {/* Erro de Token */}
        {!validating && tokenError && (
          <div className="bg-white rounded-2xl border border-[#D3D7DE] p-8 sm:p-10 text-center max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-[#F47B20]/10 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert size={24} className="text-[#F47B20]" />
            </div>
            <h1 className="text-xl font-semibold text-[#1E2732] mb-2">Link indisponível</h1>
            <p className="text-sm text-[#7B8491] leading-relaxed mb-6">{tokenError}</p>
            <p className="text-xs text-[#7B8491]">
              Dúvidas? Escreva para{' '}
              <a
                href="mailto:contato@moradaurbana.com.br"
                className="text-[#1E2732] font-medium underline underline-offset-2"
              >
                contato@moradaurbana.com.br
              </a>
            </p>
          </div>
        )}

        {/* Tela final de sucesso */}
        {!validating && !tokenError && submitResult && (
          <div className="bg-white rounded-2xl border border-[#D3D7DE] p-8 sm:p-12 text-center max-w-xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-[#F47B20]/10 flex items-center justify-center mx-auto mb-5">
              <CheckCircle2 size={30} className="text-[#F47B20]" />
            </div>
            <h1 className="text-2xl font-semibold text-[#1E2732] tracking-tight mb-2">
              Cadastro enviado com sucesso
            </h1>
            <p className="text-sm text-[#7B8491] leading-relaxed mb-6">
              Recebemos seus dados e documentos. Nossa equipe foi notificada em{' '}
              <span className="font-medium text-[#1E2732]">contato@moradaurbana.com.br</span> e
              dará andamento à análise em breve.
            </p>

            <div className="bg-[#F4F4F9] rounded-xl px-5 py-4 text-left space-y-2 mb-6">
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[#7B8491]">Protocolo</span>
                <span className="font-semibold text-[#1E2732] tabular-nums">
                  {submitResult.protocolo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[#7B8491]">Data e hora</span>
                <span className="font-medium text-[#1E2732] tabular-nums">
                  {new Date(submitResult.recebidoEm).toLocaleString('pt-BR')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[#7B8491]">Formulário</span>
                <span className="font-medium text-[#1E2732]">{route.label}</span>
              </div>
            </div>

            <p className="text-xs text-[#7B8491]">
              Guarde o número de protocolo para referência. Você já pode fechar esta página.
            </p>
          </div>
        )}

        {/* Formulário em 4 etapas */}
        {!validating && !tokenError && !submitResult && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#1E2732]">
                {route.tituloPublico}
              </h1>
              <p className="text-sm text-[#7B8491] mt-1.5 leading-relaxed">
                {route.subtituloPublico}
                {formattedExpiry && (
                  <span className="ml-1">· Válido até {formattedExpiry}.</span>
                )}
              </p>
            </div>

            <PublicStepper
              steps={steps}
              currentStep={currentStep}
              onStepClick={(s) => {
                if (s < currentStep) {
                  setStepError(null);
                  setCurrentStep(s);
                  scrollTop();
                }
              }}
            />

            {/* Campo honeypot invisível */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={websiteHoneypot}
              onChange={(e) => setWebsiteHoneypot(e.target.value)}
              className="hidden"
            />

            {/* Etapa 1: Seus Dados */}
            {currentStep === 1 && (
              <section className="bg-white rounded-2xl border border-[#D3D7DE] p-5 sm:p-7">
                <h2 className="text-lg font-semibold text-[#1E2732] mb-1">1. Seus Dados</h2>
                <p className="text-xs text-[#7B8491] mb-6">
                  Campos marcados com * são obrigatórios. Ao digitar o CEP, o endereço é preenchido automaticamente.
                </p>
                {renderParticipanteForm(titular, setTitular, false)}
              </section>
            )}

            {/* Etapa 2: 2º Participante / Cônjuge */}
            {currentStep === 2 && (
              <section className="bg-white rounded-2xl border border-[#D3D7DE] p-5 sm:p-7 space-y-6">
                <div>
                  <h2 className="text-lg font-semibold text-[#1E2732] mb-1">
                    2. Haverá {route.papelSegundoParticipante}?
                  </h2>
                  <p className="text-xs text-[#7B8491]">
                    Se não houver segunda pessoa ou cônjuge, basta selecionar &ldquo;Não&rdquo; para avançar.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPossuiSegundo(false);
                      setStepError(null);
                    }}
                    className={cn(
                      'min-h-[52px] rounded-xl border text-sm font-semibold transition-colors cursor-pointer',
                      possuiSegundo === false
                        ? 'bg-[#1E2732] text-white border-[#1E2732]'
                        : 'bg-white text-[#1E2732] border-[#D3D7DE] hover:border-[#1E2732]/40'
                    )}
                  >
                    Não
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPossuiSegundo(true);
                      setStepError(null);
                    }}
                    className={cn(
                      'min-h-[52px] rounded-xl border text-sm font-semibold transition-colors cursor-pointer',
                      possuiSegundo === true
                        ? 'bg-[#1E2732] text-white border-[#1E2732]'
                        : 'bg-white text-[#1E2732] border-[#D3D7DE] hover:border-[#1E2732]/40'
                    )}
                  >
                    Sim
                  </button>
                </div>

                {possuiSegundo === true && (
                  <div className="pt-5 border-t border-[#D3D7DE]/70">
                    {renderParticipanteForm(segundo, setSegundo, true)}
                  </div>
                )}
              </section>
            )}

            {/* Etapa 3: Dados Complementares */}
            {currentStep === 3 && (
              <div className="space-y-4">
                <section
                  className={cn(
                    'bg-white rounded-2xl border p-5 sm:p-7',
                    route.destacaBanco ? 'border-[#F47B20]/60' : 'border-[#D3D7DE]'
                  )}
                >
                  <div className="flex items-start gap-3 mb-5">
                    <Landmark
                      size={20}
                      className={cn(
                        'shrink-0 mt-0.5',
                        route.destacaBanco ? 'text-[#F47B20]' : 'text-[#7B8491]'
                      )}
                    />
                    <div>
                      <h2 className="text-lg font-semibold text-[#1E2732]">
                        Dados bancários{' '}
                        <span className="text-xs font-normal text-[#7B8491]">
                          {route.destacaBanco ? '(obrigatório para recebimento)' : '(opcional)'}
                        </span>
                      </h2>
                      <p className="text-xs text-[#7B8491] mt-0.5">
                        {route.destacaBanco
                          ? 'Informe a conta e/ou chave PIX para recebimento dos valores da venda.'
                          : 'Se preferir, você pode informar seus dados bancários agora ou deixar em branco.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Banco</label>
                      <input
                        type="text"
                        value={titular.dadosBancarios?.banco || ''}
                        onChange={(e) =>
                          setTitular((p) => ({
                            ...p,
                            dadosBancarios: {
                              ...(p.dadosBancarios || {
                                banco: '',
                                agencia: '',
                                conta: '',
                                tipoConta: 'Corrente',
                                pix: '',
                              }),
                              banco: e.target.value,
                            },
                          }))
                        }
                        placeholder="Ex.: Itaú, Bradesco, Nubank"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Agência</label>
                      <input
                        type="text"
                        value={titular.dadosBancarios?.agencia || ''}
                        onChange={(e) =>
                          setTitular((p) => ({
                            ...p,
                            dadosBancarios: {
                              ...(p.dadosBancarios || {
                                banco: '',
                                agencia: '',
                                conta: '',
                                tipoConta: 'Corrente',
                                pix: '',
                              }),
                              agencia: e.target.value,
                            },
                          }))
                        }
                        placeholder="0000"
                        className={cn(inputCls, 'tabular-nums')}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Conta</label>
                      <input
                        type="text"
                        value={titular.dadosBancarios?.conta || ''}
                        onChange={(e) =>
                          setTitular((p) => ({
                            ...p,
                            dadosBancarios: {
                              ...(p.dadosBancarios || {
                                banco: '',
                                agencia: '',
                                conta: '',
                                tipoConta: 'Corrente',
                                pix: '',
                              }),
                              conta: e.target.value,
                            },
                          }))
                        }
                        placeholder="00000-0"
                        className={cn(inputCls, 'tabular-nums')}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Tipo de conta</label>
                      <select
                        value={titular.dadosBancarios?.tipoConta || 'Corrente'}
                        onChange={(e) =>
                          setTitular((p) => ({
                            ...p,
                            dadosBancarios: {
                              ...(p.dadosBancarios || {
                                banco: '',
                                agencia: '',
                                conta: '',
                                tipoConta: 'Corrente',
                                pix: '',
                              }),
                              tipoConta: e.target.value,
                            },
                          }))
                        }
                        className={inputCls}
                      >
                        <option value="Corrente">Conta Corrente</option>
                        <option value="Poupança">Conta Poupança</option>
                        <option value="Pagamento">Conta de Pagamento</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Chave PIX</label>
                      <input
                        type="text"
                        value={titular.dadosBancarios?.pix || ''}
                        onChange={(e) =>
                          setTitular((p) => ({
                            ...p,
                            dadosBancarios: {
                              ...(p.dadosBancarios || {
                                banco: '',
                                agencia: '',
                                conta: '',
                                tipoConta: 'Corrente',
                                pix: '',
                              }),
                              pix: e.target.value,
                            },
                          }))
                        }
                        placeholder="CPF, e-mail, celular ou aleatória"
                        className={inputCls}
                      />
                    </div>
                  </div>
                </section>

                {route.incluiImovel && (
                  <section className="bg-white rounded-2xl border border-[#D3D7DE] p-5 sm:p-7">
                    <h2 className="text-lg font-semibold text-[#1E2732] mb-1">
                      Dados do imóvel
                    </h2>
                    <p className="text-xs text-[#7B8491] mb-5">
                      Na próxima etapa você também poderá anexar o carnê de IPTU e a matrícula.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>SQL / Inscrição do IPTU</label>
                        <input
                          type="text"
                          value={imovelInfo.sqlIptu}
                          onChange={(e) =>
                            setImovelInfo((p) => ({ ...p, sqlIptu: e.target.value }))
                          }
                          placeholder="000.000.0000-0"
                          className={cn(inputCls, 'tabular-nums')}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Exercício do IPTU</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={imovelInfo.iptuExercicio}
                          onChange={(e) =>
                            setImovelInfo((p) => ({ ...p, iptuExercicio: e.target.value }))
                          }
                          placeholder="2026"
                          maxLength={4}
                          className={cn(inputCls, 'tabular-nums')}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Nº da Matrícula</label>
                        <input
                          type="text"
                          value={imovelInfo.matriculaNumero}
                          onChange={(e) =>
                            setImovelInfo((p) => ({ ...p, matriculaNumero: e.target.value }))
                          }
                          placeholder="Ex.: 45.120"
                          className={cn(inputCls, 'tabular-nums')}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Cartório de Registro (CRI)</label>
                        <input
                          type="text"
                          value={imovelInfo.matriculaCartorio}
                          onChange={(e) =>
                            setImovelInfo((p) => ({ ...p, matriculaCartorio: e.target.value }))
                          }
                          placeholder="Ex.: 1º CRI de São Paulo"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* Etapa 4: Documentos e Envio */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <div className="px-1">
                  <h2 className="text-lg font-semibold text-[#1E2732]">4. Documentos e Envio</h2>
                  <p className="text-xs text-[#7B8491] mt-1">
                    Envie fotos nítidas ou arquivos PDF. Você pode tirar a foto diretamente pelo celular.
                  </p>
                </div>

                {checklist.map((item) => (
                  <div key={item.id}>
                    <DocumentUploadCard
                      item={item}
                      texto={docTextos[item.id] || ''}
                      onTextoChange={(val) => {
                        setDocTextos((prev) => ({ ...prev, [item.id]: val }));
                        setDocErrors((prev) => {
                          const copy = { ...prev };
                          delete copy[item.id];
                          return copy;
                        });
                      }}
                      files={docFiles[item.id] || []}
                      onAddFiles={(files) => handleAddChecklistFiles(item.id, files)}
                      onRemoveFile={(idx) => handleRemoveChecklistFile(item.id, idx)}
                      maxFileMb={limits.maxFileMb}
                      errorMessage={docErrors[item.id]}
                    />
                  </div>
                ))}

                {/* Outros documentos opcionais */}
                <div className="bg-white rounded-2xl border border-[#D3D7DE] p-5">
                  <div className="flex flex-wrap items-baseline gap-x-2 mb-1">
                    <h3 className="text-[15px] font-semibold text-[#1E2732]">
                      Outros documentos
                    </h3>
                    <span className="text-xs text-[#7B8491]">Opcional</span>
                  </div>
                  <p className="text-xs text-[#7B8491] mb-3">
                    Procuração, certidões adicionais ou qualquer arquivo complementar.
                  </p>

                  <input
                    ref={outrosInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      setOutrosFiles((prev) => addValidatedFiles(prev, e.target.files));
                      if (outrosInputRef.current) outrosInputRef.current.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => outrosInputRef.current?.click()}
                    className="w-full min-h-[50px] px-4 py-3 rounded-xl border border-dashed border-[#D3D7DE] bg-[#F4F4F9] text-sm font-medium text-[#1E2732] hover:border-[#F47B20] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Upload size={16} className="text-[#7B8491]" />
                    <span>Anexar outros documentos</span>
                  </button>

                  {outrosFiles.length > 0 && (
                    <ul className="mt-3 divide-y divide-[#D3D7DE]/60 border-t border-[#D3D7DE]/60">
                      {outrosFiles.map((file, idx) => (
                        <li
                          key={`${file.name}-${idx}`}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText size={16} className="text-[#F47B20] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#1E2732] truncate">
                                {file.name}
                              </p>
                              <p className="text-[11px] text-[#7B8491] tabular-nums">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setOutrosFiles((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#7B8491] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Remover ${file.name}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* Erro inline */}
            {stepError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700"
              >
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <span>{stepError}</span>
              </div>
            )}

            {/* Barra de ações */}
            <div className="flex items-center justify-between gap-3 pt-2 pb-6">
              {currentStep > 1 ? (
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={submitting}
                  className="min-h-[48px] px-5 rounded-xl bg-white border border-[#D3D7DE] text-sm font-medium text-[#1E2732] hover:bg-white/80 inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft size={16} />
                  <span>Voltar</span>
                </button>
              ) : (
                <div />
              )}

              {currentStep < 4 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[48px] px-6 rounded-xl bg-[#1E2732] text-white text-sm font-semibold hover:bg-[#1E2732]/90 active:scale-[0.99] inline-flex items-center gap-2 transition-all cursor-pointer"
                >
                  <span>Continuar</span>
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={submitting}
                  className="min-h-[48px] px-7 rounded-xl bg-[#F47B20] text-white text-sm font-semibold hover:bg-[#F47B20]/90 active:scale-[0.99] inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={17} className="animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : (
                    <>
                      <span>Enviar cadastro</span>
                      <CheckCircle2 size={17} />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
