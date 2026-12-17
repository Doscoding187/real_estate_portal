import { useMemo } from 'react';
import { Link } from 'wouter';
import { ArrowRight, Building2, Megaphone } from 'lucide-react';
import { trpc } from '@/lib/trpc';

interface SuburbAgenciesProps {
  canonicalPlaceId: string;
  suburbName: string;
}

export function SuburbAgencies({ canonicalPlaceId, suburbName }: SuburbAgenciesProps) {
  const agenciesQuery = trpc.agency.listPublic.useQuery(
    { canonicalPlaceId },
    { retry: false, staleTime: 300_000 },
  );

  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);

  return (
    <section
      id="agencies"
      className="suburb-guide-agencies"
      aria-labelledby="suburb-guide-agencies-title"
    >
      <div className="suburb-guide-section-heading">
        <div>
          <p className="suburb-guide-eyebrow suburb-guide-eyebrow--blue">LOCAL AGENCY NETWORK</p>
          <h2 id="suburb-guide-agencies-title">Agencies serving {suburbName}</h2>
          <p>
            Verified agencies whose public service areas cover this exact suburb. Coverage is based
            on the agency&rsquo;s declared service areas where configured, otherwise derived from
            the areas listed by current agents. Independent agents appear in the local experts
            section.
          </p>
        </div>
        <Link className="suburb-guide-section-link" href="/agencies">
          Browse agencies <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>

      {agenciesQuery.isLoading ? (
        <p className="suburb-guide-agencies__status" role="status">
          Loading agencies serving {suburbName}…
        </p>
      ) : agenciesQuery.isError ? (
        <p className="suburb-guide-agencies__status" role="alert">
          Agencies serving {suburbName} could not be loaded right now.{' '}
          <button
            type="button"
            onClick={() => void agenciesQuery.refetch?.()}
            className="font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      ) : agencies.length === 0 ? (
        <p className="suburb-guide-agencies__status">
          No verified agency currently covers {suburbName} through declared service areas or current
          listed agents. Agencies working in this area can build their public presence here.
        </p>
      ) : (
        <ul className="suburb-guide-agencies__list">
          {agencies.map(agency => (
            <li key={agency.id}>
              <span className="suburb-guide-agencies__logo">
                {agency.logoUrl ? (
                  <img src={agency.logoUrl} alt="" loading="lazy" />
                ) : (
                  <Building2 size={16} aria-hidden="true" />
                )}
              </span>
              <span className="suburb-guide-agencies__copy">
                <strong>
                  <Link
                    href={`/agencies/${encodeURIComponent(agency.slug)}`}
                    className="text-inherit underline-offset-2 hover:underline"
                  >
                    {agency.name}
                  </Link>
                </strong>
                <span>
                  {agency.agentCount === 1
                    ? '1 listed agent'
                    : `${agency.agentCount.toLocaleString('en-ZA')} listed agents`}
                  {agency.coverageSource === 'agency_declared'
                    ? ' · agency-declared service area'
                    : ' · agent-listed coverage'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="suburb-guide-agencies__cta-row">
        <Link href="/agencies">
          Discover agencies across South Africa <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      <aside
        className="suburb-guide-professionals__profile-cta"
        aria-label={`For agencies serving ${suburbName}`}
      >
        <span className="suburb-guide-professionals__profile-cta-icon">
          <Megaphone size={18} aria-hidden="true" />
        </span>
        <div className="suburb-guide-professionals__profile-cta-copy">
          <p className="suburb-guide-professionals__profile-cta-eyebrow">
            FOR AGENCIES SERVING {suburbName.toUpperCase()}
          </p>
          <h3>Grow your agency presence in {suburbName}</h3>
          <p>
            Explore agency options on Property Listify and find out how your team can reach people
            researching this area.
          </p>
        </div>
        <div className="suburb-guide-professionals__profile-cta-actions">
          <Link href="/advertise/sell/agencies">
            Feature your agency <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link href="/contact?area=agency_operations&topic=agency-workspace">Ask about setup</Link>
        </div>
      </aside>
    </section>
  );
}
