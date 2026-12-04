import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { createPackageSchema, setServiceFeeSchema, updatePackageSchema, uuid, type PackageView } from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../../identity';
import { scopeOf } from '../scope';
import { PackagesService } from './packages.service';

/** O-02: operator's own packages. */
@Roles('OPERATOR')
@Controller('operator/packages')
export class OperatorPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<PackageView[]> {
    return this.packages.list(scopeOf(user));
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<PackageView> {
    return this.packages.get(scopeOf(user), id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createPackageSchema)) body: z.output<typeof createPackageSchema>): Promise<PackageView> {
    return this.packages.create(scopeOf(user), body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updatePackageSchema)) body: z.output<typeof updatePackageSchema>): Promise<PackageView> {
    return this.packages.update(scopeOf(user), id, body);
  }
}

const staffCreateSchema = createPackageSchema.extend({ operatorId: uuid });
const staffListQuery = z.object({ operatorId: uuid.optional() });

/** Staff view all packages; admins edit any package and set the Hajjly service fee. */
@Controller('staff/packages')
export class StaffPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Roles(...STAFF)
  @Get()
  list(@Query(new ZodPipe(staffListQuery)) q: z.output<typeof staffListQuery>): Promise<PackageView[]> {
    return this.packages.list({ kind: 'STAFF' }, q.operatorId);
  }

  @Roles(...STAFF)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PackageView> {
    return this.packages.get({ kind: 'STAFF' }, id);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body(new ZodPipe(staffCreateSchema)) body: z.output<typeof staffCreateSchema>): Promise<PackageView> {
    return this.packages.create({ kind: 'STAFF' }, body, body.operatorId);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updatePackageSchema)) body: z.output<typeof updatePackageSchema>): Promise<PackageView> {
    return this.packages.update({ kind: 'STAFF' }, id, body);
  }

  @Roles('ADMIN')
  @Patch(':id/service-fee')
  setFee(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(setServiceFeeSchema)) body: z.output<typeof setServiceFeeSchema>): Promise<PackageView> {
    return this.packages.setServiceFee(id, body.serviceFeeMinor);
  }
}
