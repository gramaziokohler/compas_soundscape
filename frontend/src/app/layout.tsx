/** Next.js root layout: fonts, page metadata and the color-theme bootstrap script. */

import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { ColorThemeSync } from "@/components/layout/ColorThemeSync";
import { COLOR_THEME_STORAGE_KEY } from "@/utils/color-theme";
import "./globals.css";

const COLOR_THEME_BOOTSTRAP = `(function(){
  try {
    var stored = localStorage.getItem('${COLOR_THEME_STORAGE_KEY}');
    var pref = stored === 'light' || stored === 'dark' ? stored : 'system';
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch (e) {}
})();`;

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sound is blue",
  description: "Populate your architectural model with contextualized sound events",
  icons: {
    icon: '/assets/soundisblue_icon_white.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.variable} ${jetbrainsMono.variable} antialiased`}
      >
        <Script
          id="soundisblue-color-theme"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: COLOR_THEME_BOOTSTRAP }}
        />
        <ColorThemeSync />
        {children}
      </body>
    </html>
  );
}
