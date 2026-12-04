export interface SmsMessage {
  /** E.164, e.g. +2348031234567 */
  to: string;
  body: string;
  /** OTP messages use the provider's DND-safe route (TRD 11.2). */
  kind: 'OTP' | 'TRANSACTIONAL';
}

/** SMS adapter interface (TRD 3.4). */
export interface SmsProvider {
  send(message: SmsMessage): Promise<{ providerRef?: string }>;
}

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');
