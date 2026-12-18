import { Image, View } from 'react-native';
import { T } from './Text';
import { useTheme } from './theme';

export function Avatar({
  uri,
  name,
  size = 40,
}: {
  uri?: string | null;
  name: string;
  size?: number;
}) {
  const c = useTheme();
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri)
    return (
      <Image
        source={{ uri }}
        style={[box, { backgroundColor: c.surfaceMuted }]}
        accessibilityIgnoresInvertColors
      />
    );
  return (
    <View
      style={[
        box,
        { backgroundColor: c.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
      ]}
    >
      <T variant="caption" color="accent" bold>
        {initials || '•'}
      </T>
    </View>
  );
}
