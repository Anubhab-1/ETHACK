import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitForm } from "@/components/AuthSplitForm";

export const metadata: Metadata = {
  title: "Create account — AETHER",
  description: "Create an AETHER citizen account to report pollution incidents and upvote local alerts.",
};

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      <AuthSplitForm mode="signup" />
    </Suspense>
  );
}
