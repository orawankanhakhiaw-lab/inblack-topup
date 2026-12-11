import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import {headers} from "next/headers";
import {Language} from "./components/Language";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "InBlack Top-Up | Game Store",
  description: "แคตตาล็อกสินค้าเติมเกม InBlack Top-Up",
};
export default async function RootLayout({children}: {children: ReactNode}) {
  const h=await headers();const lang=h.get("x-ib-lang")==="en"?"en":"th";
  return <html lang={lang}><body><a className="skip-link" href="#main-content">{lang==="th"?"ข้ามไปเนื้อหาหลัก":"Skip to main content"}</a><Language lang={lang} legacy={h.get("x-ib-legacy")!=="0"}>{children}</Language></body></html>;
}
