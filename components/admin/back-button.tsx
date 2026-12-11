"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

/** Goes back to the page the user came from; with no in-app history (opened directly), goes to `fallback`. */
export function BackButton({ fallback, label = "Back" }: { fallback: string; label?: string }) {
  const router = useRouter();
  const back = () => {
    const sameSite = document.referrer && new URL(document.referrer).origin === window.location.origin;
    if (sameSite && window.history.length > 1) router.back();
    else router.push(fallback);
  };
  return <button type="button" className="gx-back" onClick={back}><ArrowLeft size={16} />{label}</button>;
}
