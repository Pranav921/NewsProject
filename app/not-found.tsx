import { ErrorScreen } from "@/components/ErrorScreen";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <ErrorScreen
      title="Page not found"
      message="The page you're looking for doesn't exist or has moved."
    />
  );
}
