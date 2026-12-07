import {
  createContext,
  useCallback,
  useContext,
  useState,
  type PropsWithChildren,
} from "react";

type CheckoutNavigation = {
  pendingRef?: string;
  stage: (ref?: string) => void;
  consume: (ref: string) => void;
};

const CheckoutNavigationContext = createContext<CheckoutNavigation | null>(
  null,
);

export function CheckoutNavigationProvider({ children }: PropsWithChildren) {
  const [pendingRef, stage] = useState<string>();
  const consume = useCallback((ref: string) => {
    stage((pending) => (pending === ref ? undefined : pending));
  }, []);
  return (
    <CheckoutNavigationContext.Provider value={{ pendingRef, stage, consume }}>
      {children}
    </CheckoutNavigationContext.Provider>
  );
}

export function useCheckoutNavigation() {
  const checkout = useContext(CheckoutNavigationContext);
  if (!checkout) throw new Error("Checkout navigation is unavailable.");
  return checkout;
}
