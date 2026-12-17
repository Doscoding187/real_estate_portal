import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useRoute, useSearch } from 'wouter';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Globe,
  Heart,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { ListingNavbar } from '@/components/ListingNavbar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DeveloperEnquiryDialog } from '@/components/developer/DeveloperEnquiryDialog';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import { trpc } from '@/lib/trpc';
import { getPrimaryDevelopmentImageUrl } from '@/lib/mediaUtils';
import { developerDiscoveryHref, readDeveloperPlace } from '@shared/developerDiscovery';
import { formatCurrency } from '@/lib/utils';
import { useSavedDevelopments } from '@/lib/savedDevelopments';
import {
  developmentClassificationBadge,
  developmentFactRows,
  type DevelopmentRailProject,
} from '@/sections/home/useDevelopmentRailQuery';
import { PreviewDataBadge, useDevHomepagePreviewState } from '@/pages/home/devHomepagePreview';
import {
  DEV_PREVIEW_COMPANY_PROFILES,
  type DevPreviewCompanyProfile,
} from '@/pages/home/devHomepagePreviewData';

const PORTFOLIO_LIMIT = 50;

const SECTOR_ORDER = ['residential', 'mixed_use', 'commercial', 'land'] as const;
type SectorKey = (typeof SECTOR_ORDER)[number];
type EnquiryTopic = 'general' | 'properties' | 'business';

const SECTOR_LABELS: Record<string, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  mixed_use: 'Mixed-use',
  industrial: 'Industrial',
  land: 'Land',
};

const PROVINCE_IMAGE_SLUGS: Record<string, string> = {
  'Eastern Cape': 'eastern-cape',
  'Free State': 'free-state',
  Gauteng: 'gauteng',
  'KwaZulu-Natal': 'kwazulu-natal',
  Limpopo: 'limpopo',
  Mpumalanga: 'mpumalanga',
  'Northern Cape': 'northern-cape',
  'North West': 'north-west',
  'Western Cape': 'western-cape',
};

function sectorDisplay(value: string): string {
  return SECTOR_LABELS[value] ?? value.replace(/_/g, '-');
}

function sectorPhrase(value: string): string {
  const display = sectorDisplay(value);
  return display.charAt(0).toLowerCase() + display.slice(1);
}

function joinWithAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function provinceImageUrl(province: string): string | null {
  const slug = PROVINCE_IMAGE_SLUGS[province];
  return slug ? `/images/province-guides-v1/${slug}-desktop.webp` : null;
}

function placeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

interface PublicProjectPreview {
  id: number;
  name: string;
  slug?: string | null;
  canonicalRoute?: string;
  description?: string | null;
  developmentType?: string | null;
  locationLabels: string[];
  images: unknown;
  priceFrom: number | null;
  priceTo: number | null;
  transactionType: string;
  status: string;
  highlights?: string[];
  unitTypes?: {
    bedrooms: number | null;
    label?: string | null;
    priceFrom: number | null;
    priceTo?: number | null;
    structuralType?: string | null;
    unitSize?: number | null;
    availabilityState?: string;
  }[];
}

interface DemonstratedPlace {
  developmentId: number;
  canonicalPlaceId: string;
  label: string;
  placeType: string;
  scope: string;
  province: string;
  provincePlaceId: string;
  city: string | null;
  cityPlaceId: string | null;
  locality: string | null;
  localityPlaceId: string | null;
}

interface CompanyStory {
  id: string;
  category: string;
  title: string;
  excerpt: string;
  date: string;
  readingTime: string;
  image: string;
  imageAlt: string;
}

interface ProjectPlaceInfo {
  developmentId: number;
  province: string | null;
  city: string | null;
  locality: string | null;
  label: string | null;
}

type ProfileView = {
  name: string;
  slug: string;
  logo: string | null;
  description: string | null;
  address: string | null;
  phones: string[];
  emails: string[];
  website: string | null;
  cataloguePublisherId: number;
  establishedYear: number | null;
  approved: boolean;
  isClaimable: boolean;
  declaredProvinceLabels: string[];
  demonstratedProvinceLabels: string[];
  demonstratedSectors: string[];
  declaredSectors: string[];
  publishedProjectCount: number | null;
  demonstratedPlaces: DemonstratedPlace[];
  brandImage: string | null;
  brandImageAlt: string | null;
  brandImageCaption: string | null;
  aboutImage: string | null;
  aboutImageCaption: string | null;
  stories: CompanyStory[];
};

function previewViewModel(sample: DevPreviewCompanyProfile): ProfileView {
  const demonstratedPlaces: DemonstratedPlace[] = sample.projects.flatMap(project => {
    const place = project.place;
    if (!place) return [];
    const scope = place.locality ? 'locality' : place.city ? 'metro_city' : 'province';
    const label = place.locality || place.city || place.province;
    return [
      {
        developmentId: project.id,
        canonicalPlaceId: `preview-${sample.key}-${project.slug}`,
        label,
        placeType:
          scope === 'locality' ? 'suburb' : scope === 'metro_city' ? 'metro_city' : 'province',
        scope,
        province: place.province,
        provincePlaceId: `preview-${sample.key}-province-${placeKey(place.province)}`,
        city: place.city ?? null,
        cityPlaceId: place.city ? `preview-${sample.key}-city-${placeKey(place.city)}` : null,
        locality: place.locality ?? null,
        localityPlaceId: place.locality
          ? `preview-${sample.key}-locality-${placeKey(place.locality)}`
          : null,
      },
    ];
  });
  return {
    name: sample.name,
    slug: sample.slug,
    logo: sample.logo,
    description: sample.description,
    address: sample.address,
    phones: sample.phones,
    emails: sample.emails,
    website: sample.website,
    cataloguePublisherId: -1,
    establishedYear: sample.establishedYear,
    approved: sample.isOrganisationVerified,
    isClaimable: false,
    declaredProvinceLabels: sample.declaredProvinceLabels,
    demonstratedProvinceLabels: sample.demonstratedProvinceLabels,
    demonstratedSectors: sample.demonstratedSectors,
    declaredSectors: sample.declaredSectors ?? [],
    publishedProjectCount: sample.publishedProjectCount,
    demonstratedPlaces,
    brandImage: sample.brandImage ?? null,
    brandImageAlt: sample.brandImageAlt ?? null,
    brandImageCaption: sample.brandImageCaption ?? null,
    aboutImage: sample.aboutImage ?? null,
    aboutImageCaption: sample.aboutImageCaption ?? null,
    stories: sample.stories ?? [],
  };
}

function projectSector(project: PublicProjectPreview): SectorKey | null {
  const value = String(project.developmentType ?? '').toLowerCase();
  return (SECTOR_ORDER as readonly string[]).includes(value) ? (value as SectorKey) : null;
}

function projectPriceRange(project: PublicProjectPreview) {
  const units = (project.unitTypes || []).filter(
    unit =>
      typeof unit.priceFrom === 'number' && Number.isFinite(unit.priceFrom) && unit.priceFrom > 0,
  );
  if (!units.length) return { min: null, max: null };
  return {
    min: Math.min(...units.map(unit => unit.priceFrom!)),
    max: Math.max(
      ...units.map(unit =>
        typeof unit.priceTo === 'number' &&
        Number.isFinite(unit.priceTo) &&
        unit.priceTo >= unit.priceFrom!
          ? unit.priceTo
          : unit.priceFrom!,
      ),
    ),
  };
}

function priceLineFor(project: PublicProjectPreview): string {
  const range = projectPriceRange(project);
  if (range.min === null) return 'Pricing on enquiry';
  if (range.max !== null && range.max !== range.min) {
    return `${formatCurrency(range.min)} – ${formatCurrency(range.max)}`;
  }
  return formatCurrency(range.min);
}

function bedroomsRangeOf(project: PublicProjectPreview) {
  const values = (project.unitTypes ?? [])
    .map(unit => unit.bedrooms)
    .filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0,
    );
  if (!values.length) return { min: null, max: null };
  return { min: Math.min(...values), max: Math.max(...values) };
}

function toRailProject(project: PublicProjectPreview): DevelopmentRailProject {
  return {
    id: project.id,
    name: project.name,
    canonicalRoute: project.canonicalRoute ?? `/development/${project.slug ?? project.id}`,
    images: [getPrimaryDevelopmentImageUrl(project.images) || ''],
    locationLabels: project.locationLabels ?? [],
    priceFrom: project.priceFrom ?? projectPriceRange(project).min,
    priceTo: project.priceTo ?? projectPriceRange(project).max,
    bedroomRange: bedroomsRangeOf(project),
    highlights: project.highlights ?? [],
    unitTypes: (project.unitTypes ?? []).map(unit => ({
      bedrooms: unit.bedrooms,
      priceFrom: unit.priceFrom,
      availabilityState: unit.availabilityState ?? 'not_stated',
      structuralType: unit.structuralType ?? null,
    })),
  };
}

function unitLabel(value: string): string {
  const cleaned = value.trim().replace(/[-_]+/g, ' ');
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function unitSizeRange(project: PublicProjectPreview): string | null {
  const sizes = (project.unitTypes ?? [])
    .map(unit => unit.unitSize)
    .filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0,
    );
  if (!sizes.length) return null;
  const min = Math.min(...sizes);
  const max = Math.max(...sizes);
  return min === max ? `${min} m²` : `${min}–${max} m²`;
}

function projectFactChips(project: PublicProjectPreview): string[] {
  const chips: string[] = [];
  const sector = projectSector(project);
  const nonResidentialSector = sector && sector !== 'residential' ? sectorDisplay(sector) : null;
  if (nonResidentialSector) chips.push(nonResidentialSector);
  const rows = developmentFactRows(toRailProject(project));
  for (const item of rows[0]) chips.push(item.label);
  for (const item of rows[1]) chips.push(item.label);
  const size = unitSizeRange(project);
  if (size) chips.push(size);
  const hasTypeDetail = chips.length > (nonResidentialSector ? 1 : 0);
  if (!hasTypeDetail) {
    for (const unit of project.unitTypes ?? []) {
      const raw = (unit.label || unit.structuralType || '').trim();
      if (raw) chips.push(unitLabel(raw));
    }
  }
  return [...new Set(chips)];
}

