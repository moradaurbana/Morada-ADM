export function onlyDigits(value: string): string {
  return String(value || '').replace(/\D/g, '');
}

export function maskCpf(value: string): string {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function maskPhone(value: string): string {
  const digits = onlyDigits(value).slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function maskCep(value: string): string {
  const digits = onlyDigits(value).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function maskRg(value: string): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[^0-9A-Z.\-/\s]/g, '')
    .slice(0, 24);
}

export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(cpf[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(cpf[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(cpf[10]);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(String(value || '').trim());
}

export interface ViaCepResult {
  logradouro: string;
  bairro: string;
  cidade: string;
  estado: string;
}

export async function fetchAddressByCep(rawCep: string): Promise<ViaCepResult | null> {
  const cep = onlyDigits(rawCep);
  if (cep.length !== 8) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data || data.erro) return null;
    return {
      logradouro: String(data.logradouro || ''),
      bairro: String(data.bairro || ''),
      cidade: String(data.localidade || ''),
      estado: String(data.uf || '').toUpperCase().slice(0, 2),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatEnderecoResumo(end?: {
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  cep?: string;
}): string {
  if (!end) return '';
  const parts = [
    [end.logradouro, end.numero].filter(Boolean).join(', '),
    end.complemento,
    end.bairro,
    [end.cidade, end.estado].filter(Boolean).join(' - '),
    end.cep ? `CEP ${maskCep(end.cep)}` : '',
  ].filter(Boolean);
  return parts.join(', ');
}

export function buildWhatsAppShareUrl(params: {
  telefone?: string | null;
  destinatarioNome?: string | null;
  tipoLabel: string;
  url: string;
  expiraEm: string;
}): string {
  const digits = onlyDigits(params.telefone || '');
  const phoneWithCountry =
    digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;

  const firstName = String(params.destinatarioNome || '').trim().split(/\s+/)[0] || '';
  const saudacao = firstName ? `Olá, ${firstName}!` : 'Olá!';
  const validade = (() => {
    try {
      return new Date(params.expiraEm).toLocaleDateString('pt-BR');
    } catch {
      return '';
    }
  })();

  const message = [
    `${saudacao} Aqui é da *Morada Urbana Consultoria Imobiliária*.`,
    '',
    `Para darmos andamento ao seu processo (${params.tipoLabel}), preencha sua ficha cadastral e envie os documentos pelo link seguro abaixo:`,
    params.url,
    validade ? `\nEste link é pessoal e válido até ${validade}.` : '',
    '\nQualquer dúvida, estamos à disposição.',
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim();

  const encoded = encodeURIComponent(message);
  return phoneWithCountry.length >= 12
    ? `https://wa.me/${phoneWithCountry}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
