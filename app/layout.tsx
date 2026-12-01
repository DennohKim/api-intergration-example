import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";
import ContextProvider from "@/context";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Partner Demo · Cash out",
  description: "A partner app using the Expendi Partner API with Reown wallet connection",
};

/** Restores the wallet session from cookies; inside Suspense because cookies are request-time data. */
async function WalletProviders({ children }: { children: ReactNode }) {
  const cookies = (await headers()).get("cookie");
  return <ContextProvider cookies={cookies}>{children}</ContextProvider>;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Suspense fallback={null}>
          <WalletProviders>{children}</WalletProviders>
        </Suspense>
      </body>
    </html>
  );
}
