import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { theme } from "../theme/theme";
import { ProfileAvatar } from "./ProfileAvatar";
import { StatusBadge } from "./StatusBadge";

type TalentCardProps = {
  name: string;
  imageUri?: string | null;
  title: string;
  city: string;
  rate: string;
  rating: number;
  jobs: number;
  verified: boolean;
  tags: string[];
  onPress?: () => void;
};

export function TalentCard({ name, imageUri, title, city, rate, rating, jobs, verified, tags, onPress }: TalentCardProps) {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = screenWidth < 400 ? Math.max(280, screenWidth - 48) : 248;
  const card = (
    <View style={[styles.card, { width: cardWidth }]}>
      <View style={styles.header}>
        <View style={styles.identity}>
          <ProfileAvatar
            label={name}
            imageUri={imageUri}
            size={52}
            borderRadius={26}
            style={styles.heroMark}
            textStyle={styles.heroInitials}
          />
          <Text style={styles.name} numberOfLines={2}>{name}</Text>
        </View>
        {verified ? <StatusBadge label="Verified" tone="accent" /> : null}
      </View>
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>{city}</Text>
        <Text style={styles.meta}>{"\u2605"} {rating.toFixed(1)}</Text>
        <Text style={styles.meta}>{jobs} jobs</Text>
      </View>
      <View style={styles.tags}>
        {tags.slice(0, 2).map((tag) => (
          <View key={tag} style={styles.tag}>
            <Text style={styles.tagLabel} numberOfLines={1}>{tag}</Text>
          </View>
        ))}
      </View>
      <View style={styles.footer}>
        <Text style={styles.rate} numberOfLines={1}>{rate}</Text>
        <View style={styles.ctaPill}>
          <Text style={styles.cta}>View profile</Text>
        </View>
      </View>
    </View>
  );

  return onPress ? <Pressable onPress={onPress}>{card}</Pressable> : card;
}

const styles = StyleSheet.create({
  card: {
    height: 260,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[2],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    overflow: "hidden",
    ...theme.shadows.card,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: theme.spacing[2],
  },
  identity: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  heroMark: {
    backgroundColor: theme.colors.stone[100],
  },
  heroInitials: {
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  name: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.md,
    lineHeight: theme.typography.lineHeight.md,
    color: theme.semanticColors.textPrimary,
  },
  title: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    lineHeight: theme.typography.lineHeight.md,
    color: theme.semanticColors.textSecondary,
  },
  metaRow: {
    flexDirection: "row",
    gap: theme.spacing[2],
    minHeight: 20,
  },
  meta: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
  },
  tags: {
    height: 26,
    flexDirection: "row",
    overflow: "hidden",
    gap: theme.spacing[2],
  },
  tag: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.stone[50],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  tagLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  footer: {
    gap: theme.spacing[1],
    marginTop: "auto",
  },
  rate: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.gold[600],
    lineHeight: theme.typography.lineHeight.sm,
  },
  ctaPill: {
    alignSelf: "flex-end",
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 6,
    backgroundColor: theme.semanticColors.surfaceMuted,
  },
  cta: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textPrimary,
  },
});
