/**
 * PresenceWidget — "HUSHH Presence".
 *
 * Own availability/status pushed by `sync.ts`. Buttons:
 * - `presence:cycle` asks the app (while its process is alive) to cycle
 *   availability available → busy → hidden via `updateMe`.
 * - `presence:open` opens the profile screen.
 *
 * Platform honesty: on Android SDK 58 a widget tap is a broadcast forwarded
 * to JS only while the app process lives; when killed, the tap is lost and
 * the widget must not flip its label locally to fake success.
 *
 * Colours mirror `src/theme/tokens.ts` (in-file copy; see `sync.ts`).
 *
 * ISOLATED RUNTIME CONTRACT (expo-widgets, Android):
 * - The `'widget'` directive is mandatory.
 * - No hooks, no async work, no imports of other modules, no module-scope constants.
 * - Only Jetpack Compose components/modifiers that Android widgets support.
 */

import { Box, Button, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxWidth, height, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export interface PresenceWidgetProps {
  displayName: string;
  status: string;
  availability: string;
  avatarPath: string;
}

const PresenceWidget = (props: PresenceWidgetProps) => {
  'widget';

  const colors = {
    background: '#0E1015',
    surface: '#171A21',
    elevated: '#20242D',
    accent: '#C8F477',
    teal: '#3ED9C5',
    secondary: '#A99BFF',
    border: '#39415A',
    textPrimary: '#F5F5F0',
    textSecondary: '#9A9EAA',
    success: '#35C48D',
  };

  const avatarSize = 44;
  const ringSize = avatarSize + 6;
  const buttonHeight = 48;

  const availability =
    typeof props.availability === 'string' && props.availability.length > 0 ? props.availability : 'hidden';
  const isAvailable = availability === 'available';
  const isBusy = availability === 'busy';
  const dotColor = isAvailable ? colors.success : isBusy ? colors.secondary : colors.border;
  const nextLabel = availability === 'available' ? 'busy' : availability === 'busy' ? 'hidden' : 'available';

  const label = props.displayName && props.displayName.length > 0 ? props.displayName : 'You';
  const statusLabel =
    typeof props.status === 'string' && props.status.trim().length > 0 ? props.status.trim() : availability;
  const hasAvatar = typeof props.avatarPath === 'string' && props.avatarPath.length > 0;

  type ActionButtonProps = Parameters<typeof Button>[0] & { target?: string };
  const ActionButton = Button as unknown as (props: ActionButtonProps) => React.JSX.Element;

  const monogram = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
    if (parts.length === 0) return 'H';
    const first = parts[0] ?? '';
    const second = parts.length > 1 ? (parts[1] ?? '') : '';
    return (first[0] ?? '') + (second[0] ?? '');
  };

  const Avatar = (
    <Box modifiers={[size(ringSize, ringSize), cornerRadius(ringSize / 2), background(dotColor)]}>
      <Box modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2), background(colors.surface)]}>
        {hasAvatar ? (
          <Image
            source={{ uri: props.avatarPath }}
            contentScale="crop"
            modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2)]}
          />
        ) : (
          <Box
            contentAlignment="center"
            modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2)]}>
            <Text color={colors.textSecondary}>{monogram(label)}</Text>
          </Box>
        )}
      </Box>
    </Box>
  );

  return (
    <Column
      modifiers={[fillMaxWidth(), paddingAll(16), background(colors.background), cornerRadius(24)]}>
      <Row modifiers={[fillMaxWidth(), height(20)]}>
        <Text color={colors.teal}>HUSHH</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={colors.textSecondary}>Presence</Text>
      </Row>

      <Spacer modifiers={[height(14)]} />

      <Row modifiers={[fillMaxWidth(), height(56)]}>
        {Avatar}
        <Spacer modifiers={[width(12)]} />
        <Column modifiers={[fillMaxWidth(1)]}>
          <Row modifiers={[height(24)]}>
            <Text color={colors.textPrimary} maxLines={1}>
              {label}
            </Text>
            <Spacer modifiers={[width(6)]} />
            <Box modifiers={[size(8, 8), cornerRadius(4), background(dotColor)]} />
          </Row>
          <Spacer modifiers={[height(2)]} />
          <Text color={colors.textSecondary} maxLines={1}>
            {`${availability} · ${statusLabel}`}
          </Text>
        </Column>
      </Row>

      <Spacer modifiers={[height(14)]} />

      <Row modifiers={[fillMaxWidth(), height(buttonHeight)]}>
        <ActionButton
          target="presence:cycle"
          onClick={() => ({})}
          colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
          modifiers={[height(buttonHeight), fillMaxWidth(1)]}>
          <Text color="#0E1015">{`Set ${nextLabel}`}</Text>
        </ActionButton>
        <Spacer modifiers={[width(8)]} />
        <ActionButton
          target="presence:open"
          onClick={() => ({})}
          colors={{ containerColor: colors.elevated, contentColor: colors.textPrimary }}
          modifiers={[height(buttonHeight), width(92)]}>
          <Text color={colors.textPrimary}>Profile</Text>
        </ActionButton>
      </Row>
    </Column>
  );
};

export default createWidget('PresenceWidget', PresenceWidget, {
  displayName: '',
  status: '',
  availability: 'hidden',
  avatarPath: '',
});
