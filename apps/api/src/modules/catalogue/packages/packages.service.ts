import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Operator, type Package } from '@prisma/client';
import type { ChecklistItem, CreatePackage, Inclusion, PackageView, RefundRule, UpdatePackage } from '@hajjly/shared';
import { createPackageSchema, updatePackageSchema } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { packageWhere, type Scope } from '../scope';

type CreateInput = z.output<typeof createPackageSchema>;
type UpdateInput = z.output<typeof updatePackageSchema>;

/** Cohort statuses that lock a package against operator edits. */
const LOCKING = ['OPEN', 'FULL', 'CONFIRMED', 'DEPARTED'] as const;

const snapshot = (p: Package) => ({
  name: p.name,
  priceMinor: p.priceMinor,
  serviceFeeMinor: p.serviceFeeMinor,
  termsMarkdown: p.termsMarkdown,
  refundSchedule: p.refundSchedule,
  documentChecklist: p.documentChecklist,
  inclusions: p.inclusions,
  version: p.version,
});

/** O-02: operators create and edit packages. The Hajjly service fee is admin-only. */
@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(scope: Scope, operatorId?: string): Promise<PackageView[]> {
    const rows = await this.prisma.package.findMany({
      where: { ...packageWhere(scope), ...(operatorId ? { operatorId } : {}) },
      include: { operator: true, cohorts: { select: { status: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(toView);
  }

  async get(scope: Scope, id: string): Promise<PackageView> {
    const row = await this.prisma.package.findFirst({ where: { id, ...packageWhere(scope) }, include: { operator: true, cohorts: { select: { status: true } } } });
    // Another operator's package is reported as missing, not forbidden, so IDs cannot be probed.
    if (!row) throw ApiError.notFound('Package not found.');
    return toView(row);
  }

  /** Operators create for their own operator; staff must name one. */
  async create(scope: Scope, input: CreateInput, operatorIdForStaff?: string): Promise<PackageView> {
    const operatorId = scope.kind === 'OPERATOR' ? scope.operatorId : operatorIdForStaff;
    if (!operatorId) throw new ApiError('VALIDATION_FAILED', 'Choose the operator for this package.', HttpStatus.BAD_REQUEST, { fields: { operatorId: ['Required'] } });

    const id = await this.prisma.$transaction(async (tx) => {
      const pkg = await tx.package.create({
        data: {
          operatorId,
          name: input.name,
          originCity: input.originCity ?? null,
          airline: input.airline ?? null,
          madinahHotel: input.madinahHotel ?? null,
          madinahNights: input.madinahNights ?? null,
          makkahHotel: input.makkahHotel ?? null,
          makkahNights: input.makkahNights ?? null,
          inclusions: input.inclusions as unknown as Prisma.InputJsonValue,
          priceMinor: BigInt(input.priceMinor),
          serviceFeeMinor: 0n, // set by an admin before publishing (publish guard)
          currency: input.currency,
          termsMarkdown: input.termsMarkdown,
          refundSchedule: input.refundSchedule as unknown as Prisma.InputJsonValue,
          documentChecklist: input.documentChecklist as unknown as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(tx, { action: 'PACKAGE_CREATED', entityType: 'Package', entityId: pkg.id, after: snapshot(pkg) });
      return pkg.id;
    });
    return this.get(scope, id);
  }

  /** Each edit bumps the version: bookings record the terms version they accepted. */
  async update(scope: Scope, id: string, input: UpdateInput): Promise<PackageView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.package.findFirst({ where: { id, ...packageWhere(scope) }, include: { cohorts: { select: { status: true } } } });
      if (!before) throw ApiError.notFound('Package not found.');
      if (scope.kind === 'OPERATOR' && isLocked(before.cohorts)) {
        throw new ApiError('CONFLICT', 'This package is used by a published cohort. Ask Hajjly to make changes.', HttpStatus.CONFLICT);
      }
      const after = await tx.package.update({
        where: { id },
        data: {
          name: input.name,
          originCity: input.originCity,
          airline: input.airline,
          madinahHotel: input.madinahHotel,
          madinahNights: input.madinahNights,
          makkahHotel: input.makkahHotel,
          makkahNights: input.makkahNights,
          inclusions: input.inclusions as unknown as Prisma.InputJsonValue | undefined,
          priceMinor: input.priceMinor === undefined ? undefined : BigInt(input.priceMinor),
          termsMarkdown: input.termsMarkdown,
          refundSchedule: input.refundSchedule as unknown as Prisma.InputJsonValue | undefined,
          documentChecklist: input.documentChecklist as unknown as Prisma.InputJsonValue | undefined,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, { action: 'PACKAGE_UPDATED', entityType: 'Package', entityId: id, before: snapshot(before), after: snapshot(after) });
    });
    return this.get(scope, id);
  }

  async setServiceFee(id: string, serviceFeeMinor: string): Promise<PackageView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.package.findUnique({ where: { id } });
      if (!before) throw ApiError.notFound('Package not found.');
      const after = await tx.package.update({ where: { id }, data: { serviceFeeMinor: BigInt(serviceFeeMinor), version: { increment: 1 } } });
      await this.audit.record(tx, { action: 'PACKAGE_SERVICE_FEE_SET', entityType: 'Package', entityId: id, before: { serviceFeeMinor: before.serviceFeeMinor }, after: { serviceFeeMinor: after.serviceFeeMinor } });
    });
    return this.get({ kind: 'STAFF' }, id);
  }
}

const isLocked = (cohorts: { status: string }[]) => cohorts.some((c) => (LOCKING as readonly string[]).includes(c.status));

export type CreatePackageBody = CreatePackage;
export type UpdatePackageBody = UpdatePackage;

function toView(p: Package & { operator: Operator; cohorts: { status: string }[] }): PackageView {
  return {
    id: p.id,
    operatorId: p.operatorId,
    operatorName: p.operator.name,
    name: p.name,
    originCity: p.originCity,
    airline: p.airline,
    madinahHotel: p.madinahHotel,
    madinahNights: p.madinahNights,
    makkahHotel: p.makkahHotel,
    makkahNights: p.makkahNights,
    inclusions: p.inclusions as unknown as Inclusion[],
    priceMinor: p.priceMinor.toString(),
    serviceFeeMinor: p.serviceFeeMinor.toString(),
    currency: p.currency,
    termsMarkdown: p.termsMarkdown,
    refundSchedule: p.refundSchedule as unknown as RefundRule[],
    documentChecklist: p.documentChecklist as unknown as ChecklistItem[],
    version: p.version,
    locked: isLocked(p.cohorts),
    updatedAt: p.updatedAt.toISOString(),
  };
}
