import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen } from "../components/Screen";
import { SectionHeader } from "../components/SectionHeader";
import { api } from "../services/api";
import { WalletSummary } from "../services/api/types";
import { theme } from "../theme/theme";

type WalletScreenProps = {
  token: string;
  role: "client" | "talent";
  onBack: () => void;
};

function formatMoney(currency: string, value: string) {
  const amount = Number(value || 0);
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function WalletScreen({ token, role, onBack }: WalletScreenProps) {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void api
      .wallet(token)
      .then((value) => {
        if (mounted) setWallet(value);
      })
      .catch((caught) => {
        if (mounted) setError(caught instanceof Error ? caught.message : "Unable to load your wallet right now.");
      });
    return () => {
      mounted = false;
    };
  }, [token]);

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.backButton} accessibilityLabel="Back to profile">
          <MaterialCommunityIcons name="arrow-left" size={22} color={theme.semanticColors.textPrimary} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.kicker}>FINANCIAL OVERVIEW</Text>
          <Text style={styles.title}>Wallet</Text>
          <Text style={styles.subtitle}>
            {role === "talent" ? "Track approved earnings and payout progress." : "Track booking payments and settlement progress."}
          </Text>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {wallet ? (
        <>
          <View style={styles.balanceCard}>
            <View style={styles.balanceHeader}>
              <View>
                <Text style={styles.balanceLabel}>Available balance</Text>
                <Text style={styles.balanceValue}>{formatMoney(wallet.currency_code, wallet.balance_available)}</Text>
              </View>
              <View style={styles.walletIcon}>
                <MaterialCommunityIcons name="wallet-outline" size={24} color={theme.semanticColors.primary} />
              </View>
            </View>
            <Text style={styles.balanceNote}>Pending: {formatMoney(wallet.currency_code, wallet.balance_pending)}</Text>
          </View>

          <View style={styles.metricGrid}>
            <Metric icon="arrow-bottom-left" label="Funds received" value={formatMoney(wallet.currency_code, wallet.funds_received)} />
            <Metric icon="arrow-top-right" label="Funds disbursed" value={formatMoney(wallet.currency_code, wallet.funds_disbursed)} />
            <Metric icon="lock-outline" label="Held in settlement" value={formatMoney(wallet.currency_code, wallet.funds_held)} />
            <Metric icon="backup-restore" label="Refunds received" value={formatMoney(wallet.currency_code, wallet.refunds_received)} />
          </View>

          <View style={styles.explainer}>
            <MaterialCommunityIcons name="information-outline" size={20} color={theme.semanticColors.primary} />
            <Text style={styles.explainerText}>{wallet.settlement_note}</Text>
          </View>

          <View style={styles.transactionSection}>
            <SectionHeader title="Recent activity" />
            {wallet.transactions.length ? (
              wallet.transactions.slice(0, 8).map((transaction) => (
                <View key={`${transaction.kind}-${transaction.id}`} style={styles.transactionRow}>
                  <View style={styles.transactionIcon}>
                    <MaterialCommunityIcons
                      name={transaction.direction === "in" ? "arrow-bottom-left" : "arrow-top-right"}
                      size={18}
                      color={transaction.direction === "in" ? theme.semanticColors.primary : theme.semanticColors.textSecondary}
                    />
                  </View>
                  <View style={styles.transactionCopy}>
                    <Text style={styles.transactionLabel}>{transaction.label}</Text>
                    <Text style={styles.transactionMeta}>{transaction.status.replaceAll("_", " ")}</Text>
                  </View>
                  <Text style={styles.transactionAmount}>
                    {transaction.direction === "in" ? "+" : "-"}
                    {formatMoney(transaction.currency_code, transaction.amount)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.empty}>No wallet activity yet.</Text>
            )}
          </View>
        </>
      ) : !error ? (
        <Text style={styles.empty}>Loading your wallet...</Text>
      ) : null}
    </Screen>
  );
}

function Metric({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) {
  return (
    <View style={styles.metricCard}>
      <MaterialCommunityIcons name={icon} size={19} color={theme.semanticColors.primary} />
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", gap: theme.spacing[3], alignItems: "flex-start", paddingBottom: theme.spacing[4] },
  backButton: { width: 42, height: 42, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.semanticColors.surface, borderWidth: 1, borderColor: theme.semanticColors.borderSoft },
  headerCopy: { flex: 1, gap: theme.spacing[1] },
  kicker: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.xs, letterSpacing: 0.8, color: theme.semanticColors.primary },
  title: { fontFamily: theme.typography.fontFamily.display, fontSize: theme.typography.size["3xl"], color: theme.semanticColors.textPrimary },
  subtitle: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, lineHeight: theme.typography.lineHeight.sm, color: theme.semanticColors.textSecondary },
  balanceCard: { padding: theme.spacing[5], borderRadius: theme.radius.xl, backgroundColor: theme.semanticColors.primary, gap: theme.spacing[3], ...theme.shadows.card },
  balanceHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  balanceLabel: { fontFamily: theme.typography.fontFamily.bodyMedium, fontSize: theme.typography.size.sm, color: theme.semanticColors.textOnDark },
  balanceValue: { marginTop: theme.spacing[1], fontFamily: theme.typography.fontFamily.display, fontSize: theme.typography.size["3xl"], color: theme.semanticColors.textOnDark },
  balanceNote: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, color: "rgba(255,255,255,0.82)" },
  walletIcon: { width: 48, height: 48, borderRadius: theme.radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: theme.semanticColors.surface },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], marginTop: theme.spacing[4] },
  metricCard: { width: "48%", minHeight: 98, padding: theme.spacing[3], borderRadius: theme.radius.lg, backgroundColor: theme.semanticColors.surface, borderWidth: 1, borderColor: theme.semanticColors.borderSoft, gap: theme.spacing[1] },
  metricLabel: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.xs, color: theme.semanticColors.textMuted },
  metricValue: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.textPrimary },
  explainer: { flexDirection: "row", gap: theme.spacing[2], padding: theme.spacing[3], marginTop: theme.spacing[4], borderRadius: theme.radius.lg, backgroundColor: theme.semanticColors.infoSoft },
  explainerText: { flex: 1, fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.xs, lineHeight: theme.typography.lineHeight.xs, color: theme.semanticColors.textSecondary },
  transactionSection: { gap: theme.spacing[3], marginTop: theme.spacing[5], paddingBottom: theme.spacing[6] },
  transactionRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingVertical: theme.spacing[2], borderBottomWidth: 1, borderBottomColor: theme.semanticColors.borderSoft },
  transactionIcon: { width: 36, height: 36, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.stone[100] },
  transactionCopy: { flex: 1, gap: 2 },
  transactionLabel: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.textPrimary },
  transactionMeta: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.xs, color: theme.semanticColors.textMuted, textTransform: "capitalize" },
  transactionAmount: { fontFamily: theme.typography.fontFamily.bodySemibold, fontSize: theme.typography.size.sm, color: theme.semanticColors.textPrimary },
  empty: { fontFamily: theme.typography.fontFamily.body, fontSize: theme.typography.size.sm, color: theme.semanticColors.textMuted },
  error: { fontFamily: theme.typography.fontFamily.bodyMedium, fontSize: theme.typography.size.sm, color: theme.semanticColors.danger },
});
