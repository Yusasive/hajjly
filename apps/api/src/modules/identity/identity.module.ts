import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { CsrfGuard } from './auth/csrf.guard';
import { EmailCodeService } from './auth/email-code.service';
import { RolesGuard } from './auth/roles.guard';
import { SessionService } from './auth/session.service';
import { MfaService } from './auth/mfa.service';
import { StaffUsersController } from './users/staff-users.controller';
import { StaffUsersService } from './users/staff-users.service';
import { UserStatusStateMachine } from './users/user-status.state-machine';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { EmailChangeService } from './users/email-change.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({ secret: config.JWT_ACCESS_SECRET, signOptions: { algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } }),
    }),
  ],
  controllers: [AuthController, UsersController, StaffUsersController],
  providers: [EmailCodeService, SessionService, MfaService, UsersService, EmailChangeService, StaffUsersService, UserStatusStateMachine, AuthGuard, RolesGuard, CsrfGuard],
  exports: [AuthGuard, RolesGuard, CsrfGuard, MfaService, SessionService, UsersService, EmailChangeService, StaffUsersService],
})
export class IdentityModule {}
