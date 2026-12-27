import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { complaintAnswerSchema, complaintReviewSchema, complaintSchema, type AgreementsView, type ComplaintView, type StaffComplaintView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { AgreementsService } from './agreements.service';
import { ComplaintsService } from './complaints.service';

@Roles('TRAVELLER')
@Controller('complaints')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<ComplaintView[]> {
    return this.complaints.listForTraveller(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(complaintSchema)) body: z.output<typeof complaintSchema>): Promise<ComplaintView> {
    return this.complaints.create(user.id, body);
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  askAgain(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(complaintReviewSchema)) body: z.output<typeof complaintReviewSchema>): Promise<ComplaintView> {
    return this.complaints.askAgain(user.id, id, body.reason);
  }
}

@Roles(...STAFF)
@Controller('staff/complaints')
export class StaffComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<StaffComplaintView[]> {
    return this.complaints.listForStaff(user);
  }

  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  answer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(complaintAnswerSchema)) body: z.output<typeof complaintAnswerSchema>): Promise<StaffComplaintView> {
    return this.complaints.answer(user, id, body.answer);
  }
}

/** Profile > Agreed. */
@Roles('TRAVELLER')
@Controller('me')
export class AgreementsController {
  constructor(private readonly agreements: AgreementsService) {}

  @Get('agreements')
  list(@CurrentUser() user: AuthUser): Promise<AgreementsView> {
    return this.agreements.forTraveller(user.id);
  }

  @Post('close-account')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() user: AuthUser): Promise<AgreementsView> {
    return this.agreements.askToClose(user.id);
  }

  @Delete('close-account')
  keep(@CurrentUser() user: AuthUser): Promise<AgreementsView> {
    return this.agreements.keepOpen(user.id);
  }
}
