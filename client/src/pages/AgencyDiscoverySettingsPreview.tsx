import { HomeLayout } from '@/layouts/HomeLayout';
import { AgencyDiscoverySettingsWorkspace } from '@/features/agency/discovery/AgencyDiscoverySettingsWorkspace';
import { previewAgencySettings } from '@/lib/agencyDiscoveryPreviewFixtures';

/**
 * Development-only founder review surface for the Agency discovery management
 * settings. Fictional sample settings are passed directly to the same
 * workspace component; no API or database record is read or written.
 */
export default function AgencyDiscoverySettingsPreview() {
  if (!import.meta.env.DEV) {
    return (
      <HomeLayout>
        <main className="mx-auto max-w-[720px] px-5 py-16 text-center">
          <h1 className="text-2xl font-bold text-slate-950">Preview unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">
            This development preview is not available in this build.
          </p>
        </main>
      </HomeLayout>
    );
  }
  return (
    <HomeLayout>
      <main className="mx-auto max-w-[1280px] px-5 py-8 md:px-8">
        <AgencyDiscoverySettingsWorkspace previewSettings={previewAgencySettings()} />
      </main>
    </HomeLayout>
  );
}
