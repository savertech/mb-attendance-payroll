"use client";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

/**
 * GET filter form that resets its fields whenever the URL's query changes.
 * Fields use defaultValue, which React applies only when they mount; a Clear link or tab link is a client-side
 * navigation that keeps the same elements, so without the key the boxes would keep showing the old choice.
 */
export function FilterForm({ className, children }: { className?: string; children: ReactNode }) {
  const params = useSearchParams();
  return <form key={params.toString()} className={className} method="get">{children}</form>;
}
