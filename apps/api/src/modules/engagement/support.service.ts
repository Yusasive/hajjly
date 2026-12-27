import { HttpStatus, Injectable } from '@nestjs/common';
import type { Message, SupportThread, User } from '@prisma/client';
import type { SupportMessageView, SupportStatus, SupportThreadView } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, mayAct } from '../booking';
import type { AuthUser } from '../identity';
import { SupportThreadStateMachine } from './support-thread.state-machine';

type ThreadRow = SupportThread & { user: User; messages: (Message & { sender?: { firstName: string | null; lastName: string | null; role: string } })[] };

const name = (u: { firstName: string | null; lastName: string | null } | undefined) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Traveller';

/** T-11, A-06: travellers write to Hajjly and see replies; staff work an inbox with status and assignee. */
@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly states: SupportThreadStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  async create(userId: string, input: { subject: string; body: string; bookingId?: string }): Promise<SupportThreadView> {
    if (input.bookingId) {
      const b = await this.bookings.fileContext(input.bookingId);
      if (!b || !mayAct(b, userId)) throw new ApiError('VALIDATION_FAILED', 'That booking is not yours.', HttpStatus.BAD_REQUEST, { fields: { bookingId: ['Not your booking'] } });
    }
    const open = await this.prisma.supportThread.count({ where: { userId, status: { not: 'RESOLVED' } } });
    if (open >= 10) throw new ApiError('RATE_LIMITED', 'You have 10 open requests. Please reply in one of those.', HttpStatus.TOO_MANY_REQUESTS);
    const id = await this.prisma.$transaction(async (tx) => {
      const t = await tx.supportThread.create({ data: { userId, subject: input.subject, bookingId: input.bookingId ?? null, messages: { create: { senderId: userId, body: input.body } } } });
      await this.audit.record(tx, { action: 'SUPPORT_THREAD_OPENED', entityType: 'SupportThread', entityId: t.id, after: { bookingId: input.bookingId ?? null } });
      await this.outbox.write(tx, { eventType: 'support.opened', aggregateType: 'SupportThread', aggregateId: t.id, payload: { threadId: t.id, userId, bookingId: input.bookingId ?? null } });
      return t.id;
    });
    return this.getForTraveller(userId, id);
  }

  async listForTraveller(userId: string): Promise<SupportThreadView[]> {
    const rows = await this.prisma.supportThread.findMany({ where: { userId }, include: { user: true, messages: { orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: { updatedAt: 'desc' }, take: 50 });
    return this.views(rows, false);
  }

  /** Another traveller's thread is "not found". Internal team notes are never shown to travellers. */
  async getForTraveller(userId: string, id: string): Promise<SupportThreadView> {
    const t = await this.prisma.supportThread.findFirst({ where: { id, userId }, include: { user: true, messages: { where: { internal: false }, orderBy: { createdAt: 'asc' } } } });
    if (!t) throw ApiError.notFound('Thread not found.');
    return (await this.views([t], true))[0]!;
  }

  async replyAsTraveller(userId: string, id: string, body: string): Promise<SupportThreadView> {
    await this.prisma.$transaction(async (tx) => {
      const t = await this.states.lock(tx, id);
      if (t.userId !== userId) throw ApiError.notFound('Thread not found.');
      await tx.message.create({ data: { threadId: id, senderId: userId, body } });
      await this.states.transition(tx, id, 'OPEN'); // reopens a resolved or waiting thread
      await tx.supportThread.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return this.getForTraveller(userId, id);
  }

  // ------------------------------------------------------------ Operator

  async listForOperator(user: AuthUser): Promise<SupportThreadView[]> {
    if (!user.operatorId) return [];
    const rows = await this.prisma.supportThread.findMany({
      where: { operatorId: user.operatorId },
      include: { user: true, messages: { where: { internal: false }, orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return this.views(rows, false);
  }

  async createForOperator(user: AuthUser, input: { subject: string; body: string; bookingId?: string }): Promise<SupportThreadView> {
    if (!user.operatorId) throw ApiError.notFound('Operator workspace not found.');
    if (input.bookingId) {
      const b = await this.bookings.fileContext(input.bookingId);
      if (!b || b.cohort.package.operatorId !== user.operatorId) {
        throw new ApiError('VALIDATION_FAILED', 'That booking does not belong to your operator workspace.', HttpStatus.BAD_REQUEST, { fields: { bookingId: ['Not in your operator workspace'] } });
      }
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const t = await tx.supportThread.create({
        data: {
          userId: user.id,
          operatorId: user.operatorId,
          subject: input.subject,
          bookingId: input.bookingId ?? null,
          messages: { create: { senderId: user.id, body: input.body } },
        },
      });
      await this.audit.record(tx, { action: 'SUPPORT_THREAD_OPENED', entityType: 'SupportThread', entityId: t.id, after: { operatorId: user.operatorId } });
      await this.outbox.write(tx, { eventType: 'support.opened', aggregateType: 'SupportThread', aggregateId: t.id, payload: { threadId: t.id, userId: user.id, operatorId: user.operatorId } });
      return t.id;
    });
    return this.getForOperator(user, id);
  }

  async getForOperator(user: AuthUser, id: string): Promise<SupportThreadView> {
    if (!user.operatorId) throw ApiError.notFound('Thread not found.');
    const t = await this.prisma.supportThread.findFirst({
      where: { id, operatorId: user.operatorId },
      include: { user: true, messages: { where: { internal: false }, orderBy: { createdAt: 'asc' } } },
    });
    if (!t) throw ApiError.notFound('Thread not found.');
    return (await this.views([t], true))[0]!;
  }

  async replyAsOperator(user: AuthUser, id: string, body: string): Promise<SupportThreadView> {
    if (!user.operatorId) throw ApiError.notFound('Thread not found.');
    await this.prisma.$transaction(async (tx) => {
      const t = await this.states.lock(tx, id);
      if (t.operatorId !== user.operatorId) throw ApiError.notFound('Thread not found.');
      await tx.message.create({ data: { threadId: id, senderId: user.id, body } });
      await this.states.transition(tx, id, 'OPEN');
      await tx.supportThread.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return this.getForOperator(user, id);
  }

  // ------------------------------------------------------------ Staff

  async inbox(staff: AuthUser, filter: { status?: SupportStatus; mine?: boolean; unassigned?: boolean }): Promise<SupportThreadView[]> {
    const rows = await this.prisma.supportThread.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : { status: { not: 'RESOLVED' } }),
        ...(filter.mine ? { assigneeId: staff.id } : {}),
        ...(filter.unassigned ? { assigneeId: null } : {}),
      },
      include: { user: true, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { updatedAt: 'asc' }, // oldest waiting first
      take: 200,
    });
    return this.views(rows, false);
  }

  async getForStaff(id: string): Promise<SupportThreadView> {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, include: { user: true, messages: { orderBy: { createdAt: 'asc' } } } });
    if (!t) throw ApiError.notFound('Thread not found.');
    return (await this.views([t], true))[0]!;
  }

  /** A staff reply waits on the traveller and tells them (SUPPORT_REPLY), unless `internal` is true (team note only). */
  async replyAsStaff(staff: AuthUser, id: string, body: string, internal = false): Promise<SupportThreadView> {
    await this.prisma.$transaction(async (tx) => {
      const t = await this.states.lock(tx, id);
      await tx.message.create({ data: { threadId: id, senderId: staff.id, body, internal } });
      if (!internal) {
        if (t.status === 'RESOLVED') await this.states.transition(tx, id, 'OPEN');
        if (t.status !== 'PENDING_TRAVELLER') await this.states.transition(tx, id, 'PENDING_TRAVELLER');
        await this.outbox.write(tx, { eventType: 'support.staff_replied', aggregateType: 'SupportThread', aggregateId: id, payload: { threadId: id, userId: t.userId, subject: t.subject } });
      }
      await tx.supportThread.update({ where: { id }, data: { updatedAt: new Date(), ...(t.assigneeId ? {} : { assigneeId: staff.id }) } });
    });
    return this.getForStaff(id);
  }

  async update(staff: AuthUser, id: string, input: { status?: SupportStatus; assigneeId?: string | null }): Promise<SupportThreadView> {
    await this.prisma.$transaction(async (tx) => {
      const t = await this.states.lock(tx, id);
      if (input.assigneeId !== undefined) {
        if (input.assigneeId) {
          const a = await tx.user.findUnique({ where: { id: input.assigneeId }, select: { role: true, status: true } });
          if (!a || !['AGENT', 'ADMIN'].includes(a.role) || a.status !== 'ACTIVE') throw new ApiError('VALIDATION_FAILED', 'Choose an active agent or admin.', HttpStatus.BAD_REQUEST, { fields: { assigneeId: ['Not an active agent'] } });
        }
        await tx.supportThread.update({ where: { id }, data: { assigneeId: input.assigneeId } });
        await this.audit.record(tx, { action: 'SUPPORT_ASSIGNED', entityType: 'SupportThread', entityId: id, before: { assigneeId: t.assigneeId }, after: { assigneeId: input.assigneeId, by: staff.id } });
      }
      if (input.status) await this.states.transition(tx, id, input.status);
    });
    return this.getForStaff(id);
  }

  // ------------------------------------------------------------ Helpers

  private async views(rows: ThreadRow[], withMessages: boolean): Promise<SupportThreadView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.assigneeId, ...r.messages.map((m) => m.senderId)]).filter((x): x is string => !!x))];
    const people = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
    const bookingIds = rows.map((r) => r.bookingId).filter((x): x is string => !!x);
    const bookings = bookingIds.length ? await this.prisma.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, reference: true } }) : [];
    const last = await this.prisma.message.groupBy({ by: ['threadId'], where: { threadId: { in: rows.map((r) => r.id) } }, _max: { createdAt: true } });

    return rows.map((r) => {
      const latest = r.messages.reduce<Message | undefined>((a, m) => (!a || m.createdAt > a.createdAt ? m : a), undefined);
      const messages: SupportMessageView[] = r.messages.map((m) => {
        const p = people.find((x) => x.id === m.senderId);
        const fromStaff = m.senderId !== r.userId;
        return { id: m.id, body: m.body, fromStaff, internal: m.internal, senderName: fromStaff ? `${name(p)} (Hajjly)` : name(r.user), createdAt: m.createdAt.toISOString() };
      });
      const assignee = r.assigneeId ? people.find((p) => p.id === r.assigneeId) : undefined;
      return {
        id: r.id,
        subject: r.subject,
        status: r.status as SupportStatus,
        booking: bookings.find((b) => b.id === r.bookingId) ?? null,
        traveller: { id: r.userId, name: name(r.user), email: r.user.email, phone: r.user.phone },
        assignee: r.assigneeId ? { id: r.assigneeId, name: name(assignee) } : null,
        lastMessageAt: (last.find((l) => l.threadId === r.id)?._max.createdAt ?? r.createdAt).toISOString(),
        awaitingStaff: latest ? latest.senderId === r.userId && r.status !== 'RESOLVED' : false,
        ...(withMessages ? { messages } : {}),
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
