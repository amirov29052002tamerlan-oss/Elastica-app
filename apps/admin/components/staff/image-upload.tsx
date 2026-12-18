'use client';

import { contentAdminUpload, type UploadRequestKind } from '@elastica/api-client';
import { UPLOAD_CONTENT_TYPES, UPLOAD_MAX_BYTES } from '@elastica/shared';
import { ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { errorCode, unwrap } from '@/lib/api';
import { useT } from '@/lib/i18n';

type ContentType = (typeof UPLOAD_CONTENT_TYPES)[number];

/** Pick an image, get a presigned URL from the API, PUT the file straight to storage. */
export function ImageUpload({
  kind,
  value,
  onChange,
  label,
}: {
  kind: UploadRequestKind;
  value: string | null;
  onChange: (url: string | null) => void;
  label: string;
}) {
  const t = useT();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File) => {
    if (!(UPLOAD_CONTENT_TYPES as readonly string[]).includes(file.type))
      return toast(t('upload.badType'), 'error');
    if (file.size > UPLOAD_MAX_BYTES) return toast(t('upload.tooBig'), 'error');
    setBusy(true);
    try {
      const ticket = await unwrap(
        contentAdminUpload({ kind, contentType: file.type as ContentType, size: file.size }),
      );
      const res = await fetch(ticket.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!res.ok) throw new Error(`upload ${res.status}`);
      onChange(ticket.publicUrl);
    } catch (err) {
      const code = errorCode(err);
      toast(
        code === 'UPLOAD_UNAVAILABLE' ? t('errors.UPLOAD_UNAVAILABLE') : t('upload.failed'),
        'error',
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-3">
        {value ? (
          <img
            src={value}
            alt=""
            className="size-16 rounded-xl border border-border object-cover"
          />
        ) : (
          <div className="flex size-16 items-center justify-center rounded-xl border border-dashed border-border text-muted">
            <ImagePlus className="size-5" />
          </div>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? t('upload.uploading') : value ? t('upload.replace') : t('upload.choose')}
        </Button>
        {value ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('upload.remove')}
            onClick={() => onChange(null)}
          >
            <X className="size-4" />
          </Button>
        ) : null}
        <input
          ref={input}
          type="file"
          accept={UPLOAD_CONTENT_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
          }}
        />
      </div>
    </div>
  );
}
