'use client';

import { daysBeforeDeparture, type TripInfo, type TripView, type BookingView, type InstalmentView, type CohortDetail, type TravellerDocumentsView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

const today = () => new Date().toISOString().slice(0, 10);

export const isFinished = (b: BookingView) => b.cohort.returnDate.slice(0, 10) < today();
/** Money reached us at some point, including a payment that landed after the hold ended. */
export const wasPaid = (b: BookingView) => !!b.paidAt || !!b.cancelReason?.startsWith('PAID_AFTER_EXPIRY');
export const daysToGo = (b: BookingView) => Math.max(0, daysBeforeDeparture(b.cohort.departureDate.slice(0, 10), new Date()) + 1);

/** A payment was missed and the next batch was full: no seat until they pick a trip. */
export const mustChoose = (b: BookingView) => b.move?.state === 'CHOOSE' && b.status === 'TRANSFERRED';
/** Moved to the next batch, waiting for a yes to the new price and dates. */
export const mustConfirm = (b: BookingView) => b.move?.state === 'CONFIRM' && b.status === 'PAID';
export const nextPayment = (b: BookingView): InstalmentView | undefined => b.plan.instalments.find((i) => !i.paidAt);
export const isPaidUp = (b: BookingView) => b.plan.left.amountMinor === '0';
/** Today in Lagos, YYYY-MM-DD. */
export const lagosToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
/** "Batch 1", or the trip's name when it is not in a batch. */
export const batchOf = (b: BookingView) => b.cohort.batchName ?? b.cohort.title;

export const visaApproved = (b: BookingView) => b.stage === 'VISA_APPROVED' || b.stage === 'READY_TO_TRAVEL';
export const visaRefused = (b: BookingView) => b.status === 'PAID' && b.stage === 'VISA_REFUSED';
export const hasDeparted = (b: BookingView) => b.cohort.departureDate.slice(0, 10) <= lagosToday();
/** Day 1 is the day they fly. */
export const tripDay = (b: BookingView) => Math.round((Date.parse(lagosToday()) - Date.parse(b.cohort.departureDate.slice(0, 10))) / 86_400_000) + 1;

export const JOURNEY = ['Paying', 'Visa', 'Packing', 'Travelling', 'Back home'] as const;
/** Where they are on the five steps shown at the top of Home. */
export const journeyStep = (b: BookingView) => (isFinished(b) ? 4 : hasDeparted(b) ? 3 : !isPaidUp(b) ? 0 : visaApproved(b) ? 2 : 1);

/** The hotel they sleep in on a given day of the trip. */
export const hotelOn = (info: TripInfo, day: number) => [...info.hotels].sort((a, b) => a.fromDay - b.fromDay).filter((h) => h.fromDay <= Math.max(1, day)).at(-1);
export const telLink = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;

/** The booking the dashboard is about: a live upcoming one, else the latest thing that happened. */
export function pickBooking(list: BookingView[]): BookingView | undefined {
  const live = list.filter((b) => ['PAID', 'HELD', 'PENDING_APPROVAL'].includes(b.status) && !isFinished(b));
  return list.find(mustChoose) ?? live.find(mustConfirm) ?? live.find((b) => b.status === 'HELD') ?? live.find((b) => b.status === 'PAID') ?? live[0] ?? [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

export const useBookings = (enabled = true) => useQuery({ queryKey: ['bookings'], queryFn: () => api<BookingView[]>('/bookings'), enabled, refetchInterval: 60_000 });

export const useBooking = (id: string) => useQuery({ queryKey: ['booking', id], queryFn: () => api<BookingView>(`/bookings/${id}`), refetchInterval: 60_000 });

export const useDocuments = (id: string, refetchInterval = 60_000) =>
  useQuery({ queryKey: ['documents', id], queryFn: () => api<TravellerDocumentsView>(`/bookings/${id}/documents`), refetchInterval });

export const useTrip = (id: string, enabled = true) => useQuery({ queryKey: ['trip', id], queryFn: () => api<TripView>(`/bookings/${id}/trip`), enabled, refetchInterval: 60_000 });

/** Seats, inclusions and photo for a booking's cohort. Pages work without it. */
export const useCohort = (slug: string) => useQuery({ queryKey: ['cohort', slug], queryFn: () => api<CohortDetail>(`/cohorts/${slug}`), staleTime: 60_000 }).data;

/** What the traveller still has to send or fix. */
export const outstanding = (d: TravellerDocumentsView) =>
  d.canUpload ? d.checklist.filter((c) => (c.document ? c.document.status === 'NEEDS_FIXING' : c.required)) : [];

/** Subjects a page can pre-fill when it sends someone to Messages. */
export const MESSAGE_TOPICS: Record<string, string> = {
  payment: 'A question about a payment',
  move: 'Choosing my next trip',
  account: 'Something I didn’t do on my account',
  codes: 'I can’t get my two-step code',
  paid: 'I’ve already paid',
  refund: 'A question about my refund',
  application: 'A question about my application',
  documents: 'A question about my documents',
  visa: 'A question about my visa',
  data: 'My data and account',
  time: 'My payment dates',
  cancelled: 'My cancelled trip',
  family: 'Booking for my family',
  group: 'Something in my group',
  support: 'Support I need on the trip',
};
export const messageLink = (topic: keyof typeof MESSAGE_TOPICS, bookingId?: string) => `/support?about=${topic}${bookingId ? `&booking=${bookingId}` : ''}`;
