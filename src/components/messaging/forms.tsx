import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/** The frame of the three "new" and "edit" pages: a way back, the title, then the form. */
export function FormPage({ title, description, back, children }: { title: string; description?: string; back: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <Link href={back.href} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft size={16} /> {back.label}</Link>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** One step of a form in its own card. */
export function FormCard({ title, description, className, children }: { title: string; description?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5", className)}>
      <div>
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
