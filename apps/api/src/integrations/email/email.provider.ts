export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

/** Email adapter interface (TRD 3.4). Domain code depends on this, never on an SDK. */
export interface EmailProvider {
  send(message: EmailMessage): Promise<{ providerRef?: string }>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');
