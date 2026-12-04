import { describe, expect, it } from 'vitest';
import {
  listDestinationOptions,
  ownerMayLinkDestination,
  resolveDestinationPath,
} from '../locationBillboardDestination';
import { assertBillboardImageDimensions, readImageDimensions } from '../locationBillboardMedia';

/** Each awaited query chain consumes one scripted result. */
function fakeDb(script: unknown[][]) {
  const chain: any = new Proxy(() => undefined, {
    get(_target, prop) {
      if (prop === 'then') {
        const next = script.shift() ?? [];
        return (resolve: (value: unknown) => void) => resolve(next);
      }
      return () => chain;
    },
  });
  return { select: () => chain } as any;
}

describe('internal destinations resolve from the entity at read time', () => {
  it('builds the development path from the published development', async () => {
    const db = fakeDb([[{ id: 12, name: 'Sandton Towers', slug: 'sandton-towers' }]]);
    expect(await resolveDestinationPath(db, 'development', 12)).toEqual({
      path: '/development/sandton-towers',
      label: 'Sandton Towers',
    });
  });

  it('returns null (do not render) once the development is unpublished or missing', async () => {
    expect(await resolveDestinationPath(fakeDb([[]]), 'development', 12)).toBeNull();
    expect(await resolveDestinationPath(fakeDb([[]]), 'listing', 5)).toBeNull();
    expect(await resolveDestinationPath(fakeDb([[]]), 'agent_profile', 5)).toBeNull();
  });

  it('never resolves an unsupported or invalid reference', async () => {
    expect(await resolveDestinationPath(fakeDb([]), 'agency_profile', 3)).toBeNull();
    expect(await resolveDestinationPath(fakeDb([]), 'development', -1)).toBeNull();
    expect(await resolveDestinationPath(fakeDb([]), 'development', 1.5)).toBeNull();
  });

  it('only an approved agent with a slug has a public profile path', async () => {
    const approved = fakeDb([
      [{ slug: 'jo bloggs', status: 'approved', displayName: 'Jo', firstName: 'J', lastName: 'B' }],
    ]);
    expect(await resolveDestinationPath(approved, 'agent_profile', 4)).toEqual({
      path: '/agents/jo%20bloggs',
      label: 'Jo',
    });
    const pending = fakeDb([
      [{ slug: 'jo', status: 'pending', displayName: 'Jo', firstName: 'J', lastName: 'B' }],
    ]);
    expect(await resolveDestinationPath(pending, 'agent_profile', 4)).toBeNull();
  });

  it('offers a developer only its published developments, by name', async () => {
    const db = fakeDb([
      [
        { id: 1, name: 'Alpha', slug: 'alpha' },
        { id: 2, name: 'Beta', slug: null },
      ],
    ]);
    const options = await listDestinationOptions(db, { kind: 'developer', ownerId: 9 });
    expect(options).toEqual([
      { entityType: 'development', entityId: 1, label: 'Alpha', path: '/development/alpha' },
      { entityType: 'development', entityId: 2, label: 'Beta', path: '/development/2' },
    ]);
  });

  it('offers an agent its profile and published listings, and refuses a foreign entity', async () => {
    const script = () => [
      [{ id: 4, slug: 'jo', status: 'approved', displayName: 'Jo', firstName: 'J', lastName: 'B' }],
      [{ id: 70, title: 'Garden flat' }],
    ];
    const options = await listDestinationOptions(fakeDb(script()), { kind: 'agent', ownerId: 4 });
    expect(options.map(option => [option.entityType, option.entityId])).toEqual([
      ['agent_profile', 4],
      ['listing', 70],
    ]);
    expect(
      await ownerMayLinkDestination(fakeDb(script()), { kind: 'agent', ownerId: 4 }, 'listing', 70),
    ).toBe(true);
    expect(
      await ownerMayLinkDestination(
        fakeDb(script()),
        { kind: 'agent', ownerId: 4 },
        'listing',
        999,
      ),
    ).toBe(false);
    expect(
      await ownerMayLinkDestination(
        fakeDb(script()),
        { kind: 'agent', ownerId: 4 },
        'development',
        70,
      ),
    ).toBe(false);
  });
});

function pngHeader(width: number, height: number) {
  const bytes = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

describe('billboard image dimensions (server-side)', () => {
  it('reads PNG dimensions from the header', () => {
    expect(readImageDimensions('image/png', pngHeader(1600, 500))).toEqual({
      width: 1600,
      height: 500,
    });
  });

  it('accepts 16:5 within 5% and a width of at least 1200', () => {
    expect(() =>
      assertBillboardImageDimensions('desktop', { width: 1600, height: 500 }),
    ).not.toThrow();
    expect(() =>
      assertBillboardImageDimensions('desktop', { width: 1200, height: 375 }),
    ).not.toThrow();
    // 4.5% off is still accepted.
    expect(() =>
      assertBillboardImageDimensions('desktop', { width: 1600, height: 523 }),
    ).not.toThrow();
  });

  it('rejects a ratio more than 5% off, a narrow image or an unreadable one', () => {
    expect(() => assertBillboardImageDimensions('desktop', { width: 1600, height: 600 })).toThrow(
      /1600 x 500/,
    );
    expect(() => assertBillboardImageDimensions('desktop', { width: 1000, height: 312 })).toThrow(
      /at least 1200/,
    );
    expect(() => assertBillboardImageDimensions('desktop', null)).toThrow(/could not read/);
  });

  it('checks the mobile 4:5 image, and skips the check for the operator override', () => {
    expect(() =>
      assertBillboardImageDimensions('mobile', { width: 1080, height: 1350 }),
    ).not.toThrow();
    expect(() => assertBillboardImageDimensions('mobile', { width: 1600, height: 500 })).toThrow(
      /1080 x 1350/,
    );
    expect(() => assertBillboardImageDimensions('any', null)).not.toThrow();
  });
});
