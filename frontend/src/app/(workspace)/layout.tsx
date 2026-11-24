import { Workspace } from "@/components/workspace";
import { SophieAiButton } from "@/components/sophie-ai-button";
import { SharedSophieWorkspace } from "@/features/intelligence/sophie-ai-experiment/SharedAnalysisProvider";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <SharedSophieWorkspace><Workspace>{children}</Workspace><SophieAiButton /></SharedSophieWorkspace>;
}
