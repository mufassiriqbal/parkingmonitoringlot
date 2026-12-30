import type { Metadata } from "next";
import { auth } from "@/auth";
import AuthSessionProvider from "@/components/AuthSessionProvider";
import TopNav from "@/components/TopNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "OmniSight — Parking monitoring",
  description: "OmniSight edge parking monitoring and live lot overview",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  return (
    <html lang="en">
      <body>
        <AuthSessionProvider>
          <TopNav session={session} />
          {children}
        </AuthSessionProvider>
      </body>
    </html>
  );
}
