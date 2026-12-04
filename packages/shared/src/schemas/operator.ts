import { z } from 'zod';
import { isoDate } from './common';

export const OPERATOR_STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED'] as const;
export type OperatorStatus = (typeof OPERATOR_STATUSES)[number];

const subaccount = z.string().regex(/^ACCT_[A-Za-z0-9]+$/, 'Paystack subaccount codes look like ACCT_xxxxxxxx.');

export const createOperatorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  licenceNumber: z.string().trim().min(3).max(60),
  licenceExpiresAt: isoDate.optional(),
  contactEmail: z.email().transform((v) => v.toLowerCase()),
  contactPhone: z.string().trim().min(7).max(20),
  /** Entered by hand until M4 creates subaccounts through Paystack. */
  paystackSubaccount: subaccount.optional(),
});
export type CreateOperator = z.input<typeof createOperatorSchema>;

export const updateOperatorSchema = createOperatorSchema.partial();
export type UpdateOperator = z.input<typeof updateOperatorSchema>;

export const operatorStatusChangeSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(500).optional(),
});

const person = {
  email: z.email().transform((v) => v.toLowerCase()),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
};

export const addOperatorUserSchema = z.object(person);
export type AddOperatorUser = z.input<typeof addOperatorUserSchema>;

export const createStaffUserSchema = z.object({ ...person, role: z.enum(['AGENT', 'ADMIN']) });
export type CreateStaffUser = z.input<typeof createStaffUserSchema>;

export interface OperatorView {
  id: string;
  name: string;
  licenceNumber: string;
  licenceExpiresAt: string | null;
  contactEmail: string;
  contactPhone: string;
  paystackSubaccount: string | null;
  status: OperatorStatus;
  users: { id: string; email: string | null; firstName: string | null; lastName: string | null; mfaEnrolled: boolean }[];
  createdAt: string;
}

export interface StaffUserView {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: 'AGENT' | 'ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  mfaEnrolled: boolean;
}
