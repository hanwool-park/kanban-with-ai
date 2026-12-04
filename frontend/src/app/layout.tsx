import type { Metadata, Viewport } from "next";
import { Noto_Sans_KR } from "next/font/google";
import "./globals.css";

const bodyFont = Noto_Sans_KR({
  variable: "--font-body",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Kanvas Studio",
  applicationName: "Kanvas Studio",
  description: "팀 업무를 칸반 보드와 AI로 정리하는 업무 보드",
  // Added to an iPhone or iPad home screen, it opens full screen like an app.
  appleWebApp: { capable: true, title: "Kanvas Studio", statusBarStyle: "default" },
  // iOS before 16.4 opens a home-screen app full screen only with this older tag; newer versions read the manifest.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  themeColor: "#fdfbfe",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={bodyFont.variable}>{children}</body>
    </html>
  );
}
