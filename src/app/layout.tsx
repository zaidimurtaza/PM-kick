import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { UserProvider } from "@/components/user-context";
import { ThemeProvider } from "@/components/theme-provider";
import { AppChrome } from "@/components/app-chrome";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Pulse PM",
  description: "Project management platform",
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("pm-theme");if(t==="light")return;if(!t||t==="dark")document.documentElement.classList.add("dark");}catch(e){document.documentElement.classList.add("dark");}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="h-full text-foreground">
        <Script id="theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        <ThemeProvider>
          <UserProvider>
            <AppChrome>{children}</AppChrome>
          </UserProvider>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
