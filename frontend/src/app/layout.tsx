import type { Metadata, Viewport } from "next";
import { SessionProvider } from "next-auth/react";
import { auth } from "@/auth";
import AuthSessionProvider from "@/components/AuthSessionProvider";
import { SlotMutationProvider } from "@/components/SlotMutationProvider";
import { isSlotAdminEmail } from "@/lib/slot-admin";
import TopNav from "@/components/TopNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "OmniSight — Parking monitoring",
  description: "OmniSight edge parking monitoring and live lot overview",
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  return (
    <html lang="en">
      <body>
        <SessionProvider session={session} key={session?.user.email ?? "guest"}>
          <AuthSessionProvider>
            <TopNav session={session} />
            <SlotMutationProvider allowed={isSlotAdminEmail(session?.user?.email)}>
              {children}
            </SlotMutationProvider>
          </AuthSessionProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
