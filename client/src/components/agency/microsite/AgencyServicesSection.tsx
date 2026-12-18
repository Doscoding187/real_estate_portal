import { ArrowRight } from 'lucide-react';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import {
  agencyServiceDescription,
  buildLandlordAcquisitionPanel,
  buildSellerAcquisitionPanel,
  type AgencyAcquisitionPanel,
  type AgencyEnquiryIntent,
} from '@/lib/agencyMicrosite';

type AgencyServicesSectionProps = {
  profile: AgencyPublicProfileDto;
  sellerImage: string | null;
  landlordImage: string | null;
  onEnquire: (intent: AgencyEnquiryIntent) => void;
};

function AcquisitionCard({
  panel,
  image,
  onEnquire,
}: {
  panel: AgencyAcquisitionPanel;
  image: string | null;
  onEnquire: (intent: AgencyEnquiryIntent) => void;
}) {
  return (
    <article className={`ams-acq${image ? '' : ' no-image'}`}>
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          onError={event => {
            event.currentTarget.style.visibility = 'hidden';
          }}
        />
      ) : (
        <div className="ams-acq-fallback" aria-hidden="true" />
      )}
      <div className="ams-acq-body">
        <p className="ams-acq-kicker">{panel.kicker}</p>
        <h3>{panel.title}</h3>
        <p>{panel.copy}</p>
        <button
          type="button"
          className="ams-btn ams-btn-cream ams-btn-sm"
          onClick={() => onEnquire(panel.intent)}
        >
          {panel.ctaLabel} <span aria-hidden="true">→</span>
        </button>
      </div>
    </article>
  );
}

export function AgencyServicesSection({
  profile,
  sellerImage,
  landlordImage,
  onEnquire,
}: AgencyServicesSectionProps) {
  const services = profile.services ?? [];
  const specialisations = profile.propertySpecialisations ?? [];
  if (services.length === 0 && specialisations.length === 0) return null;

  const sellerPanel = buildSellerAcquisitionPanel(profile);
  const landlordPanel = buildLandlordAcquisitionPanel(profile);
  const panels = [sellerPanel, landlordPanel].filter((panel): panel is AgencyAcquisitionPanel =>
    Boolean(panel),
  );

  return (
    <section
      className="ams-section ams-services"
      id="services"
      aria-labelledby="ams-services-heading"
    >
      <div className="ams-container">
        <div className="ams-sec-head">
          <div>
            <p className="ams-kicker">How we can help</p>
            <h2 id="ams-services-heading">
              Expertise for every
              <br />
              <em>property journey.</em>
            </h2>
          </div>
          <p className="ams-lede">
            {services.length > 0
              ? 'Selling, letting, renting or simply curious about your home’s value — every conversation starts the same way: with listening, and with honest advice.'
              : `${profile.name} has declared the property specialisations below.`}
          </p>
        </div>

        {services.length > 0 && (
          <div className="ams-svc-list">
            {services.map((service, index) => (
              <a key={service.key} className="ams-svc-row" href="#contact">
                <span className="ams-svc-num">{String(index + 1).padStart(2, '0')}</span>
                <h3 className="ams-svc-title">{service.label}</h3>
                <p className="ams-svc-desc">{agencyServiceDescription(service.key)}</p>
                <ArrowRight className="ams-svc-arrow" size={19} aria-hidden="true" />
              </a>
            ))}
          </div>
        )}

        {panels.length > 0 && (
          <div className={`ams-acq-band${panels.length === 1 ? ' is-single' : ''}`}>
            {panels.map(panel => (
              <AcquisitionCard
                key={panel.kicker}
                panel={panel}
                image={panel === sellerPanel ? sellerImage : landlordImage}
                onEnquire={onEnquire}
              />
            ))}
          </div>
        )}

        {specialisations.length > 0 && (
          <>
            <div className="ams-specialisations">
              <span className="ams-specialisations-label">Specialises in</span>
              <div className="ams-specialisations-list">
                {specialisations.map(specialisation => (
                  <span key={specialisation.key} className="ams-specialisation">
                    {specialisation.label}
                  </span>
                ))}
              </div>
            </div>
            <p className="ams-svc-note">
              Services and specialisations are declared by {profile.name} and are not independently
              verified credentials.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
