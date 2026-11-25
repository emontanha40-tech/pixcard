import { normalizeCpf } from './cpf.js';
import { addCents, assertCents, calculateTaxaPorFora, type Cents } from './money.js';
import { normalizeBrazilianWhatsapp } from './phone.js';
import { assertThemeId, type GiftCardThemeId } from './themes.js';

export interface ValidatedBatchCsvRow {
  lineNumber: number;
  recipientName: string;
  recipientCpf: string;
  recipientWhatsapp: string;
  netAmountCents: Cents;
  feeCents: Cents;
  grossAmountCents: Cents;
  themeId: GiftCardThemeId;
  personalMessage: string | null;
  scheduledAt: Date | null;
}

export interface InvalidBatchCsvRow {
  lineNumber: number;
  errors: string[];
}

export interface BatchCsvValidationReport {
  totalRows: number;
  validRows: ValidatedBatchCsvRow[];
  invalidRows: InvalidBatchCsvRow[];
  totalNetCents: Cents;
  totalFeeCents: Cents;
  totalGrossCents: Cents;
}

/**
 * Parses a BRL currency string like "100", "150,00", "R$ 200.50" into exact integer cents
 * WITHOUT ever using floating-point arithmetic.
 */
export function parseBrlStringToIntegerCents(raw: string): Cents {
  const cleaned = raw.replace(/^R\$\s*/i, '').trim();
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid BRL amount string: "${raw}"`);
  }
  const reais = Number.parseInt(match[1]!, 10);
  const centsPart = match[2] ? Number.parseInt(match[2].padEnd(2, '0'), 10) : 0;
  return assertCents(reais * 100 + centsPart, { fieldName: 'valor_reais' });
}

function splitCsvLine(line: string, delimiter: ',' | ';'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseAndValidateBatchCsv(csvText: string): BatchCsvValidationReport {
  const rawLines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    return {
      totalRows: 0,
      validRows: [],
      invalidRows: [{ lineNumber: 1, errors: ['CSV deve conter cabeçalho e ao menos 1 linha de presenteado'] }],
      totalNetCents: 0 as Cents,
      totalFeeCents: 0 as Cents,
      totalGrossCents: 0 as Cents,
    };
  }

  const headerLine = rawLines[0]!;
  const delimiter: ',' | ';' = headerLine.split(';').length > headerLine.split(',').length ? ';' : ',';
  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.toLowerCase().trim());

  const idx = {
    nome: headers.indexOf('nome'),
    cpf: headers.indexOf('cpf'),
    whatsapp: headers.indexOf('whatsapp'),
    valor: headers.indexOf('valor_reais'),
    tema: headers.indexOf('tema'),
    mensagem: headers.indexOf('mensagem'),
    agendamento: headers.indexOf('agendamento'),
  };

  if (idx.nome < 0 || idx.cpf < 0 || idx.whatsapp < 0 || idx.valor < 0) {
    return {
      totalRows: rawLines.length - 1,
      validRows: [],
      invalidRows: [
        {
          lineNumber: 1,
          errors: ['Cabeçalho obrigatório ausente: nome,cpf,whatsapp,valor_reais (opcionais: tema,mensagem,agendamento)'],
        },
      ],
      totalNetCents: 0 as Cents,
      totalFeeCents: 0 as Cents,
      totalGrossCents: 0 as Cents,
    };
  }

  const validRows: ValidatedBatchCsvRow[] = [];
  const invalidRows: InvalidBatchCsvRow[] = [];
  let totalNetCents = 0 as Cents;
  let totalFeeCents = 0 as Cents;
  let totalGrossCents = 0 as Cents;

  for (let i = 1; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const cols = splitCsvLine(rawLines[i]!, delimiter);
    const errors: string[] = [];

    const name = (cols[idx.nome] ?? '').trim();
    if (name.length < 3) {
      errors.push('Nome deve ter ao menos 3 caracteres');
    }

    let cpf = '';
    try {
      cpf = normalizeCpf(cols[idx.cpf] ?? '');
    } catch {
      errors.push('CPF inválido');
    }

    let whatsapp = '';
    try {
      whatsapp = normalizeBrazilianWhatsapp(cols[idx.whatsapp] ?? '');
    } catch {
      errors.push('WhatsApp brasileiro inválido');
    }

    let netAmountCents: Cents | null = null;
    let feeCents: Cents | null = null;
    let grossAmountCents: Cents | null = null;
    try {
      const parsedNet = parseBrlStringToIntegerCents(cols[idx.valor] ?? '');
      const pricing = calculateTaxaPorFora(parsedNet);
      netAmountCents = pricing.netAmountCents;
      feeCents = pricing.feeCents;
      grossAmountCents = pricing.grossAmountCents;
    } catch {
      errors.push('Valor inválido (use entre R$ 20 e R$ 10.000)');
    }

    let themeId: GiftCardThemeId = 'metas';
    const rawTheme = idx.tema >= 0 ? (cols[idx.tema] ?? '').trim() : '';
    if (rawTheme) {
      try {
        themeId = assertThemeId(rawTheme);
      } catch {
        errors.push(`Tema inválido: "${rawTheme}"`);
      }
    }

    const personalMessage = idx.mensagem >= 0 && cols[idx.mensagem]
      ? cols[idx.mensagem]!.trim().slice(0, 240)
      : null;

    let scheduledAt: Date | null = null;
    const rawSched = idx.agendamento >= 0 ? (cols[idx.agendamento] ?? '').trim() : '';
    if (rawSched) {
      const parsedDate = new Date(rawSched);
      if (Number.isNaN(parsedDate.getTime())) {
        errors.push('Data de agendamento inválida (use formato ISO)');
      } else {
        scheduledAt = parsedDate;
      }
    }

    if (errors.length > 0 || netAmountCents === null || feeCents === null || grossAmountCents === null) {
      invalidRows.push({ lineNumber, errors });
      continue;
    }

    totalNetCents = addCents(totalNetCents, netAmountCents);
    totalFeeCents = addCents(totalFeeCents, feeCents);
    totalGrossCents = addCents(totalGrossCents, grossAmountCents);

    validRows.push({
      lineNumber,
      recipientName: name,
      recipientCpf: cpf,
      recipientWhatsapp: whatsapp,
      netAmountCents,
      feeCents,
      grossAmountCents,
      themeId,
      personalMessage,
      scheduledAt,
    });
  }

  return {
    totalRows: rawLines.length - 1,
    validRows,
    invalidRows,
    totalNetCents,
    totalFeeCents,
    totalGrossCents,
  };
}
