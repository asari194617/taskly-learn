import type { Metadata } from "next";
import type { ReactNode } from "react";
import { siteOrigin } from "../../lib/origins";

const siteName = "Taskly Learn";
const description =
  "科学技術英語と制御工学IBの演習に取り組めます。ヒントと模範解答で学び、間違えた問題を復習できます。";
const image = {
  url: "/social-preview.png",
  width: 1200,
  height: 630,
  alt: "Taskly Learn の文字とマスコット",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: `${siteName} | 科学技術英語・制御工学IB`,
  description,
  alternates: { canonical: "/login" },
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
  return children;
}
