/**
 * VoiceInboxWidget — "HUSHH Voice Inbox".
 *
 * Shows the latest received Drop/Ping (sender, kind, duration) and an unread
 * count for the scanned inbox page. The Play/Reply buttons carry real
 * `target`s — `play:{messageId}` / `reply:{messageId}` — which `bridge.ts`
 * maps to `hushh://widget/play/:messageId` / `hushh://widget/reply/:messageId`,
 * opening that conversation in the app (the reply route primes the recorder).
 *
 * The widget itself cannot decrypt or play: expo-widgets buttons are
 * broadcasts (see `src/widgets/bridge.ts`), delivered to JS only while the
 * app process is alive, and the runtime has no key material anyway. So Play
 * never toggles a fake "playing" state here — the label stays "Play" and the
 * progress bar stays at whatever the app last pushed (honestly 0).
 *
 * Colours below mirror the dark palette in `src/theme/tokens.ts`
 * (`background`, `surface`, `surfaceElevated`, `primary`, `secondary`,
 * `onBackground`, `onSurfaceVariant`); the isolated widget runtime cannot
 * import the theme module, so this in-file copy follows the existing widget
 * pattern and must be kept in sync by hand.
 *
 * ISOLATED RUNTIME CONTRACT (expo-widgets, Android):
 * - The `'widget'` directive is mandatory.
 * - No hooks, no async work, no imports of other modules, no module-scope constants.
 * - Only Jetpack Compose components/modifiers that Android widgets support.
 */

import { Box, Button, Column, Image, LinearProgressIndicator, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxWidth, height, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export interface VoiceInboxWidgetProps {
  /** Latest incoming message id; drives the `play:`/`reply:` button targets. */
  messageId: string;
  senderName: string;
  /** File path inside `widgetsDirectory`; empty string renders a monogram placeholder. */
  senderAvatarPath: string;
  /** "Drop" | "Ping" | … derived from the message kind in `sync.ts`. */
  kindLabel: string;
  /** Unread incoming messages within the scanned page (see `sync.ts`). */
  unreadCount: number;
  durationSeconds: number;
  unread: boolean;
  playing: boolean;
  /** 0..1. Values outside the range are clamped before they reach the progress bar. */
  progress: number;
}

const VoiceInboxWidget = (props: VoiceInboxWidgetProps) => {
  'widget';

  const colors = {
    background: '#0E1015',
    surface: '#171A21',
    elevated: '#20242D',
    accent: '#C8F477',
    secondary: '#A99BFF',
    border: '#262A33',
    textPrimary: '#F5F5F0',
    textSecondary: '#9A9EAA',
  };

  const avatarSize = 40;
  const ringSize = avatarSize + 6;
  const buttonHeight = 40;

  /** mm:ss — arithmetic only, no `Intl`/`Date` in the isolated runtime. */
  const formatDuration = (totalSeconds: number): string => {
    const safeSeconds = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  };

  const clamp = (value: number): number => {
    if (!Number.isFinite(value)) return 0;
    if (value < 0) return 0;
    if (value > 1) return 1;
    return value;
  };

  const label = props.senderName && props.senderName.length > 0 ? props.senderName : 'No Drops yet';
  const hasAvatar = typeof props.senderAvatarPath === 'string' && props.senderAvatarPath.length > 0;
  const hasMessage = typeof props.messageId === 'string' && props.messageId.length > 0;
  const safeUnreadCount = Number.isFinite(props.unreadCount) ? Math.max(0, Math.floor(props.unreadCount)) : 0;
  const kindLabel = props.kindLabel && props.kindLabel.length > 0 ? props.kindLabel : 'Drop';
  const unreadSuffix =
    safeUnreadCount > 1 ? ` · ${safeUnreadCount} unread` : safeUnreadCount === 1 ? ' · new' : '';
  const subLabel = hasMessage
    ? `${kindLabel} · ${formatDuration(props.durationSeconds)}${unreadSuffix}`
    : 'Nothing waiting';

  /**
   * `target` is a prop the expo-widgets runtime decorator reads to build a button interaction
   * event; `@expo/ui`'s public types do not model it. Declared inside the component because the
   * isolated widget runtime cannot see module scope.
   */
  type ActionButtonProps = Parameters<typeof Button>[0] & { target?: string };
  const ActionButton = Button as unknown as (props: ActionButtonProps) => React.JSX.Element;

  const monogram = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
    if (parts.length === 0) return '·';
    const first = parts[0] ?? '';
    const second = parts.length > 1 ? (parts[1] ?? '') : '';
    return (first[0] ?? '') + (second[0] ?? '');
  };

  const Avatar = (
    <Box
      modifiers={[
        size(ringSize, ringSize),
        cornerRadius(ringSize / 2),
        background(props.unread ? colors.accent : colors.border),
      ]}>
      <Box modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2), background(colors.surface)]}>
        {hasAvatar ? (
          <Image
            source={{ uri: props.senderAvatarPath }}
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
      modifiers={[fillMaxWidth(), paddingAll(12), background(colors.background), cornerRadius(20)]}>
      <Row modifiers={[fillMaxWidth(), height(52)]}>
        {Avatar}
        <Spacer modifiers={[width(10)]} />
        <Column modifiers={[fillMaxWidth(1)]}>
          <Row modifiers={[fillMaxWidth(), height(20)]}>
            <Text color={colors.textPrimary} maxLines={1}>
              {label}
            </Text>
            {props.unread ? (
              <>
                <Spacer modifiers={[width(6)]} />
                <Box
                  modifiers={[size(8, 8), cornerRadius(4), background(colors.accent)]}
                />
              </>
            ) : null}
          </Row>
          <Spacer modifiers={[height(2)]} />
          <Text color={colors.textSecondary} maxLines={1}>
            {subLabel}
          </Text>
        </Column>
      </Row>

      <Spacer modifiers={[height(8)]} />

      <LinearProgressIndicator
        progress={clamp(props.progress)}
        color={colors.accent}
        trackColor={colors.elevated}
        modifiers={[fillMaxWidth(), height(4), cornerRadius(2)]}
      />

      <Spacer modifiers={[height(10)]} />

      <Row modifiers={[fillMaxWidth(), height(buttonHeight)]}>
        <ActionButton
          target={hasMessage ? `play:${props.messageId}` : 'play'}
          onClick={() => ({})}
          colors={{
            containerColor: colors.accent,
            contentColor: '#0E1015',
          }}
          modifiers={[height(buttonHeight), fillMaxWidth(1)]}>
          <Text color="#0E1015">Play</Text>
        </ActionButton>
        <Spacer modifiers={[width(8)]} />
        <ActionButton
          target={hasMessage ? `reply:${props.messageId}` : 'reply'}
          onClick={() => ({})}
          colors={{ containerColor: colors.surface, contentColor: colors.secondary }}
          modifiers={[height(buttonHeight), width(84)]}>
          <Text color={colors.secondary}>Reply</Text>
        </ActionButton>
      </Row>
    </Column>
  );
};

export default createWidget('VoiceInboxWidget', VoiceInboxWidget, {
  messageId: '',
  senderName: '',
  senderAvatarPath: '',
  kindLabel: 'Drop',
  unreadCount: 0,
  durationSeconds: 0,
  unread: false,
  playing: false,
  progress: 0,
});