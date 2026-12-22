// A visitor's stated purpose, never inferred from a service filter or enquiry text.
export const PROFILE_INTENTS = ['buy', 'sell', 'rent', 'let'] as const;
export type ProfileIntent = (typeof PROFILE_INTENTS)[number];

export function isProfileIntent(value: unknown): value is ProfileIntent {
  return PROFILE_INTENTS.some(intent => intent === value);
}

export const PROFILE_INTENT_LABELS: Record<ProfileIntent, string> = {
  buy: 'Buyer',
  sell: 'Seller',
  rent: 'Tenant',
  let: 'Landlord',
};
