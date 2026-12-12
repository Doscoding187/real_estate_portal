import { AgentAppShell } from '@/components/agent/AgentAppShell';
import { agentPageStyles } from '@/components/agent/agentPageStyles';
import { AdvertisingWorkspace } from '@/features/advertising/AdvertisingWorkspace';

export default function AgentAdvertising() {
  return (
    <AgentAppShell>
      <main className={agentPageStyles.container}>
        <AdvertisingWorkspace kind="agent" />
      </main>
    </AgentAppShell>
  );
}
