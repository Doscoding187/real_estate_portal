import { useEffect, useRef, useState } from 'react';
import { Building2, Globe2, MapPin, Save, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import {
  AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS,
  AGENCY_SERVICE_DEFINITIONS,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '@shared/agencyDiscoveryCatalogues';
import { trpc } from '@/lib/trpc';

type CoverageMode = 'team_derived' | 'declared';
type SelectedArea = { canonicalPlaceId: string; label: string };
type ProfileDraft = {
  name: string;
  description: string;
  logoUrl: string;
  website: string;
  email: string;
  phone: string;
  city: string;
  province: string;
};

const emptyProfile: ProfileDraft = {
  name: '',
  description: '',
  logoUrl: '',
  website: '',
  email: '',
  phone: '',
  city: '',
  province: '',
};

/**
 * Agency-admin management of public agency information and self-declared
 * discovery classifications. This is not a credential or verification system:
 * declarations are visibly labelled as agency-declared on public surfaces.
 */
export type AgencyDiscoverySettingsPreviewInput = {
  agencyId: number;
  slug: string;
  profile: {
    name: string;
    description: string | null;
    logoUrl: string | null;
    website: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    province: string | null;
  };
  coverageMode: CoverageMode;
  serviceAreas: Array<{
    canonicalPlaceId: string;
    name: string;
    type: string | null;
    url: string | null;
  }>;
  services: AgencyServiceKey[];
  propertySpecialisations: AgencyPropertySpecialisationKey[];
  publicProfile: {
    eligible: boolean;
    isVerified: boolean;
    hasActivePaidEntitlement: boolean;
    requirements: string[];
  };
};

export function AgencyDiscoverySettingsWorkspace({
  previewSettings,
}: {
  previewSettings?: AgencyDiscoverySettingsPreviewInput;
} = {}) {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.agency.getDiscoverySettings.useQuery(undefined, {
    retry: false,
    enabled: !previewSettings,
  });
  const saveMutation = trpc.agency.saveDiscoverySettings.useMutation();

  const [profile, setProfile] = useState<ProfileDraft>(emptyProfile);
  const [coverageMode, setCoverageMode] = useState<CoverageMode>('team_derived');
  const [serviceAreas, setServiceAreas] = useState<SelectedArea[]>([]);
  const [services, setServices] = useState<AgencyServiceKey[]>([]);
  const [propertySpecialisations, setPropertySpecialisations] = useState<
    AgencyPropertySpecialisationKey[]
  >([]);
  const [placeSelectorKey, setPlaceSelectorKey] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const data = previewSettings ?? settingsQuery.data;
  const hydratedDataRef = useRef<typeof data>(undefined);

  useEffect(() => {
    if (!data || hydratedDataRef.current === data) return;
    hydratedDataRef.current = data;
    setProfile({
      name: data.profile.name ?? '',
      description: data.profile.description ?? '',
      logoUrl: data.profile.logoUrl ?? '',
      website: data.profile.website ?? '',
      email: data.profile.email ?? '',
      phone: data.profile.phone ?? '',
      city: data.profile.city ?? '',
      province: data.profile.province ?? '',
    });
    setCoverageMode(data.coverageMode);
    setServiceAreas(
      data.serviceAreas.map(area => ({
        canonicalPlaceId: area.canonicalPlaceId,
        label: area.name,
      })),
    );
    setServices(data.services);
    setPropertySpecialisations(data.propertySpecialisations);
  }, [data]);

  const updateProfile = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setProfile(current => ({ ...current, [key]: value }));
    setStatusMessage(null);
  };

  const addServiceArea = (selection: CanonicalPlaceSelection | null) => {
    if (!selection) return;
    if (serviceAreas.some(area => area.canonicalPlaceId === selection.canonicalPlaceId)) {
      setErrorMessage('That service area is already selected.');
      return;
    }
    if (serviceAreas.length >= 50) {
      setErrorMessage('Choose no more than 50 service areas.');
      return;
    }
    setErrorMessage(null);
    setServiceAreas(current => [
      ...current,
      { canonicalPlaceId: selection.canonicalPlaceId, label: selection.label },
    ]);
    setCoverageMode('declared');
    setPlaceSelectorKey(key => key + 1);
    setStatusMessage(null);
  };

  const toggleService = (key: AgencyServiceKey, checked: boolean) => {
    setServices(current =>
      checked ? [...new Set([...current, key])] : current.filter(value => value !== key),
    );
    setStatusMessage(null);
  };

  const toggleSpecialisation = (key: AgencyPropertySpecialisationKey, checked: boolean) => {
    setPropertySpecialisations(current =>
      checked ? [...new Set([...current, key])] : current.filter(value => value !== key),
    );
    setStatusMessage(null);
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (saveMutation.isPending) return;
    setErrorMessage(null);
    setStatusMessage(null);
    if (profile.name.trim().length < 2) {
      setErrorMessage('Agency name must be at least 2 characters.');
      return;
    }
    if (previewSettings) {
      setStatusMessage('Preview only — changes are not saved to a live agency.');
      return;
    }
    saveMutation.mutate(
      {
        profile: {
          name: profile.name.trim(),
          description: profile.description.trim() || null,
          logoUrl: profile.logoUrl.trim() || null,
          website: profile.website.trim() || null,
          email: profile.email.trim() || null,
          phone: profile.phone.trim() || null,
          city: profile.city.trim() || null,
          province: profile.province.trim() || null,
        },
        coverage: {
          mode: coverageMode,
          canonicalPlaceIds:
            coverageMode === 'declared' ? serviceAreas.map(area => area.canonicalPlaceId) : [],
        },
        services,
        propertySpecialisations,
      },
      {
        onSuccess: async () => {
          setStatusMessage('Discovery settings saved.');
          toast.success('Discovery settings saved.');
          await Promise.all([
            utils.agency.getDiscoverySettings.invalidate(),
            utils.agency.listPublic.invalidate(),
          ]).catch(() => undefined);
        },
        onError: error => {
          setErrorMessage(
            error.message || 'Discovery settings could not be saved. Your changes are still here.',
          );
          toast.error('Discovery settings were not saved.');
        },
      },
    );
  };

  if (!previewSettings && settingsQuery.isLoading) {
    return (
      <Card className="border-slate-200 bg-white shadow-sm">
        <CardContent className="p-6">
          <p role="status" className="text-sm text-slate-500">
            Loading discovery settings…
          </p>
        </CardContent>
      </Card>
    );
  }

  if (!previewSettings && (settingsQuery.isError || !data)) {
    return (
      <Card className="border-red-200 bg-red-50 shadow-sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm text-red-900">
          <span role="alert">
            Discovery settings could not be loaded right now. Please try again.
          </span>
          <Button variant="outline" onClick={() => void settingsQuery.refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  return (
    <form onSubmit={handleSave} className="space-y-5" data-testid="agency-discovery-settings">
      {previewSettings && (
        <div
          role="status"
          data-testid="agency-settings-preview-banner"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <strong>Development preview — fictional sample agency discovery settings.</strong> Changes
          stay in this preview and are not saved to a live agency record.
        </div>
      )}
      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Public presence
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
                Agency discovery settings
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                Manage the information visitors see on your agency profile and how your agency
                appears in discovery. Declarations are self-declared classifications and are not
                independently verified credentials.
              </p>
            </div>
            <Badge
              className={
                data.publicProfile.eligible
                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-amber-100 text-amber-900 hover:bg-amber-100'
              }
              data-testid="agency-public-profile-status"
            >
              {data.publicProfile.eligible
                ? 'Visible in public agency discovery'
                : 'Not publicly visible yet'}
            </Badge>
          </div>
          {!data.publicProfile.eligible && data.publicProfile.requirements.length > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">Saved settings stay stored until eligibility is met.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {data.publicProfile.requirements.map(requirement => (
                  <li key={requirement}>{requirement}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Public profile address: <span className="font-medium">/agencies/{data.slug}</span>
          </p>
        </CardHeader>
      </Card>

      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-slate-500" aria-hidden="true" />
            <h3 className="text-lg font-semibold text-slate-950">Public agency information</h3>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="discovery-name">Agency name *</Label>
            <Input
              id="discovery-name"
              value={profile.name}
              onChange={event => updateProfile('name', event.target.value)}
              maxLength={255}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discovery-website">Website</Label>
            <Input
              id="discovery-website"
              type="url"
              value={profile.website}
              onChange={event => updateProfile('website', event.target.value)}
              placeholder="https://example.co.za"
              maxLength={2048}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discovery-email">Public email</Label>
            <Input
              id="discovery-email"
              type="email"
              value={profile.email}
              onChange={event => updateProfile('email', event.target.value)}
              maxLength={320}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discovery-phone">Public phone</Label>
            <Input
              id="discovery-phone"
              value={profile.phone}
              onChange={event => updateProfile('phone', event.target.value)}
              maxLength={50}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discovery-city">City</Label>
            <Input
              id="discovery-city"
              value={profile.city}
              onChange={event => updateProfile('city', event.target.value)}
              maxLength={100}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="discovery-province">Province</Label>
            <Input
              id="discovery-province"
              value={profile.province}
              onChange={event => updateProfile('province', event.target.value)}
              maxLength={100}
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="discovery-logo">Logo URL</Label>
            <Input
              id="discovery-logo"
              type="url"
              value={profile.logoUrl}
              onChange={event => updateProfile('logoUrl', event.target.value)}
              placeholder="https://example.co.za/logo.png"
              maxLength={2048}
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="discovery-description">Description</Label>
            <Textarea
              id="discovery-description"
              value={profile.description}
              onChange={event => updateProfile('description', event.target.value)}
              rows={4}
              maxLength={5000}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-slate-500" aria-hidden="true" />
            <h3 className="text-lg font-semibold text-slate-950">Geographical service areas</h3>
          </div>
          <p className="text-sm leading-6 text-slate-600">
            Choose whether discovery uses agency-declared service areas or the fallback derived from
            current eligible agents. Once configured, agency-declared areas are authoritative and
            are not combined with individual agents&rsquo; areas.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="discovery-coverage-mode">Coverage source</Label>
            <select
              id="discovery-coverage-mode"
              value={coverageMode}
              onChange={event => {
                setCoverageMode(event.target.value === 'declared' ? 'declared' : 'team_derived');
                setStatusMessage(null);
              }}
              className="min-h-[42px] w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="team_derived">
                Team-derived fallback — not configured by the agency
              </option>
              <option value="declared">Agency-declared service areas — authoritative</option>
            </select>
          </div>

          {coverageMode === 'team_derived' ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">
              Your public profile and discovery matching currently use areas listed by current
              eligible agents. Switch to agency-declared service areas to take control of coverage.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm font-medium text-slate-900">
                  Selected service areas ({serviceAreas.length})
                </p>
                {serviceAreas.length === 0 ? (
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    No service areas are selected. Saving now explicitly clears your declared
                    coverage; team-derived fallback will not be used until you switch back to it.
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {serviceAreas.map(area => (
                      <li
                        key={area.canonicalPlaceId}
                        className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
                      >
                        <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        {area.label}
                        <button
                          type="button"
                          aria-label={`Remove ${area.label}`}
                          onClick={() => {
                            setServiceAreas(current =>
                              current.filter(
                                item => item.canonicalPlaceId !== area.canonicalPlaceId,
                              ),
                            );
                            setStatusMessage(null);
                          }}
                          className="rounded-full px-1 text-slate-500 hover:text-red-700"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {serviceAreas.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3"
                    onClick={() => {
                      setServiceAreas([]);
                      setStatusMessage(null);
                    }}
                  >
                    Clear declared coverage
                  </Button>
                )}
              </div>

              <CanonicalPlaceSelector
                key={placeSelectorKey}
                value={null}
                onChange={addServiceArea}
                purpose="authoring"
                label="Add a service area"
                placeholder="Search a city, town or suburb"
                hint="Choose an approved canonical place. Free-text place names are not saved."
                inputId="discovery-service-area"
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-slate-200 bg-white shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-slate-500" aria-hidden="true" />
            <h3 className="text-lg font-semibold text-slate-950">Services and specialisations</h3>
          </div>
          <p className="text-sm leading-6 text-slate-600">
            These are self-declared by your agency for discovery filters. They do not represent
            independently verified qualifications, certifications or credentials.
          </p>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <fieldset>
            <legend className="text-sm font-semibold text-slate-950">Services offered</legend>
            <div className="mt-3 space-y-2.5">
              {AGENCY_SERVICE_DEFINITIONS.map(service => {
                const id = `discovery-service-${service.key}`;
                return (
                  <div key={service.key} className="flex items-start gap-3">
                    <Checkbox
                      id={id}
                      checked={services.includes(service.key)}
                      onCheckedChange={checked => toggleService(service.key, checked === true)}
                    />
                    <div>
                      <Label htmlFor={id} className="font-medium">
                        {service.label}
                      </Label>
                      <p className="text-xs leading-5 text-slate-500">{service.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-semibold text-slate-950">
              Property specialisations
            </legend>
            <div className="mt-3 space-y-2.5">
              {AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS.map(specialisation => {
                const id = `discovery-specialisation-${specialisation.key}`;
                return (
                  <div key={specialisation.key} className="flex items-start gap-3">
                    <Checkbox
                      id={id}
                      checked={propertySpecialisations.includes(specialisation.key)}
                      onCheckedChange={checked =>
                        toggleSpecialisation(specialisation.key, checked === true)
                      }
                    />
                    <div>
                      <Label htmlFor={id} className="font-medium">
                        {specialisation.label}
                      </Label>
                      <p className="text-xs leading-5 text-slate-500">
                        {specialisation.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {errorMessage}
        </div>
      )}
      {statusMessage && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          {statusMessage}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
          All changes are saved together for your authenticated agency.
        </p>
        <Button type="submit" disabled={saveMutation.isPending} className="min-h-[44px]">
          <Save className="mr-2 h-4 w-4" aria-hidden="true" />
          {saveMutation.isPending ? 'Saving…' : 'Save discovery settings'}
        </Button>
      </div>
    </form>
  );
}
