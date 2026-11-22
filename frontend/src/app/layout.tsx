import type { Metadata } from "next";
import { SophieAiButton } from "@/components/sophie-ai-button";
import { SharedSophieWorkspace } from "@/features/sophie-ai-experiment/SharedAnalysisProvider";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/playfair-display";
import { LanguageProvider } from "@/lib/language";
import { themeStartupScript } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "StockSophie | Restaurant Workspace",
  description: "Manage restaurant stock, menu margins, waste, demand forecasts, and promotions in StockSophie.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeStartupScript }} /></head>
    <body>
      <LanguageProvider>
        <SharedSophieWorkspace>{children}<SophieAiButton /></SharedSophieWorkspace>
      </LanguageProvider>
    </body>
  </html>;
}
