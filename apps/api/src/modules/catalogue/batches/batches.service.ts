import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Batch } from '@prisma/client';
import type { BatchAdminView, BatchView, createBatchSchema, updateBatchSchema } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service';

/** The final date runs to the end of the day in Lagos (UTC+1 all year). */
const endOfDay = (date: string) => new Date(`${date}T23:59:00+01:00`);
const lagosDate = (at: Date) => new Date(at.getTime() + 3_600_000).toISOString().slice(0, 10);
const toView = (b: Batch): BatchView => ({ id: b.id, name: b.name, month: b.month, finalPaymentDate: lagosDate(b.finalPaymentAt) });

const invalid = (field: string, message: string) => new ApiError('VALIDATION_FAILED', message, HttpStatus.BAD_REQUEST, { fields: { [field]: [message] } });
const conflict = (message: string) => new ApiError('CONFLICT', message, HttpStatus.CONFLICT);

/** Batches: cohorts that travel in one month and share the final payment date an admin sets. */
@Injectable()
export class BatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Batches people can still pay for, soonest first. */
  async listPublic(now = new Date()): Promise<BatchView[]> {
    return (await this.prisma.batch.findMany({ where: { finalPaymentAt: { gt: now } }, orderBy: { month: 'asc' } })).map(toView);
  }

  async listAdmin(): Promise<BatchAdminView[]> {
    const rows = await this.prisma.batch.findMany({ orderBy: { month: 'asc' }, include: { cohorts: { select: { status: true } } } });
    return rows.map((b) => ({ ...toView(b), cohorts: b.cohorts.length, published: b.cohorts.filter((c) => c.status !== 'DRAFT' && c.status !== 'CANCELLED').length }));
  }

  async create(input: z.output<typeof createBatchSchema>): Promise<BatchView> {
    const finalPaymentAt = this.futureDate(input.finalPaymentDate);
    return this.unique(() =>
      this.prisma.$transaction(async (tx) => {
        const batch = await tx.batch.create({ data: { name: input.name, month: input.month, finalPaymentAt } });
        await this.audit.record(tx, { action: 'BATCH_CREATED', entityType: 'Batch', entityId: batch.id, after: toView(batch) });
        return toView(batch);
      }),
    );
  }

  /**
   * A new final date is copied to the batch's cohorts. Once travellers can see one of them the
   * date can only move later: nobody loses time they were promised.
   */
  async update(id: string, input: z.output<typeof updateBatchSchema>): Promise<BatchView> {
    return this.unique(() =>
      this.prisma.$transaction(async (tx) => {
        const before = await this.lock(tx, id);
        const month = input.month ?? before.month;
        const date = input.finalPaymentDate ?? lagosDate(before.finalPaymentAt);
        if (date >= `${month}-01`) throw invalid('finalPaymentDate', 'The final payment date must be before the month of travel.');
        if (month !== before.month && (await tx.cohort.count({ where: { batchId: id } }))) throw conflict('The travel month is fixed once the batch has cohorts.');

        const moved = date !== lagosDate(before.finalPaymentAt);
        const finalPaymentAt = moved ? this.futureDate(date) : before.finalPaymentAt;
        if (moved) {
          const live: Prisma.CohortWhereInput = { batchId: id, status: { in: ['OPEN', 'FULL'] } };
          if (finalPaymentAt < before.finalPaymentAt && (await tx.cohort.count({ where: live }))) {
            throw conflict('Travellers have already been shown this date, so it can only move later.');
          }
          const stillTakingPayment: Prisma.CohortWhereInput = { batchId: id, status: { in: ['DRAFT', 'OPEN', 'FULL'] } };
          await tx.cohort.updateMany({ where: stillTakingPayment, data: { paymentDeadline: finalPaymentAt } });
        }
        const after = await tx.batch.update({ where: { id }, data: { name: input.name, month, finalPaymentAt } });
        await this.audit.record(tx, { action: 'BATCH_UPDATED', entityType: 'Batch', entityId: id, before: toView(before), after: toView(after) });
        return toView(after);
      }),
    );
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const batch = await this.lock(tx, id);
      if (await tx.cohort.count({ where: { batchId: id } })) throw conflict('Move or remove this batch’s cohorts first.');
      await tx.batch.delete({ where: { id } });
      await this.audit.record(tx, { action: 'BATCH_DELETED', entityType: 'Batch', entityId: id, before: toView(batch) });
    });
  }

  /** The payment deadline for a cohort joining this batch. Checks that it departs in the batch's month. */
  async deadlineFor(tx: Tx, batchId: string, departureDate: string): Promise<Date> {
    const batch = await this.lock(tx, batchId);
    if (!departureDate.startsWith(batch.month)) throw invalid('departureDate', `${batch.name} travels in ${batch.month}. Choose a departure date in that month.`);
    return batch.finalPaymentAt;
  }

  /** Locked, so a cohort cannot join with the old date while the date is changing. */
  private async lock(tx: Tx, id: string): Promise<Batch> {
    await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${id}::uuid FOR UPDATE`;
    const batch = await tx.batch.findUnique({ where: { id } });
    if (!batch) throw ApiError.notFound('Batch not found.');
    return batch;
  }

  private futureDate(date: string): Date {
    const at = endOfDay(date);
    if (at <= new Date()) throw invalid('finalPaymentDate', 'Choose a date in the future.');
    return at;
  }

  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('There is already a batch with that name or month.');
      throw err;
    }
  }
}
