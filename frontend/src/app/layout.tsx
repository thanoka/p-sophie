import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/playfair-display";
import { LanguageProvider } from "@/lib/language";
<<<<<<< HEAD
import { themeStartupScript } from "@/lib/theme";
=======
import { ThemeProvider } from "@/lib/theme";
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
import "./globals.css";

export const metadata: Metadata = {
  title: "StockSophie | Restaurant Workspace",
  description: "Manage restaurant stock, menu margins, waste, demand forecasts, and promotions in StockSophie.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeStartupScript }} /></head>
    <body>
      <ThemeProvider><LanguageProvider>
        {children}
      </LanguageProvider></ThemeProvider>
    </body>
  </html>;
}
