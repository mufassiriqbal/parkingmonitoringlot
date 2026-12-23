"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchLayout } from "@/lib/api";
import type { Layout } from "@/lib/types";

export function useLayout() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const result = await fetchLayout();
      setLayout(result);
      setError(null);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : "Could not load slot layout.",
      );
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { layout, error, reload };
}
