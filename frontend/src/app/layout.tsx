import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Parking Monitor",
  description: "Live parking lot monitoring dashboard",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
