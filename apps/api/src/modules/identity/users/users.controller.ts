import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';
import {
  changePasswordSchema,
  recordConsentSchema,
  updateAvatarSchema,
  updateProfileSchema,
  type ActiveSessionView,
  type DataExportResponse,
  type MeResponse,
} from '@hajjly/shared';
import { ApiError } from '../../../platform/http/api-error';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import type { AuthUser } from '../auth/auth.types';
import { AnyRole, CurrentUser } from '../auth/decorators';
import { hashPassword, verifyPassword } from '../auth/password';
import { SessionService } from '../auth/session.service';
import { UsersService } from './users.service';

@AnyRole()
@Controller('me')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.users.getMe(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: ReturnType<typeof updateProfileSchema.parse>): Promise<MeResponse> {
    return this.users.updateProfile(user.id, body);
  }

  /** Uploads or removes the authenticated user's profile avatar image. */
  @Patch('avatar')
  updateAvatar(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateAvatarSchema)) body: ReturnType<typeof updateAvatarSchema.parse>): Promise<MeResponse> {
    return this.users.updateAvatar(user.id, body.avatarUrl);
  }

  @Post('consents')
  consent(@CurrentUser() user: AuthUser, @Body(new ZodPipe(recordConsentSchema)) body: ReturnType<typeof recordConsentSchema.parse>): Promise<MeResponse> {
    return this.users.recordConsent(user.id, body);
  }

  /** Changes the authenticated user's password and revokes all other active sessions. */
  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(changePasswordSchema)) body: ReturnType<typeof changePasswordSchema.parse>,
  ): Promise<void> {
    const record = await this.users.findById(user.id);
    if (!record || !record.passwordHash) {
      throw new ApiError('INVALID_CREDENTIALS', 'This account does not have a password set. Use password reset to create one.', HttpStatus.BAD_REQUEST);
    }
    const ok = await verifyPassword(body.currentPassword, record.passwordHash);
    if (!ok) {
      throw new ApiError('INVALID_CREDENTIALS', 'Current password is incorrect.', HttpStatus.UNAUTHORIZED);
    }
    await this.users.updatePassword(user.id, await hashPassword(body.newPassword));
    await this.sessions.revokeOtherFamilies(user.id, user.sessionId, 'SESSION_REVOKED_PASSWORD_CHANGE');
  }

  /** Lists active refresh token sessions for the current user. */
  @Get('sessions')
  sessionsList(@CurrentUser() user: AuthUser): Promise<ActiveSessionView[]> {
    return this.sessions.listActiveForUser(user.id, user.sessionId);
  }

  /** Signs out all other devices/sessions except the current one. */
  @Post('sessions/revoke-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeOtherSessions(@CurrentUser() user: AuthUser): Promise<void> {
    return this.sessions.revokeOtherFamilies(user.id, user.sessionId, 'SESSION_REVOKED_BY_USER');
  }

  /** NDPA DSAR export of the user's personal data. */
  @Get('export')
  exportData(@CurrentUser() user: AuthUser): Promise<DataExportResponse> {
    return this.users.exportUserData(user.id);
  }
}
