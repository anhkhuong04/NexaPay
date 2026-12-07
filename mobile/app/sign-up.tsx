import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { Lock, Mail, User } from "lucide-react-native";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError, type Registration } from "../src/api";
import {
  Banner,
  BrandHeader,
  Button,
  Card,
  Input,
  Screen,
} from "../src/components";
import { signUp } from "../src/forms";
import { useClient } from "../src/runtime";
import { palette, spacing, typography } from "../src/theme/tokens";

export default function SignUp() {
  const client = useClient();
  const router = useRouter();
  const { control, handleSubmit, formState, setError } = useForm<Registration>({
    resolver: zodResolver(signUp),
    defaultValues: { email: "", password: "", displayName: "" },
  });

  const submit = handleSubmit(async (credentials) => {
    try {
      await client.register(credentials);
      router.replace({ pathname: "/sign-in", params: { registered: "1" } });
    } catch (error) {
      if (error instanceof ApiError) {
        for (const name of ["email", "password", "displayName"] as const) {
          const message = error.fields[name];
          if (message) setError(name, { message });
        }
      }
      setError("root", {
        message:
          error instanceof ApiError
            ? error.message
            : "Unable to create an account.",
      });
    }
  });

  return (
    <Screen>
      <BrandHeader
        title="Create an account"
        subtitle="Set up your personal VND wallet in seconds."
      />

      <Card>
        <Controller
          control={control}
          name="displayName"
          render={({ field, fieldState }) => (
            <Input
              label="Display name"
              placeholder="Alice Nguyen"
              icon={<User size={18} color={palette.inkSecondary} />}
              ref={field.ref}
              value={field.value}
              onBlur={field.onBlur}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              autoComplete="name"
            />
          )}
        />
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
              placeholder="Create a strong passphrase"
              helper="Use 12–64 characters (max 72 UTF-8 bytes)."
              icon={<Lock size={18} color={palette.inkSecondary} />}
              secureToggle
              ref={field.ref}
              value={field.value}
              onBlur={field.onBlur}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              autoComplete="new-password"
              onSubmitEditing={() => void submit()}
            />
          )}
        />
        {!!formState.errors.root?.message && (
          <Banner tone="error">{formState.errors.root.message}</Banner>
        )}
        <Button
          label="Create account"
          pending={formState.isSubmitting}
          onPress={() => void submit()}
        />
      </Card>

      <View style={styles.footerLink}>
        <Text style={styles.footerPrompt}>Already have an account?</Text>
        <Pressable
          accessibilityRole="button"
          disabled={formState.isSubmitting}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={() => router.replace("/sign-in")}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.footerAction}>Sign in</Text>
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
