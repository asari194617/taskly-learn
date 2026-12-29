import type { Metadata } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { siteOrigin } from "../../lib/origins";

const siteName = "Taskly Learn";
const description =
  "教科ごとの演習に取り組めます。ヒントと模範解答で学び、間違えた問題を復習できます。";
const image = {
  url: "/social-preview.png",
  width: 1200,
  height: 630,
  alt: "Taskly Learn の文字とマスコット",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: `${siteName} | 教科別の演習と復習`,
  description,
  alternates: { canonical: "/login" },
  other: {
    "agent:endpoint": `${siteOrigin}/.well-known/search?q={query}`,
    "agent:instructions": "Search public Taskly Learn course and login information.",
    "agent:method": "GET",
    "agent:documentation": `${siteOrigin}/login`,
  },
  openGraph: {
    type: "website",
    locale: "ja_JP",
    url: "/login",
    siteName,
    title: siteName,
    description,
    images: [image],
  },
  twitter: {
    card: "summary_large_image",
    title: siteName,
    description,
    images: [image],
  },
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <Script src="/agent-help.js" strategy="afterInteractive" />
    </>
  );
}
