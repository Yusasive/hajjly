import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  auditQuerySchema,
  breakGlassSchema,
  cohortTypesSchema,
  createApprovalSchema,
  decideApprovalSchema,
  decideEscalationSchema,
  disputeResponseSchema,
  pausePayoutsSchema,
  saveAnswerSchema,
  siteContentSchema,
  updateRulesSchema,
  worryActionSchema,
  type AdminAuditPage,
  type AdminDisputeView,
  type AdminHomeView,
  type AdminMailFailuresView,
  type AdminOperatorRecordView,
  type AdminPaymentRow,
  type AdminPayoutsView,
  type AdminPrivacyView,
  type AdminReportsView,
  type AdminRiskView,
  type AdminWaitingListCohort,
  type AnswerGuideView,
  type CohortTypeConfig,
  type PlatformRulesConfig,
  type PublishedTermsDoc,
  type SiteContentConfig,
  type TwoPersonApprovalView,
} from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, type AuthUser } from '../identity';
import { AdminPortalService } from './admin-portal.service';

@Roles('ADMIN')
@Controller('staff/admin')
export class AdminPortalController {
  constructor(private readonly admin: AdminPortalService) {}

  @Get('home')
  home(): Promise<AdminHomeView> {
    return this.admin.home();
  }

  @Get('approvals')
  approvals(@CurrentUser() user: AuthUser): Promise<TwoPersonApprovalView[]> {
    return this.admin.listApprovals(user);
  }

  @Post('approvals')
  createApproval(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createApprovalSchema)) body: z.output<typeof createApprovalSchema>): Promise<TwoPersonApprovalView> {
    return this.admin.createApproval(user, body);
  }

  @Post('approvals/:id/decide')
  @HttpCode(HttpStatus.OK)
  decideApproval(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decideApprovalSchema)) body: z.output<typeof decideApprovalSchema>): Promise<TwoPersonApprovalView> {
    return this.admin.decideApproval(user, id, body.decision, body.note);
  }

  @Get('payments')
  payments(): Promise<AdminPaymentRow[]> {
    return this.admin.payments();
  }

  @Get('payouts')
  payouts(): Promise<AdminPayoutsView> {
    return this.admin.payouts();
  }

  @Post('operators/:id/pause-payouts')
  @HttpCode(HttpStatus.OK)
  pausePayouts(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(pausePayoutsSchema)) body: z.output<typeof pausePayoutsSchema>): Promise<AdminPayoutsView> {
    return this.admin.pauseOperatorPayouts(user, id, body.paused, body.reason);
  }

  @Get('disputes')
  disputes(): Promise<AdminDisputeView[]> {
    return this.admin.disputes();
  }

  @Post('disputes/:id/respond')
  @HttpCode(HttpStatus.OK)
  respondDispute(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(disputeResponseSchema)) body: z.output<typeof disputeResponseSchema>): Promise<AdminDisputeView[]> {
    return this.admin.respondDispute(user, id, body.action, body.evidence, body.note);
  }

  @Get('reports')
  reports(): Promise<AdminReportsView> {
    return this.admin.reports();
  }

  @Get('risk')
  risk(): Promise<AdminRiskView> {
    return this.admin.risk();
  }

  @Get('waiting-lists')
  waitingLists(): Promise<AdminWaitingListCohort[]> {
    return this.admin.waitingLists();
  }

  @Get('operators/:id/record')
  operatorRecord(@Param('id', ParseUUIDPipe) id: string): Promise<AdminOperatorRecordView> {
    return this.admin.operatorRecord(id);
  }

  @Post('bookings/:id/break-glass')
  @HttpCode(HttpStatus.OK)
  breakGlass(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(breakGlassSchema)) body: z.output<typeof breakGlassSchema>): Promise<{ grantId: string; expiresAt: string }> {
    return this.admin.breakGlass(user, id, body.scope, body.reason);
  }

  @Get('privacy')
  privacy(): Promise<AdminPrivacyView> {
    return this.admin.privacy();
  }

  @Get('rules')
  rules(): Promise<PlatformRulesConfig> {
    return this.admin.rules();
  }

  @Put('rules')
  updateRules(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateRulesSchema)) body: z.output<typeof updateRulesSchema>): Promise<PlatformRulesConfig> {
    return this.admin.updateRules(user, body);
  }

  @Get('mail-failures')
  mailFailures(): Promise<AdminMailFailuresView> {
    return this.admin.mailFailures();
  }

  @Post('answers')
  saveAnswer(@CurrentUser() user: AuthUser, @Body(new ZodPipe(saveAnswerSchema)) body: z.output<typeof saveAnswerSchema>): Promise<AnswerGuideView> {
    return this.admin.saveAnswer(user, body);
  }

  @Get('audit')
  audit(@Query(new ZodPipe(auditQuerySchema)) q: z.output<typeof auditQuerySchema>): Promise<AdminAuditPage> {
    return this.admin.auditLog(q);
  }

  @Post('cases/:id/action')
  @HttpCode(HttpStatus.OK)
  actOnWorry(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(worryActionSchema)) body: z.output<typeof worryActionSchema>): Promise<{ ok: true }> {
    return this.admin.actOnWorry(user, id, body.action, body.note);
  }

  @Post('escalations/:id/decide')
  @HttpCode(HttpStatus.OK)
  decideEscalation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decideEscalationSchema)) body: z.output<typeof decideEscalationSchema>): Promise<{ ok: true }> {
    return this.admin.decideEscalation(user, id, body.decision, body.note);
  }

  @Post('mail-failures/:id/retry')
  @HttpCode(HttpStatus.OK)
  retryMailFailure(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<{ ok: true }> {
    return this.admin.retryMailFailure(user, id);
  }

  @Post('privacy/close/:userId')
  @HttpCode(HttpStatus.OK)
  completeAccountClosure(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<{ ok: true }> {
    return this.admin.completeAccountClosure(user, userId);
  }

  @Get('content')
  getContent(): Promise<SiteContentConfig> {
    return this.admin.getContent();
  }

  @Put('content')
  updateContent(@CurrentUser() user: AuthUser, @Body(new ZodPipe(siteContentSchema)) body: z.output<typeof siteContentSchema>): Promise<SiteContentConfig> {
    return this.admin.updateContent(user, body);
  }

  @Get('cohort-types')
  getCohortTypes(): Promise<CohortTypeConfig> {
    return this.admin.getCohortTypes();
  }

  @Put('cohort-types')
  updateCohortTypes(@CurrentUser() user: AuthUser, @Body(new ZodPipe(cohortTypesSchema)) body: z.output<typeof cohortTypesSchema>): Promise<CohortTypeConfig> {
    return this.admin.updateCohortTypes(user, body);
  }

  @Get('terms')
  getTerms(): Promise<PublishedTermsDoc[]> {
    return this.admin.getTerms();
  }
}
