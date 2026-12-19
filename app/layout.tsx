import type { Metadata } from "next";
import "./globals.css";
import PushButton from "./push-button";

export const metadata: Metadata = {
  title: "Mayn Sales Point — Sell, Resell, Earn in Ghana",
  description: "Digital sales, reseller and affiliate platform for Ghana.",
};

// Puts the saved theme on the page before it draws, so there is no colour flash
const THEME_SCRIPT =
  "try{var t=localStorage.getItem('msp-theme');" +
  "if(t&&/^(ruby|silver|gold|emerald|violet|ocean)$/.test(t))document.documentElement.setAttribute('data-theme',t)}catch(e){}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="ruby" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-paper text-ink font-body antialiased">
        {children}
        <PushButton />
      </body>
    </html>
  );
}

// END OF FILE
