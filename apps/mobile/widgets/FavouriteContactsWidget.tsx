/**
 * FavouriteContactsWidget — "HUSHH Circle".
 *
 * Favourite contacts with per-contact `call:`/`drop:` actions. Targets map
 * in `bridge.ts`/`logic.ts`: `call:` starts a fresh call with that person,
 * `drop:` opens their conversation with the recorder primed. Nothing runs
 * in the widget (no network, mic, or keys).
 *
 * Defensive by design: every prop is treated as possibly missing or
 * mistyped (a stale snapshot from an older build must never crash the
 * widget render). Colours mirror `src/theme/tokens.ts` (in-file copy; the
 * isolated runtime cannot import the theme — see `sync.ts`).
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
  avatarPath: string;
  available: boolean;
  availabilityLabel: string;
}

export interface FavouritesWidgetProps {
  contacts: FavouriteWidgetContact[];
  /** Legacy/optional: older snapshots may carry a cap; never required. */
  maxFav?: number;
}

const FavouriteContactsWidget = (props: FavouritesWidgetProps) => {
  'widget';

  const colors = {
    background: '#0E1015',
    surface: '#171A21',
    elevated: '#20242D',
    accent: '#C8F477',
    teal: '#3ED9C5',
    border: '#39415A',
    textPrimary: '#F5F5F0',
    textSecondary: '#9A9EAA',
    success: '#35C48D',
  };

  const avatarSize = 38;
  const ringSize = avatarSize + 6;
  const actionWidth = 64;
  const rowHeight = 60;
  const fallbackCap = 6;

  const monogram = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
    if (parts.length === 0) return 'H';
    const first = parts[0] ?? '';
    const second = parts.length > 1 ? (parts[1] ?? '') : '';
    return (first[0] ?? '') + (second[0] ?? '');
  };

  const rawCap =
    typeof props.maxFav === 'number' && Number.isFinite(props.maxFav) && props.maxFav > 0
      ? Math.floor(props.maxFav)
      : fallbackCap;
  const cap = Math.min(rawCap, 12);

  const safeContacts = Array.isArray(props.contacts) ? props.contacts : [];
  const contacts = safeContacts
    .filter((contact) => contact && typeof contact.id === 'string' && contact.id.length > 0)
    .slice(0, cap);

  type ActionButtonProps = Parameters<typeof Button>[0] & { target?: string };
  const ActionButton = Button as unknown as (props: ActionButtonProps) => React.JSX.Element;

  return (
    <Column
      modifiers={[fillMaxWidth(), paddingAll(16), background(colors.background), cornerRadius(24)]}>
      <Row modifiers={[fillMaxWidth(), height(24)]}>
        <Text color={colors.teal}>HUSHH</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={colors.textPrimary}>Circle</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={colors.textSecondary}>
          {contacts.length === 1 ? '1 person' : `${contacts.length} people`}
        </Text>
      </Row>

      <Spacer modifiers={[height(12)]} />

      {contacts.length === 0 ? (
        <Box contentAlignment="center" modifiers={[fillMaxWidth(), height(96)]}>
          <Column>
            <Text color={colors.textSecondary}>No favourites yet</Text>
            <Spacer modifiers={[height(4)]} />
            <Text color={colors.textSecondary}>Pin someone in Circle</Text>
          </Column>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth(), height(3 * rowHeight)]}>
          <LazyColumn.Items
            data={contacts}
            keyExtractor={(contact) => contact.id}
            estimatedItemSize={rowHeight}>
            {({ item, index }) => {
              const rowBackground = index % 2 === 0 ? colors.surface : colors.background;
              const hasAvatar = typeof item.avatarPath === 'string' && item.avatarPath.length > 0;
              const statusLabel =
                typeof item.availabilityLabel === 'string' && item.availabilityLabel.length > 0
                  ? item.availabilityLabel
                  : item.available
                    ? 'available'
                    : 'offline';
              return (
                <Row modifiers={[fillMaxWidth(), height(rowHeight)]}>
                  <Box
                    modifiers={[
                      fillMaxWidth(1),
                      height(rowHeight - 8),
                      cornerRadius(16),
                      background(rowBackground),
                    ]}>
                    <Row modifiers={[fillMaxWidth(), height(rowHeight - 8)]}>
                      <Box
                        modifiers={[
                          size(ringSize, ringSize),
                          cornerRadius(ringSize / 2),
                          background(item.available ? colors.success : colors.border),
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
                      <Spacer modifiers={[width(10)]} />
                      <Column modifiers={[fillMaxWidth(1)]}>
                        <Text color={colors.textPrimary} maxLines={1}>
                          {item.name && item.name.length > 0 ? item.name : 'Unknown'}
                        </Text>
                        <Spacer modifiers={[height(2)]} />
                        <Text color={item.available ? colors.success : colors.textSecondary} maxLines={1}>
                          {statusLabel}
                        </Text>
                      </Column>
                      <ActionButton
                        target={`call:${item.id}`}
                        onClick={() => ({})}
                        colors={{ containerColor: colors.accent, contentColor: '#0E1015' }}
                        modifiers={[height(40), width(actionWidth)]}>
                        <Text color="#0E1015">Call</Text>
                      </ActionButton>
                      <Spacer modifiers={[width(6)]} />
                      <ActionButton
                        target={`drop:${item.id}`}
                        onClick={() => ({})}
                        colors={{ containerColor: colors.elevated, contentColor: colors.textPrimary }}
                        modifiers={[height(40), width(actionWidth)]}>
                        <Text color={colors.textPrimary}>Drop</Text>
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

export default createWidget('FavouriteContactsWidget', FavouriteContactsWidget, { contacts: [], maxFav: 6 });
