import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "InBlack Top-Up | Game Store",
  description: "แคตตาล็อกสินค้าเติมเกม InBlack Top-Up",
};
export default function RootLayout({children}: {children: ReactNode}) {
  return <html lang="th"><body>{children}</body></html>;
}
