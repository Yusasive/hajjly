import { Injectable } from '@nestjs/common';
import type { Operator, User } from '@prisma/client';
import type { AddOperatorUser, CreateOperator, OperatorStatus, OperatorView, UpdateOperator } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { StaffUsersService } from '../../identity';
import { OperatorStateMachine } from './operator.state-machine';

const date = (v?: string) => (v ? new Date(`${v}T00:00:00Z`) : undefined);
const OPERATOR_FIELDS = ['name', 'licenceNumber', 'licenceExpiresAt', 'contactEmail', 'contactPhone', 'paystackSubaccount'] as const;
const pick = (o: Operator) => Object.fromEntries(OPERATOR_FIELDS.map((k) => [k, o[k]]));

/** A-09: onboard operators (licence, settlement account, status). */
@Injectable()
export class OperatorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly states: OperatorStateMachine,
    private readonly staffUsers: StaffUsersService,
  ) {}

  async list(): Promise<OperatorView[]> {
    const ops = await this.prisma.operator.findMany({ include: { users: true }, orderBy: { createdAt: 'desc' } });
    return ops.map(toView);
  }

  async get(id: string): Promise<OperatorView> {
    const op = await this.prisma.operator.findUnique({ where: { id }, include: { users: true } });
    if (!op) throw ApiError.notFound('Operator not found.');
    return toView(op);
  }

  async create(input: CreateOperator & { contactEmail: string }): Promise<OperatorView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const op = await tx.operator.create({
        data: { ...input, licenceExpiresAt: date(input.licenceExpiresAt), paystackSubaccount: input.paystackSubaccount ?? null },
      });
      await this.audit.record(tx, { action: 'OPERATOR_CREATED', entityType: 'Operator', entityId: op.id, after: pick(op) });
      return op.id;
    });
    return this.get(id);
  }

  async update(id: string, input: UpdateOperator): Promise<OperatorView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.operator.findUnique({ where: { id } });
      if (!before) throw ApiError.notFound('Operator not found.');
      const after = await tx.operator.update({
        where: { id },
        data: { ...input, licenceExpiresAt: input.licenceExpiresAt === undefined ? undefined : date(input.licenceExpiresAt) },
      });
      await this.audit.record(tx, { action: 'OPERATOR_UPDATED', entityType: 'Operator', entityId: id, before: pick(before), after: pick(after) });
    });
    return this.get(id);
  }

  async setStatus(id: string, to: Exclude<OperatorStatus, 'PENDING'>, reason?: string): Promise<OperatorView> {
    await this.prisma.$transaction((tx) => this.states.transition(tx, id, to, reason));
    return this.get(id);
  }

  async addUser(operatorId: string, input: AddOperatorUser & { email: string }): Promise<OperatorView> {
    await this.prisma.$transaction(async (tx) => {
      const op = await tx.operator.findUnique({ where: { id: operatorId } });
      if (!op) throw ApiError.notFound('Operator not found.');
      await this.staffUsers.invite(tx, { ...input, role: 'OPERATOR', operatorId });
    });
    return this.get(operatorId);
  }
}

function toView(op: Operator & { users: User[] }): OperatorView {
  return {
    id: op.id,
    name: op.name,
    licenceNumber: op.licenceNumber,
    licenceExpiresAt: op.licenceExpiresAt?.toISOString().slice(0, 10) ?? null,
    contactEmail: op.contactEmail,
    contactPhone: op.contactPhone,
    paystackSubaccount: op.paystackSubaccount,
    status: op.status as OperatorStatus,
    users: op.users.map((u) => ({ id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, mfaEnrolled: !!u.mfaSecret })),
    createdAt: op.createdAt.toISOString(),
  };
}
