/**
 * VoiceInboxWidget — "HUSHH Voice Inbox".
 *
 * Latest received Drop/Ping with sender, kind, duration and unread count.
 * Play/Reply carry `play:{messageId}` / `reply:{messageId}` targets, mapped
 * by `bridge.ts` to `hushh://widget/play/:id` / `reply/:id` (open that
 * conversation; reply primes the recorder). The widget cannot decrypt or
 * play audio (isolated runtime, no keys), so Play never fakes a playing
 * state here.
 *
 * Colours mirror the dark palette in `src/theme/tokens.ts` (in-file copy;
 * the isolated runtime cannot import the theme — see `sync.ts`).
 *
 * ISOLATED RUNTIME CONTRACT (expo-widgets, Android):
 * - The `'widget'` directive is mandatory.
 * - No hooks, no async work, no imports of other modules, no module-scope constants.
 * - Only Jetpack Compose components/modifiers that Android widgets support.
 */

import { Box, Button, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxWidth, height, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export interface VoiceInboxWidgetProps {
  messageId: string;
  senderName: string;
  senderAvatarPath: string;
  kindLabel: string;
  unreadCount: number;
  durationSeconds: number;
  unread: boolean;
  playing: boolean;
  progress: number;
}

const VoiceInboxWidget = (props: VoiceInboxWidgetProps) => {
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
  };

  const avatarSize = 44;
  const ringSize = avatarSize + 6;
  const buttonHeight = 48;
  const bars = [8, 16, 24, 14, 20, 10, 18, 12, 22, 9, 15, 11];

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
  const meta =
    safeUnreadCount > 1
      ? `${safeUnreadCount} unread`
      : safeUnreadCount === 1
        ? '1 new'
        : hasMessage
          ? 'all caught up'
          : '';
  const played = Math.round(clamp(props.progress) * bars.length);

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
      modifiers={[fillMaxWidth(), paddingAll(16), background(colors.background), cornerRadius(24)]}>
      <Row modifiers={[fillMaxWidth(), height(20)]}>
        <Text color={colors.teal}>HUSHH</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={colors.textSecondary}>Voice inbox</Text>
        <Spacer modifiers={[fillMaxWidth(1)]} />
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
            {props.unread ? (
              <>
                <Spacer modifiers={[width(6)]} />
                <Box modifiers={[size(8, 8), cornerRadius(4), background(colors.accent)]} />
              </>
            ) : null}
          </Row>
          <Spacer modifiers={[height(2)]} />
          <Text color={colors.textSecondary} maxLines={1}>
            {`${kindLabel} · ${formatDuration(props.durationSeconds)}${meta ? ` · ${meta}` : ''}`}
          </Text>
        </Column>
      </Row>

      <Spacer modifiers={[height(12)]} />

      <Row modifiers={[fillMaxWidth(), height(28)]}>
        {bars.map((h, i) => (
          <Box
            key={i}
            modifiers={[
              width(4),
              height(h),
              cornerRadius(2),
              background(i < played ? colors.accent : colors.elevated),
            ]}
          />
        ))}
      </Row>

      <Spacer modifiers={[height(12)]} />

      <Row modifiers={[fillMaxWidth(), height(buttonHeight)]}>
        <ActionButton
          target={hasMessage ? `play:${props.messageId}` : 'play'}
          onClick={() => ({})}
          colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
          modifiers={[height(buttonHeight), fillMaxWidth(1)]}>
          <Text color="#0E1015">{hasMessage ? 'Play' : 'Open inbox'}</Text>
        </ActionButton>
        <Spacer modifiers={[width(8)]} />
        <ActionButton
          target={hasMessage ? `reply:${props.messageId}` : 'reply'}
          onClick={() => ({})}
          colors={{ containerColor: colors.elevated, contentColor: colors.textPrimary }}
          modifiers={[height(buttonHeight), width(92)]}>
          <Text color={colors.textPrimary}>Reply</Text>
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
