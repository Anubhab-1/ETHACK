import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitForm } from "@/components/AuthSplitForm";

export const metadata: Metadata = {
  title: "Sign in — AETHER",
  description: "Sign in to AETHER to report local pollution incidents or access municipal operations.",
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      <AuthSplitForm mode="login" />
    </Suspense>
  );
}
