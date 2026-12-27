import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { inviteTeamMemberSchema, updateBusinessSchema, type OperatorBusinessView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { CurrentUser, Roles, type AuthUser } from '../../identity';
import { OperatorBusinessService } from './operator-business.service';

@Roles('OPERATOR')
@Controller('operator')
export class OperatorBusinessController {
  constructor(private readonly business: OperatorBusinessService) {}

  @Get('business')
  get(@CurrentUser() user: AuthUser): Promise<OperatorBusinessView> {
    return this.business.get(user);
  }

  @Patch('business')
  update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateBusinessSchema)) body: z.output<typeof updateBusinessSchema>): Promise<OperatorBusinessView> {
    return this.business.update(user, body);
  }

  @Post('agreement/accept')
  @HttpCode(HttpStatus.OK)
  acceptAgreement(@CurrentUser() user: AuthUser): Promise<OperatorBusinessView> {
    return this.business.acceptAgreement(user);
  }

  @Post('team')
  invite(@CurrentUser() user: AuthUser, @Body(new ZodPipe(inviteTeamMemberSchema)) body: z.output<typeof inviteTeamMemberSchema>): Promise<OperatorBusinessView> {
    return this.business.inviteMember(user, body);
  }

  @Delete('team/:userId')
  remove(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<OperatorBusinessView> {
    return this.business.removeMember(user, userId);
  }
}