function statusRank(status: string): number {
  if (status === 'selling') return 0;
  if (status === 'launching-soon') return 1;
  if (status === 'sold-out') return 2;
  return 3;
}

function statusLabel(status: string): string {
  if (status === 'selling') return 'Selling now';
  if (status === 'launching-soon') return 'Launching soon';
  if (status === 'sold-out') return 'Sold out';
  return status;
}

function initialsOf(name: string): string {
  return (
    name
      .replace(/[^A-Za-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(word => word[0]?.toUpperCase())
      .join('') || '?'
  );
}

function projectMatchesPlaceFilter(
  project: PublicProjectPreview,
  filter: string,
  placeInfoByProject: Map<number, ProjectPlaceInfo>,
): boolean {
  const parts = filter.split('|');
  const kind = parts[0];
  const info = placeInfoByProject.get(project.id);
  const labels = project.locationLabels ?? [];
  if (kind === 'province') {
    if (info?.province) return info.province === parts[1];
    return labels.includes(parts[1]);
  }
  if (kind === 'city') {
    if (info?.province) {
      return info.province === parts[1] && (info.city ?? info.label) === parts[2];
    }
    return labels.includes(parts[1]) && labels.includes(parts[2]);
  }
  if (kind === 'locality') {
    if (info?.province) {
      return info.province === parts[1] && info.city === parts[2] && info.locality === parts[3];
    }
    return labels.includes(parts[3]);
  }
  return true;
}

function buildLocationFilterGroups(
  projects: PublicProjectPreview[],
  placeInfoByProject: Map<number, ProjectPlaceInfo>,
): Array<{
  province: string;
  options: Array<{ value: string; label: string }>;
}> {
  const provinces = new Map<
    string,
    { cities: Map<string, { hasCity: boolean; localities: Set<string> }> }
  >();
  for (const project of projects) {
    const info = placeInfoByProject.get(project.id);
    if (!info?.province) continue;
    const entry = provinces.get(info.province) ?? { cities: new Map() };
    const cityKey = info.city ?? info.label;
    if (cityKey) {
      const city = entry.cities.get(cityKey) ?? {
        hasCity: Boolean(info.city),
        localities: new Set<string>(),
      };
      if (info.locality) city.localities.add(info.locality);
      entry.cities.set(cityKey, city);
    }
    provinces.set(info.province, entry);
  }
  return [...provinces.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([province, entry]) => {
      const options: Array<{ value: string; label: string }> = [
        { value: `province|${province}`, label: `All of ${province}` },
      ];
      for (const [cityKey, city] of [...entry.cities.entries()].sort(([left], [right]) =>
        left.localeCompare(right),
      )) {
        options.push({ value: `city|${province}|${cityKey}`, label: cityKey });
        for (const locality of [...city.localities].sort()) {
          options.push({
            value: `locality|${province}|${cityKey}|${locality}`,
            label: `${locality}, ${cityKey}`,
          });
        }
      }
      return { province, options };
    });
}

export default function DeveloperPublisherPage() {
  const [, params] = useRoute('/developer/:slug');
  const [, setLocation] = useLocation();
  const search = useSearch();
  const scope = readDeveloperPlace(search);
  const previewState = useDevHomepagePreviewState();
  const isPreview = previewState !== 'live';
  const previewCompany = new URLSearchParams(search).get('company');
  const [placeSelection, setPlaceSelection] = useState<CanonicalPlaceSelection | null>(null);
  const slug = params?.slug || '';
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [showcaseIndex, setShowcaseIndex] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'all' | string>('all');
  const [sectorFilter, setSectorFilter] = useState<'all' | SectorKey>('all');
  const [minBedrooms, setMinBedrooms] = useState(0);
  const [maxPrice, setMaxPrice] = useState(0);
  const [propertyTypeFilter, setPropertyTypeFilter] = useState('');
  const [portfolioPlaceFilter, setPortfolioPlaceFilter] = useState('');
  const [activeProvince, setActiveProvince] = useState<string | null>(null);
  const [activeCity, setActiveCity] = useState<string | null>(null);
  const [activeLocality, setActiveLocality] = useState<string | null>(null);
  const [enquiryTopic, setEnquiryTopic] = useState<EnquiryTopic>('general');
  const savedDevelopments = useSavedDevelopments();

  useEffect(() => {
    setShowcaseIndex(0);
    setStatusFilter('all');
    setSectorFilter('all');
    setMinBedrooms(0);
    setMaxPrice(0);
    setPropertyTypeFilter('');
    setPortfolioPlaceFilter('');
    setActiveProvince(null);
    setActiveCity(null);
    setActiveLocality(null);
  }, [slug, scope.canonicalPlaceId, scope.invalid]);

  const profileQuery = trpc.developer.getPublicDeveloperBySlug.useQuery(
    { slug },
    { enabled: !!slug && previewState === 'live', retry: false },
  );
  const previewSample =
    previewCompany === 'harbour' || previewCompany === 'highveld'
      ? DEV_PREVIEW_COMPANY_PROFILES[previewCompany]
      : DEV_PREVIEW_COMPANY_PROFILES.cedar;
  const liveProfile = profileQuery.data;
  const profile: ProfileView | null = isPreview
    ? previewViewModel(previewSample)
    : liveProfile
      ? {
          name: liveProfile.name,
          slug: liveProfile.slug,
          logo: liveProfile.logo ?? null,
          description: liveProfile.description ?? null,
          address: liveProfile.address ?? null,
          phones: liveProfile.phones ?? [],
          emails: liveProfile.emails ?? [],
          website: liveProfile.website ?? null,
          cataloguePublisherId: liveProfile.cataloguePublisherId,
          establishedYear: liveProfile.stats?.establishedYear ?? null,
          approved: liveProfile.stats?.isOrganisationVerified === true,
          isClaimable: liveProfile.isClaimable === true,
          declaredProvinceLabels: (liveProfile.declaredProvinceLabels ?? []) as string[],
          demonstratedProvinceLabels: (liveProfile.demonstratedProvinceLabels ?? []) as string[],
          demonstratedSectors: (liveProfile.demonstratedSectors ?? []) as string[],
          declaredSectors: (liveProfile.declaredSectors ?? []) as string[],
          publishedProjectCount: liveProfile.publishedProjectCount ?? null,
          demonstratedPlaces: ((liveProfile as { demonstratedPlaces?: DemonstratedPlace[] })
            .demonstratedPlaces ?? []) as DemonstratedPlace[],
          brandImage: null,
          brandImageAlt: null,
          brandImageCaption: null,
          aboutImage: null,
          aboutImageCaption: null,
          stories: [],
        }
      : null;

  const projectsQuery = trpc.developer.getPublicDevelopmentsForPublisher.useQuery(
    {
      cataloguePublisherId: profile?.cataloguePublisherId || 0,
      canonicalPlaceId: scope.canonicalPlaceId,
      limit: PORTFOLIO_LIMIT,
    },
    { enabled: !!profile && previewState === 'live' && !scope.invalid, retry: false },
  );

  const allProjects: PublicProjectPreview[] = isPreview
    ? ((previewState === 'sparse'
        ? previewSample.projects.slice(0, 1)
        : previewSample.projects) as unknown as PublicProjectPreview[])
    : ((projectsQuery.data ?? []) as PublicProjectPreview[]);

  const scopedProjects = useMemo(
    () => (scope.invalid ? [] : allProjects),
    [allProjects, scope.invalid],
  );

  const showcaseProjects = useMemo(
    () =>
      [...scopedProjects].sort((left, right) => statusRank(left.status) - statusRank(right.status)),
    [scopedProjects],
  );
  const activeShowcase =
    showcaseProjects.length > 0
      ? showcaseProjects[showcaseIndex % showcaseProjects.length]
      : undefined;

  const hasResidentialUnits = scopedProjects.some(project =>
    (project.unitTypes ?? []).some(unit => typeof unit.bedrooms === 'number' && unit.bedrooms > 0),
  );
  const hasBedroomData = hasResidentialUnits;
  const hasPriceData = useMemo(
    () =>
      hasResidentialUnits &&
      scopedProjects.some(project => projectPriceRange(project).min !== null),
    [scopedProjects, hasResidentialUnits],
  );

  const offeringOptions = useMemo(() => {
    const present = new Set<string>();
    for (const project of scopedProjects) {
      for (const item of developmentFactRows(toRailProject(project))[0]) present.add(item.key);
    }
    const labels: Record<string, string> = {
      apartments: 'Apartments',
      houses: 'Houses',
      townhouses: 'Townhouses',
      duplexes: 'Duplexes',
    };
    return ['apartments', 'houses', 'townhouses', 'duplexes']
      .filter(key => present.has(key))
      .map(key => ({ value: key, label: labels[key] }));
  }, [scopedProjects]);

  const sectorOptions = useMemo(() => {
    const present = new Set<SectorKey>();
    for (const project of scopedProjects) {
      const sector = projectSector(project);
      if (sector) present.add(sector);
    }
    return SECTOR_ORDER.filter(sector => present.has(sector));
  }, [scopedProjects]);

  const knownProvinces = useMemo(
    () =>
      profile
        ? [...new Set([...profile.declaredProvinceLabels, ...profile.demonstratedProvinceLabels])]
        : [],
    [profile],
  );

  const placeByDevelopment = useMemo(
    () =>
      new Map<number, DemonstratedPlace>(
        (profile?.demonstratedPlaces ?? []).map(place => [place.developmentId, place]),
      ),
    [profile?.demonstratedPlaces],
  );

  const placeInfoByProject = useMemo(() => {
    const map = new Map<number, ProjectPlaceInfo>();
    for (const project of scopedProjects) {
      const direct = placeByDevelopment.get(project.id);
      if (direct) {
        map.set(project.id, {
          developmentId: project.id,
          province: direct.province,
          city: direct.city ?? null,
          locality: direct.locality ?? null,
          label: direct.label,
        });
        continue;
      }
      const labels = project.locationLabels ?? [];
      const province = labels.find(label => knownProvinces.includes(label)) ?? null;
      map.set(project.id, {
        developmentId: project.id,
        province,
        city: null,
        locality: null,
        label: labels[0] ?? null,
      });
    }
    return map;
  }, [scopedProjects, placeByDevelopment, knownProvinces]);

  const locationFilterGroups = useMemo(
    () => buildLocationFilterGroups(scopedProjects, placeInfoByProject),
    [scopedProjects, placeInfoByProject],
  );

  const visibleProjects = scopedProjects.filter(project => {
    if (sectorFilter !== 'all' && projectSector(project) !== sectorFilter) return false;
    if (statusFilter !== 'all' && project.status !== statusFilter) return false;
    if (portfolioPlaceFilter) {
      if (!projectMatchesPlaceFilter(project, portfolioPlaceFilter, placeInfoByProject)) {
        return false;
      }
    }
    if (propertyTypeFilter) {
      const offeringKeys = developmentFactRows(toRailProject(project))[0].map(item => item.key);
      if (!offeringKeys.includes(propertyTypeFilter)) return false;
    }
    if (minBedrooms > 0) {
      const bedrooms = (project.unitTypes ?? [])
        .map(unit => unit.bedrooms)
        .filter((value): value is number => typeof value === 'number');
      if (!bedrooms.some(value => value >= minBedrooms)) return false;
    }
    if (maxPrice > 0) {
      const range = projectPriceRange(project);
      if (range.min === null || range.min > maxPrice) return false;
    }
    return true;
  });

  const statusOptions = useMemo(() => {
    const present = new Set<string>();
    for (const project of scopedProjects) present.add(project.status);
    return (['selling', 'launching-soon', 'sold-out'] as const).filter(status =>
      present.has(status),
    );
  }, [scopedProjects]);

  const regionRows = useMemo(() => {
    return knownProvinces
      .slice()
      .sort((left, right) => left.localeCompare(right))
      .map(province => {
        const places = (profile?.demonstratedPlaces ?? []).filter(
          place => place.province === province,
        );
        const cities = new Map<
          string,
          { city: string; localities: Set<string>; developmentIds: Set<number> }
        >();
        for (const place of places) {
          const city = place.city || place.label || 'Other';
          const entry = cities.get(city) ?? {
            city,
            localities: new Set<string>(),
            developmentIds: new Set<number>(),
          };
          entry.developmentIds.add(place.developmentId);
          if (place.city && place.locality) entry.localities.add(place.locality);
          cities.set(city, entry);
        }
        for (const project of scopedProjects) {
          const info = placeInfoByProject.get(project.id);
          if (!info || info.province !== province) continue;
          const city = info.city || info.label || 'Other';
          const entry = cities.get(city) ?? {
            city,
            localities: new Set<string>(),
            developmentIds: new Set<number>(),
          };
          entry.developmentIds.add(project.id);
          if (info.city && info.locality) entry.localities.add(info.locality);
          cities.set(city, entry);
        }
        return {
          province,
          declared: profile?.declaredProvinceLabels.includes(province) ?? false,
          publishedHere:
            places.length > 0 || (profile?.demonstratedProvinceLabels.includes(province) ?? false),
          projects: scopedProjects.filter(
            project => placeInfoByProject.get(project.id)?.province === province,
          ),
          cities: [...cities.values()]
            .map(entry => ({
              city: entry.city,
              localities: [...entry.localities].sort(),
              developmentIds: entry.developmentIds,
            }))
            .sort((left, right) => left.city.localeCompare(right.city)),
        };
      });
  }, [knownProvinces, profile, scopedProjects, placeInfoByProject]);

  const selectedProvince =
    activeProvince && regionRows.some(row => row.province === activeProvince)
      ? activeProvince
      : (regionRows.find(row => row.publishedHere)?.province ?? regionRows[0]?.province ?? null);
  const activeRegionRow = regionRows.find(row => row.province === selectedProvince) ?? null;
  const activeCityEntry = activeRegionRow?.cities.find(entry => entry.city === activeCity) ?? null;
  const regionProjects = (() => {
    if (!activeRegionRow) return [] as PublicProjectPreview[];
    const entries = activeCityEntry ? [activeCityEntry] : activeRegionRow.cities;
    const ids = new Set<number>();
    for (const entry of entries) {
      for (const id of entry.developmentIds) {
        if (!activeLocality) {
          ids.add(id);
          continue;
        }
        if (placeInfoByProject.get(id)?.locality === activeLocality) ids.add(id);
      }
    }
    return scopedProjects.filter(project => ids.has(project.id));
  })();
  const regionAreaLabel = activeLocality ?? activeCity ?? selectedProvince ?? '';

  const directoryHref = developerDiscoveryHref('/developers', scope.canonicalPlaceId);
  const changePlace = (selection: CanonicalPlaceSelection | null) => {
    setPlaceSelection(selection);
    setLocation(developerDiscoveryHref(`/developer/${slug}`, selection?.canonicalPlaceId, true));
  };
  const clearPlace = () => {
    setPlaceSelection(null);
    setLocation(developerDiscoveryHref(`/developer/${slug}`, undefined, true));
  };

  const openEnquiry = (topic: EnquiryTopic = 'general') => {
    if (isPreview) {
      toast.info('Preview data: enquiry is disabled in preview.');
      return;
    }
    setEnquiryTopic(topic);
    setEnquiryOpen(true);
  };

  const shareProfile = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: profile?.name ?? 'Developer profile', url });
        return;
      }
      throw new Error('share unavailable');
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        toast.success('Profile link copied.');
      } catch {
        toast.info('Copy the page address to share this profile.');
      }
    }
  };

  const resetPortfolioFilters = () => {
    setStatusFilter('all');
    setSectorFilter('all');
    setMinBedrooms(0);
    setMaxPrice(0);
    setPropertyTypeFilter('');
    setPortfolioPlaceFilter('');
  };

  const selectProvince = (province: string) => {
    setActiveProvince(province);
    setActiveCity(null);
    setActiveLocality(null);
  };
  const selectCity = (city: string) => {
    setActiveCity(city);
    setActiveLocality(null);
  };

  const applyRegionFilter = () => {
    if (!activeRegionRow) return;
    const province = activeRegionRow.province;
    const filter =
      activeLocality && activeCity
        ? `locality|${province}|${activeCity}|${activeLocality}`
        : activeCity
          ? `city|${province}|${activeCity}`
          : `province|${province}`;
    setSectorFilter('all');
    setStatusFilter('all');
    setMinBedrooms(0);
    setMaxPrice(0);
    setPropertyTypeFilter('');
    setPortfolioPlaceFilter(filter);
    document.getElementById('portfolio')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  if (!isPreview && profileQuery.isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <ListingNavbar />
        <div role="status" aria-label="Loading developer profile" className="container py-24">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="mt-6 h-64 rounded-xl" />
        </div>
      </div>
    );
  }
  if (!profile || (!isPreview && (profileQuery.isError || !liveProfile))) {
    const unavailable =
      !isPreview && profileQuery.isError && profileQuery.error?.data?.code !== 'NOT_FOUND';
    return (
      <div className="min-h-screen bg-slate-50">
        <Helmet>
          <title>
            {unavailable ? 'Developer unavailable' : 'Developer not found'} | Property Listify
          </title>
          <meta name="robots" content="noindex" />
        </Helmet>
        <ListingNavbar />
        <div className="container py-20 text-center" role={unavailable ? 'alert' : undefined}>
          <Building2 className="mx-auto h-12 w-12 text-slate-400" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            {unavailable ? 'Developer profile could not be loaded' : 'Developer profile not found'}
          </h1>
          <p className="mt-3 text-sm text-slate-600">
            {unavailable
              ? 'Please try again. Your selected area is still here.'
              : 'This developer profile is not currently available.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {unavailable && (
              <Button
                variant="outline"
                disabled={profileQuery.isFetching}
                onClick={() => void profileQuery.refetch()}
                className="min-h-[44px]"
              >
                {profileQuery.isFetching ? 'Trying again…' : 'Try again'}
              </Button>
            )}
            <Button asChild className="min-h-[44px]">
              <Link href={directoryHref}>Browse developers</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const profileUrl = new URL(
    `/developer/${profile.slug}`,
    typeof window !== 'undefined' ? window.location.origin : 'https://www.propertylistifysa.co.za',
  ).href;
  const contactPoint = [
    profile.phones[0]
      ? { '@type': 'ContactPoint', telephone: profile.phones[0], contactType: 'customer service' }
      : null,
    profile.emails[0]
      ? { '@type': 'ContactPoint', email: profile.emails[0], contactType: 'customer service' }
      : null,
  ].filter(Boolean);
  const schemaData = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: profile.name,
    logo: profile.logo ?? undefined,
    url: profileUrl,
    description: profile.description ?? undefined,
    foundingDate: profile.establishedYear ? String(profile.establishedYear) : undefined,
    address: profile.address
      ? { '@type': 'PostalAddress', streetAddress: profile.address }
      : undefined,
    ...(contactPoint.length ? { contactPoint } : {}),
    sameAs: profile.website ? [profile.website] : undefined,
  };

  const demonstratedSectorWords = profile.demonstratedSectors.map(sectorPhrase);
  const declaredSectorWords = profile.declaredSectors.map(sectorPhrase);
  const heroSectorWords = demonstratedSectorWords.length
    ? demonstratedSectorWords
    : declaredSectorWords;
  const heroProvinceLabels = profile.demonstratedProvinceLabels.length
    ? [...profile.demonstratedProvinceLabels].sort((left, right) => left.localeCompare(right))
    : [...profile.declaredProvinceLabels].sort((left, right) => left.localeCompare(right));
  const heroPositioning = [
    heroSectorWords.length
      ? `${joinWithAnd(heroSectorWords).replace(/^./, char => char.toUpperCase())} development`
      : 'Property development',
    heroProvinceLabels.length ? `across ${joinWithAnd(heroProvinceLabels)}` : 'across South Africa',
  ].join(' ');
  const heroEyebrowSectors = (
    profile.demonstratedSectors.length ? profile.demonstratedSectors : profile.declaredSectors
  )
    .map(sectorDisplay)
    .join(' & ');

  const heroLiveProject = [...scopedProjects]
    .sort((left, right) => left.id - right.id)
    .find(project => Boolean(getPrimaryDevelopmentImageUrl(project.images)));
  const heroImage =
    profile.brandImage ??
    (heroLiveProject ? (getPrimaryDevelopmentImageUrl(heroLiveProject.images) ?? null) : null);
  const heroImageAlt =
    profile.brandImageAlt ?? (heroLiveProject ? `View of ${heroLiveProject.name}` : '');
  const heroImageCaption =
    profile.brandImageCaption ??
    (heroLiveProject
      ? `From the portfolio: ${heroLiveProject.name}${
          heroLiveProject.locationLabels?.length
            ? `, ${heroLiveProject.locationLabels.join(', ')}`
            : ''
        }`
      : null);

  const unionSectors = [...new Set([...profile.demonstratedSectors, ...profile.declaredSectors])];
  const showAbout = Boolean(
    profile.description ||
    profile.establishedYear ||
    profile.publishedProjectCount ||
    profile.aboutImage ||
    unionSectors.length ||
    profile.declaredProvinceLabels.length ||
    profile.demonstratedProvinceLabels.length,
  );
  const showRegions = regionRows.length > 0 || Boolean(profile.address);
  const showStories = isPreview && profile.stories.length > 0;
  const hasBusinessTopic =
    profile.demonstratedSectors.some(
      sector => sector === 'commercial' || sector === 'industrial',
    ) ||
    profile.declaredSectors.some(sector => sector === 'commercial' || sector === 'industrial') ||
    /commercial|industrial/i.test(profile.description ?? '');
  const totalPublished = profile.publishedProjectCount ?? scopedProjects.length;
  const isCommercialOnly =
    scopedProjects.length > 0 &&
    scopedProjects.every(project => projectSector(project) === 'commercial');
  const hasActivePortfolioFilters =
    statusFilter !== 'all' ||
    sectorFilter !== 'all' ||
    minBedrooms > 0 ||
    maxPrice > 0 ||
    propertyTypeFilter !== '' ||
    portfolioPlaceFilter !== '';

  const renderProjectCard = (project: PublicProjectPreview) => {
    const rail = toRailProject(project);
    const badge = developmentClassificationBadge(rail);
    const chips = projectFactChips(project).slice(0, 3);
    const image = getPrimaryDevelopmentImageUrl(project.images);
    const href = project.canonicalRoute || `/development/${project.slug || project.id}`;
    const isSaved = savedDevelopments.isSaved(String(project.id));
    const sector = projectSector(project);
    return (
      <article key={project.id} className="group flex h-full flex-col bg-white">
        <div className="relative overflow-hidden bg-slate-100">
          {image ? (
            <img
              src={image}
              alt=""
              loading="lazy"
              className="aspect-[4/3] w-full object-cover transition duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-slate-200 to-slate-100 text-slate-400">
              <Building2 className="h-10 w-10" aria-hidden="true" />
            </div>
          )}
          <span className="absolute left-3 top-3 bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#10223E]">
            {statusLabel(project.status)}
          </span>
          <button
            type="button"
            aria-label={isSaved ? `Remove ${project.name} from saved` : `Save ${project.name}`}
            aria-pressed={isSaved}
            onClick={() => {
              if (isPreview) {
                toast.info('Preview data: saving is disabled in preview.');
                return;
              }
              const { saved: nowSaved, persisted } = savedDevelopments.toggle({
                developmentId: String(project.id),
                href,
                title: project.name,
                location: project.locationLabels.join(', '),
                image: image || '',
              });
              if (!persisted) {
                toast.error('Could not save this on your device. Your browser blocked storage.');
                return;
              }
              toast.success(
                nowSaved ? 'Development saved on this device.' : 'Development removed from saved.',
              );
            }}
            className={`absolute right-3 top-3 flex h-9 w-9 items-center justify-center shadow-sm transition ${
              isSaved
                ? 'border border-rose-200 bg-white text-rose-600'
                : 'bg-white/95 text-slate-600 hover:text-rose-600'
            }`}
          >
            <Heart
              className="h-4 w-4"
              fill={isSaved ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        </div>
        <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#005CA8]">
            {sector && <span>{sectorDisplay(sector)}</span>}
            {sector && project.locationLabels.length > 0 && <span aria-hidden="true">·</span>}
            <span>{project.locationLabels.join(', ')}</span>
          </p>
          <h3 className="mt-2 font-serif text-[22px] font-bold leading-tight text-[#10223E]">
            <Link href={href} className="hover:text-[#005CA8]">
              {project.name}
            </Link>
          </h3>
          {badge && (
            <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {badge.label}
            </p>
          )}
          {project.description && (
            <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-600">
              {project.description}
            </p>
          )}
          {chips.length > 0 && (
            <p className="mt-2 text-xs font-medium text-slate-500">{chips.join(' · ')}</p>
          )}
          <p className="mt-3 text-sm font-bold text-[#10223E]">
            {project.status === 'sold-out' ? 'Sold out' : priceLineFor(project)}
          </p>
          <Link
            href={href}
            className="mt-auto inline-flex min-h-[44px] items-center gap-1 pt-3 text-sm font-bold text-[#005CA8] underline decoration-[#005CA8]/40 underline-offset-4 hover:decoration-[#005CA8]"
          >
            Discover project <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </article>
    );
  };

  const renderRegionProject = (project: PublicProjectPreview) => {
    const image = getPrimaryDevelopmentImageUrl(project.images);
    const href = project.canonicalRoute || `/development/${project.slug || project.id}`;
    const info = placeInfoByProject.get(project.id);
    const placeLine =
      [info?.locality, info?.city].filter(Boolean).join(', ') ||
      project.locationLabels.slice(0, 2).join(', ');
    return (
      <Link
        key={project.id}
        href={href}
        className="group flex gap-3 border border-slate-200 bg-white p-3 transition hover:border-[#005CA8]"
      >
        <div className="h-[76px] w-24 shrink-0 overflow-hidden bg-slate-100">
          {image ? (
            <img
              src={image}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-slate-200 text-slate-400">
              <Building2 className="h-6 w-6" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="min-w-0">
          {placeLine && (
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#005CA8]">
              {placeLine}
            </p>
          )}
          <p className="mt-0.5 font-serif text-[17px] font-bold leading-snug text-[#10223E] group-hover:text-[#005CA8]">
            {project.name}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {project.status === 'sold-out' ? 'Sold out' : priceLineFor(project)}
          </p>
        </div>
      </Link>
    );
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-white pb-20 lg:pb-0">
      <Helmet>
        <title>{profile.name} | Property Listify</title>
        <meta
          name="description"
          content={
            profile.description
              ? String(profile.description).slice(0, 160)
              : `Explore ${profile.name} and its published developments on Property Listify.`
          }
        />
        <link rel="canonical" href={profileUrl} />
        <script type="application/ld+json">{JSON.stringify(schemaData)}</script>
      </Helmet>
      <ListingNavbar />
      <div className="h-16" aria-hidden="true" />

      {/* Company website navigation (hosted by Property Listify) */}
      <div className="sticky top-16 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="container flex items-center gap-3 py-2.5">
          <Link
            href={directoryHref}
            className="mr-1 hidden text-xs font-semibold text-[#005CA8] hover:underline sm:inline-flex sm:min-h-[44px] sm:items-center"
          >
            <span aria-hidden="true">←</span> Back to developer directory
          </Link>
          <div className="flex min-w-0 items-center gap-2.5">
            {profile.logo ? (
              <img
                src={profile.logo}
                alt=""
                className="h-9 w-9 shrink-0 rounded-md border border-slate-200 object-contain p-0.5"
              />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#10223E] font-serif text-base font-bold text-[#10223E]">
                {initialsOf(profile.name)}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-serif text-[17px] font-bold leading-tight text-[#10223E]">
                {profile.name}
              </span>
              <span className="block text-[9px] font-bold uppercase tracking-[0.22em] text-slate-500">
                {heroEyebrowSectors || 'Property development company'}
              </span>
            </span>
          </div>
          <nav aria-label="Company sections" className="ml-auto hidden items-center gap-6 md:flex">
            {showAbout && (
              <a
                href="#overview"
                className="text-[13px] font-semibold text-[#10223E] hover:text-[#005CA8]"
              >
                About us
              </a>
            )}
            {scopedProjects.length > 0 && (
              <a
                href="#portfolio"
                className="text-[13px] font-semibold text-[#10223E] hover:text-[#005CA8]"
              >
                Our developments
              </a>
            )}
            {showRegions && (
              <a
                href="#locations"
                className="text-[13px] font-semibold text-[#10223E] hover:text-[#005CA8]"
              >
                Where we operate
              </a>
            )}
            {showStories && (
              <a
                href="#stories"
                className="text-[13px] font-semibold text-[#10223E] hover:text-[#005CA8]"
              >
                Stories
              </a>
            )}
            <button
              type="button"
              onClick={() => void shareProfile()}
              className="inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold text-[#005CA8] underline decoration-[#005CA8]/40 underline-offset-4"
            >
              Share <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </nav>
          <button
            type="button"
            onClick={() => openEnquiry()}
            className="ml-auto inline-flex min-h-[44px] shrink-0 items-center gap-1 bg-[#005CA8] px-4 text-[13px] font-bold text-white hover:bg-[#004e8f] md:ml-2"
          >
            Get in touch <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Company brand hero, independent of the spotlight */}
      <header className="relative overflow-hidden bg-[#10223E] text-white">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(0,92,168,0.35),transparent_55%)]"
          aria-hidden="true"
        />
        <div className="container relative grid gap-10 pb-20 pt-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-14 lg:pb-28 lg:pt-16">
          <div>
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[11px] font-bold uppercase tracking-[0.2em] text-white/75">
              {heroEyebrowSectors && <span>{heroEyebrowSectors}</span>}
              {profile.establishedYear && (
                <>
                  {heroEyebrowSectors && <span aria-hidden="true">·</span>}
                  <span>Est. {profile.establishedYear}</span>
                </>
              )}
              <PreviewDataBadge />
            </p>
            <h1 className="mt-5 max-w-2xl font-serif text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              {profile.name}
            </h1>
            <p className="mt-5 max-w-xl text-lg font-medium leading-8 text-white/90">
              {heroPositioning}.
            </p>
            {profile.description && (
              <p className="mt-3 line-clamp-3 max-w-xl text-[15px] leading-7 text-white/70">
                {profile.description}
              </p>
            )}
            <div className="mt-8 flex flex-wrap gap-3">
              {scopedProjects.length > 0 ? (
                <a
                  href="#portfolio"
                  className="inline-flex min-h-[48px] items-center gap-1.5 bg-white px-6 text-sm font-bold text-[#10223E] hover:bg-[#EAF3FA]"
                >
                  Explore our developments <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : showRegions ? (
                <a
                  href="#locations"
                  className="inline-flex min-h-[48px] items-center gap-1.5 bg-white px-6 text-sm font-bold text-[#10223E] hover:bg-[#EAF3FA]"
                >
                  Where we operate <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <a
                  href="#contact"
                  className="inline-flex min-h-[48px] items-center gap-1.5 bg-white px-6 text-sm font-bold text-[#10223E] hover:bg-[#EAF3FA]"
                >
                  Start a conversation <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={() => openEnquiry()}
                className="inline-flex min-h-[48px] items-center gap-1.5 border border-white/50 px-6 text-sm font-bold text-white hover:bg-white/10"
              >
                Speak to our team <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <dl className="mt-9 grid max-w-lg grid-cols-3 gap-x-6 gap-y-4 border-t border-white/15 pt-6">
              {profile.establishedYear && (
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                    Established
                  </dt>
                  <dd className="mt-1 font-serif text-2xl font-bold">{profile.establishedYear}</dd>
                </div>
              )}
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                  Published projects
                </dt>
                <dd className="mt-1 font-serif text-2xl font-bold">
                  {totalPublished > 0 ? totalPublished : 'None yet'}
                </dd>
              </div>
              {heroProvinceLabels.length > 0 && (
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                    {profile.demonstratedProvinceLabels.length
                      ? 'Provinces with projects'
                      : 'Declared provinces'}
                  </dt>
                  <dd className="mt-1 font-serif text-2xl font-bold">
                    {heroProvinceLabels.length}
                  </dd>
                </div>
              )}
            </dl>
            {profile.approved && (
              <p className="mt-5 flex items-center gap-1.5 text-xs font-medium text-white/70">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Company profile approved by Property Listify.
              </p>
            )}
          </div>

          <div className="lg:pl-4">
            {heroImage ? (
              <figure>
                <div className="relative overflow-hidden border border-white/10 bg-white/5">
                  <img
                    src={heroImage}
                    alt={heroImageAlt}
                    className="aspect-[4/3] w-full object-cover lg:aspect-[5/4]"
                  />
                  <div
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10223E]/45 via-transparent to-transparent"
                    aria-hidden="true"
                  />
                </div>
                {heroImageCaption && (
                  <figcaption className="mt-3 text-[11px] font-medium uppercase tracking-[0.14em] text-white/55">
                    {heroImageCaption}
                  </figcaption>
                )}
              </figure>
            ) : (
              <div className="relative flex aspect-[4/3] flex-col justify-between overflow-hidden border border-white/15 bg-gradient-to-br from-[#17335A] via-[#10223E] to-[#0B192E] p-8 lg:aspect-[5/4]">
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:48px_48px]"
                  aria-hidden="true"
                />
                <span className="relative text-[11px] font-bold uppercase tracking-[0.22em] text-white/55">
                  {heroEyebrowSectors || 'Property development company'}
                </span>
                <span className="relative font-serif text-[110px] font-bold leading-none tracking-tight text-white/95 sm:text-[140px]">
                  {initialsOf(profile.name)}
                </span>
                <span className="relative max-w-xs text-sm leading-6 text-white/65">
                  {heroImageCaption ?? `${profile.name} company profile on Property Listify.`}
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Company-scoped property finder (only where portfolio justifies it) */}
        {scopedProjects.length >= 3 && (
          <section className="container relative z-10 -mt-10" aria-labelledby="finder-heading">
            <div className="border border-[#DCE6F0] bg-white p-4 shadow-md sm:p-5">
              <h2 id="finder-heading" className="font-serif text-xl font-bold text-[#10223E]">
                {isCommercialOnly ? 'Find your next space' : 'Find your next property'}
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                Explore published developments within this company's portfolio.
              </p>
              <div className="mt-4 flex flex-col gap-3 xl:flex-row xl:items-end xl:divide-x xl:divide-slate-200">
                <div className="min-w-0 flex-[1.3] [&>div>label]:mb-1 [&>div>label]:text-xs [&>div>label]:font-semibold [&>div>label]:text-slate-700 [&_input]:min-h-[44px] [&_input]:rounded-none [&_input]:border-slate-300 [&_input]:bg-white [&_input]:shadow-none [&_p]:hidden xl:px-0 xl:pr-4">
                  <CanonicalPlaceSelector
                    value={placeSelection}
                    onChange={changePlace}
                    purpose="search"
                    label="Location"
                    placeholder="All locations"
                  />
                </div>
                {offeringOptions.length > 0 && (
                  <div className="xl:flex-[1.05] xl:px-4">
                    <label
                      htmlFor="portfolio-property-type"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Property type
                    </label>
                    <select
                      id="portfolio-property-type"
                      value={propertyTypeFilter}
                      onChange={event => setPropertyTypeFilter(event.target.value)}
                      className="min-h-[44px] w-full rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                    >
                      <option value="">All property types</option>
                      {offeringOptions.map(option => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {hasBedroomData && (
                  <div className="xl:flex-[0.9] xl:px-4">
                    <label
                      htmlFor="finder-bedrooms"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Bedrooms
                    </label>
                    <select
                      id="finder-bedrooms"
                      value={minBedrooms}
                      onChange={event => setMinBedrooms(Number(event.target.value))}
                      className="min-h-[44px] w-full rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                    >
                      <option value={0}>Any bedrooms</option>
                      <option value={1}>1+ bedrooms</option>
                      <option value={2}>2+ bedrooms</option>
                      <option value={3}>3+ bedrooms</option>
                      <option value={4}>4+ bedrooms</option>
                    </select>
                  </div>
                )}
                {hasPriceData && (
                  <div className="xl:flex-[0.9] xl:px-4">
                    <label
                      htmlFor="finder-price"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Budget
                    </label>
                    <select
                      id="finder-price"
                      value={maxPrice}
                      onChange={event => setMaxPrice(Number(event.target.value))}
                      className="min-h-[44px] w-full rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                    >
                      <option value={0}>Any price</option>
                      <option value={1_000_000}>Up to R1m</option>
                      <option value={2_000_000}>Up to R2m</option>
                      <option value={3_000_000}>Up to R3m</option>
                      <option value={5_000_000}>Up to R5m</option>
                    </select>
                  </div>
                )}
                <div className="xl:pl-4">
                  <Button
                    type="button"
                    className="min-h-[48px] w-full bg-[#005CA8] px-5 hover:bg-[#004e8f] xl:w-auto"
                    onClick={() =>
                      document
                        .getElementById('portfolio')
                        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
                    }
                  >
                    Explore matching developments
                  </Button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Independent spotlight carousel */}
        {activeShowcase && (
          <section className="container py-14 md:py-16" aria-labelledby="featured-heading">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                  In the spotlight
                </p>
                <h2
                  id="featured-heading"
                  className="mt-2 font-serif text-3xl font-bold text-[#10223E] md:text-4xl"
                >
                  A closer look at the development.
                </h2>
              </div>
              {showcaseProjects.length > 1 && (
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">
                  {(showcaseIndex % showcaseProjects.length) + 1} / {showcaseProjects.length}
                </p>
              )}
            </div>
            <div
              className="mt-7 grid overflow-hidden bg-[#14342B] text-white lg:grid-cols-[1.15fr_1fr]"
              data-testid="developer-showcase"
            >
              <div className="relative min-h-[280px] lg:min-h-[480px]">
                {getPrimaryDevelopmentImageUrl(activeShowcase.images) ? (
                  <img
                    key={activeShowcase.id}
                    src={getPrimaryDevelopmentImageUrl(activeShowcase.images) ?? ''}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1B463A] via-[#14342B] to-[#0E261F] text-white/30">
                    <Building2 className="h-16 w-16" aria-hidden="true" />
                  </div>
                )}
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0E261F]/60 via-transparent to-transparent"
                  aria-hidden="true"
                />
                {showcaseProjects.length > 1 && (
                  <div className="absolute bottom-4 left-4 flex gap-1.5">
                    <button
                      type="button"
                      aria-label="Previous featured development"
                      onClick={() =>
                        setShowcaseIndex(
                          current =>
                            (current - 1 + showcaseProjects.length) % showcaseProjects.length,
                        )
                      }
                      className="flex h-11 w-11 items-center justify-center bg-white text-[#10223E] shadow-md hover:bg-[#EAF3FA]"
                    >
                      <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next featured development"
                      onClick={() =>
                        setShowcaseIndex(current => (current + 1) % showcaseProjects.length)
                      }
                      className="flex h-11 w-11 items-center justify-center bg-white text-[#10223E] shadow-md hover:bg-[#EAF3FA]"
                    >
                      <ChevronRight className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
              <div
                className="flex flex-col justify-center p-7 sm:p-10"
                data-testid="featured-panel"
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
                  {statusLabel(activeShowcase.status)}
                  {projectSector(activeShowcase)
                    ? ` · ${sectorDisplay(projectSector(activeShowcase)!)}`
                    : ''}
                </p>
                <h3 className="mt-3 font-serif text-3xl font-bold leading-tight md:text-4xl">
                  {activeShowcase.name}
                </h3>
                <p className="mt-2 text-sm text-white/85">
                  {activeShowcase.locationLabels.join(', ')}
                  {profile.name ? ` · ${profile.name}` : ''}
                </p>
                {activeShowcase.description && (
                  <p className="mt-4 text-[15px] leading-7 text-white/80">
                    {activeShowcase.description}
                  </p>
                )}
                <p className="mt-4 text-[13px] font-semibold uppercase tracking-[0.08em] text-white/90">
                  {projectFactChips(activeShowcase).join(' · ')}
                </p>
                {priceLineFor(activeShowcase) !== 'Pricing on enquiry' && (
                  <p className="mt-2 text-sm font-bold text-white">
                    {priceLineFor(activeShowcase)}
                  </p>
                )}
                {showcaseProjects.length > 1 && (
                  <div
                    className="mt-5 flex items-center gap-1.5"
                    aria-label="Featured developments"
                  >
                    {showcaseProjects.map((project, index) => (
                      <button
                        key={project.id}
                        type="button"
                        aria-label={`Show ${project.name}`}
                        aria-current={index === showcaseIndex % showcaseProjects.length}
                        onClick={() => setShowcaseIndex(index)}
                        className={`h-2.5 rounded-full transition-all ${
                          index === showcaseIndex % showcaseProjects.length
                            ? 'w-6 bg-white'
                            : 'w-2.5 bg-white/40 hover:bg-white/70'
                        }`}
                      />
                    ))}
                  </div>
                )}
                <Link
                  href={
                    activeShowcase.canonicalRoute ||
                    `/development/${activeShowcase.slug || activeShowcase.id}`
                  }
                  className="mt-6 inline-flex min-h-[48px] w-fit items-center gap-1.5 bg-white px-5 text-sm font-bold text-[#10223E] hover:bg-[#EAF3FA]"
                >
                  Explore this development <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* About */}
        {showAbout && (
          <section
            id="overview"
            className="container scroll-mt-36 py-12 md:py-16"
            aria-labelledby="overview-heading"
          >
            <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                  About {profile.name}
                </p>
                <h2
                  id="overview-heading"
                  className="mt-3 max-w-lg font-serif text-3xl font-bold leading-tight text-[#10223E] md:text-4xl"
                >
                  Get to know {profile.name}.
                </h2>
                {profile.description && (
                  <p className="mt-5 max-w-xl text-[16px] leading-8 text-[#475569]">
                    {profile.description}
                  </p>
                )}
                <div className="mt-6 flex flex-wrap gap-2">
                  {unionSectors.map(sector => (
                    <span
                      key={sector}
                      className="inline-flex items-center border border-[#DCE6F0] bg-[#F7FAFD] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.1em] text-[#10223E]"
                    >
                      {sectorDisplay(sector)}
                    </span>
                  ))}
                </div>
                {profile.address && (
                  <p className="mt-5 flex items-center gap-2 text-sm text-slate-600">
                    <MapPin className="h-4 w-4 shrink-0 text-[#005CA8]" aria-hidden="true" />
                    Head office: {profile.address}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-6">
                {profile.aboutImage && (
                  <figure>
                    <div className="overflow-hidden bg-slate-100">
                      <img
                        src={profile.aboutImage}
                        alt=""
                        loading="lazy"
                        className="aspect-[16/10] w-full object-cover"
                      />
                    </div>
                    {profile.aboutImageCaption && (
                      <figcaption className="mt-2 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
                        {profile.aboutImageCaption}
                      </figcaption>
                    )}
                  </figure>
                )}
                <div className="border-t-2 border-[#10223E] bg-[#F7F5F0] p-6 sm:p-7">
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-6">
                    {profile.establishedYear && (
                      <div>
                        <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                          Established
                        </dt>
                        <dd className="mt-1 font-serif text-3xl font-bold text-[#10223E]">
                          {profile.establishedYear}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                        Published projects on Property Listify
                      </dt>
                      <dd className="mt-1 font-serif text-3xl font-bold text-[#10223E]">
                        {totalPublished}
                      </dd>
                    </div>
                    {profile.declaredProvinceLabels.length > 0 && (
                      <div>
                        <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                          Declared operating provinces
                        </dt>
                        <dd className="mt-1 font-serif text-xl font-bold leading-snug text-[#10223E]">
                          {profile.declaredProvinceLabels.join(' · ')}
                        </dd>
                      </div>
                    )}
                    {unionSectors.length > 0 && (
                      <div>
                        <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                          Development sectors
                        </dt>
                        <dd className="mt-1 font-serif text-xl font-bold leading-snug text-[#10223E]">
                          {unionSectors.map(sectorDisplay).join(' · ')}
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p className="mt-5 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-500">
                    Published counts describe eligible developments on Property Listify only, not
                    the company's lifetime history. Company details are company-stated unless
                    otherwise indicated.
                    {profile.approved
                      ? ' This company profile has been approved by Property Listify.'
                      : ''}
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Portfolio */}
        <div id="developments" aria-hidden="true" />
        <section
          id="portfolio"
          className="scroll-mt-36 bg-[#F5F1EA] py-14 md:py-16"
          aria-labelledby="portfolio-heading"
        >
          <div className="container">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                  Explore our collection
                </p>
                <h2
                  id="portfolio-heading"
                  className="mt-2 font-serif text-3xl font-bold text-[#10223E] md:text-4xl"
                >
                  Find a place for your next chapter.
                </h2>
              </div>
              <p className="max-w-xs text-sm leading-6 text-[#475569]">
                Explore our published developments by sector, location and sales status.
              </p>
            </div>

            {scopedProjects.length > 0 && (
              <div className="mt-7 space-y-4">
                {sectorOptions.length > 1 && (
                  <div
                    role="group"
                    aria-label="Filter by development sector"
                    className="flex flex-wrap gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={sectorFilter === 'all'}
                      onClick={() => setSectorFilter('all')}
                      className={`inline-flex min-h-[40px] items-center px-4 text-xs font-bold uppercase tracking-[0.08em] transition ${
                        sectorFilter === 'all'
                          ? 'bg-[#10223E] text-white'
                          : 'border border-slate-300 bg-white text-[#10223E] hover:border-[#10223E]'
                      }`}
                    >
                      All sectors
                    </button>
                    {sectorOptions.map(sector => (
                      <button
                        key={sector}
                        type="button"
                        aria-pressed={sectorFilter === sector}
                        onClick={() => setSectorFilter(sector)}
                        className={`inline-flex min-h-[40px] items-center px-4 text-xs font-bold uppercase tracking-[0.08em] transition ${
                          sectorFilter === sector
                            ? 'bg-[#10223E] text-white'
                            : 'border border-slate-300 bg-white text-[#10223E] hover:border-[#10223E]'
                        }`}
                      >
                        {sectorDisplay(sector)}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-3">
                  {locationFilterGroups.length > 0 && (
                    <div className="min-w-[220px]">
                      <label
                        htmlFor="portfolio-location"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        Location
                      </label>
                      <select
                        id="portfolio-location"
                        value={portfolioPlaceFilter}
                        onChange={event => setPortfolioPlaceFilter(event.target.value)}
                        className="min-h-[44px] w-full rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                      >
                        <option value="">All locations</option>
                        {locationFilterGroups.map(group => (
                          <optgroup key={group.province} label={group.province}>
                            {group.options.map(option => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  )}

                  {statusOptions.length > 0 && (
                    <div>
                      <p className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Sales status
                      </p>
                      <div
                        role="group"
                        aria-label="Filter by sales status"
                        className="flex flex-wrap gap-1.5"
                      >
                        <button
                          type="button"
                          aria-pressed={statusFilter === 'all'}
                          onClick={() => setStatusFilter('all')}
                          className={`inline-flex min-h-[44px] items-center border px-3.5 text-xs font-bold transition ${
                            statusFilter === 'all'
                              ? 'border-[#005CA8] bg-[#005CA8] text-white'
                              : 'border-slate-300 bg-white text-[#10223E] hover:border-[#005CA8]'
                          }`}
                        >
                          All statuses
                        </button>
                        {statusOptions.map(status => (
                          <button
                            key={status}
                            type="button"
                            aria-pressed={statusFilter === status}
                            onClick={() => setStatusFilter(status)}
                            className={`inline-flex min-h-[44px] items-center border px-3.5 text-xs font-bold transition ${
                              statusFilter === status
                                ? 'border-[#005CA8] bg-[#005CA8] text-white'
                                : 'border-slate-300 bg-white text-[#10223E] hover:border-[#005CA8]'
                            }`}
                          >
                            {statusLabel(status)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {hasBedroomData && (
                    <div>
                      <label
                        htmlFor="portfolio-bedrooms"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        Bedrooms
                      </label>
                      <select
                        id="portfolio-bedrooms"
                        value={minBedrooms}
                        onChange={event => setMinBedrooms(Number(event.target.value))}
                        className="min-h-[44px] rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                      >
                        <option value={0}>Any bedrooms</option>
                        <option value={1}>1+ bedrooms</option>
                        <option value={2}>2+ bedrooms</option>
                        <option value={3}>3+ bedrooms</option>
                        <option value={4}>4+ bedrooms</option>
                      </select>
                    </div>
                  )}

                  {hasPriceData && (
                    <div>
                      <label
                        htmlFor="portfolio-price"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        Price
                      </label>
                      <select
                        id="portfolio-price"
                        value={maxPrice}
                        onChange={event => setMaxPrice(Number(event.target.value))}
                        className="min-h-[44px] rounded-none border border-slate-300 bg-white px-3 text-sm text-slate-800"
                      >
                        <option value={0}>Any price</option>
                        <option value={1_000_000}>Up to R1m</option>
                        <option value={2_000_000}>Up to R2m</option>
                        <option value={3_000_000}>Up to R3m</option>
                        <option value={5_000_000}>Up to R5m</option>
                      </select>
                    </div>
                  )}

                  {hasActivePortfolioFilters && (
                    <button
                      type="button"
                      onClick={resetPortfolioFilters}
                      className="inline-flex min-h-[44px] items-center text-sm font-bold text-[#005CA8] underline decoration-[#005CA8]/40 underline-offset-4"
                    >
                      Reset filters
                    </button>
                  )}
                </div>

                {scope.canonicalPlaceId && !scope.invalid && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 bg-[#10223E] px-3 py-1.5 font-bold text-white">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      Area filter active
                    </span>
                    <button
                      type="button"
                      onClick={clearPlace}
                      className="inline-flex min-h-[36px] items-center font-bold text-[#005CA8] underline decoration-[#005CA8]/40 underline-offset-4"
                    >
                      Clear area filter
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-8">
              {scope.invalid ? (
                <div role="alert" className="border border-amber-200 bg-amber-50 p-6">
                  <h3 className="font-semibold text-slate-900">Choose an area</h3>
                  <p className="mt-2 text-sm text-slate-600">
                    This location link is invalid or uses retired text geography. Choose an approved
                    Place above to see matching projects.
                  </p>
                </div>
              ) : projectsQuery.isError && !isPreview ? (
                <div role="alert" className="border border-amber-200 bg-amber-50 p-6 text-center">
                  <h3 className="font-semibold text-slate-900">
                    Published projects could not be loaded
                  </h3>
                  <p className="mt-2 text-sm text-slate-600">
                    Please try again. Your developer and selected Place are still here.
                  </p>
                  <Button
                    variant="outline"
                    disabled={projectsQuery.isFetching}
                    onClick={() => void projectsQuery.refetch()}
                    className="mt-4 min-h-[44px] bg-white"
                  >
                    {projectsQuery.isFetching ? 'Trying again…' : 'Try again'}
                  </Button>
                </div>
              ) : projectsQuery.isLoading && !isPreview ? (
                <div
                  role="status"
                  aria-label="Loading published projects"
                  className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
                >
                  {[0, 1, 2].map(index => (
                    <Skeleton key={index} className="h-80 rounded-none" />
                  ))}
                </div>
              ) : scopedProjects.length === 0 ? (
                <div className="border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h3 className="font-serif text-xl font-bold text-[#10223E]">
                    {scope.canonicalPlaceId
                      ? 'No published projects in the selected area'
                      : 'No published developments yet'}
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
                    {scope.canonicalPlaceId
                      ? 'Choose another area or clear the area filter to view all published projects from this developer.'
                      : `${profile.name} has not published developments on Property Listify yet. Enquire to start a conversation.`}
                  </p>
                  {scope.canonicalPlaceId ? (
                    <Button variant="outline" onClick={clearPlace} className="mt-4 min-h-[44px]">
                      View all published projects
                    </Button>
                  ) : (
                    <Button
                      onClick={() => openEnquiry()}
                      className="mt-4 min-h-[44px] bg-[#005CA8] hover:bg-[#004e8f]"
                    >
                      Contact developer
                    </Button>
                  )}
                </div>
              ) : visibleProjects.length === 0 ? (
                <div className="border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h3 className="font-serif text-xl font-bold text-[#10223E]">
                    No developments match these filters
                  </h3>
                  <p className="mt-2 text-sm text-slate-600">
                    Try another sector, status, location or price range.
                  </p>
                  <button
                    type="button"
                    onClick={resetPortfolioFilters}
                    className="mt-4 inline-flex min-h-[44px] items-center font-bold text-[#005CA8] underline underline-offset-4"
                  >
                    Clear portfolio filters
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 items-stretch gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleProjects.map(renderProjectCard)}
                  </div>
                  {scopedProjects.length >= PORTFOLIO_LIMIT && (
                    <p className="mt-5 text-xs text-slate-500">
                      Showing the first {PORTFOLIO_LIMIT} published developments. Use the location
                      filter to narrow the portfolio.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Regions */}
        {showRegions && (
          <section
            id="locations"
            className="scroll-mt-36 py-14 md:py-16"
            aria-labelledby="locations-heading"
          >
            <div className="container">
              <div className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr] lg:items-end lg:gap-10">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                    Our presence
                  </p>
                  <h2
                    id="locations-heading"
                    className="mt-2 font-serif text-3xl font-bold text-[#10223E] md:text-4xl"
                  >
                    Where we develop.
                  </h2>
                </div>
                <div>
                  <p className="max-w-xl text-[15px] leading-7 text-[#475569]">
                    Explore the regions where {profile.name} operates and where its developments are
                    published on Property Listify.
                  </p>
                  {profile.address && (
                    <p className="mt-2 text-sm text-slate-600">Head office: {profile.address}</p>
                  )}
                </div>
              </div>

              {regionRows.length > 0 && (
                <div className="mt-8 grid gap-6 lg:grid-cols-[300px_1fr] lg:gap-8">
                  <div className="min-w-0">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                      Provinces
                    </p>
                    <div
                      role="group"
                      aria-label="Select a province"
                      className="flex flex-col gap-2"
                    >
                      {regionRows.map(row => {
                        const selected = row.province === selectedProvince;
                        const publishedCount = row.cities.reduce(
                          (total, city) => total + city.developmentIds.size,
                          0,
                        );
                        return (
                          <button
                            key={row.province}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => selectProvince(row.province)}
                            className={`w-full border p-4 text-left transition ${
                              selected
                                ? 'border-[#10223E] bg-[#10223E] text-white'
                                : 'border-slate-200 bg-white text-[#10223E] hover:border-[#10223E]'
                            }`}
                          >
                            <span className="flex items-center justify-between gap-3">
                              <span className="font-serif text-xl font-bold">{row.province}</span>
                              {row.publishedHere && (
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-[0.1em] ${
                                    selected ? 'text-white/65' : 'text-[#005CA8]'
                                  }`}
                                >
                                  {publishedCount} published
                                </span>
                              )}
                            </span>
                            <span
                              className={`mt-1 block text-[11px] leading-4 ${
                                selected ? 'text-white/60' : 'text-slate-500'
                              }`}
                            >
                              {row.publishedHere ? 'Published here' : 'Declared operating province'}
                              {row.declared && row.publishedHere
                                ? ' · Declared operating province'
                                : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeRegionRow && (
                    <div className="min-w-0 border border-slate-200 bg-white">
                      {provinceImageUrl(activeRegionRow.province) && (
                        <div className="relative h-44 overflow-hidden bg-slate-200 sm:h-52">
                          <img
                            src={provinceImageUrl(activeRegionRow.province)!}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                          <div
                            className="absolute inset-0 bg-gradient-to-t from-[#10223E]/85 via-[#10223E]/25 to-transparent"
                            aria-hidden="true"
                          />
                          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/65">
                              Region
                            </p>
                            <p className="font-serif text-2xl font-bold text-white sm:text-3xl">
                              {activeRegionRow.province}
                            </p>
                            <p className="mt-1 text-xs text-white/75">
                              {activeRegionRow.publishedHere
                                ? `${activeRegionRow.cities.reduce(
                                    (total, city) => total + city.developmentIds.size,
                                    0,
                                  )} published ${
                                    activeRegionRow.cities.reduce(
                                      (total, city) => total + city.developmentIds.size,
                                      0,
                                    ) === 1
                                      ? 'development'
                                      : 'developments'
                                  } across ${activeRegionRow.cities.length} ${
                                    activeRegionRow.cities.length === 1 ? 'area' : 'areas'
                                  }`
                                : 'Declared operating province'}
                            </p>
                          </div>
                        </div>
                      )}
                      <div className="p-5 sm:p-6">
                        {!activeRegionRow.publishedHere ? (
                          <div>
                            <p className="font-serif text-xl font-bold text-[#10223E]">
                              Declared operating province
                            </p>
                            <p className="mt-2 max-w-lg text-sm leading-6 text-slate-600">
                              No developments from {profile.name} are published on Property Listify
                              in this province yet. Speak to the team about upcoming opportunities.
                            </p>
                            <button
                              type="button"
                              onClick={() => openEnquiry()}
                              className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 bg-[#005CA8] px-5 text-sm font-bold text-white hover:bg-[#004e8f]"
                            >
                              Talk to the team{' '}
                              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <>
                            {activeRegionRow.cities.length > 0 && (
                              <div>
                                <div
                                  role="group"
                                  aria-label={`Cities in ${activeRegionRow.province}`}
                                  className="flex flex-wrap gap-1.5"
                                >
                                  <button
                                    type="button"
                                    aria-pressed={!activeCity}
                                    onClick={() => {
                                      setActiveCity(null);
                                      setActiveLocality(null);
                                    }}
                                    className={`inline-flex min-h-[38px] items-center border px-3 text-xs font-bold transition ${
                                      !activeCity
                                        ? 'border-[#10223E] bg-[#10223E] text-white'
                                        : 'border-slate-300 bg-white text-[#10223E] hover:border-[#10223E]'
                                    }`}
                                  >
                                    All cities
                                  </button>
                                  {activeRegionRow.cities.map(city => (
                                    <button
                                      key={city.city}
                                      type="button"
                                      aria-pressed={activeCity === city.city}
                                      onClick={() => selectCity(city.city)}
                                      className={`inline-flex min-h-[38px] items-center border px-3 text-xs font-bold transition ${
                                        activeCity === city.city
                                          ? 'border-[#10223E] bg-[#10223E] text-white'
                                          : 'border-slate-300 bg-white text-[#10223E] hover:border-[#10223E]'
                                      }`}
                                    >
                                      {city.city}
                                    </button>
                                  ))}
                                </div>
                                {activeCityEntry && activeCityEntry.localities.length > 0 && (
                                  <div
                                    role="group"
                                    aria-label={`Localities in ${activeCityEntry.city}`}
                                    className="mt-3 flex flex-wrap gap-1.5"
                                  >
                                    <button
                                      type="button"
                                      aria-pressed={!activeLocality}
                                      onClick={() => setActiveLocality(null)}
                                      className={`inline-flex min-h-[36px] items-center border px-3 text-[11px] font-bold transition ${
                                        !activeLocality
                                          ? 'border-[#005CA8] bg-[#005CA8] text-white'
                                          : 'border-slate-300 bg-white text-[#10223E] hover:border-[#005CA8]'
                                      }`}
                                    >
                                      All of {activeCityEntry.city}
                                    </button>
                                    {activeCityEntry.localities.map(locality => (
                                      <button
                                        key={locality}
                                        type="button"
                                        aria-pressed={activeLocality === locality}
                                        onClick={() => setActiveLocality(locality)}
                                        className={`inline-flex min-h-[36px] items-center border px-3 text-[11px] font-bold transition ${
                                          activeLocality === locality
                                            ? 'border-[#005CA8] bg-[#005CA8] text-white'
                                            : 'border-slate-300 bg-white text-[#10223E] hover:border-[#005CA8]'
                                        }`}
                                      >
                                        {locality}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
                              <p className="text-sm font-semibold text-[#10223E]">
                                {regionProjects.length > 0
                                  ? `${regionProjects.length} ${
                                      regionProjects.length === 1 ? 'development' : 'developments'
                                    } in ${regionAreaLabel}`
                                  : `No developments in ${regionAreaLabel} in your current area`}
                              </p>
                              {regionProjects.length > 0 && (
                                <button
                                  type="button"
                                  onClick={applyRegionFilter}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#005CA8] underline decoration-[#005CA8]/40 underline-offset-4 hover:decoration-[#005CA8]"
                                >
                                  View all developments in {regionAreaLabel}
                                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                                </button>
                              )}
                            </div>

                            {regionProjects.length > 0 ? (
                              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                {regionProjects.slice(0, 4).map(renderRegionProject)}
                              </div>
                            ) : (
                              <div className="mt-4 border border-dashed border-slate-300 bg-slate-50 p-5">
                                <p className="text-sm leading-6 text-slate-600">
                                  These developments sit outside your selected area. Clear the area
                                  filter to see them.
                                </p>
                                <Button
                                  variant="outline"
                                  onClick={clearPlace}
                                  className="mt-3 min-h-[44px]"
                                >
                                  View all published projects
                                </Button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Preview-only editorial storytelling */}
        {showStories && (
          <section
            id="stories"
            className="scroll-mt-36 bg-white py-14 md:py-16"
            aria-labelledby="stories-heading"
          >
            <div className="container">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                    From the studio
                  </p>
                  <h2
                    id="stories-heading"
                    className="mt-2 font-serif text-3xl font-bold text-[#10223E] md:text-4xl"
                  >
                    Behind the developments.
                  </h2>
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <PreviewDataBadge />
                  <p className="max-w-xs text-xs leading-5 text-slate-500">
                    Sample editorial content shown for preview only. Editorial publishing is not yet
                    available.
                  </p>
                </div>
              </div>

              <div
                className={`mt-8 grid gap-8 ${
                  profile.stories.length > 1 ? 'lg:grid-cols-[1.25fr_0.75fr]' : ''
                }`}
              >
                <article>
                  <div className="overflow-hidden bg-slate-100">
                    <img
                      src={profile.stories[0]!.image}
                      alt={profile.stories[0]!.imageAlt}
                      loading="lazy"
                      className="aspect-[16/9] w-full object-cover"
                    />
                  </div>
                  <div className="mt-5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                      {profile.stories[0]!.category} · {profile.stories[0]!.date} ·{' '}
                      {profile.stories[0]!.readingTime}
                    </p>
                    <h3 className="mt-2 max-w-2xl font-serif text-2xl font-bold leading-tight text-[#10223E] sm:text-3xl">
                      {profile.stories[0]!.title}
                    </h3>
                    <p className="mt-3 max-w-2xl text-[15px] leading-7 text-slate-600">
                      {profile.stories[0]!.excerpt}
                    </p>
                    <span className="mt-4 inline-flex border border-slate-300 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Preview sample
                    </span>
                  </div>
                </article>

                {profile.stories.length > 1 && (
                  <div className="flex flex-col divide-y divide-slate-200">
                    {profile.stories.slice(1).map(story => (
                      <article key={story.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                        <div className="h-24 w-28 shrink-0 overflow-hidden bg-slate-100">
                          <img
                            src={story.image}
                            alt={story.imageAlt}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#005CA8]">
                            {story.category} · {story.date}
                          </p>
                          <h3 className="mt-1 font-serif text-lg font-bold leading-snug text-[#10223E]">
                            {story.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">
                            {story.excerpt}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Contact */}
        <section
          id="contact"
          className="scroll-mt-36 bg-[#10223E] text-white"
          aria-labelledby="contact-heading"
        >
          <div className="container grid gap-10 py-14 md:py-16 lg:grid-cols-[1fr_0.9fr] lg:gap-16">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/55">
                Let's connect
              </p>
              <h2
                id="contact-heading"
                className="mt-3 max-w-xl font-serif text-3xl font-bold leading-tight md:text-4xl"
              >
                Start a conversation with {profile.name.split(' ')[0]}.
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-7 text-white/75">
                {scopedProjects.length > 0
                  ? 'Ask about our developments, available properties or upcoming opportunities.'
                  : 'Ask about upcoming developments or register your interest with our team.'}
              </p>
              <ul className="mt-6 space-y-1 text-sm font-medium text-white/85">
                {profile.website && (
                  <li>
                    <a
                      href={profile.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-2 hover:underline"
                    >
                      <Globe className="h-4 w-4" aria-hidden="true" />
                      {profile.website.replace(/^https?:\/\//, '')}
                    </a>
                  </li>
                )}
                {profile.emails[0] && (
                  <li>
                    <a
                      href={`mailto:${profile.emails[0]}`}
                      className="inline-flex min-h-[44px] items-center gap-2 hover:underline"
                    >
                      <Mail className="h-4 w-4" aria-hidden="true" /> {profile.emails[0]}
                    </a>
                  </li>
                )}
                {profile.phones[0] && (
                  <li>
                    <a
                      href={`tel:${profile.phones[0]}`}
                      className="inline-flex min-h-[44px] items-center gap-2 hover:underline"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" /> {profile.phones[0]}
                    </a>
                  </li>
                )}
                {profile.address && (
                  <li className="inline-flex min-h-[44px] items-center gap-2">
                    <MapPin className="h-4 w-4" aria-hidden="true" /> {profile.address}
                  </li>
                )}
              </ul>
              {profile.isClaimable && (
                <p className="mt-4 text-sm text-white/75">
                  Are you part of the {profile.name} team?{' '}
                  <Link
                    href="/contact"
                    className="font-semibold text-white underline underline-offset-4"
                  >
                    Talk to us about this profile
                  </Link>
                </p>
              )}
            </div>

            <div className="border border-white/15 bg-white/[0.04] p-5 sm:p-6">
              <p className="font-serif text-xl font-bold">What would you like to discuss?</p>
              <p className="mt-1 text-sm leading-6 text-white/60">
                Your enquiry is submitted through Property Listify to {profile.name}.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => openEnquiry('general')}
                  className="group flex min-h-[64px] items-center justify-between gap-3 border border-white/15 px-4 py-3 text-left transition hover:bg-white/10"
                >
                  <span>
                    <span className="block text-sm font-bold">General enquiry</span>
                    <span className="block text-xs leading-5 text-white/60">
                      Ask a question or introduce yourself.
                    </span>
                  </span>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white"
                    aria-hidden="true"
                  />
                </button>
                {scopedProjects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openEnquiry('properties')}
                    className="group flex min-h-[64px] items-center justify-between gap-3 border border-white/15 px-4 py-3 text-left transition hover:bg-white/10"
                  >
                    <span>
                      <span className="block text-sm font-bold">Available properties</span>
                      <span className="block text-xs leading-5 text-white/60">
                        Ask about current availability and pricing.
                      </span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white"
                      aria-hidden="true"
                    />
                  </button>
                )}
                {hasBusinessTopic && (
                  <button
                    type="button"
                    onClick={() => openEnquiry('business')}
                    className="group flex min-h-[64px] items-center justify-between gap-3 border border-white/15 px-4 py-3 text-left transition hover:bg-white/10"
                  >
                    <span>
                      <span className="block text-sm font-bold">
                        Business and development opportunities
                      </span>
                      <span className="block text-xs leading-5 text-white/60">
                        Discuss commercial, industrial or partnership opportunities.
                      </span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white"
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
              {isPreview && (
                <p className="mt-4 text-[11px] leading-5 text-white/45">
                  Preview data: enquiry submission is disabled in preview.
                </p>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-5">
        <div className="container flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <p>
            Powered by Property Listify · Company information is company-stated unless otherwise
            indicated.
          </p>
          {isPreview && <PreviewDataBadge />}
        </div>
      </footer>

      {!isPreview && (
        <DeveloperEnquiryDialog
          key={enquiryTopic}
          open={enquiryOpen}
          onOpenChange={setEnquiryOpen}
          cataloguePublisherId={profile.cataloguePublisherId}
          publisherName={profile.name}
          initialMessage={
            enquiryTopic === 'properties'
              ? `Hi, I would like to ask about available properties at ${profile.name}. `
              : enquiryTopic === 'business'
                ? `Hi, I would like to discuss business or development opportunities with ${profile.name}. `
                : ''
          }
        />
      )}

      {/* Mobile action bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-[#DCE6F0] bg-white/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <a
          href={scopedProjects.length > 0 ? '#portfolio' : '#locations'}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center bg-slate-100 text-sm font-bold text-[#10223E]"
        >
          {scopedProjects.length > 0 ? 'View projects' : 'Where we operate'}
        </a>
        <button
          type="button"
          onClick={() => openEnquiry()}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center bg-[#005CA8] text-sm font-bold text-white"
        >
          Contact developer
        </button>
      </div>
    </div>
  );
}
