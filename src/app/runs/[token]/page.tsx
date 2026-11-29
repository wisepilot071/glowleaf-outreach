import type { Metadata } from "next";
import RunDashboard from "./run-dashboard";

export const metadata: Metadata = { title: "Campaign run · Glowleaf", robots: { index: false, follow: false } };

export default async function RunPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <RunDashboard token={token} />;
}
