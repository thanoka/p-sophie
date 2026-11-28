import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/playfair-display";
import { LanguageProvider } from "@/lib/language";
import { PosNavigationGuard } from "@/features/sales/pos-navigation-guard";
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
        <PosNavigationGuard>{children}</PosNavigationGuard>
      </LanguageProvider>
    </body>
  </html>;
}
