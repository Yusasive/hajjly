import { Inject, Injectable } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { EmailMessage, EmailProvider } from './email.provider';

/** SMTP adapter: MailHog locally, SES SMTP in staging and production. */
@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  private readonly transport: Transporter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.transport = nodemailer.createTransport(config.SMTP_URL);
  }

  async send(message: EmailMessage): Promise<{ providerRef?: string }> {
    const info = await this.transport.sendMail({ from: this.config.EMAIL_FROM, ...message });
    return { providerRef: info.messageId };
  }
}
