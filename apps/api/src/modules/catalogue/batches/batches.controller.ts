import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { createBatchSchema, updateBatchSchema, type BatchAdminView, type BatchView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { Public, Roles, STAFF } from '../../identity';
import { BatchesService } from './batches.service';

@Public()
@Controller('batches')
export class PublicBatchesController {
  constructor(private readonly batches: BatchesService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  list(): Promise<BatchView[]> {
    return this.batches.listPublic();
  }
}

/** Admins set the batches and their final payment dates. Agents can view. */
@Controller('staff/batches')
export class StaffBatchesController {
  constructor(private readonly batches: BatchesService) {}

  @Roles(...STAFF)
  @Get()
  list(): Promise<BatchAdminView[]> {
    return this.batches.listAdmin();
  }

  @Roles('ADMIN')
  @Post()
  create(@Body(new ZodPipe(createBatchSchema)) body: z.output<typeof createBatchSchema>): Promise<BatchView> {
    return this.batches.create(body);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateBatchSchema)) body: z.output<typeof updateBatchSchema>): Promise<BatchView> {
    return this.batches.update(id, body);
  }

  @Roles('ADMIN')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.batches.remove(id);
  }
}
