import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono, Bricolage_Grotesque } from "next/font/google";
import "./globals.css";
import ConnectionNotice from "./components/ConnectionNotice";
import { Toaster } from "@/components/ui/sonner";
import MotionPreferences from "./components/MotionPreferences";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display-face",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "We Learn You Learn – School Management Platform",
  description: "Multi-tenant school management and learning platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-canvas antialiased" suppressHydrationWarning>
        <ConnectionNotice />
        <MotionPreferences>{children}</MotionPreferences>
        <Toaster />
      </body>
    </html>
  );
}
