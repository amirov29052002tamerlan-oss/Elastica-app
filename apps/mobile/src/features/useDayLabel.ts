import { addDays, zonedDate } from '@elastica/shared';
import { useTranslation } from 'react-i18next';
import { useLocale, useTz } from '../lib/hooks';
import { dayMonth, formatTime, weekdayShort } from '../lib/time';

/** «Сегодня, 19:00» / «Завтра, 08:00» / «Ср, 17 декабря, 19:00» in studio time. */
export function useWhen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const tz = useTz();
  return (iso: string, now = new Date()) => {
    const date = zonedDate(new Date(iso), tz);
    const today = zonedDate(now, tz);
    const day =
      date === today
        ? t('common.today')
        : date === addDays(today, 1)
          ? t('common.tomorrow')
          : `${weekdayShort(date, locale)}, ${dayMonth(date, locale)}`;
    return `${day}, ${formatTime(iso, tz)}`;
  };
}
