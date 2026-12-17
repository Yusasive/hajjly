import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../platform/config/config';
import { EMAIL_PROVIDER } from './email/email.provider';
import { SmtpEmailProvider } from './email/smtp-email.provider';
import { GOOGLE_AUTH_PROVIDER, HttpGoogleAuthProvider, UnconfiguredGoogleAuthProvider } from './google/google-auth.provider';
import { LogSmsProvider } from './sms/log-sms.provider';
import { SMS_PROVIDER } from './sms/sms.provider';
import { TermiiSmsProvider } from './sms/termii-sms.provider';
import { PAYMENT_PROVIDER } from './payments/payment.provider';
import { PaystackProvider } from './payments/paystack.provider';
import { UnconfiguredPaymentProvider } from './payments/unconfigured.provider';
import { CloudWhatsAppProvider, LogWhatsAppProvider, OffWhatsAppProvider, WHATSAPP_PROVIDER } from './messaging/whatsapp.provider';
import { ClamAvScanner } from './scanning/clamav-scanner';
import { MALWARE_SCANNER, NoopMalwareScanner } from './scanning/malware-scanner';
import { FILE_STORAGE } from './storage/file-storage';
import { S3FileStorage } from './storage/s3-file-storage';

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
    {
      provide: PAYMENT_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.PAYSTACK_SECRET_KEY ? new PaystackProvider(config.PAYSTACK_SECRET_KEY, config.PAYSTACK_BASE_URL) : new UnconfiguredPaymentProvider(),
    },
    {
      provide: FILE_STORAGE,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new S3FileStorage({ receipts: config.RECEIPTS_BUCKET, documents: config.DOCUMENTS_BUCKET }, { region: config.AWS_REGION, endpoint: config.S3_ENDPOINT }),
    },
    {
      provide: MALWARE_SCANNER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => (config.MALWARE_SCANNER === 'clamav' ? new ClamAvScanner(config.CLAMAV_HOST, config.CLAMAV_PORT) : new NoopMalwareScanner()),
    },
    {
      provide: WHATSAPP_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        if (config.WHATSAPP_PROVIDER === 'cloud') return new CloudWhatsAppProvider({ token: config.WHATSAPP_TOKEN!, phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID!, apiVersion: config.WHATSAPP_API_VERSION });
        return config.WHATSAPP_PROVIDER === 'log' ? new LogWhatsAppProvider() : new OffWhatsAppProvider();
      },
    },
    {
      provide: GOOGLE_AUTH_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.GOOGLE_CLIENT_ID ? new HttpGoogleAuthProvider(config.GOOGLE_CLIENT_ID) : new UnconfiguredGoogleAuthProvider(),
    },
  ],
  exports: [EMAIL_PROVIDER, SMS_PROVIDER, PAYMENT_PROVIDER, FILE_STORAGE, MALWARE_SCANNER, WHATSAPP_PROVIDER, GOOGLE_AUTH_PROVIDER],
})
export class IntegrationsModule {}
