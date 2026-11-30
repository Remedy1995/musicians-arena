import { Modal } from "react-native";
import type { ComponentProps } from "react";

type AppModalProps = ComponentProps<typeof Modal>;

/** Keeps modal windows full-screen so safe-area insets are applied exactly once by their content. */
export function AppModal({ statusBarTranslucent = true, navigationBarTranslucent = true, ...props }: AppModalProps) {
  return <Modal {...props} statusBarTranslucent={statusBarTranslucent} navigationBarTranslucent={navigationBarTranslucent} />;
}
