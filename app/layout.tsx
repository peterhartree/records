import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Today's records",
  description: "A daily feed of album suggestions drawn from your Spotify playlists.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
