import App from "@/components/App";
import SetupScreen from "@/components/SetupScreen";
import { getConfig } from "@/lib/config";

// Settings are read on each request, so the build never fails because one is missing.
export const dynamic = "force-dynamic";

export default function Page() {
  const { config, problems, hasGemini } = getConfig();
  if (!config) return <SetupScreen problems={problems} />;
  return <App config={config} hasGemini={hasGemini} />;
}
