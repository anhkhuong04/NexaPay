import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ArrowLeftRight } from "lucide-react-native";
import { createContext, useContext } from "react";
import { ApiError } from "./api";
import type { MerchantProfile } from "./business-contract";
import { Button } from "./components/primitives";
import { WorkspaceHeader } from "./components/WorkspaceHeader";
import { usePersonal } from "./personal";
import { useClient } from "./runtime";
import { palette } from "./theme/tokens";

export const BusinessContext = createContext<MerchantProfile | null>(null);

export function useBusiness() {
  const merchant = useContext(BusinessContext);
  if (!merchant) throw new Error("Business workspace is unavailable.");
  return merchant;
}

export function useMerchant(enabled = true) {
  const client = useClient();
  return useQuery({
    queryKey: ["merchant"],
    queryFn: client.readMerchant,
    enabled,
  });
}

export function noMerchant(error: unknown) {
  return error instanceof ApiError && error.code === "MERCHANT_NOT_FOUND";
}

export function useBusinessRequest(id: string, live = false) {
  const { id: merchantId } = useBusiness();
  const client = useClient();
  return useQuery({
    queryKey: ["business", merchantId, "request", id],
    queryFn: () => client.readPaymentRequest(merchantId, id),
    refetchInterval: (query) =>
      live && query.state.data?.status === "PENDING" ? 5000 : false,
  });
}

export function useBusinessSaved() {
  const { id } = useBusiness();
  const { money } = usePersonal();
  return useQuery({ queryKey: ["saved", id], queryFn: () => money.saved(id) });
}

export function BusinessHeading({
  title,
  subtitle,
  showSwitch = false,
}: {
  title: string;
  subtitle?: string;
  showSwitch?: boolean;
}) {
  return (
    <WorkspaceHeader
      title={title}
      subtitle={subtitle}
      showSwitch={showSwitch}
    />
  );
}

export function PersonalSwitch() {
  return (
    <Button
      variant="secondary"
      label="Switch to Personal"
      icon={<ArrowLeftRight size={16} color={palette.brandDeep} />}
      onPress={() => router.replace("/wallet")}
    />
  );
}
