/**
 * Deterministic reading of a typed commercial search sentence such as
 * "office space in Sandton" or "warehouse to let Midrand".
 *
 * Use words and filler words are stripped from the edges of the text; whatever
 * remains is the place text, which is then looked up in our own geography. No
 * AI, no external service.
 */

export type CommercialSentenceUseType = 'office' | 'industrial_logistics' | 'retail';

const USE_WORDS: Record<string, CommercialSentenceUseType> = {
  office: 'office',
  offices: 'office',
  retail: 'retail',
  shop: 'retail',
  shops: 'retail',
  warehouse: 'industrial_logistics',
  warehouses: 'industrial_logistics',
  industrial: 'industrial_logistics',
  factory: 'industrial_logistics',
  factories: 'industrial_logistics',
  logistics: 'industrial_logistics',
};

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

export const COMMERCIAL_PLACE_HINT = 'Try a suburb or city name, e.g. Sandton';

export interface CommercialSentence {
  /** Use types found in the sentence, in the order typed. */
  useTypes: CommercialSentenceUseType[];
  /** The text left once use and filler words are removed from the edges. */
  placeText: string;
  /** True when at least one use or filler word was removed. */
  stripped: boolean;
}

const isNoise = (token: string) => token in USE_WORDS || FILLER_WORDS.has(token);

export function parseCommercialSentence(text: string): CommercialSentence {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const lower = tokens.map(token => token.toLowerCase().replace(/[.,;:!?]+$/g, ''));
  let start = 0;
  let end = tokens.length;
  while (start < end && isNoise(lower[start])) start += 1;
  while (end > start && isNoise(lower[end - 1])) end -= 1;

  const useTypes: CommercialSentenceUseType[] = [];
  for (const index of [
    ...Array.from({ length: start }, (_, i) => i),
    ...Array.from({ length: tokens.length - end }, (_, i) => end + i),
  ]) {
    const useType = USE_WORDS[lower[index]];
    if (useType && !useTypes.includes(useType)) useTypes.push(useType);
  }

  return {
    useTypes,
    placeText: tokens.slice(start, end).join(' '),
    stripped: start > 0 || end < tokens.length,
  };
}
