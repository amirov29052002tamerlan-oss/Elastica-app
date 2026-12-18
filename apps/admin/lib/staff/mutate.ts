'use client';

import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/toast';
import { errorCode } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * A mutation that refreshes the given queries and reports the result: success text from
 * `done` (an i18n key), errors by their API code (errors.<CODE>).
 */
export function useMutate<A, R>(
  fn: (args: A) => Promise<R>,
  opts: {
    invalidate?: QueryKey[];
    done?: string;
    onSuccess?: (r: R, a: A) => void;
    silentError?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, a) => {
      await Promise.all(
        (opts.invalidate ?? []).map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      if (opts.done) toast(t(opts.done));
      opts.onSuccess?.(r, a);
    },
    onError: (err) => {
      if (!opts.silentError) toast(t(`errors.${errorCode(err)}`), 'error');
    },
  });
}
