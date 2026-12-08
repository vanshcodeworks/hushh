/**
 * QuickVoiceWidget — "HUSHH Quick Voice".
 *
 * One tap on Record deep-links into the app
 * (`hushh://widget/record/:contactId`) with the recorder primed for the
 * selected contact. The widget never touches the microphone and never
 * fakes a recording state; liveness copy comes from the app snapshot.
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

export interface QuickVoiceWidgetProps {
  contactId: string;
  contactName: string;
  contactAvatarPath: string;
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
    border: '#39415A',
    accent: '#C8F477',
    teal: '#3ED9C5',
    recording: '#FF7A85',
    textPrimary: '#F5F5F0',
    textSecondary: '#9A9EAA',
  };

  const avatarSize = 44;
  const ringSize = avatarSize + 6;
  const buttonHeight = 48;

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
    ? `Recording ${formatDuration(props.durationSeconds)}`
    : hasContact
      ? availabilityLabel.length > 0
        ? availabilityLabel
        : 'Tap record, then hold to talk'
      : 'Tap to pick who gets it';
  const hasAvatar = typeof props.contactAvatarPath === 'string' && props.contactAvatarPath.length > 0;
  const ringColor = props.recording ? colors.recording : hasContact ? colors.accent : colors.border;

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
      modifiers={[size(ringSize, ringSize), cornerRadius(ringSize / 2), background(ringColor)]}>
      <Box modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2), background(colors.surface)]}>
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
      modifiers={[fillMaxWidth(), paddingAll(16), background(colors.background), cornerRadius(24)]}>
      <Row modifiers={[fillMaxWidth(), height(20)]}>
        <Text color={colors.teal}>HUSHH</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={colors.textSecondary}>Quick voice</Text>
      </Row>

      <Spacer modifiers={[height(14)]} />

      <Row modifiers={[fillMaxWidth(), height(56)]}>
        {Avatar}
        <Spacer modifiers={[width(12)]} />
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

      <Spacer modifiers={[height(14)]} />

      <Row modifiers={[fillMaxWidth(), height(buttonHeight)]}>
        <ActionButton
          target={hasContact ? `record:${props.contactId}` : 'record'}
          enabled={!props.recording}
          onClick={() => ({})}
          colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
          modifiers={[height(buttonHeight), fillMaxWidth(1)]}>
          <Text color="#0E1015">{props.recording ? 'Recording…' : 'Record'}</Text>
        </ActionButton>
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
