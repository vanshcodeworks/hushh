/**
 * PresenceWidget — "HUSHH Presence".
 *
 * Shows own availability/status from the snapshot `sync.ts` pushes, so the
 * user can see (and nudge) how they appear to their circle without opening
 * the app.
 *
 * Buttons:
 * - `presence:cycle` — ask the app to cycle own availability
 *   (available → busy → hidden → available) via `updateMe`.
 * - `presence:open` — open the profile screen (`hushh://presence`).
 *
 * ANDROID LIMITATION (expo-widgets SDK 58, verified in the native source):
 * a widget button is a `Glance` broadcast to the widget provider, not a
 * direct intent/URL. The provider re-renders this layout and forwards the
 * tap to JS via `addUserInteractionListener` **only while the app process
 * is alive**; when the app has been killed the tap is lost. There is no
 * widget-side way to call the network, so:
 *   - this widget never flips its own availability label on tap (that
 *     would be a lie when the `updateMe` call never happens), and
 *   - `presence:open` is the fallback for the killed-app case to the
 *     extent the same delivery path allows — the profile screen is where
 *     availability can always be changed by hand.
 *
 * Colours mirror the dark palette in `src/theme/tokens.ts` (in-file copy;
 * the isolated runtime cannot import the theme — see VoiceInboxWidget).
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
  /** Own status line; empty string renders the availability instead. */
  status: string;
  /** "available" | "busy" | "offline" | "hidden" (contract enum). */
  availability: string;
  /** File path inside `widgetsDirectory`; empty string renders a monogram placeholder. */
  avatarPath: string;
}

const PresenceWidget = (props: PresenceWidgetProps) => {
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

  const availability =
    typeof props.availability === 'string' && props.availability.length > 0 ? props.availability : 'hidden';
  const isAvailable = availability === 'available';
  const isBusy = availability === 'busy';
  const dotColor = isAvailable ? colors.accent : isBusy ? colors.secondary : colors.border;

  /** Next state in the cycle `sync.ts` applies with `updateMe`. */
  const nextLabel =
    availability === 'available' ? 'busy' : availability === 'busy' ? 'hidden' : 'available';

  const label = props.displayName && props.displayName.length > 0 ? props.displayName : 'You';
  const statusLabel =
    typeof props.status === 'string' && props.status.trim().length > 0 ? props.status.trim() : availability;
  const hasAvatar = typeof props.avatarPath === 'string' && props.avatarPath.length > 0;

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
        background(dotColor),
      ]}>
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
      modifiers={[fillMaxWidth(), paddingAll(12), background(colors.background), cornerRadius(20)]}>
      <Row modifiers={[fillMaxWidth(), height(52)]}>
        {Avatar}
        <Spacer modifiers={[width(10)]} />
        <Column modifiers={[fillMaxWidth(1)]}>
          <Row modifiers={[fillMaxWidth(), height(20)]}>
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

      <Spacer modifiers={[height(10)]} />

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
          colors={{ containerColor: colors.surface, contentColor: colors.secondary }}
          modifiers={[height(buttonHeight), width(84)]}>
          <Text color={colors.secondary}>Profile</Text>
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
