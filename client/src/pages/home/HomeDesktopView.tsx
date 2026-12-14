import { EnhancedHero } from '@/components/EnhancedHero';
import { DiscoverProperties } from '@/components/DiscoverProperties';
import { TopDevelopers } from '@/components/TopDevelopers';
import { ExploreCities } from '@/components/ExploreCities';
import { ContentRail } from '@/components/layout/ContentRail';
import { CTASection } from '@/sections/home/CTASection';
import { ListWithUsSection } from '@/sections/home/ListWithUsSection';
import { WhyPropertyListifySection } from '@/sections/home/WhyPropertyListifySection';
import { HomeTrendingSection } from '@/sections/home/HomeTrendingSection';
import type { HeroTab } from '@/types/hero';
import { HomeMarketInsightsSection } from '@/sections/home/HomeMarketInsightsSection';
import { NewDevelopmentsModule } from '@/sections/home/NewDevelopmentsModule';
import { ResearchGuidesSection } from '@/sections/home/ResearchGuidesSection';
import {
  AgenciesSection,
  AgentsSection,
} from '@/sections/home/ProfessionalsSection';

type HomeDesktopViewProps = {
  activeHeroTab: HeroTab;
  selectedProvince: string;
  onProvinceChange: (province: string) => void;
  heroTabValue?: string;
  onBrowseProperties: () => void;
  onTabChange: (tab: string) => void;
};

export function HomeDesktopView({
  activeHeroTab,
  selectedProvince,
  onProvinceChange,
  heroTabValue,
  onBrowseProperties,
  onTabChange,
}: HomeDesktopViewProps) {
  return (
    <section data-home-viewport="desktop" className="home-canvas">
      <EnhancedHero activeTab={heroTabValue} onTabChange={onTabChange} />
      <ContentRail>
        <HomeTrendingSection
          selectedProvince={selectedProvince}
          onProvinceChange={onProvinceChange}
          activeHeroTab={activeHeroTab}
        />
        <HomeMarketInsightsSection
          selectedProvince={selectedProvince}
          onProvinceChange={onProvinceChange}
        />
        <NewDevelopmentsModule selectedProvince={selectedProvince} />
        <DiscoverProperties withinContentRail />
        <TopDevelopers selectedProvince={selectedProvince} />
        <AgenciesSection selectedProvince={selectedProvince} />
        <AgentsSection selectedProvince={selectedProvince} />
        <ExploreCities
          withinContentRail
          selectedProvince={selectedProvince}
          onProvinceChange={onProvinceChange}
        />
        <ResearchGuidesSection />
        <WhyPropertyListifySection />
        <ListWithUsSection />
        <CTASection onBrowse={onBrowseProperties} />
      </ContentRail>
    </section>
  );
}
