import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { useDeviceLock } from "./device-lock";
import type { MoneyActions } from "./money-actions";
import { useClient } from "./runtime";

export const PersonalContext = createContext<{
  money: MoneyActions;
  lock: ReturnType<typeof useDeviceLock>;
} | null>(null);

export function usePersonal() {
  const personal = useContext(PersonalContext);
  if (!personal) throw new Error("Your personal wallet is unavailable.");
  return personal;
}

export function useWallet() {
  const client = useClient();
  return useQuery({ queryKey: ["wallet"], queryFn: client.readWallet });
}

export function useSaved() {
  const { money } = usePersonal();
  return useQuery({ queryKey: ["saved"], queryFn: () => money.saved() });
}

export function useRefreshMoney() {
  const queries = useQueryClient();
  return () => {
    void queries.invalidateQueries();
  };
}

export function describe(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not complete this request.";
}
