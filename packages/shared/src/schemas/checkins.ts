import { z } from 'zod';
import { BOOKING_STATUSES, CHECKIN_METHODS, WAITLIST_STATUSES } from '../enums.js';
import { uuidSchema } from './common.js';

// Stage 2: QR check-in, kiosk tablets, group roster and the realtime (WebSocket) events.
// See CLAUDE.md, «QR-отметка посещения».

const isoDateTime = z.iso.datetime({ offset: true });

// ---------- kiosk devices (staff) ----------

export const createKioskDeviceSchema = z
  .object({
    branchId: uuidSchema,
    name: z.string().trim().min(1).max(80),
  })
  .meta({ id: 'CreateKioskDevice' });
export type CreateKioskDevice = z.infer<typeof createKioskDeviceSchema>;

export const kioskDeviceSchema = z
  .object({
    id: uuidSchema,
    branchId: uuidSchema,
    name: z.string(),
    isActive: z.boolean(),
    pairedAt: isoDateTime.nullable(),
    lastSeenAt: isoDateTime.nullable(),
    /** A pairing code is waiting to be typed on the tablet until this time. */
    pairingExpiresAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
  })
  .meta({ id: 'KioskDevice' });
export type KioskDeviceDto = z.infer<typeof kioskDeviceSchema>;

/** One-time code shown to the admin once; the tablet types it on /kiosk. */
export const kioskPairingCodeSchema = z
  .object({
    device: kioskDeviceSchema,
    pairingCode: z.string().regex(/^\d{6}$/),
    pairingExpiresAt: isoDateTime,
  })
  .meta({ id: 'KioskPairingCode' });
export type KioskPairingCodeDto = z.infer<typeof kioskPairingCodeSchema>;

// ---------- kiosk tablet ----------

export const kioskPairSchema = z
  .object({ code: z.string().regex(/^\d{6}$/) })
  .meta({ id: 'KioskPairRequest' });
export type KioskPair = z.infer<typeof kioskPairSchema>;

export const kioskInfoSchema = z
  .object({
    deviceId: uuidSchema,
    deviceName: z.string(),
    branchId: uuidSchema,
    branchName: z.string(),
    timezone: z.string(),
    checkinMode: z.enum(['kiosk_qr', 'client_qr']),
    qrRotateSec: z.number().int(),
  })
  .meta({ id: 'KioskInfo' });
export type KioskInfo = z.infer<typeof kioskInfoSchema>;

export const kioskPairResultSchema = z
  .object({
    /** Long-lived secret of the tablet: send as X-Kiosk-Token. Shown once. */
    deviceToken: z.string(),
    kiosk: kioskInfoSchema,
  })
  .meta({ id: 'KioskPairResult' });
export type KioskPairResult = z.infer<typeof kioskPairResultSchema>;

/** A rotating QR token: show it until `refreshAt`, it is accepted until `expiresAt`. */
export const qrTokenSchema = z
  .object({
    token: z.string(),
    issuedAt: isoDateTime,
    refreshAt: isoDateTime,
    expiresAt: isoDateTime,
  })
  .meta({ id: 'QrToken' });
export type QrTokenDto = z.infer<typeof qrTokenSchema>;

/** A row of the kiosk feed: no phone, no photo, the last name shortened to its initial. */
export const kioskCheckinSchema = z
  .object({
    checkinId: uuidSchema,
    displayName: z.string(),
    classTypeNameRu: z.string(),
    classTypeNameKk: z.string(),
    sessionStartsAt: isoDateTime,
    method: z.enum(CHECKIN_METHODS),
    at: isoDateTime,
  })
  .meta({ id: 'KioskCheckin' });
export type KioskCheckinDto = z.infer<typeof kioskCheckinSchema>;

// ---------- check-in ----------

