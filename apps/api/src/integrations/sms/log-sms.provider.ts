import { Injectable } from '@nestjs/common';
import { SmsMessage, SmsProvider } from './sms.provider';

/**
 * Development-only SMS adapter: prints the message to stdout so a developer can
 * sign in without an SMS account. Config validation refuses it in staging and
 * production. It writes with console, not the app logger, so OTPs never enter
 * shipped logs.
 */
@Injectable()
export class LogSmsProvider implements SmsProvider {
  async send(message: SmsMessage): Promise<{ providerRef?: string }> {
    // eslint-disable-next-line no-console
    console.log(`\n[dev sms] to ${message.to}: ${message.body}\n`);
    return {};
  }
}
