"use client";

import { createContext, useContext, type ReactNode } from "react";

const SlotMutationPermission = createContext(false);

export function SlotMutationProvider({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  return (
    <SlotMutationPermission.Provider value={allowed}>
      {children}
    </SlotMutationPermission.Provider>
  );
}

export function useSlotMutationPermission() {
  return useContext(SlotMutationPermission);
}
