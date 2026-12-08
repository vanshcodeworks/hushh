import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * IconGlyph — a tiny, dependency-free glyph set drawn entirely with Views
 * (borders, border radii and transforms). No icon font, no SVG. Shapes are
 * defined against a normalized `size` box so they stay crisp at any dp.
 *
 * These are clean geometric interpretations of the Material Symbols the Stitch
 * screens use; a couple (phone handset, send plane) are approximations because
 * a real handset/paper-plane outline can't be cut out of solid Views.
 */
export type IconName =
  | 'mic'
  | 'play'
  | 'pause'
  | 'phone'
  | 'phone-off'
  | 'lock'
  | 'check'
  | 'plus'
  | 'clock'
  | 'waveform'
  | 'send'
  | 'reply'
  | 'x'
  | 'chevron';

export interface IconGlyphProps {
  name: IconName;
  size?: number;
  color: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function IconGlyph({
  name,
  size = 24,
  color,
  accessibilityLabel,
  style,
  testID,
}: IconGlyphProps): React.ReactElement {
  const a11y = accessibilityLabel
    ? { accessibilityRole: 'image' as const, accessibilityLabel }
    : undefined;
  return (
    <View
      {...a11y}
      testID={testID}
      style={[styles.box, { width: size, height: size }, style]}
    >
      <Glyph name={name} size={size} color={color} />
    </View>
  );
}

function Glyph({ name, size, color }: { name: IconName; size: number; color: string }): React.ReactElement {
  const s = size;
  const bg = { backgroundColor: color };
  switch (name) {
    case 'mic':
      return (
        <>
          {/* capsule */}
          <View
            style={[
              bg,
              { position: 'absolute', left: s * 0.33, top: s * 0.08, width: s * 0.34, height: s * 0.42, borderRadius: s * 0.17 },
            ]}
          />
          {/* U holder */}
          <View
            style={[
              {
                position: 'absolute',
                left: s * 0.25,
                top: s * 0.26,
                width: s * 0.5,
                height: s * 0.44,
                borderWidth: s * 0.085,
                borderTopWidth: 0,
                borderColor: color,
                borderTopLeftRadius: s * 0.24,
                borderTopRightRadius: s * 0.24,
                borderBottomLeftRadius: s * 0.25,
                borderBottomRightRadius: s * 0.25,
              },
            ]}
          />
          {/* stem */}
          <View style={[bg, { position: 'absolute', left: s * 0.4575, top: s * 0.62, width: s * 0.085, height: s * 0.17 }]} />
          {/* base */}
          <View style={[bg, { position: 'absolute', left: s * 0.33, top: s * 0.82, width: s * 0.34, height: s * 0.09, borderRadius: s * 0.045 }]} />
        </>
      );
    case 'play':
      return (
        <View
          style={[
            {
              position: 'absolute',
              left: s * 0.31,
              top: s * 0.2,
              width: 0,
              height: 0,
              borderTopWidth: s * 0.3,
              borderBottomWidth: s * 0.3,
              borderLeftWidth: s * 0.44,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderLeftColor: color,
            },
          ]}
        />
      );
    case 'pause':
      return (
        <>
          <View style={[bg, { position: 'absolute', left: s * 0.27, top: s * 0.18, width: s * 0.17, height: s * 0.64, borderRadius: s * 0.05 }]} />
          <View style={[bg, { position: 'absolute', left: s * 0.56, top: s * 0.18, width: s * 0.17, height: s * 0.64, borderRadius: s * 0.05 }]} />
        </>
      );
    case 'phone':
      return (
        <View
          style={[
            bg,
            {
              position: 'absolute',
              left: s * 0.16,
              top: s * 0.16,
              width: s * 0.68,
              height: s * 0.68,
              borderRadius: s * 0.2,
              transform: [{ rotate: '45deg' }],
            },
          ]}
        />
      );
    case 'phone-off':
      return (
        <>
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.16,
                top: s * 0.16,
                width: s * 0.68,
                height: s * 0.68,
                borderRadius: s * 0.2,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.1,
                top: s * 0.46,
                width: s * 0.8,
                height: s * 0.09,
                borderRadius: s * 0.045,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
        </>
      );
    case 'lock':
      return (
        <>
          {/* shackle */}
          <View
            style={{
              position: 'absolute',
              left: s * 0.29,
              top: s * 0.1,
              width: s * 0.42,
              height: s * 0.34,
              borderWidth: s * 0.09,
              borderBottomWidth: 0,
              borderColor: color,
              borderTopLeftRadius: s * 0.21,
              borderTopRightRadius: s * 0.21,
            }}
          />
          {/* body */}
          <View style={[bg, { position: 'absolute', left: s * 0.18, top: s * 0.4, width: s * 0.64, height: s * 0.46, borderRadius: s * 0.12 }]} />
        </>
      );
    case 'check':
      return (
        <>
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.13,
                top: s * 0.48,
                width: s * 0.3,
                height: s * 0.11,
                borderRadius: s * 0.055,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.33,
                top: s * 0.4,
                width: s * 0.55,
                height: s * 0.11,
                borderRadius: s * 0.055,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
        </>
      );
    case 'plus':
      return (
        <>
          <View style={[bg, { position: 'absolute', left: s * 0.2, top: s * 0.455, width: s * 0.6, height: s * 0.09, borderRadius: s * 0.045 }]} />
          <View style={[bg, { position: 'absolute', left: s * 0.455, top: s * 0.2, width: s * 0.09, height: s * 0.6, borderRadius: s * 0.045 }]} />
        </>
      );
    case 'clock':
      return (
        <>
          <View
            style={{
              position: 'absolute',
              left: s * 0.12,
              top: s * 0.12,
              width: s * 0.76,
              height: s * 0.76,
              borderRadius: s * 0.38,
              borderWidth: s * 0.085,
              borderColor: color,
            }}
          />
          <View style={[bg, { position: 'absolute', left: s * 0.46, top: s * 0.26, width: s * 0.08, height: s * 0.25, borderRadius: s * 0.04 }]} />
          <View style={[bg, { position: 'absolute', left: s * 0.5, top: s * 0.46, width: s * 0.25, height: s * 0.08, borderRadius: s * 0.04 }]} />
        </>
      );
    case 'waveform':
      return (
        <View style={styles.waveRow}>
          {[0.42, 0.72, 1, 0.6, 0.34].map((h, i) => (
            <View
              key={i}
              style={[bg, { width: s * 0.12, height: s * h, borderRadius: s * 0.06, marginHorizontal: s * 0.045 }]}
            />
          ))}
        </View>
      );
    case 'send':
      return (
        <View
          style={[
            {
              position: 'absolute',
              left: s * 0.22,
              top: s * 0.18,
              width: 0,
              height: 0,
              borderTopWidth: s * 0.32,
              borderBottomWidth: s * 0.32,
              borderLeftWidth: s * 0.46,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderLeftColor: color,
              transform: [{ rotate: '-30deg' }],
            },
          ]}
        />
      );
    case 'reply':
      return (
        <>
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.2,
                top: s * 0.36,
                width: s * 0.3,
                height: s * 0.1,
                borderRadius: s * 0.05,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.2,
                top: s * 0.52,
                width: s * 0.3,
                height: s * 0.1,
                borderRadius: s * 0.05,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
          <View style={[bg, { position: 'absolute', left: s * 0.24, top: s * 0.455, width: s * 0.56, height: s * 0.1, borderRadius: s * 0.05 }]} />
        </>
      );
    case 'x':
      return (
        <>
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.16,
                top: s * 0.455,
                width: s * 0.68,
                height: s * 0.1,
                borderRadius: s * 0.05,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.16,
                top: s * 0.455,
                width: s * 0.68,
                height: s * 0.1,
                borderRadius: s * 0.05,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
        </>
      );
    case 'chevron':
      return (
        <>
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.3,
                top: s * 0.24,
                width: s * 0.34,
                height: s * 0.11,
                borderRadius: s * 0.055,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              bg,
              {
                position: 'absolute',
                left: s * 0.3,
                top: s * 0.65,
                width: s * 0.34,
                height: s * 0.11,
                borderRadius: s * 0.055,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
        </>
      );
  }
}

const styles = StyleSheet.create({
  box: { position: 'relative' },
  waveRow: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});