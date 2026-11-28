import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme/theme";

type SelectOption = { label: string; value: string };

type SelectFieldProps = {
  label: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  helperText?: string;
};

export function SelectField({ label, value, placeholder, options, onChange, helperText }: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find((option) => option.value === value);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable onPress={() => setOpen((current) => !current)} style={styles.trigger} accessibilityRole="button">
        <Text style={[styles.triggerLabel, !selectedOption ? styles.placeholder : undefined]}>
          {selectedOption?.label || placeholder}
        </Text>
        <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={18} color={theme.semanticColors.textSecondary} />
      </Pressable>
      {open ? (
        <View style={styles.options}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
            <Pressable
              key={option.value}
              onPress={() => onChange(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={[styles.option, selected ? styles.optionSelected : undefined]}
            >
              <Text style={[styles.optionLabel, selected ? styles.optionLabelSelected : undefined]}>{option.label}</Text>
              {selected ? <MaterialCommunityIcons name="check" size={16} color={theme.semanticColors.primary} /> : null}
            </Pressable>
            );
          })}
        </View>
      ) : null}
      {helperText ? <Text style={styles.helper}>{helperText}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: theme.spacing[2] },
  label: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  options: { gap: theme.spacing[2] },
  trigger: {
    minHeight: 52,
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  triggerLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  option: {
    minHeight: 48,
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  optionSelected: {
    borderColor: theme.semanticColors.primary,
    backgroundColor: theme.semanticColors.infoSoft,
  },
  optionLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  optionLabelSelected: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    color: theme.semanticColors.textPrimary,
  },
  placeholder: {
    fontFamily: theme.typography.fontFamily.body,
    color: theme.semanticColors.textMuted,
  },
  helper: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
});
