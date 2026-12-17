import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { RECONCILIATION_RESULTS, resolveItemSchema, runReconciliationSchema, type ReconciliationItemView, type ReconciliationRunView } from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { ReconciliationService } from './reconciliation.service';

const itemsQuery = z.object({ result: z.enum(RECONCILIATION_RESULTS).optional() });

/** P-07, TRD 10.2: runs and items for staff; admins resolve items and can run a day again. */
@Controller('staff/reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Roles(...STAFF)
  @Get()
  runs(): Promise<ReconciliationRunView[]> {
    return this.reconciliation.listRuns();
  }

  @Roles(...STAFF)
  @Get(':runId/items')
  items(@Param('runId', ParseUUIDPipe) runId: string, @Query(new ZodPipe(itemsQuery)) q: z.output<typeof itemsQuery>): Promise<ReconciliationItemView[]> {
    return this.reconciliation.items(runId, q.result);
  }

  /** Runs a day now (default yesterday). A completed day is returned as it is, never duplicated. */
  @Roles('ADMIN')
  @Post('run')
  @HttpCode(HttpStatus.OK)
  run(@Body(new ZodPipe(runReconciliationSchema)) body: z.output<typeof runReconciliationSchema>): Promise<ReconciliationRunView> {
    return this.reconciliation.run(body.date);
  }

  @Roles('ADMIN')
  @Post('items/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resolveItemSchema)) body: z.output<typeof resolveItemSchema>): Promise<ReconciliationItemView> {
    return this.reconciliation.resolve(user.id, id, body.note);
  }
}
