import { spacing } from '@elastica/shared';
import { StyleSheet, View } from 'react-native';
import { Button } from './Button';
import { T } from './Text';

/** Empty list with a clear next step («Записей пока нет — посмотреть расписание»). */
export function EmptyState({
  title,
  text,
  action,
  onAction,
}: {
  title: string;
  text?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.root}>
      <T variant="title" center>
        {title}
      </T>
      {text ? (
        <T color="textMuted" center>
          {text}
        </T>
      ) : null}
      {action && onAction ? <Button title={action} onPress={onAction} variant="secondary" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.md,
    alignItems: 'stretch',
  },
});
