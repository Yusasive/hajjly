import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../platform/config/config';
import { EMAIL_PROVIDER } from './email/email.provider';
import { SmtpEmailProvider } from './email/smtp-email.provider';
import { LogSmsProvider } from './sms/log-sms.provider';
import { SMS_PROVIDER } from './sms/sms.provider';
import { TermiiSmsProvider } from './sms/termii-sms.provider';

/** The only place provider SDKs are wired in (Architecture 5.3). */
@Global()
@Module({
  providers: [
    { provide: EMAIL_PROVIDER, useClass: SmtpEmailProvider },
    {
      provide: SMS_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        if (config.SMS_PROVIDER === 'termii') {
          return new TermiiSmsProvider({ apiKey: config.TERMII_API_KEY!, baseUrl: config.TERMII_BASE_URL!, senderId: config.TERMII_SENDER_ID });
        }
        return new LogSmsProvider();
      },
    },
  ],
  exports: [EMAIL_PROVIDER, SMS_PROVIDER],
})
export class IntegrationsModule {}
