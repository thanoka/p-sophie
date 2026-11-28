import { Workspace } from "@/components/workspace";
import { SophieAiButton } from "@/components/sophie-ai-button";
import { SharedSophieWorkspace } from "@/features/sophie-ai-experiment/SharedAnalysisProvider";
import { requireServerUser } from "@/lib/supabase-server";
import { AuthSessionBoundary } from "@/components/auth-session-boundary";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  await requireServerUser();
  return <AuthSessionBoundary><SharedSophieWorkspace><Workspace>{children}</Workspace><SophieAiButton /></SharedSophieWorkspace></AuthSessionBoundary>;
}
