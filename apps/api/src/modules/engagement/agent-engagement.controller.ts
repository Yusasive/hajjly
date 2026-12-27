import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  agentActivityQuerySchema,
  completeTaskSchema,
  createEscalationSchema,
  createWorryReportSchema,
  updateAgentProfileSchema,
  type AdminEscalationView,
  type AgentActivityPage,
  type AgentProfileView,
  type AnswerGuideView,
  type StaffTaskView,
  type WorryReportView,
} from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { AgentEngagementService } from './agent-engagement.service';

@Roles(...STAFF)
@Controller('staff')
export class AgentEngagementController {
  constructor(private readonly agent: AgentEngagementService) {}

  @Get('escalations')
  listEscalations(@CurrentUser() user: AuthUser): Promise<AdminEscalationView[]> {
    return this.agent.listEscalations(user);
  }

  @Post('escalations')
  createEscalation(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createEscalationSchema)) body: z.output<typeof createEscalationSchema>): Promise<AdminEscalationView> {
    return this.agent.createEscalation(user, body);
  }

  @Post('escalations/:id/urgent')
  @HttpCode(HttpStatus.OK)
  markUrgent(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<AdminEscalationView> {
    return this.agent.markEscalationUrgent(user, id);
  }

  @Get('tasks')
  listTasks(@CurrentUser() user: AuthUser): Promise<StaffTaskView[]> {
    return this.agent.listTasks(user);
  }

  @Post('tasks/:id/complete')
  @HttpCode(HttpStatus.OK)
  completeTask(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(completeTaskSchema)) body: z.output<typeof completeTaskSchema>): Promise<StaffTaskView> {
    return this.agent.completeTask(user, id, body.outcome, body.note);
  }

  @Get('worry-reports')
  listWorryReports(@CurrentUser() user: AuthUser): Promise<WorryReportView[]> {
    return this.agent.listWorryReports(user);
  }

  @Post('worry-reports')
  createWorryReport(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createWorryReportSchema)) body: z.output<typeof createWorryReportSchema>): Promise<WorryReportView> {
    return this.agent.createWorryReport(user, body);
  }

  @Get('answers')
  answers(): Promise<AnswerGuideView[]> {
    return this.agent.listAnswers();
  }

  @Get('agent/profile')
  profile(@CurrentUser() user: AuthUser): Promise<AgentProfileView> {
    return this.agent.profile(user);
  }

  @Patch('agent/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateAgentProfileSchema)) body: z.output<typeof updateAgentProfileSchema>): Promise<AgentProfileView> {
    return this.agent.updateProfile(user, body);
  }

  @Get('agent/activity')
  activity(@CurrentUser() user: AuthUser, @Query(new ZodPipe(agentActivityQuerySchema)) q: z.output<typeof agentActivityQuerySchema>): Promise<AgentActivityPage> {
    return this.agent.activity(user, q);
  }
}
