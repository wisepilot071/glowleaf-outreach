import type { Metadata } from "next";
import ManagerHome from "./manager-home";

export const metadata: Metadata = { title: "Manager home · Glowleaf creator outreach" };

export default function ManagerPage() {
  return <ManagerHome />;
}
