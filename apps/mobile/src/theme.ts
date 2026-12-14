import { palette } from '@elastica/shared';
import { useColorScheme } from 'react-native';

/** Colors from packages/shared/theme; dark theme follows the system setting. */
export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return palette[scheme];
}
