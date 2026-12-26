import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import {
  assignAgentSchema,
  documentReviewSchema,
  nextOfKinSchema,
  operatorDecisionSchema,
  setStageSchema,
  STAGES,
  uploadRequestSchema,
  type BookingFileView,
  type OperatorBookingRow,
  type QueueRow,
  type TravellerDocumentsView,
  type UploadTarget,
  type ViewLink,
} from '@hajjly/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { AnyRole, CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { DocumentsService } from './documents.service';
import { TrackingService } from './tracking.service';

/** T-08, T-09, T-10: the traveller's checklist, uploads and tracker. */
@Roles('TRAVELLER')
@Controller()
export class TravellerDocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('bookings/:id/documents')
  view(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TravellerDocumentsView> {
    return this.documents.travellerView(user.id, id);
  }

  @Post('bookings/:id/documents/upload-url')
  uploadUrl(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(uploadRequestSchema)) body: z.output<typeof uploadRequestSchema>): Promise<UploadTarget> {
    return this.documents.requestUpload(user.id, id, body);
  }

  /** Resume: which parts are already stored, with fresh URLs for the rest. */
  @Get('documents/:id/upload')
  resume(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<UploadTarget> {
    return this.documents.resumeUpload(user.id, id);
  }

  @Post('documents/:id/complete')
  @HttpCode(HttpStatus.OK)
  complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TravellerDocumentsView> {
    return this.documents.complete(user.id, id);
  }

  @Put('bookings/:id/next-of-kin')
  nextOfKin(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(nextOfKinSchema)) body: z.output<typeof nextOfKinSchema>): Promise<TravellerDocumentsView> {
    return this.documents.saveNextOfKin(user.id, id, body);
  }
}

/** TRD 8.2: one route for every role; the ownership policy decides. */
@AnyRole()
@Controller('documents')
export class DocumentViewController {
  constructor(private readonly documents: DocumentsService) {}

  @Get(':id/view-url')
  viewUrl(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<ViewLink> {
    return this.documents.viewUrl(user, id);
  }
}

const queueQuery = z.object({
  cohortId: z.uuid().optional(),
  stage: z.enum([...STAGES, 'NONE']).optional(),
  needs: z.enum(['REVIEW', 'FIXING', 'MISSING', 'OPERATOR']).optional(),
  mine: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

/** A-04, A-05: the staff queue, document review and stages up to SENT_TO_OPERATOR. */
@Roles(...STAFF)
@Controller('staff')
export class StaffFulfilmentController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly tracking: TrackingService,
  ) {}

  @Get('queue')
  queue(@CurrentUser() user: AuthUser, @Query(new ZodPipe(queueQuery)) q: z.output<typeof queueQuery>): Promise<QueueRow[]> {
    return this.tracking.queue(user, q);
  }

  @Get('bookings/:id/file')
  file(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<BookingFileView> {
    return this.tracking.file(user, id);
  }

  @Post('documents/:id/review')
  @HttpCode(HttpStatus.OK)
  async review(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(documentReviewSchema)) body: z.output<typeof documentReviewSchema>): Promise<BookingFileView> {
    const bookingId = await this.documents.review(user, id, body.decision, body.reason, body.passport);
    return this.tracking.file(user, bookingId);
  }

  @Post('bookings/:id/stage')
  @HttpCode(HttpStatus.OK)
  stage(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(setStageSchema)) body: z.output<typeof setStageSchema>): Promise<BookingFileView> {
    return this.tracking.setStage(user, id, body.stage, body.note, body.visaCostMinor);
  }

  @Post('bookings/:id/assign')
  @HttpCode(HttpStatus.OK)
  assign(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignAgentSchema)) body: z.output<typeof assignAgentSchema>): Promise<BookingFileView> {
    return this.tracking.assign(user, id, body.agentId);
  }

  @Get('cohorts/:id/manifest')
  manifest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<string> {
    return sendCsv(this.tracking.manifest(user, id), res);
  }
}

/** O-04 to O-06: the operator's bookings, stages from VISA_PROCESSING, decisions and manifest. */
@Roles('OPERATOR')
@Controller('operator')
export class OperatorFulfilmentController {
  constructor(private readonly tracking: TrackingService) {}

  @Get('cohorts/:id/bookings')
  bookings(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorBookingRow[]> {
    return this.tracking.operatorBookings(user, id);
  }

  @Get('bookings/:id/file')
  file(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<BookingFileView> {
    return this.tracking.file(user, id);
  }

  @Post('bookings/:id/stage')
  @HttpCode(HttpStatus.OK)
  stage(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(setStageSchema)) body: z.output<typeof setStageSchema>): Promise<BookingFileView> {
    return this.tracking.setStage(user, id, body.stage, body.note, body.visaCostMinor);
  }

  @Post('bookings/:id/decision')
  @HttpCode(HttpStatus.OK)
  decision(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(operatorDecisionSchema)) body: z.output<typeof operatorDecisionSchema>): Promise<BookingFileView> {
    return this.tracking.decide(user, id, body.decision, body.reason);
  }

  @Get('cohorts/:id/manifest')
  manifest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<string> {
    return sendCsv(this.tracking.manifest(user, id), res);
  }
}

async function sendCsv(result: Promise<{ fileName: string; csv: string }>, res: Response): Promise<string> {
  const { fileName, csv } = await result;
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${fileName.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('cache-control', 'no-store');
  return '﻿' + csv; // BOM so Excel reads UTF-8 names correctly
}
