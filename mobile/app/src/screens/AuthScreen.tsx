import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { AuthMode } from "../AppShell";
import { PrimaryButton } from "../components/PrimaryButton";
import { Screen } from "../components/Screen";
import { TextField } from "../components/TextField";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { AuthResponse } from "../services/api/types";
import { theme } from "../theme/theme";

type AuthScreenProps = {
  initialMode: AuthMode;
  onAuthenticated: (session: AuthResponse) => void;
  onBack: () => void;
  onSwitchMode: (mode: AuthMode) => void;
};

type AuthView = "credentials" | "emailVerification" | "forgotEmail" | "forgotCode" | "resetPassword";

function normalizePhone(value: string) {
  const compact = value.trim().replace(/[()\s-]/g, "");
  return compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
}

function getErrorMessage(caught: unknown) {
  if (caught instanceof ApiError) return caught.message;
  if (caught instanceof Error) return "We couldn't complete that request. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

export function AuthScreen({ initialMode, onAuthenticated, onBack, onSwitchMode }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [view, setView] = useState<AuthView>("credentials");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [codeTimer, setCodeTimer] = useState(0);
  const [identifier, setIdentifier] = useState("");
  const [form, setForm] = useState({
    fullName: "",
    username: "",
    email: "",
    phone: "",
    password: "",
  });
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState("");

  useEffect(() => {
    setMode(initialMode);
    setView("credentials");
    setError(null);
    setNotice(null);
  }, [initialMode]);

  useEffect(() => {
    if (!codeTimer) return;
    const timeout = setTimeout(() => setCodeTimer((current) => Math.max(current - 1, 0)), 1000);
    return () => clearTimeout(timeout);
  }, [codeTimer]);

  const passwordRules = useMemo(
    () => [
      { label: "8+ characters", valid: form.password.length >= 8 },
      { label: "One letter", valid: /[A-Za-z]/.test(form.password) },
      { label: "One number", valid: /\d/.test(form.password) },
    ],
    [form.password],
  );
  const resetPasswordRules = useMemo(
    () => [
      { label: "8+ characters", valid: resetPassword.length >= 8 },
      { label: "One letter", valid: /[A-Za-z]/.test(resetPassword) },
      { label: "One number", valid: /\d/.test(resetPassword) },
    ],
    [resetPassword],
  );

  function clearFeedback() {
    setError(null);
    setNotice(null);
  }

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setView("credentials");
    clearFeedback();
    onSwitchMode(nextMode);
  }

  function returnToCredentials() {
    setView("credentials");
    setVerificationCode("");
    setResetCode("");
    clearFeedback();
  }

  async function handleCredentialsSubmit() {
    clearFeedback();
    const phone = normalizePhone(form.phone);
    if (mode === "login") {
      if (!identifier.trim() || !form.password) {
        setError("Enter your username or email and password.");
        return;
      }
    } else {
      if (!form.fullName.trim() || !form.username.trim() || !form.email.trim() || !form.password) {
        setError("Complete your name, username, email, and password to continue.");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        setError("Enter a valid email address.");
        return;
      }
      if (!phone) {
        setError("Enter your phone number to sign up.");
        return;
      }
      if (!/^\+?[0-9]+$/.test(phone) || phone.length > 20) {
        setError("Enter a valid phone number.");
        return;
      }
      if (!passwordRules.every((rule) => rule.valid)) {
        setError("Choose a password with 8 characters, a letter, and a number.");
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === "login") {
        const session = await api.login({ identifier: identifier.trim(), password: form.password });
        onAuthenticated(session);
        return;
      }

      const response = await api.register({
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        phone,
        password: form.password,
        display_name: form.fullName.trim(),
      });
      setVerificationEmail(response.email);
      setVerificationCode("");
      setCodeTimer(45);
      setNotice(response.message || "We sent a six-digit code to your email.");
      setView("emailVerification");
    } catch (caught) {
      if (mode === "register" && caught instanceof ApiError && caught.status >= 500) {
        setError("We couldn't finish signup. Try again with the same details; if your account was created, we'll resend the verification code.");
      } else {
        setError(getErrorMessage(caught));
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailVerification() {
    clearFeedback();
    if (!/^\d{6}$/.test(verificationCode)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setLoading(true);
    try {
      const session = await api.confirmEmailVerification(verificationEmail, verificationCode);
      onAuthenticated(session);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function resendEmailVerification() {
    if (codeTimer) return;
    clearFeedback();
    setLoading(true);
    try {
      const response = await api.sendEmailVerification(verificationEmail);
      setCodeTimer(45);
      setNotice(response.message || "A fresh verification code is on its way.");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function requestPasswordReset() {
    clearFeedback();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail.trim())) {
      setError("Enter the email address connected to your account.");
      return;
    }
    setLoading(true);
    try {
      const normalizedEmail = resetEmail.trim().toLowerCase();
      const response = await api.requestPasswordReset(normalizedEmail);
      setResetEmail(normalizedEmail);
      setResetCode("");
      setCodeTimer(45);
      setNotice(response.message || "If an account exists, we sent a reset code.");
      setView("forgotCode");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function resendPasswordReset() {
    if (codeTimer) return;
    clearFeedback();
    setLoading(true);
    try {
      const response = await api.requestPasswordReset(resetEmail);
      setCodeTimer(45);
      setNotice(response.message || "A fresh reset code is on its way.");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function confirmPasswordReset() {
    clearFeedback();
    if (!/^\d{6}$/.test(resetCode)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    if (!resetPasswordRules.every((rule) => rule.valid)) {
      setError("Choose a password with 8 characters, a letter, and a number.");
      return;
    }
    if (resetPassword !== resetPasswordConfirmation) {
      setError("Your passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const response = await api.confirmPasswordReset(resetEmail, resetCode, resetPassword);
      setMode("login");
      setView("credentials");
      setIdentifier(resetEmail);
      setForm((current) => ({ ...current, password: "" }));
      setNotice(response.message || "Password reset. Sign in with your new password.");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  const isLogin = mode === "login";
  const isCredentialView = view === "credentials";
  const pageTitle = isCredentialView
    ? isLogin
      ? "Welcome back"
      : "Create your account"
    : view === "emailVerification"
      ? "Verify your email"
      : view === "forgotEmail"
        ? "Forgot password?"
        : view === "forgotCode"
          ? "Verify reset code"
          : "Create a new password";
  const pageBody = isCredentialView
    ? isLogin
      ? "Sign in to manage your gigs and bookings."
      : "Find gigs or book live music for your event."
    : view === "emailVerification"
      ? `We sent a six-digit code to ${verificationEmail}.`
      : view === "forgotEmail"
        ? "Enter your email and we will send you a secure reset code."
        : view === "forgotCode"
          ? `Enter the reset code sent to ${resetEmail}.`
          : "Choose a new password for your Musician's Arena account.";

  return (
    <Screen contentContainerStyle={styles.screenContent} innerStyle={styles.screenInner}>
      <StatusBar style="dark" />
      <AuthHeader
        onBack={isCredentialView ? onBack : returnToCredentials}
        label={isCredentialView ? undefined : view === "emailVerification" || view === "forgotCode" ? "OTP Verification" : "Reset password"}
      />

      <View style={[styles.pageIntro, isCredentialView && isLogin && styles.loginIntro]}>
        {isCredentialView && isLogin ? (
          <Image source={require("../../assets/arena-mark.png")} style={styles.brandMark} accessibilityLabel="Musician's Arena" />
        ) : null}
        <Text style={styles.pageTitle}>{pageTitle}</Text>
        <Text style={styles.pageBody}>{pageBody}</Text>
      </View>

      {view === "credentials" ? (
        <View style={styles.authCard}>
          <View style={[styles.form, !isLogin && styles.signupForm]}>
            {isLogin ? (
              <TextField
                label="Email address or username"
                value={identifier}
                onChangeText={(value) => {
                  clearFeedback();
                  setIdentifier(value);
                }}
                placeholder="Enter your email or username"
                keyboardType="email-address"
              />
            ) : (
              <>
                <TextField
                  label="Full name"
                  value={form.fullName}
                  onChangeText={(value) => {
                    clearFeedback();
                    setForm((current) => ({ ...current, fullName: value }));
                  }}
                  placeholder="Enter your full name"
                />
                <TextField
                  label="Username"
                  value={form.username}
                  onChangeText={(value) => {
                    clearFeedback();
                    setForm((current) => ({ ...current, username: value.toLowerCase().replace(/\s/g, "") }));
                  }}
                  placeholder="Choose a username"
                />
                <TextField
                  label="Email address"
                  value={form.email}
                  onChangeText={(value) => {
                    clearFeedback();
                    setForm((current) => ({ ...current, email: value }));
                  }}
                  placeholder="Enter your email"
                  keyboardType="email-address"
                />
                <TextField
                  label="Phone number"
                  value={form.phone}
                  onChangeText={(value) => {
                    clearFeedback();
                    setForm((current) => ({ ...current, phone: value.replace(/[^0-9+]/g, "") }));
                  }}
                  placeholder="Enter your phone number"
                  keyboardType="phone-pad"
                />
              </>
            )}
            <TextField
              label="Password"
              value={form.password}
              onChangeText={(value) => {
                clearFeedback();
                setForm((current) => ({ ...current, password: value }));
              }}
              secureTextEntry={!showPassword}
              placeholder="Enter your password"
              rightAccessory={
                <Pressable onPress={() => setShowPassword((current) => !current)} accessibilityLabel={showPassword ? "Hide password" : "Show password"}>
                  <MaterialCommunityIcons name={showPassword ? "eye-off-outline" : "eye-outline"} size={21} color={theme.semanticColors.textMuted} />
                </Pressable>
              }
            />
            {!isLogin ? <View style={styles.passwordRules}>{passwordRules.map((rule) => <PasswordRule key={rule.label} {...rule} />)}</View> : null}
            {isLogin ? (
              <Pressable onPress={() => { clearFeedback(); setView("forgotEmail"); }} style={styles.forgotLink}>
                <Text style={styles.forgotLinkLabel}>Forgot password?</Text>
              </Pressable>
            ) : null}
            {notice ? <NoticeBanner message={notice} /> : null}
            {error ? <ErrorBanner message={error} /> : null}
          </View>

          <PrimaryButton label={loading ? "Please wait..." : isLogin ? "Sign in" : "Sign up"} disabled={loading} onPress={() => void handleCredentialsSubmit()} />
          {!isLogin ? <Text style={styles.termsText}>By signing up, you agree to the Arena Terms of Use and Privacy Policy.</Text> : null}
          <View style={styles.switchPrompt}>
            <Text style={styles.switchPromptText}>{isLogin ? "Don't have an account?" : "Already have an account?"}</Text>
            <Pressable onPress={() => switchMode(isLogin ? "register" : "login")}>
              <Text style={styles.switchPromptLink}>{isLogin ? "Sign up" : "Sign in"}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {view === "emailVerification" ? (
        <VerificationCard
          title="Enter your verification code"
          body={`We sent a six-digit code to ${verificationEmail}.`}
          code={verificationCode}
          setCode={setVerificationCode}
          loading={loading}
          error={error}
          notice={notice}
          timer={codeTimer}
          onVerify={() => void handleEmailVerification()}
          onResend={() => void resendEmailVerification()}
          onBack={returnToCredentials}
          buttonLabel="Verify"
        />
      ) : null}

      {view === "forgotEmail" ? (
        <View style={styles.authCard}>
          <TextField label="Email address" value={resetEmail} onChangeText={(value) => { clearFeedback(); setResetEmail(value); }} placeholder="Enter your email" keyboardType="email-address" />
          {error ? <ErrorBanner message={error} /> : null}
          <PrimaryButton label={loading ? "Sending code..." : "Send reset code"} disabled={loading} onPress={() => void requestPasswordReset()} />
          <InlineBack onPress={returnToCredentials} label="Back to sign in" />
        </View>
      ) : null}

      {view === "forgotCode" ? (
        <VerificationCard
          title="Enter your reset code"
          body={`We sent the reset code to ${resetEmail}.`}
          code={resetCode}
          setCode={setResetCode}
          loading={loading}
          error={error}
          notice={notice}
          timer={codeTimer}
          onVerify={() => { clearFeedback(); if (!/^\d{6}$/.test(resetCode)) setError("Enter the six-digit code from your email."); else setView("resetPassword"); }}
          onResend={() => void resendPasswordReset()}
          onBack={() => setView("forgotEmail")}
          buttonLabel="Continue"
        />
      ) : null}

      {view === "resetPassword" ? (
        <View style={styles.authCard}>
          <View style={styles.form}>
            <TextField label="New password" value={resetPassword} onChangeText={(value) => { clearFeedback(); setResetPassword(value); }} placeholder="Enter a new password" secureTextEntry={!showResetPassword} rightAccessory={<Pressable onPress={() => setShowResetPassword((current) => !current)}><MaterialCommunityIcons name={showResetPassword ? "eye-off-outline" : "eye-outline"} size={21} color={theme.semanticColors.textMuted} /></Pressable>} />
            <View style={styles.passwordRules}>{resetPasswordRules.map((rule) => <PasswordRule key={rule.label} {...rule} />)}</View>
            <TextField label="Confirm new password" value={resetPasswordConfirmation} onChangeText={(value) => { clearFeedback(); setResetPasswordConfirmation(value); }} placeholder="Repeat your new password" secureTextEntry={!showResetPassword} />
            {error ? <ErrorBanner message={error} /> : null}
          </View>
          <PrimaryButton label={loading ? "Updating password..." : "Update password"} disabled={loading} onPress={() => void confirmPasswordReset()} />
          <InlineBack onPress={() => setView("forgotCode")} label="Back to code" />
        </View>
      ) : null}
    </Screen>
  );
}

function AuthHeader({ onBack, label }: { onBack: () => void; label?: string }) {
  return (
    <View style={styles.authHeader}>
      <Pressable onPress={onBack} style={styles.backButton} accessibilityLabel="Go back">
        <MaterialCommunityIcons name="arrow-left" size={22} color={theme.semanticColors.textPrimary} />
      </Pressable>
      {label ? <Text style={styles.headerLabel}>{label}</Text> : <View style={styles.headerSpacer} />}
      <View style={styles.headerSpacer} />
    </View>
  );
}

function PasswordRule({ label, valid }: { label: string; valid: boolean }) {
  return <View style={styles.passwordRule}><MaterialCommunityIcons name={valid ? "check-circle" : "circle-outline"} size={15} color={valid ? theme.colors.verdant[500] : theme.semanticColors.textMuted} /><Text style={[styles.passwordRuleLabel, valid ? styles.passwordRuleLabelValid : undefined]}>{label}</Text></View>;
}

function VerificationCard({ title, body, code, setCode, loading, error, notice, timer, onVerify, onResend, onBack, buttonLabel }: { title: string; body: string; code: string; setCode: (value: string) => void; loading: boolean; error: string | null; notice: string | null; timer: number; onVerify: () => void; onResend: () => void; onBack: () => void; buttonLabel: string }) {
  return (
    <View style={styles.authCard}>
      <View style={styles.formIntro}>
        <Text style={styles.formTitle}>{title}</Text>
        <Text style={styles.formBody}>{body}</Text>
      </View>
      <CodeBoxes code={code} setCode={setCode} />
      {notice ? <NoticeBanner message={notice} /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      <Pressable onPress={onResend} disabled={Boolean(timer) || loading} style={styles.resendRow}>
        <Text style={styles.resendPrompt}>Didn't receive the code?</Text>
        <Text style={[styles.resendLabel, timer || loading ? styles.resendDisabled : undefined]}>{timer ? `Resend in ${timer}s` : "Resend code"}</Text>
      </Pressable>
      <PrimaryButton label={loading ? "Checking..." : buttonLabel} disabled={loading} onPress={onVerify} />
      <InlineBack onPress={onBack} label="Use a different email" />
    </View>
  );
}

function CodeBoxes({ code, setCode }: { code: string; setCode: (value: string) => void }) {
  const inputRef = useRef<TextInput>(null);

  return (
    <View style={styles.codeField}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Verification code input, six digits"
        onPress={() => inputRef.current?.focus()}
        style={styles.codeBoxes}
      >
        {Array.from({ length: 6 }, (_, index) => <View key={index} style={[styles.codeBox, code[index] ? styles.codeBoxFilled : undefined]}><Text style={styles.codeBoxText}>{code[index] || ""}</Text></View>)}
      </Pressable>
      <TextInput
        ref={inputRef}
        value={code}
        onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        autoFocus
        showSoftInputOnFocus
        accessibilityLabel="Verification code"
        accessibilityElementsHidden
        importantForAccessibility="no"
        pointerEvents="none"
        style={styles.codeInputOverlay}
        textContentType="oneTimeCode"
      />
    </View>
  );
}

function NoticeBanner({ message }: { message: string }) {
  return <View style={styles.noticeBanner}><MaterialCommunityIcons name="check-circle-outline" size={18} color={theme.semanticColors.success} /><Text style={styles.noticeText}>{message}</Text></View>;
}

function ErrorBanner({ message }: { message: string }) {
  return <View style={styles.errorBanner}><MaterialCommunityIcons name="alert-circle-outline" size={18} color={theme.semanticColors.danger} /><Text style={styles.errorText}>{message}</Text></View>;
}

function InlineBack({ onPress, label }: { onPress: () => void; label: string }) {
  return <Pressable onPress={onPress} style={styles.inlineBack}><MaterialCommunityIcons name="arrow-left" size={16} color={theme.semanticColors.primary} /><Text style={styles.inlineBackLabel}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  screenContent: { flexGrow: 1, paddingVertical: theme.spacing[4] },
  screenInner: { maxWidth: 520, gap: theme.spacing[5] },
  authHeader: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  backButton: { width: 44, height: 44, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.semanticColors.surface, borderWidth: 1, borderColor: theme.semanticColors.borderSoft },
  headerLabel: { flex: 1, textAlign: "center", fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.md, color: theme.semanticColors.textPrimary },
  headerSpacer: { width: 44, height: 44 },
  pageIntro: { alignItems: "center", gap: theme.spacing[2], paddingTop: theme.spacing[2] },
  loginIntro: { paddingTop: theme.spacing[8], paddingBottom: theme.spacing[3] },
  brandMark: { width: 76, height: 76, tintColor: theme.semanticColors.primary, marginBottom: theme.spacing[3] },
  pageTitle: { textAlign: "center", fontFamily: theme.typography.fontFamily.display, fontSize: 30, lineHeight: 38, letterSpacing: -0.7, color: theme.semanticColors.textPrimary },
  pageBody: { maxWidth: 390, textAlign: "center", fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.md, lineHeight: theme.typography.lineHeight.md, color: theme.semanticColors.textSecondary },
  authCard: { gap: theme.spacing[4], paddingTop: theme.spacing[2] },
  formIntro: { gap: theme.spacing[2] },
  formTitle: { fontFamily: theme.typography.fontFamily.displayMedium, fontSize: theme.typography.size.xl, lineHeight: theme.typography.lineHeight.xl, color: theme.semanticColors.textPrimary },
  formBody: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, lineHeight: theme.typography.lineHeight.sm, color: theme.semanticColors.textSecondary },
  form: { gap: theme.spacing[4] },
  signupForm: { gap: theme.spacing[3] },
  passwordRules: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3] },
  passwordRule: { flexDirection: "row", alignItems: "center", gap: 4 },
  passwordRuleLabel: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.xs, color: theme.semanticColors.textMuted },
  passwordRuleLabelValid: { color: theme.semanticColors.success },
  forgotLink: { alignSelf: "flex-end", paddingVertical: theme.spacing[1] },
  forgotLinkLabel: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.primary },
  termsText: { textAlign: "center", fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.xs, lineHeight: theme.typography.lineHeight.xs, color: theme.semanticColors.textMuted },
  switchPrompt: { flexDirection: "row", justifyContent: "center", gap: 5, paddingTop: theme.spacing[2] },
  switchPromptText: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, color: theme.semanticColors.textSecondary },
  switchPromptLink: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.primary },
  codeField: { position: "relative", minHeight: 68 },
  codeBoxes: { flexDirection: "row", justifyContent: "space-between", gap: theme.spacing[2] },
  codeBox: { flex: 1, height: 68, borderRadius: theme.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.semanticColors.surfaceMuted, borderWidth: 1, borderColor: theme.semanticColors.borderSoft },
  codeBoxFilled: { borderColor: theme.semanticColors.focus, backgroundColor: theme.semanticColors.surface },
  codeBoxText: { fontFamily: theme.typography.fontFamily.displayMedium, fontSize: 28, color: theme.semanticColors.textPrimary },
  codeInputOverlay: { ...StyleSheet.absoluteFill, opacity: 0.01, color: "transparent", backgroundColor: "transparent" },
  resendRow: { flexDirection: "row", justifyContent: "center", gap: 5, paddingVertical: theme.spacing[1] },
  resendPrompt: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, color: theme.semanticColors.textMuted },
  resendLabel: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.primary },
  resendDisabled: { color: theme.semanticColors.textMuted },
  noticeBanner: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2], padding: theme.spacing[3], borderRadius: theme.radius.md, backgroundColor: theme.semanticColors.successSoft, borderWidth: 1, borderColor: theme.colors.verdant[300] },
  noticeText: { flex: 1, fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, lineHeight: theme.typography.lineHeight.sm, color: theme.semanticColors.success },
  errorBanner: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2], padding: theme.spacing[3], borderRadius: theme.radius.md, backgroundColor: theme.semanticColors.dangerSoft, borderWidth: 1, borderColor: theme.colors.ember[300] },
  errorText: { flex: 1, fontFamily: theme.typography.fontFamily.bodyMedium, fontSize: theme.typography.size.sm, lineHeight: theme.typography.lineHeight.sm, color: theme.semanticColors.danger },
  inlineBack: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing[2], paddingVertical: theme.spacing[2] },
  inlineBackLabel: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.primary },
});
