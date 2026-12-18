// @ts-nocheck
import { lazy, Suspense } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/NotFound';
import { AgentListingAccessGate } from './components/agent/AgentListingAccessGate';
import { Route, Switch, Redirect, useLocation } from 'wouter';
import ErrorBoundary from './components/ErrorBoundary';
import { ThemeProvider } from './contexts/ThemeContext';
import { BrandingProvider } from './contexts/BrandingContext';
import { ComparisonProvider } from './contexts/ComparisonContext';
import { ComparisonBar } from './components/ComparisonBar';
import { GuestActivityProvider } from './contexts/GuestActivityContext';
import { useGuestDataMigration } from './hooks/useGuestDataMigration';
import { useKeyboardMode } from './hooks/useKeyboardMode';
import { SkipToContent } from './components/ui/SkipToContent';
import '@/styles/keyboard-navigation.css';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ADMIN_DASHBOARD_ROUTES } from '@/pages/admin/adminRouteRegistry';
import { LandPublicLayout } from './components/land/LandPublicLayout';
import { DistributionPartnerIdentityGate } from '@/components/referral/DistributionPartnerIdentityGate';
import { isLandPublicDiscoveryAvailable, isLandVerticalAvailable } from '@shared/landLaunchPolicy';

// Eager Imports (Critical Path)
import Home from './pages/Home';
import { HeldJourneyGate } from './pages/JourneyHeldPage';
import { ApiAvailabilityGate } from './components/ApiAvailabilityBoundary';
import JourneyComingSoonPage from './pages/JourneyComingSoonPage';
import { RequireRole } from '@/components/RequireRole';
import AgencySetupAccountBoundary from '@/components/AgencySetupAccountBoundary';

// Stable element identity so RequireRole's effect does not re-run per render.
const AGENCY_SETUP_ROLE_MISMATCH_FALLBACK = <AgencySetupAccountBoundary />;

// Lazy Imports (Code Split)
const PropertyDetail = lazy(() => import('./pages/PropertyDetail'));
const Favorites = lazy(() => import('./pages/Favorites'));
const Agents = lazy(() => import('./pages/Agents'));
const Agencies = lazy(() => import('./pages/Agencies'));
const AgencyMicrosite = lazy(() => import('./pages/AgencyMicrosite'));
const AgencyDiscoverySettingsPreview = lazy(
  () => import('./pages/AgencyDiscoverySettingsPreview'),
);
const AgentPublicProfile = lazy(() => import('./pages/AgentPublicProfile'));
const AgentMicrosite = lazy(() => import('./pages/AgentMicrosite'));
const CountryDiscoveryPage = lazy(() => import('./pages/CountryDiscoveryPage'));
const CanonicalPlacePage = lazy(() => import('./pages/CanonicalPlacePage'));
const SmartDashboardRedirect = lazy(() => import('./components/SmartDashboardRedirect'));
const Login = lazy(() => import('./pages/Login'));
const FounderLogin = lazy(() => import('./pages/FounderLogin'));

