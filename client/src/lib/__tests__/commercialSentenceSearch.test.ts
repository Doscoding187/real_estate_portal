import { describe, expect, it } from 'vitest';
import { parseCommercialSentence } from '../commercialSentenceSearch';

describe('parseCommercialSentence', () => {
  it.each([
    ['office space in Sandton', ['office'], 'Sandton'],
    ['warehouse to let Midrand', ['industrial_logistics'], 'Midrand'],
    ['Sandton offices to let', ['office'], 'Sandton'],
    ['retail space to rent near Rosebank', ['retail'], 'Rosebank'],
    ['shop in Cape Town', ['retail'], 'Cape Town'],
    ['industrial factory Germiston', ['industrial_logistics'], 'Germiston'],
    ['Sandton', [], 'Sandton'],
  ])('reads %s', (text, useTypes, placeText) => {
    const parsed = parseCommercialSentence(text);
    expect(parsed.useTypes).toEqual(useTypes);
    expect(parsed.placeText).toBe(placeText);
  });

  it('leaves unrelated text untouched so the place lookup can fail with a hint', () => {
    expect(parseCommercialSentence('hello')).toEqual({
      useTypes: [],
      placeText: 'hello',
      stripped: false,
    });
  });

  it('returns no place text when only use and filler words are typed', () => {
    const parsed = parseCommercialSentence('office space to let');
    expect(parsed.placeText).toBe('');
    expect(parsed.useTypes).toEqual(['office']);
  });
});
