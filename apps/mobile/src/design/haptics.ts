import * as Haptics from 'expo-haptics';

export type HapticKind =
  | 'selection'
  | 'light'
  | 'medium'
  | 'success'
  | 'warning'
  | 'error';

function safely(promise: Promise<void>): void {
  void promise.catch(() => undefined);
}

/** Haptics are an enhancement: unsupported devices simply get no feedback. */
export function fireHaptic(kind: HapticKind): void {
  try {
    switch (kind) {
      case 'selection':
        safely(Haptics.selectionAsync());
        break;
      case 'light':
        safely(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
        break;
      case 'medium':
        safely(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
        break;
      case 'success':
        safely(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
        break;
      case 'warning':
        safely(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
        break;
      case 'error':
        safely(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
        break;
      default:
        break;
    }
  } catch {
    // No haptic engine on this device/emulator.
  }
}
