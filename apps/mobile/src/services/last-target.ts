import * as SecureStore from 'expo-secure-store';

/**
 * The last person the user sent a Drop to ("remember the last target").
 * Stored with the same SecureStore pattern as the onboarding flag in
 * `app/_layout.tsx` and the token store — no new dependency, no AsyncStorage.
 * Holds a user id only (never a display name or anything sensitive); the
 * caller resolves it against the loaded Circle and ignores it when that
 * person is no longer a contact.
 */
const LAST_TARGET_KEY = 'hushh.lastDropTargetUserId';

export async function rememberLastTarget(userId: string): Promise<void> {
  if (typeof userId !== 'string' || userId.length === 0) return;
  try {
    await SecureStore.setItemAsync(LAST_TARGET_KEY, userId);
  } catch {
    // A failed remember must never break sending; home falls back to favourites.
  }
}

export async function recallLastTarget(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(LAST_TARGET_KEY);
    return stored && stored.length > 0 ? stored : null;
  } catch {
    return null;
  }
}
