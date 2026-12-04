import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { recordConsentSchema, updateProfileSchema, type MeResponse } from '@hajjly/shared';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import type { AuthUser } from '../auth/auth.types';
import { AnyRole, CurrentUser } from '../auth/decorators';
import { UsersService } from './users.service';

@AnyRole()
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.users.getMe(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: ReturnType<typeof updateProfileSchema.parse>): Promise<MeResponse> {
    return this.users.updateProfile(user.id, body);
  }

  @Post('consents')
  consent(@CurrentUser() user: AuthUser, @Body(new ZodPipe(recordConsentSchema)) body: ReturnType<typeof recordConsentSchema.parse>): Promise<MeResponse> {
    return this.users.recordConsent(user.id, body);
  }
}
