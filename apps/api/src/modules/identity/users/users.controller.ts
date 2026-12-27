import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import {
  changeEmailSchema,
  confirmEmailSchema,
  preferencesSchema,
  profileDetailsSchema,
  recordConsentSchema,
  twoStepCodeSchema,
  updateAvatarSchema,
  updateProfileSchema,
  type ActiveSessionView,
  type CodeRequestResult,
  type DataExportResponse,
  type MeResponse,
  type MfaEnrolment,
  type RecoveryCodes,
  type TwoStepStatus,
} from '@hajjly/shared';
import type { Request } from 'express';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import type { AuthUser } from '../auth/auth.types';
import { AnyRole, CurrentUser, Roles } from '../auth/decorators';
import { MfaService } from '../auth/mfa.service';
import { SessionService } from '../auth/session.service';
import { EmailChangeService } from './email-change.service';
import { UsersService } from './users.service';

@AnyRole()
@Controller('me')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionService,
    private readonly mfa: MfaService,
    private readonly emails: EmailChangeService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.users.getMe(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: ReturnType<typeof updateProfileSchema.parse>): Promise<MeResponse> {
    return this.users.updateProfile(user.id, body);
  }

  @Roles('TRAVELLER')
  @Patch('details')
  details(@CurrentUser() user: AuthUser, @Body(new ZodPipe(profileDetailsSchema)) body: ReturnType<typeof profileDetailsSchema.parse>): Promise<MeResponse> {
    return this.users.updateDetails(user.id, body);
  }

  /** Language, text size, less data and listen buttons follow the account, not the device. */
  @Put('preferences')
  preferences(@CurrentUser() user: AuthUser, @Body(new ZodPipe(preferencesSchema)) body: ReturnType<typeof preferencesSchema.parse>): Promise<MeResponse> {
    return this.users.setPreferences(user.id, body);
  }

  /** Uploads or removes the authenticated user's profile avatar image. */
  @Patch('avatar')
  updateAvatar(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateAvatarSchema)) body: ReturnType<typeof updateAvatarSchema.parse>): Promise<MeResponse> {
    return this.users.updateAvatar(user.id, body.avatarUrl);
  }

  @Roles('TRAVELLER')
  @Post('email/start')
  @HttpCode(HttpStatus.OK)
  startEmailChange(@CurrentUser() user: AuthUser, @Body(new ZodPipe(changeEmailSchema)) body: ReturnType<typeof changeEmailSchema.parse>, @Req() req: Request): Promise<CodeRequestResult> {
    return this.emails.start(user.id, body.email, req.ip);
  }

  @Roles('TRAVELLER')
  @Post('email/confirm')
  @HttpCode(HttpStatus.OK)
  confirmEmailChange(@CurrentUser() user: AuthUser, @Body(new ZodPipe(confirmEmailSchema)) body: ReturnType<typeof confirmEmailSchema.parse>): Promise<MeResponse> {
    return this.emails.confirm(user.id, user.sessionId, body);
  }

  @Post('consents')
  consent(@CurrentUser() user: AuthUser, @Body(new ZodPipe(recordConsentSchema)) body: ReturnType<typeof recordConsentSchema.parse>): Promise<MeResponse> {
    return this.users.recordConsent(user.id, body);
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

  @Post('sessions/:familyId/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeSession(@CurrentUser() user: AuthUser, @Param('familyId', ParseUUIDPipe) familyId: string): Promise<void> {
    return this.sessions.revokeOwn(user.id, familyId);
  }

  // Two-step sign-in is the traveller's choice. For staff and operators it is always on; operators can keep recovery codes.

  @Get('two-step')
  twoStep(@CurrentUser() user: AuthUser): Promise<TwoStepStatus> {
    return this.mfa.status(user.id);
  }

  @Roles('TRAVELLER')
  @Post('two-step/start')
  @HttpCode(HttpStatus.OK)
  startTwoStep(@CurrentUser() user: AuthUser): Promise<MfaEnrolment> {
    return this.mfa.start(user.id);
  }

  @Roles('TRAVELLER')
  @Post('two-step/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmTwoStep(@CurrentUser() user: AuthUser, @Body(new ZodPipe(twoStepCodeSchema)) body: ReturnType<typeof twoStepCodeSchema.parse>): Promise<RecoveryCodes> {
    return { codes: await this.mfa.turnOn(user.id, body.code) };
  }

  @Post('two-step/recovery-codes')
  @HttpCode(HttpStatus.OK)
  async renewRecoveryCodes(@CurrentUser() user: AuthUser, @Body(new ZodPipe(twoStepCodeSchema)) body: ReturnType<typeof twoStepCodeSchema.parse>): Promise<RecoveryCodes> {
    return { codes: await this.mfa.newRecoveryCodes(user.id, body.code) };
  }

  @Roles('TRAVELLER')
  @Post('two-step/off')
  @HttpCode(HttpStatus.NO_CONTENT)
  turnOffTwoStep(@CurrentUser() user: AuthUser, @Body(new ZodPipe(twoStepCodeSchema)) body: ReturnType<typeof twoStepCodeSchema.parse>): Promise<void> {
    return this.mfa.turnOff(user.id, body.code);
  }

  /** NDPA DSAR export of the user's personal data. */
  @Get('export')
  exportData(@CurrentUser() user: AuthUser): Promise<DataExportResponse> {
    return this.users.exportUserData(user.id);
  }
}
