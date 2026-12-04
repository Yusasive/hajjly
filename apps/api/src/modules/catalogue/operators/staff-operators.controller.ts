import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { addOperatorUserSchema, createOperatorSchema, operatorStatusChangeSchema, updateOperatorSchema, type OperatorView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { Roles, STAFF } from '../../identity';
import { OperatorsService } from './operators.service';

@Controller('staff/operators')
export class StaffOperatorsController {
  constructor(private readonly operators: OperatorsService) {}

  @Roles(...STAFF)
  @Get()
  list(): Promise<OperatorView[]> {
    return this.operators.list();
  }

  @Roles(...STAFF)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<OperatorView> {
    return this.operators.get(id);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body(new ZodPipe(createOperatorSchema)) body: z.output<typeof createOperatorSchema>): Promise<OperatorView> {
    return this.operators.create(body);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateOperatorSchema)) body: z.output<typeof updateOperatorSchema>): Promise<OperatorView> {
    return this.operators.update(id, body);
  }

  @Roles('ADMIN')
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(operatorStatusChangeSchema)) body: z.output<typeof operatorStatusChangeSchema>): Promise<OperatorView> {
    return this.operators.setStatus(id, body.status, body.reason);
  }

  @Roles('ADMIN')
  @Post(':id/users')
  addUser(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(addOperatorUserSchema)) body: z.output<typeof addOperatorUserSchema>): Promise<OperatorView> {
    return this.operators.addUser(id, body);
  }
}
