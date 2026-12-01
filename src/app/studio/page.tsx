import type { Metadata } from "next";
import Studio from "./studio";

export const metadata: Metadata = { title: "Writing studio · Glowleaf" };

export default function StudioPage() {
  return <Studio />;
}
