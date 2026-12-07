import { zodResolver } from "@hookform/resolvers/zod";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Lock, Mail } from "lucide-react-native";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError, type Credentials } from "../src/api";
import { checkoutRef } from "../src/checkout-link";
import { useCheckoutNavigation } from "../src/checkout-navigation";
import {
  Banner,
  BrandHeader,
  Button,
  Card,
  Input,
  Screen,
} from "../src/components";
import { signIn } from "../src/forms";
import { useClient, useSession } from "../src/runtime";
import { palette, spacing, typography } from "../src/theme/tokens";

export default function SignIn() {
  const client = useClient();
  const state = useSession();
  const router = useRouter();
  const { checkout, registered } = useLocalSearchParams<{
    checkout?: string;
    registered?: string;
  }>();
  const { stage } = useCheckoutNavigation();
  const { control, handleSubmit, formState, setError } = useForm<Credentials>({
    resolver: zodResolver(signIn),
    defaultValues: { email: "", password: "" },
  });

  const submit = handleSubmit(async (credentials) => {
    stage(checkoutRef(checkout));
    try {
      await client.signIn(credentials);
      if (client.snapshot().kind !== "signed-in") stage();
    } catch (error) {
      stage();
      setError("root", {
        message:
          error instanceof ApiError ? error.message : "Unable to sign in.",
      });
    }
  });

  return (
    <Screen>
      <BrandHeader
        title="Welcome back"
        subtitle="Sign in to access your NexPay wallet."
      />

      {registered === "1" && (
        <Banner tone="success">
          Account created. Sign in to open your wallet.
        </Banner>
      )}
      {state.kind === "signed-out" && !!state.message && (
        <Banner tone="info">{state.message}</Banner>
      )}

      <Card>
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <Input
              label="Email"
              placeholder="alice@example.test"
              icon={<Mail size={18} color={palette.inkSecondary} />}
              ref={field.ref}
              value={field.value}
              onBlur={field.onBlur}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <Input
              label="Password"
              placeholder="Enter your password"
              icon={<Lock size={18} color={palette.inkSecondary} />}
              secureToggle
              ref={field.ref}
              value={field.value}
              onBlur={field.onBlur}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              autoComplete="current-password"
              onSubmitEditing={() => void submit()}
            />
          )}
        />
        {!!formState.errors.root?.message && (
          <Banner tone="error">{formState.errors.root.message}</Banner>
        )}
        <Button
          label="Sign in"
          pending={formState.isSubmitting}
          onPress={() => void submit()}
        />
      </Card>

      <View style={styles.footerLink}>
        <Text style={styles.footerPrompt}>New to NexPay?</Text>
        <Pressable
          accessibilityRole="button"
          disabled={formState.isSubmitting}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={() => router.push("/sign-up")}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.footerAction}>Create an account</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  footerLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
    paddingVertical: spacing.sm,
  },
  footerPrompt: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
  },
  footerAction: {
    ...typography.label,
    fontSize: 14,
    color: palette.brandMid,
  },
  pressed: {
    opacity: 0.7,
  },
});
