import { Injectable } from '@nestjs/common';
import type { PlatformRulesConfig } from '@hajjly/shared';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_PLATFORM_RULES: PlatformRulesConfig = {
  maxInstalments: 10,
  customDatesAllowed: true,
  reminderDays: [14, 7, 3, 1],
  firstPaymentHours: 72,
  applicationSlaDays: 5,
  cancelChoiceDays: 7,
  defaultServiceFeeMinor: '20000000',
  feeRefundCutoffDays: 60,
  defaultMinPaidSeats: 12,
};

const CACHE_TTL_MS = 30_000;

@Injectable()
export class PlatformRulesService {
  private cached: { value: PlatformRulesConfig; expiresAt: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<PlatformRulesConfig> {
    const now = Date.now();
    if (this.cached && this.cached.expiresAt > now) return this.cached.value;
    const row = await this.prisma.platformRule.findUnique({ where: { key: 'platform_rules' } });
    const value: PlatformRulesConfig = {
      ...DEFAULT_PLATFORM_RULES,
      ...((row?.value ?? {}) as Partial<PlatformRulesConfig>),
    };
    this.cached = { value, expiresAt: now + CACHE_TTL_MS };
    return value;
  }

  invalidate(): void {
    this.cached = null;
  }
}
