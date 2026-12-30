"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Opening the link does nothing by itself: mail scanners open links too, so the person has to press the button. */
export function UnsubscribeForm({ token }: { token: string }) {
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">("ask");

  const unsubscribe = async () => {
    setState("busy");
    const res = await fetch(`/api/v1/unsubscribe/${encodeURIComponent(token)}`, { method: "POST" }).catch(() => null);
    setState(res?.ok ? "done" : "failed");
  };

  return (
    <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-xs" aria-live="polite">
      {state === "done" ? (
        <>
          <h1 className="text-xl font-semibold text-foreground">You are unsubscribed</h1>
          <p className="mt-2 text-sm text-muted-foreground">We will not send you any more of these emails.</p>
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold text-foreground">Stop these emails?</h1>
          <p className="mt-2 text-sm text-muted-foreground">You will no longer get updates and follow-up emails from us.</p>
          {state === "failed" && <p className="mt-3 text-sm text-destructive">That did not work. Try again, or reply to the email and we will remove you.</p>}
          <Button className="mt-5 h-11" onClick={unsubscribe} disabled={state === "busy"}>
            {state === "busy" ? "Unsubscribing..." : "Unsubscribe"}
          </Button>
        </>
      )}
    </div>
  );
}
