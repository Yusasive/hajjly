import type { TripInfoInput } from '@hajjly/shared';

/**
 * Made-up trip details for development, marked `sample` so every page says so. An admin replaces
 * them on Staff > Cohorts > Trip details. The phone numbers are not real.
 */
export function sampleTripInfo(nights: number): TripInfoInput {
  const madinah = Math.min(4, Math.max(1, Math.floor(nights * 0.4)));
  const makkah = Math.max(1, nights - madinah);
  const last = nights + 1;
  const plan = (rows: [string, string, string?][]) => rows.map(([time, title, text]) => ({ time, title, text: text ?? '' }));
  const settle = plan([['05:00', 'Fajr at the mosque', 'Meet in the lobby 30 minutes before.'], ['08:00', 'Breakfast'], ['After Asr', 'Walk with your guide', 'The slower group leaves 15 minutes earlier.'], ['After Isha', 'Dinner together']]);
  const days: TripInfoInput['days'] = Array.from({ length: last }, (_, i) => {
    const day = i + 1;
    if (day === 1) return { title: 'Fly to Madinah', text: 'Meet at the airport four hours before the flight. Your guides will be there.', plan: plan([['4 hours before', 'Meet at the airport', 'Look for the Hajjly sign.'], ['On landing', 'Coach to the hotel', 'Sit with your room so nobody’s missed.']]) };
    if (day === 2) return { title: 'Rest, then the Prophet’s Mosque', text: 'A slow first day. Your guide shows you the way there and back.', plan: settle };
    if (day <= madinah) return { title: day === 3 ? 'Places to see in Madinah' : 'A quiet day in Madinah', text: day === 3 ? 'Quba Mosque, Uhud and the date market, by coach.' : 'Free time for prayer and rest.', plan: settle };
    if (day === madinah + 1) return { title: 'Coach to Makkah, and Umrah together', text: 'You enter ihram on the way, then make Umrah as a group.', plan: plan([['08:00', 'Breakfast', 'Bring your ihram clothes down with you.'], ['10:00', 'Coach leaves Madinah', 'Sit with your room so nobody’s missed.'], ['10:30', 'Stop at Dhul Hulayfah', 'Enter ihram here, with your guides.'], ['Evening', 'Arrive in Makkah', 'Leave your bags at the hotel and eat.'], ['After Isha', 'Umrah, together', 'The slower group leaves 15 minutes earlier.']]) };
    if (day === last) return { title: 'Fly home', text: 'Coach to Jeddah airport after breakfast.', plan: plan([['08:00', 'Breakfast'], ['10:00', 'Coach to the airport', 'Check your room for chargers and passports.']]) };
    return { title: day === madinah + 3 ? 'Places to see in Makkah' : 'A day in Makkah', text: day === madinah + 3 ? 'Mina, Arafat and Jabal al-Noor, by coach.' : 'Free time for prayer, tawaf and rest.', plan: settle };
  });
  return {
    sample: true,
    departureCity: 'Lagos',
    meetAt: 'SAMPLE: Murtala Muhammed Airport, Terminal 2, by the main doors',
    days,
    flights: [
      { route: 'Lagos to Madinah', number: 'SAMPLE 101', departs: '10:00', arrives: '18:30' },
      { route: 'Jeddah to Lagos', number: 'SAMPLE 102', departs: '15:00', arrives: '19:45' },
    ],
    bags: 'Two bags of 23 kg each, and one 7 kg bag in the cabin.',
    hotels: [
      { city: 'Madinah', name: 'SAMPLE Hotel Madinah', nights: madinah, fromDay: 1, address: 'SAMPLE address, near the Prophet’s Mosque', nameArabic: 'فندق تجريبي المدينة', addressArabic: 'عنوان تجريبي، المدينة المنورة', phone: '+966 000 000 001' },
      { city: 'Makkah', name: 'SAMPLE Hotel Makkah', nights: makkah, fromDay: madinah + 1, address: 'SAMPLE address, near the Haram', nameArabic: 'فندق تجريبي مكة', addressArabic: 'عنوان تجريبي، مكة المكرمة', phone: '+966 000 000 002' },
    ],
    guides: [
      { name: 'SAMPLE Guide One', role: 'Leads the group.', phone: '+966 000 000 003' },
      { name: 'SAMPLE Guide Two', role: 'If you’d rather speak to a woman, go to her first.', phone: '+966 000 000 004' },
    ],
    meetingPoint: 'SAMPLE: the clock by gate 79',
    hajjlyPhone: '+234 000 000 0000',
    emergencyPhone: '911',
    insurer: 'SAMPLE Insurance',
    policyNumber: 'SAMPLE-0001',
    insurancePhone: '+966 000 000 005',
    missionPhone: '+966 000 000 006',
    guideCheckedBy: '',
  };
}
