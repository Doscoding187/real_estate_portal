import { describe, expect, it } from 'vitest';

import { getPublicPropertyMarketFact, toPublicPropertyDetailDto } from '../publicPropertyDto';

describe('publicPropertyDto', () => {
  it('projects market facts from the same normalized public pricing contract', () => {
    const resolution = (property: Record<string, unknown>) =>
      ({ property, images: [], media: [], authority: 'approved_listing' }) as any;

    expect(
      getPublicPropertyMarketFact(
        resolution({
          id: 501,
          listingType: 'sale',
          propertyType: 'apartment',
          price: 1_000_000,
          bedrooms: 2,
          propertyDetails: {
            pricingContract: { version: 1, intent: 'sale', askingPrice: 1_250_000 },
          },
        }),
      ),
    ).toEqual({
      transactionType: 'sale',
      propertyType: 'apartment',
      bedrooms: 2,
      price: 1_250_000,
    });

    expect(
      getPublicPropertyMarketFact(
        resolution({
          id: 502,
          listingType: 'rent',
          propertyType: 'house',
          price: 18_000,
          bedrooms: null,
          propertyDetails: {
            pricingContract: { version: 1, intent: 'rent', monthlyRent: 21_000 },
          },
        }),
      ),
    ).toEqual({
      transactionType: 'rent',
      propertyType: 'house',
      bedrooms: null,
      price: 21_000,
    });
  });

  it('publishes buyer facts and explicit identity without source, owner or custody evidence', () => {
    const result = toPublicPropertyDetailDto({
      authority: 'approved_listing',
      publicAuthority: 'public_property_eligibility',
      sourceListingId: 9001,
      custody: {
        leadCustody: 'verified_customer_recipient',
        recipientType: 'agent',
        recipientId: 33,
        agentId: 33,
        agencyId: 44,
        route: 'direct',
        supplyOrigin: 'customer_managed',
      },
      publicIdentity: {
        role: 'agent',
        provenance: 'agent',
        name: 'Jane Agent',
        organizationName: 'Canonical Realty',
        organizationSlug: 'canonical-realty',
        agentId: 33,
        agencyId: 44,
      },
      property: {
        id: 501,
        title: 'Approved home',
        description: 'Buyer-safe description',
        price: 2_500_000,
        listingType: 'sale',
        propertyType: 'house',
        publicAddress: 'Fourways, Johannesburg, Gauteng',
        publicLatitude: '-26.0100',
        publicLongitude: '28.0100',
        publicLocationPrecision: 'approximate',
        city: 'Johannesburg',
        ownerId: 100,
        agentId: 33,
        sourceListingId: 9001,
        cataloguePublisherId: 55,
        status: 'published',
        views: 99,
        enquiries: 12,
        developerBrand: {
          id: 8,
          brandName: 'Public Developer',
          logoUrl: 'https://cdn.example.com/logo.png',
          internalNotes: 'do not publish',
          ownerId: 404,
        },
        propertyDetails: {
          bedrooms: 3,
          privateAddress: { unitNumber: '4' },
          ownerId: 100,
          leadCustody: 'verified_customer_recipient',
          internalWorkflowNote: 'Contact owner before publishing',
          corePropertyInformation: {
            version: 1,
            bedrooms: { status: 'known', value: 3, internalWorkflowNote: 'not public' },
            bathrooms: { status: 'known', value: 2 },
            internalWorkflowNote: 'not public',
          },
          featuresContext: {
            version: 1,
            spaces: ['garden'],
            context: { setting: 'estate', internalWorkflowNote: 'not public' },
            utilities: { electricitySupply: 'municipal', internalWorkflowNote: 'not public' },
            security: { status: 'known', features: ['access_control'], alarmCode: '1234' },
            highlights: ['natural_light'],
            customFeatures: ['Fireplace'],
            customHighlights: ['North-facing garden'],
            internalWorkflowNote: 'not public',
          },
          pricingContract: {
            version: 1,
            intent: 'sale',
            askingPrice: 2_500_000,
            negotiability: 'negotiable',
            recurringCosts: {
              ratesAndTaxes: {
                status: 'known',
                amount: 1_750,
                cadence: 'monthly',
                internalWorkflowNote: 'not public',
              },
              internalReserve: { status: 'known', amount: 900 },
            },
            internalWorkflowNote: 'not public',
          },
        },
      },
      images: [
        {
          id: 1,
          propertyId: 501,
          imageUrl: 'https://cdn.example.com/home.jpg',
          originalUrl: 'private/source/key.jpg',
          isPrimary: 1,
          displayOrder: 0,
        },
      ],
      media: [
        {
          id: 1,
          listingId: 9001,
          url: 'https://cdn.example.com/home.jpg',
          originalUrl: 'private/source/key.jpg',
          processingStatus: 'completed',
          mediaType: 'image',
          isPrimary: 1,
          displayOrder: 0,
        },
      ],
    } as Parameters<typeof toPublicPropertyDetailDto>[0]);

    expect(result.property).toMatchObject({
      id: 501,
      title: 'Approved home',
      propertyDetails: {
        bedrooms: 3,
        bathrooms: 2,
        corePropertyInformation: {
          version: 1,
          bedrooms: { status: 'known', value: 3 },
          bathrooms: { status: 'known', value: 2 },
        },
        featuresContext: {
          version: 1,
          spaces: ['garden'],
          context: { setting: 'estate' },
          utilities: { electricitySupply: 'municipal' },
          security: { status: 'known', features: ['access_control'] },
          highlights: ['natural_light'],
          customFeatures: ['Fireplace'],
          customHighlights: ['North-facing garden'],
        },
        pricingContract: {
          version: 1,
          intent: 'sale',
          askingPrice: 2_500_000,
          negotiability: 'negotiable',
          recurringCosts: {
            ratesAndTaxes: {
              status: 'known',
              amount: 1_750,
              cadence: 'monthly',
              provenance: 'advertiser',
            },
          },
        },
      },
      pricingContract: {
        version: 1,
        intent: 'sale',
        askingPrice: 2_500_000,
        negotiability: 'negotiable',
      },
      publicIdentity: {
        role: 'agent',
        organizationName: 'Canonical Realty',
        organizationSlug: 'canonical-realty',
        agentId: 33,
        agencyId: 44,
      },
      developerBrand: {
        id: 8,
        brandName: 'Public Developer',
        logoUrl: 'https://cdn.example.com/logo.png',
      },
    });
    expect(result.images[0]).toEqual({
      id: 1,
      imageUrl: 'https://cdn.example.com/home.jpg',
      url: 'https://cdn.example.com/home.jpg',
      isPrimary: 1,
      displayOrder: 0,
      mediaType: 'image',
    });
    expect(result.property.detailPresentation).toMatchObject({
      version: 4,
      listingIntent: 'sale',
      price: {
        label: 'Asking price',
        supportingText: 'Price negotiable',
      },
      buyerChecks: expect.arrayContaining([
        expect.objectContaining({
          key: 'electricity',
          label: 'Electricity',
          value: 'Municipal',
          status: 'known',
        }),
        expect.objectContaining({
          key: 'security',
          value: 'Access control',
          status: 'known',
        }),
      ]),
      runningCosts: expect.arrayContaining([
        expect.objectContaining({
          key: 'rates-and-taxes',
          label: 'Rates & taxes',
          status: 'known',
        }),
      ]),
      featureGroups: expect.arrayContaining([
        expect.objectContaining({
          key: 'outdoor',
          items: expect.arrayContaining([expect.objectContaining({ label: 'Garden' })]),
        }),
      ]),
      propertyContext: expect.arrayContaining([
        expect.objectContaining({ key: 'property-type', value: 'House' }),
      ]),
      location: {
        label: 'Fourways, Johannesburg, Gauteng',
        precision: 'approximate',
        precisionLabel: 'Approximate area location',
        description: "The marker represents the public area, not the property's exact position.",
        coordinates: { latitude: -26.01, longitude: 28.01 },
        mapsUrl: expect.stringContaining('query=-26.01%2C28.01'),
      },
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('sourceListingId');
    expect(serialized).not.toContain('ownerId');
    expect(serialized).not.toContain('leadCustody');
    expect(serialized).not.toContain('recipientId');
    expect(serialized).not.toContain('privateAddress');
    expect(serialized).not.toContain('originalUrl');
    expect(serialized).not.toContain('processingStatus');
    expect(serialized).not.toContain('internalNotes');
    expect(serialized).not.toContain('internalWorkflowNote');
    expect(serialized).not.toContain('alarmCode');
    expect(serialized).not.toContain('internalReserve');
    expect(serialized).not.toContain('"views"');
    expect(serialized).not.toContain('"enquiries"');
  });

  it('publishes only the versioned rental terms contract', () => {
    const result = toPublicPropertyDetailDto({
      authority: 'approved_listing',
      publicAuthority: 'public_property_eligibility',
      sourceListingId: 9002,
      custody: {
        leadCustody: 'verified_customer_recipient',
        recipientType: 'agent',
        recipientId: 33,
        agentId: 33,
        agencyId: 44,
        route: 'direct',
        supplyOrigin: 'customer_managed',
      },
      publicIdentity: {
        role: 'agent',
        provenance: 'agent',
        name: 'Jane Agent',
        agentId: 33,
      },
      property: {
        id: 502,
        title: 'Approved rental',
        description: 'A tenant-safe rental description',
        price: 18_500,
        listingType: 'rent',
        propertyType: 'apartment',
        city: 'Johannesburg',
        province: 'Gauteng',
        propertyDetails: {
          corePropertyInformation: {
            version: 1,
            bedrooms: { status: 'known', value: 2 },
            bathrooms: { status: 'known', value: 1 },
            internalArea: { status: 'known', valueM2: 78, unit: 'm2' },
          },
          featuresContext: {
            version: 1,
            spaces: [],
            context: {},
            utilities: {},
            security: { status: 'unknown', features: [] },
            highlights: [],
            customFeatures: [],
            customHighlights: [],
          },
          rentalTerms: {
            version: 1,
            availability: { status: 'available_from', date: '2026-10-01' },
            lease: { status: 'fixed_term', minimumMonths: 12 },
            utilities: 'included',
            furnishing: 'furnished',
            privateWorkflowNote: 'do not publish',
          },
          // Retired fields deliberately cannot become public rental facts.
          leaseTerms: 'six months',
          availableFrom: '2020-01-01',
          utilitiesIncluded: false,
        },
      },
      images: [],
      media: [],
    } as Parameters<typeof toPublicPropertyDetailDto>[0]);

    expect(result.property.propertyDetails).toMatchObject({
      rentalTerms: {
        version: 1,
        availability: { status: 'available_from', date: '2026-10-01' },
        lease: { status: 'fixed_term', minimumMonths: 12 },
        utilities: 'included',
        furnishing: 'furnished',
      },
    });
    expect(result.property.detailPresentation.rentalEssentials).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'availability', value: 'From 01 Oct 2026' }),
        expect.objectContaining({ key: 'utilities', value: 'Included in rent' }),
      ]),
    );
    const serialized = JSON.stringify(result.property.propertyDetails);
    expect(serialized).not.toContain('privateWorkflowNote');
    expect(serialized).not.toContain('leaseTerms');
    expect(serialized).not.toContain('availableFrom');
    expect(serialized).not.toContain('utilitiesIncluded');
  });
});
