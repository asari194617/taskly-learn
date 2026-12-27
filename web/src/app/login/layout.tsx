import type { Metadata } from "next";
import type { ReactNode } from "react";
import { siteOrigin } from "../../lib/origins";

const title = "Taskly Learn | 科学技術英語の英作文";
const description =
  "科学技術英語の英作文を7単元で練習できます。ヒントと模範解答で学び、間違えた問題を復習できます。";
const image = {
  url: "/social-preview.png",
  width: 1200,
  height: 630,
  alt: "Taskly Learn 科学技術英語の英作文。ノートに向かう Taskly Learn のマスコット。",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title,
  description,
  alternates: { canonical: "/login" },
  openGraph: {
    type: "website",
    locale: "ja_JP",
    url: "/login",
    siteName: "Taskly Learn",
    title,
    description,
    images: [image],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [image],
  },
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
