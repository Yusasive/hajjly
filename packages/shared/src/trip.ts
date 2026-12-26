// Preparing for and being on the trip. Plain data with no Zod import, so browser code stays small.

/** The packing list, kept as short keys so the wording can change without losing anyone's ticks. */
export const PACKING_LIST = [
  { title: 'Papers, in your hand luggage', items: [['PASSPORT', 'Passport'], ['VISA', 'Printed visa'], ['YELLOW_FEVER', 'Yellow fever card'], ['MENINGITIS', 'Meningitis certificate']] },
  { title: 'Clothes', items: [['IHRAM', 'Ihram, or loose and modest clothes'], ['SANDALS', 'Comfortable sandals'], ['LAYER', 'A light layer for the coach']] },
  { title: 'Health', items: [['MEDICINE', 'Your medicines, with the prescription'], ['SOAP', 'Unscented soap'], ['BOTTLE', 'A refillable water bottle']] },
  { title: 'Phone and money', items: [['CHARGER', 'Charger and a three-pin (type G) plug'], ['CARD', 'Bank card, with travel switched on']] },
] as const satisfies readonly { title: string; items: readonly (readonly [string, string])[] }[];
export const PACKING_KEYS: readonly string[] = PACKING_LIST.flatMap((g) => g.items.map(([key]) => key));

export const SUPPORT_NEEDS = [
  ['WHEELCHAIR', 'Wheelchair'],
  ['SLOWER', 'Slower walking group'],
  ['SIGN', 'Sign language'],
  ['FOOD', 'Food I can’t eat'],
  ['MEDICINE', 'Medicine'],
  ['READING', 'Help reading'],
  ['OTHER', 'Something else'],
] as const;
export const SUPPORT_NEED_KEYS = SUPPORT_NEEDS.map(([k]) => k) as [string, ...string[]];

export const LANGUAGES = [['en', 'English'], ['ha', 'Hausa'], ['yo', 'Yorùbá'], ['ig', 'Igbo']] as const;
export type Language = (typeof LANGUAGES)[number][0];
export const TEXT_SIZES = ['NORMAL', 'LARGE', 'LARGEST'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** Saved on the account, so they follow the traveller to any device. */
export interface Preferences {
  language: Language;
  textSize: TextSize;
  lessData: boolean;
  listen: boolean;
}
export const DEFAULT_PREFERENCES: Preferences = { language: 'en', textSize: 'NORMAL', lessData: false, listen: false };

export const FAMILY_RELATIONS = ['Mother', 'Father', 'Husband', 'Wife', 'Child, 18 or over', 'Other'] as const;

/** Days to choose after a cancelled trip. Then the refund starts by itself. */
export const CHOICE_DAYS = 7;
/** An open visa refusal can be tried again only while there is this long before the flight. */
export const VISA_RETRY_DAYS = 21;
