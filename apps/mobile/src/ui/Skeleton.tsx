import { radius } from '@elastica/shared';
import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue } from 'react-native';
import { useTheme } from './theme';

/** Placeholder block while data loads (skeletons instead of spinners). */
export function Skeleton({
  height = 20,
  width = '100%',
  r = radius.sm,
}: {
  height?: number;
  width?: DimensionValue;
  r?: number;
}) {
  const c = useTheme();
  const opacity = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, width, borderRadius: r, backgroundColor: c.surfaceMuted, opacity }}
    />
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  const c = useTheme();
  return (
    <Animated.View
      style={{
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: c.border,
        backgroundColor: c.surface,
        padding: 16,
        gap: 10,
      }}
    >
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === 0 ? '60%' : i === lines - 1 ? '40%' : '90%'} />
      ))}
    </Animated.View>
  );
}
