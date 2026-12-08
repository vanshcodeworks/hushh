/**
 * QuickVoiceWidget — "HUSHH Quick Voice".
 *
 * Tapping Record carries `target="record:{contactId}"`, which `bridge.ts`
 * maps to `hushh://widget/record/:contactId` → the conversation recorder,
 * primed for that contact. The widget itself never touches the microphone:
 * it only shows the contact/availability the app pushed through
 * `updateSnapshot`, and Record does not flip a fake "recording" label here —
 * real recording state is owned by the app (see `sync.ts` honest
 * placeholders) and only arrives when the app opens.
 *
 * Colours mirror the dark palette in `src/theme/tokens.ts` (in-file copy;
 * the isolated runtime cannot import the theme — see VoiceInboxWidget).
 *
 * ISOLATED RUNTIME CONTRACT (expo-widgets, Android):
 * - The `'widget'` directive is mandatory.
 * - No hooks, no async work, no imports of other modules, no module-scope constants.
 *   Every value used below is declared inside the component body.
 * - Only Jetpack Compose components/modifiers that Android widgets support.
 */

import { Box, Button, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxWidth, height, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export interface QuickVoiceWidgetProps {
  /** Selected quick-voice contact id; drives the `record:{contactId}` target. */
  contactId: string;
  contactName: string;
  /** File path inside `widgetsDirectory`; empty string renders a monogram placeholder. */
  contactAvatarPath: string;
  /** "available" | "busy" | "offline" | "unavailable" for the selected contact. */
  availabilityLabel: string;
  recording: boolean;
  durationSeconds: number;
}

const QuickVoiceWidget = (props: QuickVoiceWidgetProps) => {
  'widget';

  const colors = {
    background: '#0E1015',
    surface: '#171A21',
    elevated: '#20242D',
    border: '#262A33',
    accent: '#C8F477',
    recording: '#FF6B78',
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

  const label = props.contactName && props.contactName.length > 0 ? props.contactName : 'Pick a contact';
  const hasContact = typeof props.contactId === 'string' && props.contactId.length > 0;
  const availabilityLabel =
    typeof props.availabilityLabel === 'string' && props.availabilityLabel.length > 0
      ? props.availabilityLabel
      : '';
  const subLabel = props.recording
    ? `● ${formatDuration(props.durationSeconds)}`
    : hasContact && availabilityLabel.length > 0
      ? availabilityLabel
      : 'not recording';
  const hasAvatar = typeof props.contactAvatarPath === 'string' && props.contactAvatarPath.length > 0;

  /**
   * `target` is a prop the expo-widgets runtime decorator reads to build a button interaction
   * event; `@expo/ui`'s public types do not model it. Declared inside the component because the
   * isolated widget runtime cannot see module scope.
   */
  type ActionButtonProps = Parameters<typeof Button>[0] & { target?: string };
  const ActionButton = Button as unknown as (props: ActionButtonProps) => React.JSX.Element;

  /** Monogram fallback so the row keeps a stable width when no avatar is cached yet. */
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
        background(props.recording ? colors.recording : colors.accent),
      ]}>
      <Box
        modifiers={[
          size(avatarSize, avatarSize),
          cornerRadius(avatarSize / 2),
          background(colors.surface),
        ]}>
        {hasAvatar ? (
          <Image
            source={{ uri: props.contactAvatarPath }}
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
          <Text color={colors.textPrimary} maxLines={1}>
            {label}
          </Text>
          <Spacer modifiers={[height(2)]} />
          <Text color={props.recording ? colors.recording : colors.textSecondary} maxLines={1}>
            {subLabel}
          </Text>
        </Column>
      </Row>

      <Spacer modifiers={[height(12)]} />

      <Row modifiers={[fillMaxWidth(), height(buttonHeight)]}>
        <ActionButton
          target={hasContact ? `record:${props.contactId}` : 'record'}
          enabled={!props.recording}
          onClick={() => ({})}
          colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
          modifiers={[height(buttonHeight), fillMaxWidth(1)]}>
          <Text color="#0E1015">{props.recording ? 'Recording…' : 'Record'}</Text>
        </ActionButton>

        {props.recording ? (
          <>
            <Spacer modifiers={[width(8)]} />
            <ActionButton
              target="cancel"
              onClick={() => ({ recording: false, durationSeconds: 0 })}
              colors={{ containerColor: colors.elevated, contentColor: colors.textPrimary }}
              modifiers={[height(buttonHeight), width(84)]}>
              <Text color={colors.textPrimary}>Cancel</Text>
            </ActionButton>
            <Spacer modifiers={[width(8)]} />
            <ActionButton
              target="send"
              onClick={() => ({ recording: false, durationSeconds: 0 })}
              colors={{ containerColor: colors.recording, contentColor: '#0E1015' }}
              modifiers={[height(buttonHeight), width(84)]}>
              <Text color="#0E1015">Send</Text>
            </ActionButton>
          </>
        ) : null}
      </Row>
    </Column>
  );
};

export default createWidget('QuickVoiceWidget', QuickVoiceWidget, {
  contactId: '',
  contactName: '',
  contactAvatarPath: '',
  availabilityLabel: '',
  recording: false,
  durationSeconds: 0,
});