export const checkinScanSchema = z
  .object({
    /** Text of the QR code on the kiosk. */
    token: z.string().min(10).max(400),
    /** Required only when the studio turns on the location check. */
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .meta({ id: 'CheckinScan' });
export type CheckinScan = z.infer<typeof checkinScanSchema>;

export const staffScanSchema = z
  .object({
    /** Text of the client's personal QR code (mode client_qr). */
    token: z.string().min(10).max(400),
  })
  .meta({ id: 'StaffScan' });
export type StaffScan = z.infer<typeof staffScanSchema>;

export const manualCheckinSchema = z
  .object({
    /** Required when the booking was already marked as a no-show. */
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .meta({ id: 'ManualCheckin' });
export type ManualCheckin = z.infer<typeof manualCheckinSchema>;

export const undoCheckinSchema = z
  .object({ reason: z.string().trim().min(3).max(500) })
  .meta({ id: 'UndoCheckin' });
export type UndoCheckin = z.infer<typeof undoCheckinSchema>;

export const checkinResultSchema = z
  .object({
    checkinId: uuidSchema,
    bookingId: uuidSchema,
    method: z.enum(CHECKIN_METHODS),
    at: isoDateTime,
    session: z.object({
      id: uuidSchema,
      startsAt: isoDateTime,
      classTypeNameRu: z.string(),
      classTypeNameKk: z.string(),
    }),
    /** Balance after the visit was written off; null if the booking had no membership. */
    membership: z
      .object({
        id: uuidSchema,
        visitsTotal: z.number().int().nullable(),
        visitsLeft: z.number().int().nullable(),
        reserved: z.number().int(),
      })
      .nullable(),
  })
  .meta({ id: 'CheckinResult' });
export type CheckinResultDto = z.infer<typeof checkinResultSchema>;

// ---------- roster (trainer and admin) ----------

export const rosterEntrySchema = z
  .object({
    bookingId: uuidSchema,
    userId: uuidSchema,
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    /** Admins only; null for trainers. */
    phone: z.string().nullable(),
    status: z.enum(BOOKING_STATUSES),
    checkedInAt: isoDateTime.nullable(),
    checkinMethod: z.enum(CHECKIN_METHODS).nullable(),
    /** Visits of this client in the studio before, to spot newcomers. */
    visitsInStudio: z.number().int(),
    membershipName: z.string().nullable(),
  })
  .meta({ id: 'RosterEntry' });
export type RosterEntryDto = z.infer<typeof rosterEntrySchema>;

export const rosterSchema = z
  .object({
    sessionId: uuidSchema,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    capacity: z.number().int(),
    classTypeNameRu: z.string(),
    classTypeNameKk: z.string(),
    entries: z.array(rosterEntrySchema),
    waitlist: z.array(
      z.object({
        id: uuidSchema,
        userId: uuidSchema,
        firstName: z.string().nullable(),
        lastName: z.string().nullable(),
        status: z.enum(WAITLIST_STATUSES),
        position: z.number().int().nullable(),
      }),
    ),
  })
  .meta({ id: 'Roster' });
export type RosterDto = z.infer<typeof rosterSchema>;

// ---------- realtime (socket.io) ----------

/**
 * Namespaces of the WebSocket gateway (socket.io on the API origin, path /ws).
 * - /live: public seat counters. Emit `watch` { sessionIds?, branchId?, date? } → `seats`.
 * - /kiosk: auth { kioskToken } → `qr` (rotating token) and `checkin` (feed row).
 * - /staff: auth { accessToken } (trainer, admin, owner). Emit `roster:watch` { sessionId }
 *   → `roster` on every change of a booking of that session.
 */
export const WS_PATH = '/ws';
export const WS_NAMESPACES = { live: '/live', kiosk: '/kiosk', staff: '/staff' } as const;

export const liveWatchSchema = z
  .object({
    sessionIds: z.array(uuidSchema).max(300).optional(),
    /** A whole studio day of a branch: YYYY-MM-DD in the studio time zone. */
    branchId: uuidSchema.optional(),
    date: z.iso.date().optional(),
  })
  .refine((v) => !!v.sessionIds?.length || (!!v.branchId && !!v.date), {
    message: 'sessionIds or branchId + date',
  });
export type LiveWatch = z.infer<typeof liveWatchSchema>;

export interface SeatsEvent {
  sessionId: string;
  capacity: number;
  booked: number;
  free: number;
  waitlist: number;
}

export type KioskQrEvent = QrTokenDto;
export type KioskCheckinEvent = KioskCheckinDto;

export interface RosterEvent {
  sessionId: string;
  bookingId: string;
  userId: string;
  status: (typeof BOOKING_STATUSES)[number];
  checkedInAt: string | null;
  checkinMethod: (typeof CHECKIN_METHODS)[number] | null;
}

/** Kiosk display name: «Анна К.». */
export function shortName(first: string | null, last: string | null): string {
  const f = (first ?? '').trim();
  const l = (last ?? '').trim();
  if (!f && !l) return '—';
  if (!l) return f;
  if (!f) return `${l[0]!.toUpperCase()}.`;
  return `${f} ${l[0]!.toUpperCase()}.`;
}
