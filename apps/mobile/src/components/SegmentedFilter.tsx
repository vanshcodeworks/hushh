import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';

/**
 * Segmented filter — the "All / Received / Sent / Unread" tablist. A rounded-full
 * `surface` track with a `outlineVariant` hairline; the active tab fills with
 * `primary` and `onPrimary` text (`label-sm`). Every tab keeps a >=44px target.
 */
export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Optional trailing count rendered in mono. */
  count?: number;
}

export interface SegmentedFilterProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SegmentedFilter<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel = 'filter',
  style,
  testID,
}: SegmentedFilterProps<T>): React.ReactElement {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[
        styles.track,
        {
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          padding: theme.spacing.xs,
        },
        style,
      ]}
    >
      {options.map((option) => (
        <Segment
          key={option.value}
          option={option}
          selected={option.value === value}
          onSelect={() => onChange(option.value)}
        />
      ))}
    </View>
  );
}

function Segment<T extends string>({
  option,
  selected,
  onSelect,
}: {
  option: SegmentOption<T>;
  selected: boolean;
  onSelect: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();

  return (
    <AnimatedPressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={option.label}
      onPress={onSelect}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.segment,
        animatedStyle,
        {
          minHeight: theme.touch.minTarget,
          borderRadius: theme.radius.full,
          backgroundColor: selected ? theme.colors.primary : 'transparent',
        },
      ]}
    >
      <Text
        allowFontScaling
        numberOfLines={1}
        style={[
          theme.typography['label-sm'],
          { color: selected ? theme.colors.onPrimary : theme.colors.onSurfaceVariant },
        ]}
      >
        {option.label}
      </Text>
      {typeof option.count === 'number' ? (
        <Text
          allowFontScaling
          style={[
            theme.typography['mono-sm'],
            { color: selected ? theme.colors.onPrimary : theme.colors.onSurfaceVariant },
          ]}
        >
          {option.count}
        </Text>
      ) : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    gap: 4,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
});