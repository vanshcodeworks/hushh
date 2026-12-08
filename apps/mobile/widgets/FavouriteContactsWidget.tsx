/**
 * FavouritesWidget — "HUSHH Circle".
 *
 * Lists favourite contacts with per-contact `call:{contactId}` and `drop:{contactId}`
 * actions. Those targets are mapped to deep links in `src/widgets/bridge.ts`:
 * `hushh://call/:contactId` opens the call flow, `hushh://widget/record/:contactId`
 * opens the conversation recorder primed for that contact. Each row shows the
 * cached avatar (or initials monogram) and the contact's availability label
 * ("available" / "busy" / "offline" / "unavailable") pushed by `sync.ts`.
 * Nothing is executed here — the isolated widget runtime has no network,
 * no microphone and no key material. Colours mirror the dark palette in
 * `src/theme/tokens.ts` (in-file copy; the runtime cannot import it).
 *
 * ISOLATED RUNTIME CONTRACT (expo-widgets, Android):
 * - The `'widget'` directive is mandatory.
 * - No hooks, no async work, no imports of other modules, no module-scope constants.
 * - Only Jetpack Compose components/modifiers that Android widgets support.
 */

import { Box, Button, Column, Image, LazyColumn, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxWidth, height, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export interface FavouriteWidgetContact {
  id: string;
  name: string;
  /** File path inside `widgetsDirectory`; empty string renders a monogram placeholder. */
  avatarPath: string;
  available: boolean;
  /** "available" | "busy" | "offline" | "unavailable" — richer than the boolean ring. */
  availabilityLabel: string;
}

export interface FavouritesWidgetProps {
  contacts: FavouriteWidgetContact[];
}

const MAX_FAVOURITES = 6;

const FavouriteContactsWidget = (props: FavouritesWidgetProps) => {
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

  const avatarSize = 34;
  const ringSize = avatarSize + 6;
  const actionWidth = 62;
  const rowHeight = 54;

  const monogram = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
    if (parts.length === 0) return '·';
    const first = parts[0] ?? '';
    const second = parts.length > 1 ? (parts[1] ?? '') : '';
    return (first[0] ?? '') + (second[0] ?? '');
  };

  /** Defensive copy: never mutate a prop array inside the isolated runtime. */
  const safeContacts = Array.isArray(props.contacts) ? props.contacts : [];
  const contacts = safeContacts.filter(
    (contact) => typeof contact?.id === 'string' && contact.id.length > 0,
  );

  /**
   * `target` is a prop the expo-widgets runtime decorator reads to build a button interaction
   * event; `@expo/ui`'s public types do not model it. Declared inside the component because the
   * isolated widget runtime cannot see module scope.
   */
  type ActionButtonProps = Parameters<typeof Button>[0] & { target?: string };
  const ActionButton = Button as unknown as (props: ActionButtonProps) => React.JSX.Element;

  return (
    <Column
      modifiers={[fillMaxWidth(), paddingAll(12), background(colors.background), cornerRadius(20)]}>
      <Row modifiers={[fillMaxWidth(), height(18)]}>
        <Text color={colors.textPrimary}>HUSHH Circle</Text>
        <Spacer modifiers={[width(6)]} />
        <Text color={colors.textSecondary}>
          {contacts.length === 1 ? '1 contact' : `${contacts.length} contacts`}
        </Text>
      </Row>

      <Spacer modifiers={[height(10)]} />

      {contacts.length === 0 ? (
        <Box contentAlignment="center" modifiers={[fillMaxWidth(), height(80)]}>
          <Text color={colors.textSecondary}>No favourites yet</Text>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth(), height(3 * rowHeight)]}>
          <LazyColumn.Items
            data={contacts.slice(0, MAX_FAVOURITES)}
            keyExtractor={(contact) => contact.id}
            estimatedItemSize={rowHeight}>
            {({ item, index }) => {
              const rowBackground = index % 2 === 0 ? colors.surface : colors.background;
              const hasAvatar = typeof item.avatarPath === 'string' && item.avatarPath.length > 0;
              return (
                <Row modifiers={[fillMaxWidth(), height(rowHeight), paddingAll(6)]}>
                  <Box
                    modifiers={[
                      fillMaxWidth(1),
                      height(rowHeight - 12),
                      cornerRadius(12),
                      background(rowBackground),
                    ]}>
                    <Row modifiers={[fillMaxWidth(), height(rowHeight - 12)]}>
                      <Box
                        modifiers={[
                          size(ringSize, ringSize),
                          cornerRadius(ringSize / 2),
                          background(item.available ? colors.accent : colors.border),
                        ]}>
                        <Box
                          modifiers={[
                            size(avatarSize, avatarSize),
                            cornerRadius(avatarSize / 2),
                            background(colors.elevated),
                          ]}>
                          {hasAvatar ? (
                            <Image
                              source={{ uri: item.avatarPath }}
                              contentScale="crop"
                              modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2)]}
                            />
                          ) : (
                            <Box
                              contentAlignment="center"
                              modifiers={[size(avatarSize, avatarSize), cornerRadius(avatarSize / 2)]}>
                              <Text color={colors.textSecondary}>{monogram(item.name ?? '')}</Text>
                            </Box>
                          )}
                        </Box>
                      </Box>
                      <Spacer modifiers={[width(8)]} />
                      <Column modifiers={[fillMaxWidth(1)]}>
                        <Text color={colors.textPrimary} maxLines={1}>
                          {item.name && item.name.length > 0 ? item.name : 'Unknown'}
                        </Text>
                        <Spacer modifiers={[height(2)]} />
                        <Text color={item.available ? colors.accent : colors.textSecondary} maxLines={1}>
                          {typeof item.availabilityLabel === 'string' && item.availabilityLabel.length > 0
                            ? item.availabilityLabel
                            : item.available
                              ? 'available'
                              : 'offline'}
                        </Text>
                      </Column>
                      <ActionButton
                        target={`call:${item.id}`}
                        onClick={() => ({})}
                        colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
                        modifiers={[height(34), width(actionWidth)]}>
                        <Text color="#0E1015">Call</Text>
                      </ActionButton>
                      <Spacer modifiers={[width(6)]} />
                      <ActionButton
                        target={`drop:${item.id}`}
                        onClick={() => ({})}
                        colors={{ containerColor: colors.surface, contentColor: colors.secondary }}
                        modifiers={[height(34), width(actionWidth)]}>
                        <Text color={colors.secondary}>Drop</Text>
                      </ActionButton>
                    </Row>
                  </Box>
                </Row>
              );
            }}
          </LazyColumn.Items>
        </LazyColumn>
      )}
    </Column>
  );
};

export default createWidget('FavouriteContactsWidget', FavouriteContactsWidget, { contacts: [] });