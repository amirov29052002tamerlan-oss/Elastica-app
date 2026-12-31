import * as shared from '@elastica/shared';
import * as prisma from './generated/prisma/enums.js';

// packages/shared mirrors the Prisma enums for the clients; keep them identical.
const pairs: Array<[string, readonly string[], Record<string, string>]> = [
  ['Role', shared.ROLES, prisma.Role],
  ['Locale', shared.LOCALES, prisma.Locale],
  ['SessionStatus', shared.SESSION_STATUSES, prisma.SessionStatus],
  ['BookingStatus', shared.BOOKING_STATUSES, prisma.BookingStatus],
  ['BookingSource', shared.BOOKING_SOURCES, prisma.BookingSource],
  ['WaitlistStatus', shared.WAITLIST_STATUSES, prisma.WaitlistStatus],
  ['ActivationMode', shared.ACTIVATION_MODES, prisma.ActivationMode],
  ['MembershipStatus', shared.MEMBERSHIP_STATUSES, prisma.MembershipStatus],
  ['LedgerOp', shared.LEDGER_OPS, prisma.LedgerOp],
  ['OrderStatus', shared.ORDER_STATUSES, prisma.OrderStatus],
  ['PaymentProviderKind', shared.PAYMENT_PROVIDERS, prisma.PaymentProviderKind],
  ['CheckinMethod', shared.CHECKIN_METHODS, prisma.CheckinMethod],
  ['Platform', shared.PLATFORMS, prisma.Platform],
  ['CampaignStatus', shared.CAMPAIGN_STATUSES, prisma.CampaignStatus],
  ['CampaignRecipientStatus', shared.CAMPAIGN_RECIPIENT_STATUSES, prisma.CampaignRecipientStatus],
];

describe('shared enums match Prisma', () => {
  it.each(pairs)('%s', (_name, sharedValues, prismaEnum) => {
    expect([...sharedValues].sort()).toEqual(Object.values(prismaEnum).sort());
  });
});
