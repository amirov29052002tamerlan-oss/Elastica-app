import type { Event } from 'expo-calendar/legacy';
import { Platform } from 'react-native';

/**
 * Opens the phone's own «new event» form with the class filled in; the client saves it there.
 * No access to the calendar is needed, except on iOS 16, where the form itself asks for it.
 * Resolves to false when she closed the form. Android never says whether she saved.
 */
export async function addEventWithSystemForm(
  event: Pick<Event, 'title' | 'location' | 'timeZone' | 'alarms'> & {
    startDate: Date;
    endDate: Date;
  },
): Promise<boolean> {
  // SDK 58 keeps this function in the legacy entry only: the main one throws
  const Calendar = await import('expo-calendar/legacy');
  if (Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) < 17) {
    const { granted } = await Calendar.requestCalendarPermissionsAsync();
    if (!granted) return false;
  }
  const { action } = await Calendar.createEventInCalendarAsync(event);
  return action === Calendar.CalendarDialogResultActions.saved;
}
