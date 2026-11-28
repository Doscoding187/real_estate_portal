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

  it.each([
    ['Retail Park', 'Retail Park'],
    ['Office Park Centurion', 'Office Park Centurion'],
    ['Industrial Estate Midrand', 'Industrial Estate Midrand'],
    ['Commercial Park', 'Commercial Park'],
    ['office space in Retail Park', 'Retail Park'],
  ])('keeps the place name in %s', (text, placeText) => {
    expect(parseCommercialSentence(text).placeText).toBe(placeText);
  });

  it('still picks the use type when a place name starting with a use word follows', () => {
    expect(parseCommercialSentence('office space in Retail Park').useTypes).toEqual(['office']);
    expect(parseCommercialSentence('Retail Park').useTypes).toEqual([]);
  });

  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'])(
    'treats inherited object keys like "%s" as ordinary place text',
    word => {
      expect(parseCommercialSentence(word)).toEqual({
        useTypes: [],
        placeText: word,
        stripped: false,
      });
      expect(parseCommercialSentence(`office in ${word}`).placeText).toBe(word);
    },
  );

  it('drops trailing punctuation from the place text', () => {
    expect(parseCommercialSentence('Sandton.').placeText).toBe('Sandton');
    expect(parseCommercialSentence('office space in Sandton!').placeText).toBe('Sandton');
    expect(parseCommercialSentence('warehouse to let Midrand, ').placeText).toBe('Midrand');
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
