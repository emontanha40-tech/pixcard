import type { Redis } from 'ioredis';

export interface RiskControlConfig {
  killSwitchOrders: boolean;
  killSwitchPayouts: boolean;
  maxOrderNetCents: number;
  maxDailyPayerNetCents: number;
  maxDailyGlobalNetCents: number;
  manualReviewThresholdCents: number;
  updatedAt: string;
}

export interface PendingReviewItem {
  giftCardId: string;
  netAmountCents: number;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'BLOCKED';
  reason: string;
  updatedAt: string;
}

const DEFAULT_CONFIG: Omit<RiskControlConfig, 'updatedAt'> = {
  killSwitchOrders: false,
  killSwitchPayouts: false,
  maxOrderNetCents: Number(process.env.RISK_MAX_ORDER_NET_CENTS ?? 500_000), // R$ 5.000,00
  maxDailyPayerNetCents: Number(process.env.RISK_MAX_DAILY_PAYER_NET_CENTS ?? 1_000_000), // R$ 10.000,00
  maxDailyGlobalNetCents: Number(process.env.RISK_MAX_DAILY_GLOBAL_NET_CENTS ?? 10_000_000), // R$ 100.000,00
  manualReviewThresholdCents: Number(process.env.RISK_MANUAL_REVIEW_THRESHOLD_CENTS ?? 100_000), // R$ 1.000,00
};

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export class RiskControlService {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  private configKey(): string {
    return `${this.prefix}:risk:config`;
  }

  private globalVolumeKey(day = todayKey()): string {
    return `${this.prefix}:risk:vol:global:${day}`;
  }

  private payerVolumeKey(payerDoc: string, day = todayKey()): string {
    return `${this.prefix}:risk:vol:payer:${day}:${payerDoc}`;
  }

  private reviewHashKey(): string {
    return `${this.prefix}:risk:reviews`;
  }

  async getConfig(): Promise<RiskControlConfig> {
    const raw = await this.redis.get(this.configKey());
    if (!raw) {
      return { ...DEFAULT_CONFIG, updatedAt: new Date().toISOString() };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<RiskControlConfig>;
      return {
        killSwitchOrders: Boolean(parsed.killSwitchOrders ?? DEFAULT_CONFIG.killSwitchOrders),
        killSwitchPayouts: Boolean(parsed.killSwitchPayouts ?? DEFAULT_CONFIG.killSwitchPayouts),
        maxOrderNetCents:
          typeof parsed.maxOrderNetCents === 'number' && parsed.maxOrderNetCents >= 2000
            ? Math.round(parsed.maxOrderNetCents)
            : DEFAULT_CONFIG.maxOrderNetCents,
        maxDailyPayerNetCents:
          typeof parsed.maxDailyPayerNetCents === 'number' && parsed.maxDailyPayerNetCents >= 2000
            ? Math.round(parsed.maxDailyPayerNetCents)
            : DEFAULT_CONFIG.maxDailyPayerNetCents,
        maxDailyGlobalNetCents:
          typeof parsed.maxDailyGlobalNetCents === 'number' && parsed.maxDailyGlobalNetCents >= 2000
            ? Math.round(parsed.maxDailyGlobalNetCents)
            : DEFAULT_CONFIG.maxDailyGlobalNetCents,
        manualReviewThresholdCents:
          typeof parsed.manualReviewThresholdCents === 'number' && parsed.manualReviewThresholdCents >= 2000
            ? Math.round(parsed.manualReviewThresholdCents)
            : DEFAULT_CONFIG.manualReviewThresholdCents,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    } catch {
      return { ...DEFAULT_CONFIG, updatedAt: new Date().toISOString() };
    }
  }

  async updateConfig(patch: Partial<Omit<RiskControlConfig, 'updatedAt'>>): Promise<RiskControlConfig> {
    const current = await this.getConfig();
    const next: RiskControlConfig = {
      killSwitchOrders: patch.killSwitchOrders ?? current.killSwitchOrders,
      killSwitchPayouts: patch.killSwitchPayouts ?? current.killSwitchPayouts,
      maxOrderNetCents:
        typeof patch.maxOrderNetCents === 'number' && Number.isFinite(patch.maxOrderNetCents)
          ? Math.max(2000, Math.round(patch.maxOrderNetCents))
          : current.maxOrderNetCents,
      maxDailyPayerNetCents:
        typeof patch.maxDailyPayerNetCents === 'number' && Number.isFinite(patch.maxDailyPayerNetCents)
          ? Math.max(2000, Math.round(patch.maxDailyPayerNetCents))
          : current.maxDailyPayerNetCents,
      maxDailyGlobalNetCents:
        typeof patch.maxDailyGlobalNetCents === 'number' && Number.isFinite(patch.maxDailyGlobalNetCents)
          ? Math.max(2000, Math.round(patch.maxDailyGlobalNetCents))
          : current.maxDailyGlobalNetCents,
      manualReviewThresholdCents:
        typeof patch.manualReviewThresholdCents === 'number' && Number.isFinite(patch.manualReviewThresholdCents)
          ? Math.max(2000, Math.round(patch.manualReviewThresholdCents))
          : current.manualReviewThresholdCents,
      updatedAt: new Date().toISOString(),
    };
    await this.redis.set(this.configKey(), JSON.stringify(next));
    return next;
  }

  async checkOrderAllowed(params: {
    netAmountCents: number;
    buyerDocument: string;
  }): Promise<{ allowed: true } | { allowed: false; code: string; message: string }> {
    const cfg = await this.getConfig();
    if (cfg.killSwitchOrders) {
      return {
        allowed: false,
        code: 'EMERGENCY_ORDERS_PAUSED',
        message: 'Emissão de novos PixCards pausada temporariamente por manutenção de segurança.',
      };
    }
    if (params.netAmountCents > cfg.maxOrderNetCents) {
      return {
        allowed: false,
        code: 'ORDER_LIMIT_EXCEEDED',
        message: `Valor acima do limite operacional por pedido (máx. R$ ${(cfg.maxOrderNetCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}).`,
      };
    }

    const [payerRaw, globalRaw] = await Promise.all([
      this.redis.get(this.payerVolumeKey(params.buyerDocument)),
      this.redis.get(this.globalVolumeKey()),
    ]);
    const payerUsed = Number(payerRaw ?? 0);
    const globalUsed = Number(globalRaw ?? 0);

    if (payerUsed + params.netAmountCents > cfg.maxDailyPayerNetCents) {
      return {
        allowed: false,
        code: 'DAILY_PAYER_LIMIT_EXCEEDED',
        message: 'Limite diário de envio por pagador atingido. Tente novamente amanhã ou contate o suporte.',
      };
    }
    if (globalUsed + params.netAmountCents > cfg.maxDailyGlobalNetCents) {
      return {
        allowed: false,
        code: 'DAILY_GLOBAL_LIMIT_EXCEEDED',
        message: 'Teto operacional diário da plataforma atingido por segurança. Tente novamente em breve.',
      };
    }

    return { allowed: true };
  }

  async recordOrderVolume(params: { netAmountCents: number; buyerDocument: string }): Promise<void> {
    const pKey = this.payerVolumeKey(params.buyerDocument);
    const gKey = this.globalVolumeKey();
    const pipe = this.redis.pipeline();
    pipe.incrby(pKey, params.netAmountCents);
    pipe.expire(pKey, 60 * 60 * 30);
    pipe.incrby(gKey, params.netAmountCents);
    pipe.expire(gKey, 60 * 60 * 30);
    await pipe.exec();
  }

  async checkPayoutAllowed(params: {
    giftCardId: string;
    netAmountCents: number;
  }): Promise<{ allowed: true } | { allowed: false; code: string; statusCode: number; message: string }> {
    const cfg = await this.getConfig();
    if (cfg.killSwitchPayouts) {
      return {
        allowed: false,
        code: 'EMERGENCY_PAYOUTS_PAUSED',
        statusCode: 503,
        message: 'Transferências Pix temporariamente pausadas por proteção operacional. Tente novamente em instantes.',
      };
    }

    const existingRaw = await this.redis.hget(this.reviewHashKey(), params.giftCardId);
    if (existingRaw) {
      try {
        const existing = JSON.parse(existingRaw) as PendingReviewItem;
        if (existing.status === 'APPROVED') {
          return { allowed: true };
        }
        if (existing.status === 'BLOCKED') {
          return {
            allowed: false,
            code: 'PAYOUT_BLOCKED_BY_RISK',
            statusCode: 403,
            message: 'Este resgate foi bloqueado pela análise de segurança. Contate o suporte PixCard.',
          };
        }
        return {
          allowed: false,
          code: 'PAYOUT_UNDER_MANUAL_REVIEW',
          statusCode: 202,
          message:
            'Resgate de alto valor encaminhado para validação rápida da equipe de segurança. Assim que liberado, basta confirmar o resgate.',
        };
      } catch {
        // Ignore corrupt cache item
      }
    }

    if (params.netAmountCents >= cfg.manualReviewThresholdCents) {
      const item: PendingReviewItem = {
        giftCardId: params.giftCardId,
        netAmountCents: params.netAmountCents,
        status: 'PENDING_REVIEW',
        reason: `Valor acima da alçada automática (R$ ${(cfg.manualReviewThresholdCents / 100).toFixed(2)})`,
        updatedAt: new Date().toISOString(),
      };
      await this.redis.hset(this.reviewHashKey(), params.giftCardId, JSON.stringify(item));
      return {
        allowed: false,
        code: 'PAYOUT_UNDER_MANUAL_REVIEW',
        statusCode: 202,
        message:
          'Por segurança, resgates acima da alçada automática passam por conferência rápida de um administrador autorizado.',
      };
    }

    return { allowed: true };
  }

  async setManualReviewDecision(params: {
    giftCardId: string;
    decision: 'APPROVED' | 'BLOCKED';
    reason?: string;
    netAmountCents?: number;
  }): Promise<PendingReviewItem> {
    const existingRaw = await this.redis.hget(this.reviewHashKey(), params.giftCardId);
    let prevAmount = params.netAmountCents ?? 0;
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw) as PendingReviewItem;
        prevAmount = parsed.netAmountCents;
      } catch {
        // Ignore
      }
    }
    const next: PendingReviewItem = {
      giftCardId: params.giftCardId,
      netAmountCents: prevAmount,
      status: params.decision,
      reason: params.reason?.trim() || (params.decision === 'APPROVED' ? 'Liberado por administrador' : 'Bloqueado por administrador'),
      updatedAt: new Date().toISOString(),
    };
    await this.redis.hset(this.reviewHashKey(), params.giftCardId, JSON.stringify(next));
    return next;
  }

  async listReviewItems(): Promise<PendingReviewItem[]> {
    const all = await this.redis.hgetall(this.reviewHashKey());
    const items: PendingReviewItem[] = [];
    for (const raw of Object.values(all)) {
      try {
        items.push(JSON.parse(raw) as PendingReviewItem);
      } catch {
        // Ignore
      }
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
