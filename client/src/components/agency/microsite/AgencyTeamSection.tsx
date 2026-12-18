import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import type {
  AgencyPublicProfileDto,
  AgencyTeamMemberDto,
} from '../../../../../server/services/agencyPublicProfileService';
import {
  memberAreaShortLabels,
  teamMemberInitials,
  teamMemberName,
  teamRoleLabel,
} from '@/lib/agencyMicrosite';

function MemberPortrait({ member }: { member: AgencyTeamMemberDto }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [member.profileImage]);
  const name = teamMemberName(member);
  if (!member.profileImage || failed) {
    return (
      <span className="ams-member-initials" aria-hidden="true">
        {teamMemberInitials(member)}
      </span>
    );
  }
  return (
    <img src={member.profileImage} alt={name} loading="lazy" onError={() => setFailed(true)} />
  );
}

export function AgencyTeamSection({ profile }: { profile: AgencyPublicProfileDto }) {
  const team = profile.team ?? [];
  if (team.length === 0) return null;

  return (
    <section className="ams-section ams-team" id="team" aria-labelledby="ams-team-heading">
      <div className="ams-container">
        <div className="ams-sec-head">
          <div>
            <p className="ams-kicker">Our people</p>
            <h2 id="ams-team-heading">
              Meet your local <em>property experts.</em>
            </h2>
          </div>
          <p className="ams-lede">
            {team.length} {team.length === 1 ? 'property professional' : 'property professionals'}{' '}
            currently representing {profile.name} on Property Listify.
          </p>
        </div>

        <div className="ams-team-grid">
          {team.map(member => {
            const name = teamMemberName(member);
            const agentHref = `/agents/${encodeURIComponent(member.slug)}`;
            const areas = memberAreaShortLabels(member, 2);
            const specialisation = member.specialization?.trim();
            return (
              <article key={member.id} className="ams-member" data-testid="agency-team-member">
                <Link
                  href={agentHref}
                  className="ams-member-media"
                  aria-label={`View ${name}’s agent profile`}
                >
                  <MemberPortrait member={member} />
                </Link>
                <div className="ams-member-body">
                  <p className="ams-member-role">{teamRoleLabel(member.role)}</p>
                  <h3 className="ams-member-name">
                    <Link href={agentHref}>{name}</Link>
                  </h3>
                  {specialisation && <p className="ams-member-spec">{specialisation}</p>}
                  {areas.length > 0 && <p className="ams-member-areas">{areas.join(' · ')}</p>}
                  <Link href={agentHref} className="ams-member-link">
                    View profile <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
