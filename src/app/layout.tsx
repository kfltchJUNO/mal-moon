import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

// metadataBase가 없으면 상대 경로 og:image가 build 시 localhost로 잘못 고정된다 — 현재
// 커스텀 도메인이 없어 Firebase App Hosting 기본 URL을 잠정 값으로 사용(결정사항 아님,
// 커스텀 도메인 연결 시 갱신 필요, 아래 "Open Graph" 참고).
const SITE_URL = "https://mal-moon--mal-moon.asia-east1.hosted.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "말문 - 사라진 단어를 찾아 떠나는 여행",
  description: "사라진 한글을 찾아 떠나는 여행",
  openGraph: {
    title: "말문 - 사라진 단어를 찾아 떠나는 여행",
    description: "사라진 한글을 찾아 떠나는 여행",
    images: ["/assets/ui/title_logo.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
