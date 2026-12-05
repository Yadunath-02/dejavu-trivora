import type { Metadata } from "next";
import {
  Commissioner,
  Crimson_Pro,
  Source_Code_Pro,
} from "next/font/google";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import "./globals.css";

const crimsonPro = Crimson_Pro({
  variable: "--font-crimson-pro",
  weight: ["600"],
  subsets: ["latin"],
});

const commissioner = Commissioner({
  variable: "--font-commissioner",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
});

const sourceCodePro = Source_Code_Pro({
  variable: "--font-source-code-pro",
  weight: ["500"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DejaVu — Memory that speaks up before you repeat history",
  description:
    "Organizational memory system with verified source citations, Echo Radar recall, and historical decision tracking.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${crimsonPro.variable} ${commissioner.variable} ${sourceCodePro.variable} light h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-[var(--dv-bg)] text-[var(--dv-text)] selection:bg-[#C9B9A6]/35">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
