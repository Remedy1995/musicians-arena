import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme/theme";

export type FilterOption = {
  key: string;
  label: string;
};

export type FilterDropdownProps = {
  options: FilterOption[];
  selectedKey: string;
  onChange: (key: string) => void;
  countLabel?: string;
  headerLabel?: string;
  menuTitle?: string;
  triggerLabel?: string;
  visibleOptions?: FilterOption[];
};

export function FilterDropdown({
  options,
  selectedKey,
  onChange,
  countLabel,
  headerLabel = "Browse by status",
  menuTitle = "All filters",
  triggerLabel = "All",
  visibleOptions,
}: FilterDropdownProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const primaryOptions = visibleOptions ?? options.slice(0, 2);
  const selectedInMenu = Boolean(selectedKey) && !primaryOptions.some((option) => option.key === selectedKey);

  function selectOption(key: string) {
    onChange(key);
    setMenuOpen(false);
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerLabel}>{headerLabel}</Text>
        {countLabel ? <Text style={styles.countLabel}>{countLabel}</Text> : null}
      </View>
      <View style={styles.row}>
        {primaryOptions.map((option) => {
          const active = selectedKey === option.key;
          return (
            <Pressable
              key={option.key}
              onPress={() => selectOption(option.key)}
              style={[styles.option, active ? styles.optionActive : undefined]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.optionLabel, active ? styles.optionLabelActive : undefined]} numberOfLines={1}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => setMenuOpen((current) => !current)}
          style={[styles.option, styles.triggerOption, menuOpen || selectedInMenu ? styles.optionActive : undefined]}
          accessibilityRole="button"
          accessibilityLabel={`${menuOpen ? "Hide" : "Show"} ${menuTitle.toLowerCase()}`}
          accessibilityState={{ expanded: menuOpen }}
        >
          <Text style={[styles.optionLabel, menuOpen || selectedInMenu ? styles.optionLabelActive : undefined]}>
            {triggerLabel}
          </Text>
          <MaterialCommunityIcons
            name={menuOpen ? "chevron-up" : "chevron-down"}
            size={16}
            color={menuOpen || selectedInMenu ? theme.semanticColors.primary : theme.semanticColors.textSecondary}
          />
        </Pressable>
      </View>
      {menuOpen ? (
        <View style={styles.menu}>
          <Text style={styles.menuTitle}>{menuTitle}</Text>
          <ScrollView style={styles.menuScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {options.map((option) => {
              const active = selectedKey === option.key;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => selectOption(option.key)}
                  style={[styles.menuItem, active ? styles.menuItemActive : undefined]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.menuLabel, active ? styles.menuLabelActive : undefined]}>{option.label}</Text>
                  {active ? <MaterialCommunityIcons name="check" size={17} color={theme.colors.gold[600]} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    zIndex: 100,
    elevation: 100,
    gap: theme.spacing[2],
    padding: theme.spacing[3],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    overflow: "visible",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  headerLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  countLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  option: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  optionActive: {
    borderColor: theme.semanticColors.primary,
    backgroundColor: theme.semanticColors.infoSoft,
  },
  optionLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  optionLabelActive: {
    color: theme.semanticColors.primary,
  },
  triggerOption: {
    flexDirection: "row",
    gap: theme.spacing[1],
  },
  menu: {
    position: "absolute",
    top: "100%",
    left: theme.spacing[3],
    right: theme.spacing[3],
    marginTop: theme.spacing[1],
    zIndex: 200,
    elevation: 200,
    padding: theme.spacing[2],
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
    shadowColor: theme.colors.ink[950],
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  menuTitle: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  menuScroll: {
    maxHeight: 280,
  },
  menuItem: {
    minHeight: 42,
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  menuItemActive: {
    backgroundColor: theme.semanticColors.infoSoft,
  },
  menuLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  menuLabelActive: {
    color: theme.semanticColors.primary,
  },
});
