import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppConfig, useCancelBooking } from '../data/queries';
import { isLateCancel } from '../lib/booking';
import { errorKey } from '../lib/errors';
import { Button, Sheet, T, toast } from '../ui';

interface Target {
  bookingId: string;
  startsAt: string;
}

/**
 * Cancellation with the late-cancel warning from CLAUDE.md: «Отмена менее чем за 12 часов:
 * занятие будет списано». The server decides; the sheet only explains it beforehand.
 */
export function useCancelFlow() {
  const { t } = useTranslation();
  const config = useAppConfig().data;
  const cancel = useCancelBooking();
  const [target, setTarget] = useState<Target | null>(null);
  const hours = config?.freeCancelHours ?? 12;
  const late = target ? isLateCancel(target.startsAt, new Date(), hours) : false;
  const burns = late && (config?.lateCancelBurns ?? true);

  const confirm = () => {
    if (!target) return;
    cancel.mutate(
      { bookingId: target.bookingId, confirmLate: late },
      {
        onSuccess: () => {
          setTarget(null);
          toast.success(t('session.cancelled'));
        },
        onError: (e) => {
          setTarget(null);
          toast.error(t(errorKey(e)));
        },
      },
    );
  };

  const sheet = (
    <Sheet
      visible={!!target}
      onClose={() => setTarget(null)}
      title={burns ? t('session.lateTitle') : t('session.cancelConfirm')}
    >
      <T color={burns ? 'warning' : 'textMuted'}>
        {burns ? t('session.lateText', { hours }) : t('session.cancelFree')}
      </T>
      <Button
        testID="cancel-confirm"
        variant="danger"
        title={burns ? t('session.lateConfirm') : t('session.cancelBooking')}
        loading={cancel.isPending}
        onPress={confirm}
      />
      <Button variant="ghost" title={t('common.close')} onPress={() => setTarget(null)} />
    </Sheet>
  );

  return { start: setTarget, sheet };
}
