import { isCanonicalPlaceId } from './placeAuthority';
import { SHARED_LIVING_MARKET_TAGS, type SharedLivingMarketTag } from './sharedLivingDomain';

export const SHARED_LIVING_SEARCH_PATH = '/shared-living';
export const SHARED_LIVING_LOCATION_SELECTION_MAX = 5;
/** Mirrors the public search procedure's budget cap (rand per month). */
export const SHARED_LIVING_MONTHLY_RENT_MAX = 1_000_000;

export type SharedLivingSearchFurnishing = 'furnished' | 'partial';
export type SharedLivingSearchBathroom = 'own' | 'shared';

/**
 * The URL-owned Shared Living discovery state. The homepage composer, a copied
 * link and a reload all resolve through this one mapping, and the page turns it
 * into exactly one validated search request.
 */
export interface SharedLivingSearchState {
  marketTag?: SharedLivingMarketTag;
  canonicalPlaceId?: string;
  minPrice?: number;
  maxPrice?: number;
  furnished?: SharedLivingSearchFurnishing;
  bathroom?: SharedLivingSearchBathroom;
  availableFrom?: string;
}

function parseMonthlyRent(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > SHARED_LIVING_MONTHLY_RENT_MAX) {
    return undefined;
  }
  return Math.floor(parsed);
}

function parseIsoDate(value: string | null): string | undefined {
  if (!value) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

/**
 * Reads the Shared Living discovery URL. Unknown or invalid values are
 * omitted (never coerced): the page then shows its own defaults instead of
 * inventing intent. `market` is the composer's key; `marketTag` is accepted
 * because the search procedure and copied request examples use it.
 */
export function parseSharedLivingSearchParams(
  search: string | URLSearchParams,
): SharedLivingSearchState {
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search;
  const state: SharedLivingSearchState = {};

  const market = (params.get('marketTag') ?? params.get('market') ?? '').trim();
  if ((SHARED_LIVING_MARKET_TAGS as readonly string[]).includes(market)) {
    state.marketTag = market as SharedLivingMarketTag;
  }

  const place = (params.get('canonicalPlaceId') ?? '').trim();
  if (isCanonicalPlaceId(place)) state.canonicalPlaceId = place;

  const minPrice = parseMonthlyRent(params.get('minPrice'));
  const maxPrice = parseMonthlyRent(params.get('maxPrice'));
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    // A contradictory range is no request; drop both rather than guess.
  } else {
    if (minPrice !== undefined) state.minPrice = minPrice;
    if (maxPrice !== undefined) state.maxPrice = maxPrice;
  }

  const furnished = params.get('furnished');
  if (furnished === 'furnished' || furnished === 'partial') state.furnished = furnished;
  const bathroom = params.get('bathroom');
  if (bathroom === 'own' || bathroom === 'shared') state.bathroom = bathroom;

  const availableFrom = parseIsoDate(params.get('availableFrom'));
  if (availableFrom) state.availableFrom = availableFrom;

  return state;
}

/** Serializes the page state back into the canonical discovery URL. Defaults are omitted. */
export function buildSharedLivingSearchParams(
  state: SharedLivingSearchState,
  defaults: { marketTag?: SharedLivingMarketTag } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  if (state.marketTag && state.marketTag !== defaults.marketTag) {
    params.set('market', state.marketTag);
  }
  if (state.canonicalPlaceId && isCanonicalPlaceId(state.canonicalPlaceId)) {
    params.set('canonicalPlaceId', state.canonicalPlaceId);
  }
  if (state.minPrice !== undefined) params.set('minPrice', String(state.minPrice));
  if (state.maxPrice !== undefined) params.set('maxPrice', String(state.maxPrice));
  if (state.furnished) params.set('furnished', state.furnished);
  if (state.bathroom) params.set('bathroom', state.bathroom);
  if (state.availableFrom) params.set('availableFrom', state.availableFrom);
  return params;
}

export interface SharedLivingSearchGeographyInput {
  canonicalPlaceId?: string | null;
  canonicalPlaceIds?: readonly string[] | null;
}

export type SharedLivingSearchGeography =
  | { status: 'none' }
  | {
      status: 'canonical';
      canonicalPlaceIds: string[];
    }
  | { status: 'invalid'; message: string };

function normalizedValues(values: readonly string[] | null | undefined): string[] {
  return (values || []).map(value => String(value).trim()).filter(Boolean);
}

/**
 * Shared Living geography has one authority per request. It intentionally
 * accepts only canonical location identities; display text, a Rent handoff,
 * and Search Areas that have not been graduated for this journey cannot widen
 * the marketplace scope.
 */
export function resolveSharedLivingSearchGeography(
  input: SharedLivingSearchGeographyInput,
): SharedLivingSearchGeography {
  const single = String(input.canonicalPlaceId || '').trim();
  const multiple = normalizedValues(input.canonicalPlaceIds);
  const authorityCount = Number(Boolean(single)) + Number(multiple.length > 0);
  if (authorityCount > 1) {
    return {
      status: 'invalid',
      message:
        'Choose one Shared Living geography authority: one canonical Place or sibling Places.',
    };
  }

  if (!single && multiple.length === 0) return { status: 'none' };

  const rawIds = single ? [single] : multiple;
  if (!single && rawIds.length < 2) {
    return {
      status: 'invalid',
      message:
        'Use canonicalPlaceId for one Shared Living Place or select at least two sibling Places.',
    };
  }
  if (rawIds.length > SHARED_LIVING_LOCATION_SELECTION_MAX) {
    return {
      status: 'invalid',
      message: `Shared Living search supports at most ${SHARED_LIVING_LOCATION_SELECTION_MAX} sibling locations.`,
    };
  }

  if (rawIds.some(value => !isCanonicalPlaceId(value))) {
    return {
      status: 'invalid',
      message: 'Every Shared Living location must use an admitted canonical Place identity.',
    };
  }

  if (new Set(rawIds).size !== rawIds.length) {
    return {
      status: 'invalid',
      message: 'A Shared Living Place cannot be selected more than once.',
    };
  }
  return { status: 'canonical', canonicalPlaceIds: rawIds };
}

const MAX_RETURN_URL_LENGTH = 2048;

/** Only an internal Shared Living discovery URL may be carried back from detail. */
export function normalizeSharedLivingSearchReturn(value: string | null | undefined): string | null {
  const raw = String(value || '').trim();
  if (!raw || raw.length > MAX_RETURN_URL_LENGTH || !raw.startsWith('/')) return null;

  try {
    const url = new URL(raw, 'https://property-listify.local');
    if (
      url.origin !== 'https://property-listify.local' ||
      url.pathname !== SHARED_LIVING_SEARCH_PATH
    )
      return null;
    if (url.searchParams.has('returnTo')) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function appendSharedLivingSearchReturn(
  path: string,
  returnTo: string | null | undefined,
): string {
  const normalizedReturn = normalizeSharedLivingSearchReturn(returnTo);
  if (!normalizedReturn) return path;

  try {
    const url = new URL(path, 'https://property-listify.local');
    if (
      url.origin !== 'https://property-listify.local' ||
      !url.pathname.startsWith('/shared-living/')
    )
      return path;
    url.searchParams.set('returnTo', normalizedReturn);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return path;
  }
}

export function getSharedLivingSearchReturn(search: string | URLSearchParams): string | null {
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search;
  return normalizeSharedLivingSearchReturn(params.get('returnTo'));
}
