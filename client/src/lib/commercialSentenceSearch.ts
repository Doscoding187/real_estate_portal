/**
 * Deterministic reading of a typed commercial search sentence such as
 * "office space in Sandton" or "warehouse to let Midrand".
 *
 * Use words and filler words are stripped from the edges of the text; whatever
 * remains is the place text, which is then looked up in our own geography. No
 * AI, no external service. A use word that starts a place name ("Retail Park",
 * "Office Park Centurion", "Industrial Estate Midrand") is kept as part of it.
 */

export type CommercialSentenceUseType = 'office' | 'industrial_logistics' | 'retail';

const USE_WORDS = new Map<string, CommercialSentenceUseType>([
  ['office', 'office'],
  ['offices', 'office'],
  ['retail', 'retail'],
  ['shop', 'retail'],
  ['shops', 'retail'],
  ['warehouse', 'industrial_logistics'],
  ['warehouses', 'industrial_logistics'],
  ['industrial', 'industrial_logistics'],
  ['factory', 'industrial_logistics'],
  ['factories', 'industrial_logistics'],
  ['logistics', 'industrial_logistics'],
]);

const FILLER_WORDS = new Set([
  'space',
  'spaces',
  'to',
  'let',
  'rent',
  'lease',
  'for',
  'in',
  'near',
  'at',
  'around',
  'a',
  'the',
  'commercial',
  'property',
  'properties',
]);

/** A use or filler word directly followed by one of these is part of a place name. */
const PLACE_NAME_WORDS = new Set([
  'park',
  'estate',
  'centre',
  'center',
  'square',
  'mall',
  'village',
  'precinct',
  'plaza',
  'hub',
  'gardens',
  'crossing',
  'city',
]);

export const COMMERCIAL_PLACE_HINT = 'Try a suburb or city name, e.g. Sandton';

export interface CommercialSentence {
  /** Use types found in the sentence, in the order typed. */
  useTypes: CommercialSentenceUseType[];
  /** The text left once use and filler words are removed from the edges. */
  placeText: string;
  /** True when at least one use or filler word was removed. */
  stripped: boolean;
}

const clean = (token: string) => token.toLowerCase().replace(/[.,;:!?]+$/g, '');

export function parseCommercialSentence(text: string): CommercialSentence {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const lower = tokens.map(clean);
  const isNoise = (index: number) => {
    const token = lower[index];
    if (!USE_WORDS.has(token) && !FILLER_WORDS.has(token)) return false;
    return !PLACE_NAME_WORDS.has(lower[index + 1] ?? '');
  };
  let start = 0;
  let end = tokens.length;
  while (start < end && isNoise(start)) start += 1;
  while (end > start && isNoise(end - 1)) end -= 1;

  const useTypes: CommercialSentenceUseType[] = [];
  const strippedIndexes = [
    ...Array.from({ length: start }, (_, i) => i),
    ...Array.from({ length: tokens.length - end }, (_, i) => end + i),
  ];
  for (const index of strippedIndexes) {
    const useType = USE_WORDS.get(lower[index]);
    if (useType && !useTypes.includes(useType)) useTypes.push(useType);
  }

  return {
    useTypes,
    placeText: tokens
      .slice(start, end)
      .join(' ')
      .replace(/[.,;:!?]+$/g, '')
      .trim(),
    stripped: start > 0 || end < tokens.length,
  };
}
