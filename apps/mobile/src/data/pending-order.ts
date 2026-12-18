import { create } from 'zustand';
import { AsyncStorage } from './storage';

const KEY = 'elastica.pendingOrder';

interface PendingOrder {
  id: string;
  number: string;
  savedAt: number;
}

interface State {
  order: PendingOrder | null;
  set(order: { id: string; number: string } | null): void;
}

/**
 * The order being paid right now. Kept in AsyncStorage: if the app is closed while the client
 * is in Kaspi, Home shows «Ожидаем оплату» after the restart.
 */
export const usePendingOrder = create<State>((set) => ({
  order: null,
  set(order) {
    const value = order ? { ...order, savedAt: Date.now() } : null;
    set({ order: value });
    void (value ? AsyncStorage.setItem(KEY, JSON.stringify(value)) : AsyncStorage.removeItem(KEY));
  },
}));

export async function hydratePendingOrder() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) usePendingOrder.setState({ order: JSON.parse(raw) as PendingOrder });
  } catch {
    // a broken entry is dropped: the order is still in the payment history
    await AsyncStorage.removeItem(KEY);
  }
}
