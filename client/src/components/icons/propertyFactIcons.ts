import {
  Bath,
  BedDouble,
  Building,
  Building2,
  CarFront,
  Flag,
  House,
  LandPlot,
  Leaf,
  Mountain,
  Rows3,
  Shield,
  Trees,
  Users,
} from 'lucide-react';

/** One icon per property fact, shared by authoring, inventory and public views. */
export const PROPERTY_FACT_ICONS = Object.freeze({
  residentialSize: House,
  landSize: LandPlot,
  bedrooms: BedDouble,
  bathrooms: Bath,
  parking: CarFront,
});

/**
 * Development property-offering icons (homepage rail; reusable by the
 * developments directory, development details and search filters).
 */
export const DEVELOPMENT_OFFERING_ICONS = Object.freeze({
  apartments: Building,
  houses: House,
  townhouses: Rows3,
  duplexes: Building2,
});

/** Development classification badge icons (homepage rail; reusable elsewhere). */
export const DEVELOPMENT_CLASSIFICATION_ICONS = Object.freeze({
  securityEstate: Shield,
  lifestyleEstate: Trees,
  ecoEstate: Leaf,
  golfEstate: Flag,
  countryEstate: Mountain,
  residentialComplex: Building2,
  retirementVillage: Users,
});
