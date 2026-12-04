import { createContext, useContext, type ReactNode } from "react";
import type { AppDataApi } from "../data/api";

const AppDataContext = createContext<AppDataApi | null>(null);

export function AppDataProvider({ api, children }: { api: AppDataApi; children: ReactNode }) {
  return <AppDataContext.Provider value={api}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataApi {
  const api = useContext(AppDataContext);
  if (!api) throw new Error("useAppData must be used inside AppDataProvider");
  return api;
}
