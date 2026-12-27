import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  assistedApplicationSchema,
  bulkChaseSchema,
  createBookingNoteSchema,
  messageTravellerSchema,
  type AgentAfterTripView,
  type AgentCalendarView,
  type AgentCaseItem,
  type AgentHomeView,
  type AgentPaperItem,
  type AgentSearchHit,
  type AgentVisasView,
  type BookingNoteView,
} from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { AgentPortalService } from './agent-portal.service';

const searchQuery = z.object({
  q: z.string().max(120).optional(),
  scope: z.enum(['ALL', 'TRAVELLERS', 'APPLICANTS']).optional(),
});

const calendarQuery = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

@Roles(...STAFF)
@Controller('staff')
export class AgentPortalController {
  constructor(private readonly agent: AgentPortalService) {}

  @Get('agent/home')
  home(@CurrentUser() user: AuthUser): Promise<AgentHomeView> {
    return this.agent.home(user);
  }

  @Get('agent/papers')
  papers(): Promise<AgentPaperItem[]> {
    return this.agent.papers();
  }

  @Get('agent/visas')
  visas(): Promise<AgentVisasView> {
    return this.agent.visas();
  }

  @Get('agent/cases')
  cases(): Promise<AgentCaseItem[]> {
    return this.agent.cases();
  }

  @Get('agent/search')
  search(@Query(new ZodPipe(searchQuery)) q: z.output<typeof searchQuery>): Promise<AgentSearchHit[]> {
    return this.agent.search(q.q, q.scope);
  }

  @Get('agent/calendar')
  calendar(@Query(new ZodPipe(calendarQuery)) q: z.output<typeof calendarQuery>): Promise<AgentCalendarView> {
    return this.agent.calendar(q.month);
  }

  @Get('agent/after/:cohortId')
  afterTrip(@Param('cohortId', ParseUUIDPipe) cohortId: string): Promise<AgentAfterTripView> {
    return this.agent.afterTrip(cohortId);
  }

  @Get('bookings/:id/notes')
  notes(@Param('id', ParseUUIDPipe) id: string): Promise<BookingNoteView[]> {
    return this.agent.listNotes(id);
  }

  @Post('bookings/:id/notes')
  addNote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createBookingNoteSchema)) body: z.output<typeof createBookingNoteSchema>): Promise<BookingNoteView> {
    return this.agent.addNote(user, id, body.body);
  }

  @Post('bookings/:id/message-traveller')
  messageTraveller(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(messageTravellerSchema)) body: z.output<typeof messageTravellerSchema>): Promise<{ threadId: string }> {
    return this.agent.messageTraveller(user, id, body.subject, body.body);
  }

  @Post('bookings/:id/chase')
  @HttpCode(HttpStatus.OK)
  chaseOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<{ sent: number }> {
    return this.agent.chaseBookings(user, [id]);
  }

  @Post('travellers/chase-bulk')
  @HttpCode(HttpStatus.OK)
  chaseBulk(@CurrentUser() user: AuthUser, @Body(new ZodPipe(bulkChaseSchema)) body: z.output<typeof bulkChaseSchema>): Promise<{ sent: number }> {
    return this.agent.chaseBookings(user, body.bookingIds);
  }

  @Post('applications/assisted')
  assisted(@CurrentUser() user: AuthUser, @Body(new ZodPipe(assistedApplicationSchema)) body: z.output<typeof assistedApplicationSchema>): Promise<{ applicationId: string }> {
    return this.agent.assistedApplication(user, body);
  }
}
