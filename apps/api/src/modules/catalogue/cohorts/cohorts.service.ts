import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Batch, type Cohort, type Operator, type Package } from '@prisma/client';
import {
  describeRefundSchedule,
  toMoney,
  type ChecklistItem,
  type CohortAdminView,
  type CohortDetail,
  type CohortStatus,
  type CohortSummary,
  type Inclusion,
  type Page,
  type RefundRule,
  type SeatCount,
} from '@hajjly/shared';
import { cohortListQuerySchema, proposeCohortSchema, tripInfoSchema, updateCohortSchema, type TripInfo } from '@hajjly/shared';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { AuditService } from '../../../platform/audit/audit.service';
import { FieldCipher } from '../../../platform/crypto/field-cipher';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { BatchesService } from '../batches/batches.service';
import { cohortWhere, packageWhere, type Scope } from '../scope';
import { CohortStateMachine } from './cohort.state-machine';
import { publishBlockers } from './publish-policy';

type ProposeInput = z.output<typeof proposeCohortSchema>;
type UpdateInput = z.output<typeof updateCohortSchema>;
type ListQuery = z.output<typeof cohortListQuerySchema>;
type FullCohort = Cohort & { package: Package & { operator: Operator }; batch: Batch | null };

const day = (v: string) => new Date(`${v}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** Community tag OPEN is stored as null (PRD 4: "Open" community). */
const tagIn = (t?: string) => (t && t !== 'OPEN' ? t : null);

/** Fields an admin may still change once a cohort is published. */
const LIVE_EDITABLE = new Set(['title', 'communityTag', 'groupInviteUrl', 'womensInviteUrl']);

function slugify(title: string, departure: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 60);
  return `${base}-${departure.slice(0, 7)}-${randomBytes(3).toString('hex')}`;
}

const auditFields = (c: Cohort) => ({
  title: c.title,
  communityTag: c.communityTag,
  access: c.access,
  departureDate: c.departureDate,
  returnDate: c.returnDate,
  capacity: c.capacity,
  minimumSize: c.minimumSize,
  holdHours: c.holdHours,
  applicationDeadline: c.applicationDeadline,
  paymentDeadline: c.paymentDeadline,
  packageId: c.packageId,
  batchId: c.batchId,
  groupInviteSet: !!c.groupInviteUrl,
  womensInviteSet: !!c.womensInviteUrl,
});

@Injectable()
export class CohortsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly states: CohortStateMachine,
    private readonly cipher: FieldCipher,
    private readonly batches: BatchesService,
  ) {}

  // ------------------------------------------------------------ Operator and staff

  /** O-03 (operator proposes) and A-02 (admin creates). Always starts as DRAFT. */
  async propose(scope: Scope, input: ProposeInput): Promise<CohortAdminView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const pkg = await tx.package.findFirst({ where: { id: input.packageId, ...packageWhere(scope) } });
      if (!pkg) throw ApiError.notFound('Package not found.');
      const cohort = await tx.cohort.create({
        data: {
          packageId: pkg.id,
          title: input.title,
          originCity: input.originCity ?? pkg.originCity ?? null,
          slug: slugify(input.title, input.departureDate),
          communityTag: tagIn(input.communityTag),
          access: input.access,
          departureDate: day(input.departureDate),
          returnDate: day(input.returnDate),
          capacity: input.capacity,
          minimumSize: input.minimumSize,
          holdHours: input.holdHours,
          applicationDeadline: input.applicationDeadline ? new Date(input.applicationDeadline) : null,
          batchId: input.batchId ?? null,
          paymentDeadline: input.batchId ? await this.batches.deadlineFor(tx, input.batchId, input.departureDate) : new Date(input.paymentDeadline!), // one of the two is required by the schema
        },
      });
      await this.audit.record(tx, { action: scope.kind === 'OPERATOR' ? 'COHORT_PROPOSED' : 'COHORT_CREATED', entityType: 'Cohort', entityId: cohort.id, after: auditFields(cohort) });
      return cohort.id;
    });
    return this.getAdmin(scope, id);
  }

  async listAdmin(scope: Scope, status?: CohortStatus): Promise<CohortAdminView[]> {
    const rows = await this.prisma.cohort.findMany({
      where: { ...cohortWhere(scope), ...(status ? { status } : {}) },
      include: { batch: true, package: { include: { operator: true } } },
      orderBy: [{ departureDate: 'asc' }, { id: 'asc' }],
    });
    const now = new Date();
    return rows.map((c) => toAdminView(c, now));
  }

  async getAdmin(scope: Scope, id: string): Promise<CohortAdminView> {
    const c = await this.prisma.cohort.findFirst({ where: { id, ...cohortWhere(scope) }, include: { batch: true, package: { include: { operator: true } } } });
    if (!c) throw ApiError.notFound('Cohort not found.');
    return toAdminView(c, new Date());
  }

  /** Admin edits. Structural fields are frozen once travellers can see the cohort. */
  async update(id: string, input: UpdateInput): Promise<CohortAdminView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.cohort.findUnique({ where: { id } });
      if (!before) throw ApiError.notFound('Cohort not found.');

      const changed = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
      if (before.status !== 'DRAFT') {
        const frozen = changed.filter((k) => !LIVE_EDITABLE.has(k));
        if (frozen.length) {
          throw new ApiError('CONFLICT', 'Dates, sizes, deadlines and package are fixed once a cohort is published.', HttpStatus.CONFLICT, { fields: frozen });
        }
      }
      if (input.packageId && !(await tx.package.findUnique({ where: { id: input.packageId } }))) throw ApiError.notFound('Package not found.');

      const next = { capacity: input.capacity ?? before.capacity, minimumSize: input.minimumSize ?? before.minimumSize };
      if (next.minimumSize > next.capacity) {
        throw new ApiError('VALIDATION_FAILED', 'Minimum size cannot be more than capacity.', HttpStatus.BAD_REQUEST, { fields: { minimumSize: ['Minimum size cannot be more than capacity.'] } });
      }

      // Drafts follow their batch. Published cohorts cannot get here with a new date or batch.
      const batchId = input.batchId === undefined ? before.batchId : input.batchId;
      const batchDeadline = before.status === 'DRAFT' && batchId ? await this.batches.deadlineFor(tx, batchId, input.departureDate ?? ymd(before.departureDate)) : undefined;

      const after = await tx.cohort.update({
        where: { id },
        data: {
          title: input.title,
          originCity: input.originCity,
          communityTag: input.communityTag === undefined ? undefined : tagIn(input.communityTag),
          access: input.access,
          packageId: input.packageId,
          departureDate: input.departureDate ? day(input.departureDate) : undefined,
          returnDate: input.returnDate ? day(input.returnDate) : undefined,
          capacity: input.capacity,
          minimumSize: input.minimumSize,
          holdHours: input.holdHours,
          applicationDeadline: input.applicationDeadline ? new Date(input.applicationDeadline) : undefined,
          batchId: input.batchId,
          paymentDeadline: batchDeadline ?? (input.paymentDeadline ? new Date(input.paymentDeadline) : undefined),
          groupInviteUrl: input.groupInviteUrl === undefined ? undefined : input.groupInviteUrl === '' ? null : this.cipher.encrypt(input.groupInviteUrl),
          womensInviteUrl: input.womensInviteUrl === undefined ? undefined : input.womensInviteUrl === '' ? null : this.cipher.encrypt(input.womensInviteUrl),
        },
      });
      if (after.returnDate < after.departureDate) {
        throw new ApiError('VALIDATION_FAILED', 'Return must be on or after departure.', HttpStatus.BAD_REQUEST, { fields: { returnDate: ['Return must be on or after departure.'] } });
      }
      await this.audit.record(tx, { action: 'COHORT_UPDATED', entityType: 'Cohort', entityId: id, before: auditFields(before), after: auditFields(after) });
    });
    return this.getAdmin({ kind: 'STAFF' }, id);
  }

  async publish(id: string): Promise<CohortAdminView> {
    await this.prisma.$transaction((tx) => this.states.transition(tx, id, 'OPEN'));
    return this.getAdmin({ kind: 'STAFF' }, id);
  }

  /**
   * A-07, TRD 5.2. Cancelling a published cohort emits cohort.cancelled; the
   * worker then cancels every booking and creates a 100% refund for each paid one.
   */
  async cancel(id: string, reason: string, actorId: string): Promise<CohortAdminView> {
    await this.prisma.$transaction((tx) => this.states.transition(tx, id, 'CANCELLED', { reason, actorId }));
    return this.getAdmin({ kind: 'STAFF' }, id);
  }

  /** TRD 5.2: admin confirms once enough travellers have paid. */
  async confirm(id: string, actorId: string): Promise<CohortAdminView> {
    await this.prisma.$transaction((tx) => this.states.transition(tx, id, 'CONFIRMED', { reason: 'Confirmed by admin', actorId }));
    return this.getAdmin({ kind: 'STAFF' }, id);
  }

  /**
   * TRD 5.2 automatic moves, run by the worker:
   * at the payment deadline, CONFIRMED if the minimum paid, otherwise CANCELLED;
   * CONFIRMED to DEPARTED on the departure date; DEPARTED to COMPLETED after the return date.
   */
  async runLifecycle(now = new Date()): Promise<{ confirmed: number; cancelled: number; departed: number; completed: number }> {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const due = await this.prisma.cohort.findMany({ where: { status: { in: ['OPEN', 'FULL'] }, paymentDeadline: { lte: now } }, select: { id: true, seatsPaid: true, minimumSize: true } });
    const result = { confirmed: 0, cancelled: 0, departed: 0, completed: 0 };
    for (const c of due) {
      const enough = c.seatsPaid >= c.minimumSize;
      await this.prisma.$transaction((tx) =>
        this.states.transition(tx, c.id, enough ? 'CONFIRMED' : 'CANCELLED', { reason: enough ? 'Payment deadline passed with the minimum paid' : 'MINIMUM_NOT_REACHED', actorId: null }),
      );
      result[enough ? 'confirmed' : 'cancelled']++;
    }
    for (const c of await this.prisma.cohort.findMany({ where: { status: 'CONFIRMED', departureDate: { lte: today } }, select: { id: true } })) {
      await this.prisma.$transaction((tx) => this.states.transition(tx, c.id, 'DEPARTED', { reason: 'Departure date', actorId: null }));
      result.departed++;
    }
    for (const c of await this.prisma.cohort.findMany({ where: { status: 'DEPARTED', returnDate: { lt: today } }, select: { id: true } })) {
      await this.prisma.$transaction((tx) => this.states.transition(tx, c.id, 'COMPLETED', { reason: 'Return date passed', actorId: null }));
      result.completed++;
    }
    return result;
  }

  // ------------------------------------------------------------ Public (T-03, T-04)

  async listPublic(q: ListQuery): Promise<Page<CohortSummary>> {
    const where: Prisma.Sql[] = [Prisma.sql`c.status IN ('OPEN', 'FULL')`, Prisma.sql`c."paymentDeadline" > now()`];
    if (q.month) {
      const start = new Date(`${q.month}-01T00:00:00Z`);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      where.push(Prisma.sql`c."departureDate" >= ${start} AND c."departureDate" < ${end}`);
    }
    if (q.batch) where.push(Prisma.sql`c."batchId" = ${q.batch}::uuid`);
    if (q.community) where.push(q.community === 'OPEN' ? Prisma.sql`c."communityTag" IS NULL` : Prisma.sql`c."communityTag" = ${q.community}`);
    if (q.minPrice) where.push(Prisma.sql`(p."priceMinor" + p."serviceFeeMinor") >= ${BigInt(q.minPrice)}`);
    if (q.maxPrice) where.push(Prisma.sql`(p."priceMinor" + p."serviceFeeMinor") <= ${BigInt(q.maxPrice)}`);
    if (q.hasSeats === 'true') where.push(Prisma.sql`c.status = 'OPEN' AND c."seatsTaken" < c.capacity`);
    if (q.cursor) {
      const [date, id] = Buffer.from(q.cursor, 'base64url').toString('utf8').split('|');
      if (!date || !id || !/^[0-9a-f-]{36}$/.test(id)) throw new ApiError('VALIDATION_FAILED', 'Invalid cursor.', HttpStatus.BAD_REQUEST);
      where.push(Prisma.sql`(c."departureDate", c.id) > (${new Date(date)}::date, ${id}::uuid)`);
    }

    const rows = await this.prisma.$queryRaw<PublicRow[]>`
      SELECT c.id, c.slug, c.title, c."communityTag", c.access, c.status, c."departureDate", c."returnDate",
             c.capacity, c."seatsTaken", p.name AS "packageName", p."priceMinor", p."serviceFeeMinor", p.currency,
             o.name AS "operatorName", c."batchId", b.name AS "batchName"
      FROM "Cohort" c
      JOIN "Package" p ON p.id = c."packageId"
      JOIN "Operator" o ON o.id = p."operatorId"
      LEFT JOIN "Batch" b ON b.id = c."batchId"
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY c."departureDate", c.id
      LIMIT ${q.limit + 1}`;

    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSummary),
      nextCursor: rows.length > q.limit && last ? Buffer.from(`${ymd(last.departureDate)}|${last.id}`).toString('base64url') : null,
    };
  }

  /** Any cohort travellers have been shown (not drafts). Cancelled ones stay readable for people who held a link. */
  async getPublic(slug: string): Promise<CohortDetail> {
    const c = await this.prisma.cohort.findUnique({ where: { slug }, include: { batch: true, package: { include: { operator: true } } } });
    if (!c || c.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    const schedule = c.package.refundSchedule as unknown as RefundRule[];
    return {
      ...toSummary(fromFull(c)),
      inclusions: c.package.inclusions as unknown as Inclusion[],
      termsMarkdown: c.package.termsMarkdown,
      termsVersion: c.package.version,
      refundSchedule: schedule,
      refundPolicy: describeRefundSchedule(schedule),
      documentChecklist: c.package.documentChecklist as unknown as ChecklistItem[],
      holdHours: c.holdHours,
      applicationDeadline: c.applicationDeadline?.toISOString() ?? null,
      paymentDeadline: c.paymentDeadline.toISOString(),
      operator: { name: c.package.operator.name, licenceNumber: c.package.operator.licenceNumber },
    };
  }

  /** T-10: the decrypted group invite link. Callers decide who may see it (PAID travellers only). */
  async groupInviteUrl(id: string, group: 'MAIN' | 'WOMEN' = 'MAIN'): Promise<string | null> {
    const c = await this.prisma.cohort.findUnique({ where: { id }, select: { groupInviteUrl: true, womensInviteUrl: true } });
    const url = group === 'WOMEN' ? c?.womensInviteUrl : c?.groupInviteUrl;
    return url ? this.cipher.decrypt(url) : null;
  }

  /** Days, flights, hotels, guides and numbers. Paid travellers only: callers check. */
  async tripInfo(id: string): Promise<TripInfo | null> {
    const c = await this.prisma.cohort.findUnique({ where: { id }, select: { tripInfo: true } });
    const parsed = tripInfoSchema.safeParse(c?.tripInfo ?? undefined);
    return parsed.success ? parsed.data : null;
  }

  async setTripInfo(id: string, info: TripInfo): Promise<TripInfo> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.cohort.findUnique({ where: { id }, select: { tripInfo: true } });
      if (!before) throw ApiError.notFound('Cohort not found.');
      await tx.cohort.update({ where: { id }, data: { tripInfo: info as unknown as Prisma.InputJsonValue } });
      await this.audit.record(tx, { action: 'COHORT_TRIP_INFO_UPDATED', entityType: 'Cohort', entityId: id, before: before.tripInfo as object, after: info });
    });
    return info;
  }

  /** Completed cohorts and their return dates (document retention, TRD 8.3). */
  completed(): Promise<{ id: string; returnDate: Date }[]> {
    return this.prisma.cohort.findMany({ where: { status: 'COMPLETED' }, select: { id: true, returnDate: true } });
  }

  /** Live seat count, never cached (TRD 12.2: pages are cached, seats are fetched fresh). */
  async seats(id: string): Promise<SeatCount> {
    const c = await this.prisma.cohort.findUnique({ where: { id }, select: { id: true, status: true, capacity: true, seatsTaken: true } });
    if (!c || c.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    return { cohortId: c.id, status: c.status as CohortStatus, capacity: c.capacity, seatsLeft: Math.max(0, c.capacity - c.seatsTaken) };
  }
}

interface PublicRow {
  id: string;
  slug: string;
  title: string;
  communityTag: string | null;
  access: 'OPEN' | 'APPLICATION';
  status: CohortStatus;
  departureDate: Date;
  returnDate: Date;
  capacity: number;
  seatsTaken: number;
  packageName: string;
  priceMinor: bigint;
  serviceFeeMinor: bigint;
  currency: string;
  operatorName: string;
  batchId: string | null;
  batchName: string | null;
}

const fromFull = (c: FullCohort): PublicRow => ({
  id: c.id,
  slug: c.slug,
  title: c.title,
  communityTag: c.communityTag,
  access: c.access,
  status: c.status as CohortStatus,
  departureDate: c.departureDate,
  returnDate: c.returnDate,
  capacity: c.capacity,
  seatsTaken: c.seatsTaken,
  packageName: c.package.name,
  priceMinor: c.package.priceMinor,
  serviceFeeMinor: c.package.serviceFeeMinor,
  currency: c.package.currency,
  operatorName: c.package.operator.name,
  batchId: c.batchId,
  batchName: c.batch?.name ?? null,
});

function toSummary(r: PublicRow): CohortSummary {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    communityTag: r.communityTag,
    access: r.access,
    status: r.status,
    departureDate: ymd(r.departureDate),
    returnDate: ymd(r.returnDate),
    capacity: r.capacity,
    seatsLeft: Math.max(0, r.capacity - r.seatsTaken),
    operatorName: r.operatorName,
    packageName: r.packageName,
    batch: r.batchId ? { id: r.batchId, name: r.batchName! } : null,
    price: {
      packagePrice: toMoney(r.priceMinor, r.currency),
      serviceFee: toMoney(r.serviceFeeMinor, r.currency),
      total: toMoney(r.priceMinor + r.serviceFeeMinor, r.currency),
    },
  };
}

function toAdminView(c: FullCohort, now: Date): CohortAdminView {
  return {
    ...toSummary(fromFull(c)),
    packageId: c.packageId,
    operatorId: c.package.operatorId,
    originCity: c.originCity ?? c.package.originCity ?? null,
    minimumSize: c.minimumSize,
    seatsTaken: c.seatsTaken,
    seatsPaid: c.seatsPaid,
    holdHours: c.holdHours,
    applicationDeadline: c.applicationDeadline?.toISOString() ?? null,
    paymentDeadline: c.paymentDeadline.toISOString(),
    hasGroupInvite: !!c.groupInviteUrl,
    hasWomensInvite: !!c.womensInviteUrl,
    hasTripInfo: !!c.tripInfo,
    publishBlockers:
      c.status === 'DRAFT'
        ? publishBlockers({
            now,
            cohort: c,
            pkg: { ...c.package, refundSchedule: c.package.refundSchedule as unknown as RefundRule[], documentChecklist: c.package.documentChecklist as unknown as ChecklistItem[] },
            operator: c.package.operator,
          })
        : [],
    createdAt: c.createdAt.toISOString(),
  };
}
