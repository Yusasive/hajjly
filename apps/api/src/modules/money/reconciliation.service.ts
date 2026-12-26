import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type ReconciliationItem, type ReconciliationRun } from '@prisma/client';
import { toMoney, type ReconciliationItemView, type ReconciliationResult, type ReconciliationRunView } from '@hajjly/shared';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../integrations/payments/payment.provider';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { ReconciliationRunStateMachine } from './reconciliation.state-machine';

type NewItem = Omit<Prisma.ReconciliationItemCreateManyInput, 'runId'>;

/** A run stuck in RUNNING this long is treated as crashed and may start again. */
const STUCK_AFTER_MS = 60 * 60_000;
/** Lagos is UTC+1 all year (no daylight saving). */
const LAGOS_OFFSET_MS = 3_600_000;

/** What the card or account was charged: the seat payment and the provider's charge. */
const charged = (p: { amountMinor: bigint; chargeMinor: bigint }) => p.amountMinor + p.chargeMinor;

/** The Lagos calendar day as UTC instants: [00:00 WAT, next 00:00 WAT). */
export function lagosDay(date: string): { start: Date; end: Date } {
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - LAGOS_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

/** Yesterday's date in Lagos. */
export function lagosYesterday(now = new Date()): string {
  return new Date(now.getTime() + LAGOS_OFFSET_MS - 86_400_000).toISOString().slice(0, 10);
}

/**
 * P-07, TRD 7.7: nightly matching of Paystack transactions, refunds and
 * settlements against Hajjly's records. One run per provider and day (a re-run
 * returns the existing completed run). Mismatches become work items for
 * staff; nothing is corrected automatically.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: ReconciliationRunStateMachine,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  async run(date = lagosYesterday(), now = new Date()): Promise<ReconciliationRunView> {
    const { start, end } = lagosDay(date);
    const run = await this.claim(start, end, now);
    if (!run) return this.view((await this.prisma.reconciliationRun.findUniqueOrThrow({ where: { provider_periodStart_periodEnd: { provider: 'paystack', periodStart: start, periodEnd: end } } })).id);

    try {
      const items = [...(await this.transactions(start, end)), ...(await this.refunds(start, end)), ...(await this.settlements(start, end))];
      const count = (r: ReconciliationResult) => items.filter((i) => i.result === r).length;
      await this.prisma.$transaction(async (tx) => {
        await tx.reconciliationItem.deleteMany({ where: { runId: run.id } }); // a re-run of a failed run starts clean
        if (items.length) await tx.reconciliationItem.createMany({ data: items.map((i) => ({ ...i, runId: run.id })) });
        await this.runs.transition(tx, run.id, 'COMPLETED', {
          matchedCount: count('MATCHED'),
          missingInHajjly: count('MISSING_IN_HAJJLY'),
          missingAtProvider: count('MISSING_AT_PROVIDER'),
          amountMismatch: count('AMOUNT_MISMATCH'),
          error: null,
          finishedAt: new Date(),
        });
      });
      const problems = items.length - count('MATCHED');
      if (problems) this.logger.warn({ alert: 'RECONCILIATION_MISMATCH', date, problems }, 'Reconciliation found items to check');
    } catch (err) {
      await this.prisma.$transaction((tx) => this.runs.transition(tx, run.id, 'FAILED', { error: String(err).slice(0, 1000), finishedAt: new Date() }));
      this.logger.error({ alert: 'RECONCILIATION_FAILED', date, err: String(err) }, 'Reconciliation run failed');
    }
    return this.view(run.id);
  }

  async listRuns(): Promise<ReconciliationRunView[]> {
    const runs = await this.prisma.reconciliationRun.findMany({ orderBy: { periodStart: 'desc' }, take: 60 });
    return Promise.all(runs.map((r) => this.view(r.id, r)));
  }

  async items(runId: string, result?: ReconciliationResult): Promise<ReconciliationItemView[]> {
    if (!(await this.prisma.reconciliationRun.findUnique({ where: { id: runId } }))) throw ApiError.notFound('Run not found.');
    const rows = await this.prisma.reconciliationItem.findMany({ where: { runId, ...(result ? { result } : {}) }, orderBy: [{ result: 'asc' }, { createdAt: 'asc' }] });
    return this.itemViews(rows);
  }

  /** Staff record what they found and did. The item itself is never changed to MATCHED. */
  async resolve(adminId: string, itemId: string, note: string): Promise<ReconciliationItemView> {
    const item = await this.prisma.$transaction(async (tx) => {
      const i = await tx.reconciliationItem.findUnique({ where: { id: itemId } });
      if (!i) throw ApiError.notFound('Item not found.');
      if (i.result === 'MATCHED') throw new ApiError('CONFLICT', 'Matched items need no resolution.', HttpStatus.CONFLICT);
      if (i.resolvedAt) throw new ApiError('CONFLICT', 'This item is already resolved.', HttpStatus.CONFLICT);
      const updated = await tx.reconciliationItem.update({ where: { id: itemId }, data: { resolution: note, resolvedById: adminId, resolvedAt: new Date() } });
      await this.audit.record(tx, { action: 'RECONCILIATION_ITEM_RESOLVED', entityType: 'ReconciliationItem', entityId: itemId, after: { result: i.result, providerReference: i.providerReference, note } });
      return updated;
    });
    return (await this.itemViews([item]))[0]!;
  }

  // ------------------------------------------------------------ Matching

  private async transactions(start: Date, end: Date): Promise<NewItem[]> {
    const theirs = await this.provider.listTransactions(start, end);
    const refs = theirs.map((t) => t.reference);
    const known = await this.prisma.payment.findMany({ where: { providerReference: { in: refs } } });
    const ours = await this.prisma.payment.findMany({ where: { method: 'PAYSTACK', status: 'SUCCESS', paidAt: { gte: start, lt: end } } });
    const items: NewItem[] = [];
    for (const t of theirs) {
      const p = known.find((k) => k.providerReference === t.reference);
      const base = { kind: 'TRANSACTION', providerReference: t.reference, actualMinor: t.amountMinor, paymentId: p?.id ?? null, expectedMinor: p ? charged(p) : null };
      if (!p || p.status !== 'SUCCESS') items.push({ ...base, result: 'MISSING_IN_HAJJLY' });
      else items.push({ ...base, result: charged(p) === t.amountMinor ? 'MATCHED' : 'AMOUNT_MISMATCH' });
    }
    const seen = new Set(refs);
    for (const p of ours) {
      if (!seen.has(p.providerReference!)) items.push({ kind: 'TRANSACTION', result: 'MISSING_AT_PROVIDER', providerReference: p.providerReference, paymentId: p.id, expectedMinor: charged(p), actualMinor: null });
    }
    return items;
  }

  private async refunds(start: Date, end: Date): Promise<NewItem[]> {
    const theirs = (await this.provider.listRefundsBetween(start, end)).filter((r) => r.status === 'processed');
    const known = await this.prisma.refund.findMany({ where: { providerReference: { in: theirs.map((r) => r.id) } } });
    const ours = await this.prisma.refund.findMany({ where: { status: 'COMPLETED', completedAt: { gte: start, lt: end }, payment: { method: 'PAYSTACK' } } });
    const items: NewItem[] = [];
    for (const r of theirs) {
      const k = known.find((x) => x.providerReference === r.id);
      const base = { kind: 'REFUND', providerReference: r.id, actualMinor: r.amountMinor, refundId: k?.id ?? null, expectedMinor: k?.amountMinor ?? null };
      if (!k || k.status !== 'COMPLETED') items.push({ ...base, result: 'MISSING_IN_HAJJLY' });
      else items.push({ ...base, result: k.amountMinor === r.amountMinor ? 'MATCHED' : 'AMOUNT_MISMATCH' });
    }
    const seen = new Set(theirs.map((r) => r.id));
    for (const r of ours) {
      if (!r.providerReference || !seen.has(r.providerReference)) items.push({ kind: 'REFUND', result: 'MISSING_AT_PROVIDER', providerReference: r.providerReference, refundId: r.id, expectedMinor: r.amountMinor, actualMinor: null });
    }
    return items;
  }

  /**
   * Settlements pay out many transactions at once. Each settled transaction
   * must be a payment we recorded as successful. The settlement total is
   * recorded for staff; operator-share arithmetic is checked once real
   * settlement data is available (pilot).
   */
  private async settlements(start: Date, end: Date): Promise<NewItem[]> {
    const items: NewItem[] = [];
    for (const s of await this.provider.listSettlements(start, end)) {
      const txns = await this.provider.listSettlementTransactions(s.id);
      const known = await this.prisma.payment.findMany({ where: { providerReference: { in: txns.map((t) => t.reference) }, status: 'SUCCESS' }, select: { providerReference: true } });
      const knownRefs = new Set(known.map((k) => k.providerReference));
      const unknown = txns.filter((t) => !knownRefs.has(t.reference));
      for (const t of unknown) items.push({ kind: 'SETTLEMENT', result: 'MISSING_IN_HAJJLY', providerReference: `${s.id}:${t.reference}`, actualMinor: t.amountMinor, expectedMinor: null });
      if (!unknown.length) items.push({ kind: 'SETTLEMENT', result: 'MATCHED', providerReference: s.id, actualMinor: s.totalMinor, expectedMinor: null });
    }
    return items;
  }

  // ------------------------------------------------------------ Helpers

  /** Creates or restarts the run for this period. Returns null when there is nothing to do (done, or running elsewhere). */
  private async claim(start: Date, end: Date, now: Date): Promise<ReconciliationRun | null> {
    const key = { provider_periodStart_periodEnd: { provider: 'paystack', periodStart: start, periodEnd: end } };
    let existing = await this.prisma.reconciliationRun.findUnique({ where: key });
    if (!existing) {
      try {
        return await this.prisma.reconciliationRun.create({ data: { provider: 'paystack', periodStart: start, periodEnd: end } });
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        existing = await this.prisma.reconciliationRun.findUniqueOrThrow({ where: key }); // another worker created it
      }
    }
    if (existing.status === 'COMPLETED') return null;
    if (existing.status === 'RUNNING' && now.getTime() - existing.startedAt.getTime() < STUCK_AFTER_MS) return null;
    return this.prisma.$transaction((tx) => this.runs.transition(tx, existing!.id, 'RUNNING', { startedAt: now, error: null, finishedAt: null }));
  }

  private async view(id: string, row?: ReconciliationRun): Promise<ReconciliationRunView> {
    const r = row ?? (await this.prisma.reconciliationRun.findUniqueOrThrow({ where: { id } }));
    const open = await this.prisma.reconciliationItem.count({ where: { runId: id, result: { not: 'MATCHED' }, resolvedAt: null } });
    return {
      id: r.id,
      provider: r.provider,
      date: new Date(r.periodStart.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10),
      status: r.status as ReconciliationRunView['status'],
      matched: r.matchedCount,
      missingInHajjly: r.missingInHajjly,
      missingAtProvider: r.missingAtProvider,
      amountMismatch: r.amountMismatch,
      open,
      error: r.error,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
    };
  }

  private async itemViews(rows: ReconciliationItem[]): Promise<ReconciliationItemView[]> {
    const paymentIds = rows.map((r) => r.paymentId).filter((x): x is string => !!x);
    const refundIds = rows.map((r) => r.refundId).filter((x): x is string => !!x);
    const [payments, refunds] = await Promise.all([
      paymentIds.length ? this.prisma.payment.findMany({ where: { id: { in: paymentIds } }, select: { id: true, booking: { select: { id: true, reference: true } } } }) : [],
      refundIds.length ? this.prisma.refund.findMany({ where: { id: { in: refundIds } }, select: { id: true, booking: { select: { id: true, reference: true } } } }) : [],
    ]);
    const resolverIds = [...new Set(rows.map((r) => r.resolvedById).filter((x): x is string => !!x))];
    const resolvers = resolverIds.length ? await this.prisma.user.findMany({ where: { id: { in: resolverIds } }, select: { id: true, firstName: true, lastName: true } }) : [];
    return rows.map((r) => {
      const booking = payments.find((p) => p.id === r.paymentId)?.booking ?? refunds.find((x) => x.id === r.refundId)?.booking ?? null;
      const resolver = resolvers.find((u) => u.id === r.resolvedById);
      return {
        id: r.id,
        kind: r.kind as ReconciliationItemView['kind'],
        result: r.result as ReconciliationResult,
        providerReference: r.providerReference,
        expected: r.expectedMinor === null ? null : toMoney(r.expectedMinor, 'NGN'),
        actual: r.actualMinor === null ? null : toMoney(r.actualMinor, 'NGN'),
        booking,
        resolution: r.resolution,
        resolvedBy: resolver ? [resolver.firstName, resolver.lastName].filter(Boolean).join(' ') : null,
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
      };
    });
  }
}