const AgencyDashboard = lazy(() => import('./pages/agency/AgencyDashboard'));
const AgentDashboard = lazy(() => import('./pages/AgentDashboard'));
const AgentListings = lazy(() => import('./pages/agent/AgentListings'));
const AgentLeads = lazy(() => import('./pages/AgentLeads'));
const AgentCanvassing = lazy(() => import('./pages/agent/AgentCanvassing'));
const AgentMarketingHub = lazy(() => import('./pages/agent/AgentMarketingHub'));
const AgentAdvertising = lazy(() => import('./pages/agent/AgentAdvertising'));
const AgentEarnings = lazy(() => import('./pages/agent/AgentEarnings'));
const AgentReferrals = lazy(() => import('./pages/agent/AgentReferrals'));
const AgentAnalytics = lazy(() => import('./pages/AgentAnalytics'));
const AgentProductivity = lazy(() => import('./pages/agent/AgentProductivity'));
const AgentTrainingSupport = lazy(() => import('./pages/agent/AgentTrainingSupport'));
const AgentSettings = lazy(() => import('./pages/AgentSettings'));
const AgentSetup = lazy(() => import('./pages/AgentSetup'));
const AgentPackageSelection = lazy(() => import('./pages/agent/AgentPackageSelection'));
const LandDeferred = lazy(() => import('./pages/LandDeferred'));
const LandAuthoringWorkspace = lazy(() => import('./pages/agent/LandAuthoringWorkspace'));
const LandReviewWorkspace = lazy(() => import('./pages/admin/LandReviewWorkspace'));
const PlotsAndLand = lazy(() => import('./pages/PlotsAndLand'));
const LandDetail = lazy(() => import('./pages/LandDetail'));
const AcceptInvitation = lazy(() => import('./pages/AcceptInvitation'));
const ExploreFeed = lazy(() => import('./pages/ExploreFeed'));
const ExploreHome = lazy(() => import('./pages/ExploreHome'));
const ExploreShorts = lazy(() => import('./pages/ExploreShorts'));
const ExploreMap = lazy(() => import('./pages/ExploreMap'));
const OnboardingSuccess = lazy(() => import('./pages/OnboardingSuccess'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const SetPassword = lazy(() => import('./pages/SetPassword'));
const ActivationComplete = lazy(() => import('./pages/ActivationComplete'));
const SavedSearchManagePage = lazy(() => import('./pages/SavedSearchManagePage'));
const ServicesHomePage = lazy(() => import('./pages/services/ServicesHomePage'));
const ServicesCategoryPage = lazy(() => import('./pages/services/ServicesCategoryPage'));
const ServicesGuidesPage = lazy(() => import('./pages/services/ServicesGuidesPage'));
const ServiceGuidePage = lazy(() => import('./pages/services/ServiceGuidePage'));
const ServicesRequestPage = lazy(() => import('./pages/services/ServicesRequestPage'));
const ServicesResultsPage = lazy(() => import('./pages/services/ServicesResultsPage'));
const ServiceProviderProfilePage = lazy(
  () => import('./pages/services/ServiceProviderProfilePage'),
);
const ProviderServiceDetailPage = lazy(() => import('./pages/services/ProviderServiceDetailPage'));
const ServiceProviderReviewsPage = lazy(
  () => import('./pages/services/ServiceProviderReviewsPage'),
);
const NavLandingPage = lazy(() => import('./pages/NavLandingPage'));
const AssistedOnboardingRequestPage = lazy(() => import('./pages/AssistedOnboardingRequestPage'));
const ProDashboardPage = lazy(() => import('./pages/pro/ProDashboardPage'));
const ProviderOnboardingWizard = lazy(() =>
  import('./features/services/onboarding/ProviderOnboardingWizard').then(m => ({
    default: m.ProviderOnboardingWizard,
  })),
);

const SuperAdminDashboard = lazy(() => import('@/pages/admin/SuperAdminDashboard'));
const AdminPropertyReview = lazy(() => import('./pages/admin/AdminPropertyReview'));
const SharedLivingReviewWorkspace = lazy(() => import('./pages/admin/SharedLivingReviewWorkspace'));
const FarmsAndSmallholdings = lazy(() => import('./pages/FarmsAndSmallholdings'));
const CommercialOffice = lazy(() => import('./pages/CommercialOffice'));
const SharedLiving = lazy(() => import('./pages/SharedLiving'));
const SharedLivingDetail = lazy(() => import('./pages/SharedLivingDetail'));
const SharedLivingListingPreview = lazy(() => import('./pages/SharedLivingListingPreview'));
const SharedLivingThread = lazy(() => import('./pages/SharedLivingThread'));
const SharedLivingLister = lazy(() => import('./pages/SharedLivingLister'));
const CommercialOfficeDetail = lazy(() => import('./pages/CommercialOfficeDetail'));
const CommercialOfficeAuthoringWorkspace = lazy(
  () => import('./pages/agent/CommercialOfficeAuthoringWorkspace'),
);
const CommercialInventory = lazy(() => import('./pages/agent/CommercialInventory'));

// Import new role-based dashboards
const UserDashboard = lazy(() => import('./pages/UserDashboard'));

// Lovable Integration Hub
const LovableIntegrationHub = lazy(() => import('./pages/LovableIntegrationHub'));

// Import the new Listing Wizard
const ListingWizard = lazy(() => import('./components/listing-wizard/ListingWizard'));

const DevelopmentsDemo = lazy(() => import('./pages/DevelopmentsDemo'));
const DevelopmentDetail = lazy(() => import('./pages/DevelopmentDetail'));
const DevelopmentUnitDetailPage = lazy(() => import('./pages/DevelopmentUnitDetailPage'));
const DevelopmentQualificationPage = lazy(() => import('./pages/DevelopmentQualificationPage'));
const AgencyOnboarding = lazy(() => import('./pages/AgencyOnboarding'));
const DeveloperSetupWizardEnhanced = lazy(
  () => import('./components/developer/DeveloperSetupWizardEnhanced'),
);

// Import Developer Dashboard Pages
const BillboardCampaignsPage = lazy(() => import('./pages/BillboardCampaignsPage'));
const SubscriptionPlans = lazy(() => import('./pages/SubscriptionPlans'));
// Import Developer Layout directly for specific tab routing
const DeveloperRouteBoundary = lazy(() =>
  import('./pages/DeveloperRoutes').then(module => ({
    default: module.DeveloperRouteBoundary,
  })),
);
// Import MyDrafts removed to prevent circular dependency with DeveloperLayout's lazy load
const DeveloperDirectoryPage = lazy(() => import('./pages/DeveloperDirectoryPage'));
const DeveloperPublisherPage = lazy(() => import('./pages/DeveloperPublisherPage'));

// Import Comparison Page
const CompareProperties = lazy(() => import('./pages/CompareProperties'));
const AdvertiseWithUs = lazy(() => import('./pages/AdvertiseWithUs'));
const AdvertisePartnerPreviewPage = lazy(() => import('./pages/AdvertisePartnerPreviewPage'));
const AdvertiseAgentJourneyPreviewPage = lazy(
  () => import('./pages/AdvertiseAgentJourneyPreviewPage'),
);
const AdvertiseAgencyJourneyPreviewPage = lazy(
  () => import('./pages/AdvertiseAgencyJourneyPreviewPage'),
);
const AdvertiseSellPage = lazy(() => import('./pages/advertise/AdvertiseSellPage'));
const AdvertiseFinancePage = lazy(() => import('./pages/advertise/AdvertiseFinancePage'));
const AdvertiseServicesPage = lazy(() => import('./pages/advertise/AdvertiseServicesPage'));
const AgentFunnelPage = lazy(() => import('./pages/advertise/AgentFunnelPage'));
const DeveloperFunnelPage = lazy(() => import('./pages/advertise/DeveloperFunnelPage'));
const BankFunnelPage = lazy(() => import('./pages/advertise/BankFunnelPage'));
const OriginatorFunnelPage = lazy(() => import('./pages/advertise/OriginatorFunnelPage'));
const AgencyProductLandingPage = lazy(() => import('./pages/advertise/AgencyProductLandingPage'));
const BookStrategy = lazy(() => import('./pages/BookStrategy'));
const RoleSelection = lazy(() => import('./pages/RoleSelection'));
const RegistrationSuccess = lazy(() => import('./pages/RegistrationSuccess'));
const DistributionManagerDashboard = lazy(
  () => import('./pages/distribution/DistributionManagerDashboard'),
);
const SelectedTeamLeadQueuePage = lazy(
  () => import('./pages/distribution/SelectedTeamLeadQueuePage'),
);
const ManagerDevelopmentOpsPage = lazy(
  () => import('./pages/distribution/ManagerDevelopmentOpsPage'),
);
const ManagerDevelopmentDealsPage = lazy(
  () => import('./pages/distribution/ManagerDevelopmentDealsPage'),
);
const ManagerDealChecklistPage = lazy(
  () => import('./pages/distribution/ManagerDealChecklistPage'),
);
const PartnerDashboardPage = lazy(() => import('./pages/distribution/PartnerDashboardPage'));
const PartnerHowItWorksPage = lazy(() => import('./pages/distribution/PartnerHowItWorksPage'));
const PartnerSubmitReferralPage = lazy(
  () => import('./pages/distribution/PartnerSubmitReferralPage'),
);
const PartnerMyReferralsPage = lazy(() => import('./pages/distribution/PartnerMyReferralsPage'));
const PartnerReferralDetailPage = lazy(
  () => import('./pages/distribution/PartnerReferralDetailPage'),
);
const PartnerCommissionsPage = lazy(() => import('./pages/distribution/PartnerCommissionsPage'));
const PartnerReferralAcceleratorPage = lazy(
  () => import('./pages/distribution/PartnerReferralAcceleratorPage'),
);
const PartnerDevelopmentsPage = lazy(() => import('./pages/distribution/PartnerDevelopmentsPage'));
const PartnerProspectCheckFitPage = lazy(
  () => import('./pages/distribution/PartnerProspectCheckFitPage'),
);
const ManagerInviteOnboardingPage = lazy(
  () => import('./pages/distribution/ManagerInviteOnboardingPage'),
);
const DistributionNetworkPublicPage = lazy(
  () => import('./pages/distribution/DistributionNetworkPublicPage'),
);
const DistributionReferralApplyPage = lazy(
  () => import('./pages/distribution/DistributionReferralApplyPage'),
);

// Import SearchResults page for SEO-friendly URLs
const SearchResults = lazy(() => import('./pages/SearchResults'));

export function Router() {
  // Auto-migrate guest data on login
  useGuestDataMigration();

  // Enable keyboard navigation mode detection
  useKeyboardMode();
  const [pathname] = useLocation();

  // make sure to consider if you need authentication for certain routes
  return (
    <ApiAvailabilityGate pathname={pathname}>
      <>
      <nav aria-label="Skip navigation">
        <SkipToContent targetId="main-content" />
      </nav>
      {/* Route-based Code Splitting */}
      <Suspense
        fallback={
          <div className="flex min-h-[50vh] items-center justify-center">
            <LoadingSpinner size="xl" variant="primary" label="Loading content..." />
          </div>
        }
      >
        <Switch>
          <Route path={'/'} component={Home} />

          {/* ============================================================== */}
          {/* 1. EXPLICIT PRODUCT AND DETAIL ROUTES                          */}
          {/* ============================================================== */}

          {/* ============================================================== */}
          {/* 1A. DEVELOPER DASHBOARD ROUTES                                */}
          {/* All /developer/* routes are handled by DeveloperRoutes         */}
          {/* ============================================================== */}

          <Route path="/developer/setup">
            <RequireRole role="property_developer">
              <DeveloperSetupWizardEnhanced />
            </RequireRole>
          </Route>
          <Route path="/developer/success">
            <Redirect to="/developer/dashboard?setup=complete" />
          </Route>

          {/* Resolve public brand slugs before entering the authenticated developer workspace. */}
          <Route path="/developer/developments/:developmentId" component={DeveloperRouteBoundary} />
          {/* `:rest*` matches a single segment, so deeper workspace paths need their own entry. */}
          <Route path="/developer/advertising/:rest*" component={DeveloperRouteBoundary} />
          <Route path="/developer/:rest*" component={DeveloperRouteBoundary} />

          {/* Developer Brand Directory (public) */}
          <Route path="/developers">
            <HeldJourneyGate journey="developments">
              <DeveloperDirectoryPage />
            </HeldJourneyGate>
          </Route>
          {/* Governed public publisher projection - MUST be after all /developer/* routes */}
          <Route path="/developer/:slug">
            <HeldJourneyGate journey="developments">
              <DeveloperPublisherPage />
            </HeldJourneyGate>
          </Route>

          {/* ============================================================== */}
          {/* 1B. PUBLIC PRODUCT ROUTES                                      */}
          {/* ============================================================== */}

          {/* Admin review must precede the dynamic public Place route patterns. */}
          <Route path="/admin/login" component={FounderLogin} />
          <Route path="/admin/review/:id">
            <RequireRole role="super_admin" unauthenticatedAuthEntry="signin">
              <AdminPropertyReview />
            </RequireRole>
          </Route>
          <Route path="/admin/land-review">
            <RequireRole role="super_admin">
              {isLandVerticalAvailable() ? (
                <LandReviewWorkspace />
              ) : (
                <LandDeferred audience="reviewer" />
              )}
            </RequireRole>
          </Route>
          <Route path="/admin/shared-living-review">
            <RequireRole role="super_admin">
              <SharedLivingReviewWorkspace />
            </RequireRole>
          </Route>

          <Route path="/property/:id" component={PropertyDetail} />
          <Route path="/favorites" component={Favorites} />
          <Route path="/agents" component={Agents} />
          <Route path="/agent/dashboard">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentDashboard />
            </RequireRole>
          </Route>
          <Route path="/agent/listings">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListings />
            </RequireRole>
          </Route>
          <Route path="/agent/land/create">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListingAccessGate>
                {isLandVerticalAvailable() ? (
                  <LandAuthoringWorkspace />
                ) : (
                  <LandDeferred audience="author" />
                )}
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          <Route path="/agent/land/:listingId">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListingAccessGate>
                {isLandVerticalAvailable() ? (
                  <LandAuthoringWorkspace />
                ) : (
                  <LandDeferred audience="author" />
                )}
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          <Route path="/agent/commercial/create">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListingAccessGate>
                <CommercialOfficeAuthoringWorkspace />
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          <Route path="/agent/commercial">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListingAccessGate>
                <CommercialInventory />
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          <Route path="/agent/commercial/office/create">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentListingAccessGate>
                <CommercialOfficeAuthoringWorkspace />
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          <Route path="/agency/commercial/create">
            <RequireRole role="agency_admin">
              <CommercialOfficeAuthoringWorkspace />
            </RequireRole>
          </Route>
          <Route path="/agency/commercial">
            <RequireRole role="agency_admin">
              <CommercialInventory />
            </RequireRole>
          </Route>
          <Route path="/agent/leads">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentLeads />
            </RequireRole>
          </Route>
          <Route path="/agent/canvassing">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentCanvassing />
            </RequireRole>
          </Route>
          <Route path="/agent/marketing">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentMarketingHub />
            </RequireRole>
          </Route>
          {/* Both forms: wouter's `:rest*` does not match the bare path, so
              /agent/advertising would fall through to the public /agent/:id profile. */}
          <Route path="/agent/advertising">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentAdvertising />
            </RequireRole>
          </Route>
          <Route path="/agent/advertising/:rest*">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentAdvertising />
            </RequireRole>
          </Route>
          <Route path="/agent/earnings">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentEarnings />
            </RequireRole>
          </Route>
          <Route path="/agent/analytics">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentAnalytics />
            </RequireRole>
          </Route>
          <Route path="/agent/calendar">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <Redirect to="/agent/productivity?tab=calendar" />
            </RequireRole>
          </Route>
          <Route path="/agent/productivity">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentProductivity />
            </RequireRole>
          </Route>
          <Route path="/agent/training-support">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentTrainingSupport />
            </RequireRole>
          </Route>
          <Route path="/agent/settings">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentSettings />
            </RequireRole>
          </Route>
          <Route path="/agent/select-package">
            {/* Conversion entry: prospects without an account land on the
                register tab with the agent role preselected; returning agents
                switch to sign-in on the same surface. */}
            <RequireRole role="agent" unauthenticatedAuthEntry="register">
              <AgentPackageSelection />
            </RequireRole>
          </Route>
          <Route path="/agent/setup">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentSetup />
            </RequireRole>
          </Route>
          <Route path="/onboarding/agent-profile">
            <RequireRole role="agent">
              <AgentSetup />
            </RequireRole>
          </Route>
          <Route path="/agent/referrals">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <AgentReferrals />
            </RequireRole>
          </Route>
          <Route path="/agents/:slug/properties" component={AgentMicrosite} />
          <Route path="/a/:slug/properties" component={AgentMicrosite} />
          <Route path="/agents/:slug" component={AgentMicrosite} />
          <Route path="/a/:slug" component={AgentMicrosite} />
          <Route path="/agent/profile/:agentId" component={AgentPublicProfile} />
          <Route path="/agent/:id" component={AgentPublicProfile} />
          <Route path="/agencies" component={Agencies} />
          <Route path="/agencies/:slug/properties" component={AgencyMicrosite} />
          <Route path="/agencies/:slug" component={AgencyMicrosite} />
          <Route path="/agency/discovery-preview" component={AgencyDiscoverySettingsPreview} />

          {/* Route Handlers / Wizards */}
          <Route path="/listings/create">
            <RequireRole role={['agent', 'agency_admin']} unauthenticatedAuthEntry="register">
              <AgentListingAccessGate>
                <ListingWizard />
              </AgentListingAccessGate>
            </RequireRole>
          </Route>
          {/* Canonical Developments Root */}
          {/* Launch-held journeys render JourneyHeldPage; see LAUNCH_HELD_JOURNEYS */}
          <Route path="/new-developments">
            <HeldJourneyGate journey="developments">
              <DevelopmentsDemo />
            </HeldJourneyGate>
          </Route>
          <Route path="/commercial">
            <HeldJourneyGate journey="commercial">
              <CommercialOffice />
            </HeldJourneyGate>
          </Route>
          <Route path="/shared-living">
            <SharedLiving />
          </Route>
          <Route path="/student-accommodation">
            <SharedLiving studentMode />
          </Route>
          <Route path="/shared-living/listing-preview">
            <SharedLivingListingPreview />
          </Route>
          <Route path="/shared-living/list">
            <RequireRole role="agent" unauthenticatedAuthEntry="signin">
              <SharedLivingLister />
            </RequireRole>
          </Route>
          <Route path="/shared-living/preview/:slug">
            <SharedLivingDetail previewMode />
          </Route>
          <Route path="/shared-living/thread/:token">
            <SharedLivingThread />
          </Route>
          <Route path="/shared-living/:slug">
            <SharedLivingDetail />
          </Route>
          <Route path="/commercial/:slug">
            <HeldJourneyGate journey="commercial" detail>
              <CommercialOfficeDetail />
            </HeldJourneyGate>
          </Route>
          <Route path="/development/:slug/unit/:unitId">
            <HeldJourneyGate journey="developments">
              <DevelopmentUnitDetailPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/development/:slug/qualification">
            <HeldJourneyGate journey="developments">
              <DevelopmentQualificationPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/development/:slug">
            <HeldJourneyGate journey="developments">
              <DevelopmentDetail />
            </HeldJourneyGate>
          </Route>

          {/* NOTE: Developer routes moved to section 2A above legacy wildcards */}

          <Route path="/agency/setup">
            <RequireRole
              role="agency_admin"
              unauthenticatedAuthEntry="register"
              roleMismatchFallback={AGENCY_SETUP_ROLE_MISMATCH_FALLBACK}
            >
              <AgencyOnboarding />
            </RequireRole>
          </Route>
          <Route path="/agency/success" component={() => <RegistrationSuccess role="agency" />} />
          <Route path="/agent/success" component={() => <RegistrationSuccess role="agent" />} />

          {/* Explore routes */}
          <Route path="/explore/home">
            <Redirect to="/explore" />
          </Route>
          <Route path="/explore/shorts" component={ExploreShorts} />

          {/* New Explore Pages */}
          <Route path="/explore/discovery">
            <Redirect to="/explore/feed" />
          </Route>
          <Route path="/explore/map" component={ExploreMap} />

          {/* Legacy Feed */}
          <Route path="/explore/feed" component={ExploreFeed} />
          <Route path="/explore/@:handle/:slug">
            <Redirect to="/explore/feed" />
          </Route>

          {/* Explore Entry Rule (MUST be after the specific routes) */}
          <Route path="/explore">
            <ExploreHome />
          </Route>

          <Route path="/referrer/dashboard">
            <Redirect to="/distribution/partner/overview" />
          </Route>
          <Route path="/service/dashboard">
            <RequireRole role="service_provider">
              <ProDashboardPage />
            </RequireRole>
          </Route>
          <Route path="/service/profile">
            <RequireRole role="service_provider">
              <ProviderOnboardingWizard />
            </RequireRole>
          </Route>
          <Route path="/service">
            <Redirect to="/service/dashboard" />
          </Route>
          <Route path="/pro/dashboard">
            <Redirect to="/service/dashboard" />
          </Route>
          <Route path="/pro/profile">
            <Redirect to="/service/profile" />
          </Route>
          {/* Public Services discovery stays available; server-side publication rules govern supply. */}
          <Route path="/services/request/:category">
            <HeldJourneyGate journey="services">
              <ServicesRequestPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/results/:leadId">
            <HeldJourneyGate journey="services">
              <ServicesResultsPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/provider/:slug">
            <HeldJourneyGate journey="services">
              <ServiceProviderProfilePage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/provider/:slug/service/:service">
            <HeldJourneyGate journey="services">
              <ProviderServiceDetailPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/reviews/:providerId">
            <HeldJourneyGate journey="services">
              <ServiceProviderReviewsPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/guides/:slug">
            <HeldJourneyGate journey="services">
              <ServiceGuidePage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/guides">
            <HeldJourneyGate journey="services">
              <ServicesGuidesPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services/:category">
            <HeldJourneyGate journey="services">
              <ServicesCategoryPage />
            </HeldJourneyGate>
          </Route>
          <Route path="/services">
            <HeldJourneyGate journey="services">
              <ServicesHomePage />
            </HeldJourneyGate>
          </Route>

          {/* Thin SEO landing pages for non-listing engines */}
          <Route path="/insights/:slug" component={NavLandingPage} />
          <Route path="/guides/:slug" component={NavLandingPage} />
          <Route path="/tools/:slug" component={NavLandingPage} />
          <Route path="/legal/:slug" component={NavLandingPage} />
          <Route path="/support/:slug" component={NavLandingPage} />
          <Route path="/company/contact" component={AssistedOnboardingRequestPage} />
          <Route path="/company/:slug" component={NavLandingPage} />
          <Route path="/about" component={NavLandingPage} />
          <Route path="/contact" component={AssistedOnboardingRequestPage} />
          <Route path="/careers" component={NavLandingPage} />
          <Route path="/press" component={NavLandingPage} />
          <Route path="/partners" component={NavLandingPage} />
          <Route path="/help" component={NavLandingPage} />
          <Route path="/safety" component={NavLandingPage} />
          <Route path="/faq" component={NavLandingPage} />
          <Route path="/terms" component={NavLandingPage} />
          <Route path="/privacy" component={NavLandingPage} />
          <Route path="/cookies" component={NavLandingPage} />
          <Route path="/compliance" component={NavLandingPage} />
          <Route path="/compare" component={CompareProperties} />

          {/* Auth */}
          <Route path="/login" component={Login} />
          <Route path="/founder/login" component={FounderLogin} />
          <Route path="/forgot-password" component={ForgotPassword} />
          <Route path="/reset-password" component={ResetPassword} />
          <Route path="/set-password" component={SetPassword} />
          <Route path="/activation-complete" component={ActivationComplete} />
          <Route path="/saved-search/manage" component={SavedSearchManagePage} />
          <Route path="/accept-invitation" component={AcceptInvitation} />
          <Route path="/referral-upload/:token">
            <Redirect to="/distribution-network/apply" />
          </Route>
          <Route path="/get-started/referral">
            <Redirect to="/distribution-network/apply" />
          </Route>
          <Route path="/get-started/referrer">
            <Redirect to="/distribution-network/apply" />
          </Route>
          <Route path="/get-started/:role/confirmation">
            <Redirect to="/advertise/sell/agents" />
          </Route>
          <Route path="/get-started/:role">
            <Redirect to="/advertise/sell/agents" />
          </Route>
          <Route path="/get-started">
            <Redirect to="/advertise/sell/agents" />
          </Route>
          <Route path="/book-strategy" component={BookStrategy} />
          <Route path="/role-selection" component={RoleSelection} />
          <Route path="/advertise/sell/agents/onboarding">
            <Redirect to="/role-selection" />
          </Route>
          <Route path="/advertise/sell/agents" component={AgentFunnelPage} />
          <Route path="/advertise/sell/agencies" component={AgencyProductLandingPage} />
          <Route path="/advertise/sell/developers" component={DeveloperFunnelPage} />
          <Route path="/advertise/sell" component={AdvertiseSellPage} />
          <Route path="/advertise/finance/banks" component={BankFunnelPage} />
          <Route path="/advertise/finance/originators" component={OriginatorFunnelPage} />
          <Route path="/advertise/finance" component={AdvertiseFinancePage} />
          <Route path="/advertise/services" component={AdvertiseServicesPage} />
          <Route
            path="/advertise/partner-preview/agencies"
            component={AdvertiseAgencyJourneyPreviewPage}
          />
          <Route
            path="/advertise/partner-preview/agents"
            component={AdvertiseAgentJourneyPreviewPage}
          />
          <Route path="/advertise/partner-preview" component={AdvertisePartnerPreviewPage} />
          <Route path="/advertise" component={AdvertiseWithUs} />
          <Route
            path="/advertise-with-us"
            component={() => {
              window.location.href = '/advertise';
              return null;
            }}
          />
          <Route
            path="/advertise with us"
            component={() => {
              window.location.href = '/advertise';
              return null;
            }}
          />
          <Route path="/subscription-plans" component={SubscriptionPlans} />
          {/* Advertiser view; must precede the dynamic /:province/:place routes. */}
          <Route path="/billboard/campaigns" component={BillboardCampaignsPage} />

          {/* Super Admin Dashboard Routes */}
          {ADMIN_DASHBOARD_ROUTES.map(route => (
            <Route
              key={route.path}
              path={route.path}
              component={() => <SuperAdminDashboard>{route.render()}</SuperAdminDashboard>}
            />
          ))}

          {/* Keep the legacy account URL as a role-aware handoff. The old
              generic property dashboard made agents, agencies and buyers
              share a surface with incompatible actions. */}
          <Route path="/dashboard" component={SmartDashboardRedirect} />
          <Route path="/dashboard/settings">
            <Redirect to="/agent/settings" />
          </Route>

          {/* A stale public activation URL must not imply live inventory,
              CRM import, or marketplace access while normal runtime remains
              preparation-only. Preserve the inbound URL as a safe public
              handoff rather than mounting the retired activation screen. */}
          <Route path="/activation">
            <Redirect to="/advertise" />
          </Route>

          <Route path="/agency">
            <Redirect to="/agency/overview" />
          </Route>
          <Route path="/agency/dashboard">
            <Redirect to="/agency/overview" />
          </Route>
          <Route path="/distribution/manager">
            <Redirect to="/distribution/manager/developments" />
          </Route>
          <Route path="/distribution/manager/legacy" component={DistributionManagerDashboard} />
          <Route path="/distribution/manager/lead-queue" component={SelectedTeamLeadQueuePage} />
          <Route path="/distribution/manager/developments" component={ManagerDevelopmentOpsPage} />
          <Route
            path="/distribution/manager/developments/:developmentId"
            component={ManagerDevelopmentDealsPage}
          />
          <Route path="/distribution/manager/deals/:dealId" component={ManagerDealChecklistPage} />
          <Route path="/distribution/manager/onboarding" component={ManagerInviteOnboardingPage} />
          <Route path="/distribution/partner">
            <Redirect to="/distribution/partner/overview" />
          </Route>
          <Route path="/distribution/partner/overview" component={PartnerDashboardPage} />
          <Route path="/distribution/partner/how-it-works" component={PartnerHowItWorksPage} />
          <Route path="/distribution/partner/prospect-check-fit">
            <DistributionPartnerIdentityGate>
              <PartnerProspectCheckFitPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/developments">
            <DistributionPartnerIdentityGate>
              <PartnerDevelopmentsPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/accelerator">
            <DistributionPartnerIdentityGate>
              <PartnerReferralAcceleratorPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/partner/referrals/accelerator">
            <DistributionPartnerIdentityGate>
              <PartnerReferralAcceleratorPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/submit">
            <DistributionPartnerIdentityGate>
              <PartnerSubmitReferralPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/referrals">
            <DistributionPartnerIdentityGate>
              <PartnerMyReferralsPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/payouts">
            <DistributionPartnerIdentityGate>
              <PartnerCommissionsPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution/partner/commissions">
            <Redirect to="/distribution/partner/payouts" />
          </Route>
          <Route path="/distribution/partner/referrals/:dealId">
            <DistributionPartnerIdentityGate>
              <PartnerReferralDetailPage />
            </DistributionPartnerIdentityGate>
          </Route>
          <Route path="/distribution-network/apply" component={DistributionReferralApplyPage} />
          <Route path="/distribution-network/login">
            <Redirect to="/login?next=/distribution/partner/developments" />
          </Route>
          <Route path="/distribution-network" component={DistributionNetworkPublicPage} />
          <Route path="/referral/apply">
            <Redirect to="/distribution-network/apply" />
          </Route>
          <Route path="/agency/subscription">
            <Redirect to="/agency/billing" />
          </Route>
          <Route path="/agency/onboarding">
            <Redirect to="/agency/setup" />
          </Route>
          <Route path="/agency/onboarding/success" component={OnboardingSuccess} />
          <Route path="/agency/invite">
            <Redirect to="/agency/team/invitations" />
          </Route>
          <Route path="/agency/agents">
            <Redirect to="/agency/team" />
          </Route>

          {/* NOTE: Developer routes are defined in section 1A above */}

          {/* User Dashboard Route */}
          <Route path="/user/dashboard">
            <RequireRole role="visitor">
              <UserDashboard />
            </RequireRole>
          </Route>

          {/* Future Dashboard Routes - TODO: Add proper role-based guards */}
          <Route path="/agency/*">
            <RequireRole role="agency_admin">
              <AgencyDashboard />
            </RequireRole>
          </Route>

          <Route path="/agent/*">
            <RequireRole role="agent">
              <AgentDashboard />
            </RequireRole>
          </Route>

          {/* ============================================================== */}
          {/* 2. TRANSACTION ROOTS (Query-Based SRP)                         */}
          {/* Geography remains canonical query state on these roots.        */}
          {/* ============================================================== */}
          <Route
            path="/property-for-sale"
            component={() => {
              const params = new URLSearchParams(window.location.search);
              if (params.get('propertyType') === 'plot') {
                params.delete('propertyType');
                window.location.replace(`/plots-and-land${params.toString() ? `?${params}` : ''}`);
                return null;
              }
              return <SearchResults />;
            }}
          />
          <Route path="/plots-and-land">
            {isLandPublicDiscoveryAvailable() ? (
              <LandPublicLayout>
                <PlotsAndLand />
              </LandPublicLayout>
            ) : (
              <JourneyComingSoonPage journey="plot_land" />
            )}
          </Route>
          <Route path="/land/:slug">
            {isLandPublicDiscoveryAvailable() ? (
              <LandPublicLayout>
                <LandDetail />
              </LandPublicLayout>
            ) : (
              <JourneyComingSoonPage journey="plot_land" detail />
            )}
          </Route>
          <Route path="/property-to-rent" component={SearchResults} />
          <Route path="/farms-and-smallholdings" component={FarmsAndSmallholdings} />

          <Route path={'/404'} component={NotFound} />

          {/* The national entry point sits above the province guides. It must
              be declared before the /:province route so it is not captured
              by it. */}
          <Route path="/south-africa" component={CountryDiscoveryPage} />

          {/* Static-host fallback for the founder-approved Centurion rename.
              The server route emits the corresponding permanent HTTP redirect. */}
          <Route path="/gauteng/lyttelton">
            <Redirect to="/gauteng/centurion" />
          </Route>

          {/* Place pages resolve exact paths from the admitted national projection. */}
          <Route path="/:province/:context/:place" component={CanonicalPlacePage} />
          <Route path="/:province/:place" component={CanonicalPlacePage} />
          <Route path="/:province" component={CanonicalPlacePage} />

          {/* Final fallback route */}
          <Route component={NotFound} />
        </Switch>
      </Suspense>
      </>
    </ApiAvailabilityGate>
  );
}

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <BrandingProvider>
        <ThemeProvider
          defaultTheme="light"
          // switchable
        >
          <GuestActivityProvider>
            <ComparisonProvider>
              <TooltipProvider>
                <Toaster />
                <Router />
                <ComparisonBar />
              </TooltipProvider>
            </ComparisonProvider>
          </GuestActivityProvider>
        </ThemeProvider>
      </BrandingProvider>
    </ErrorBoundary>
  );
}

export default App;
