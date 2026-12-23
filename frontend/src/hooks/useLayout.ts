"use client";

import { useEffect, useState } from "react";
import { fetchLayout } from "@/lib/api";
import type { Layout } from "@/lib/types";

export function useLayout() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchLayout()
      .then((result) => {
        if (active) setLayout(result);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Could not load slot layout.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return { layout, error };
}
