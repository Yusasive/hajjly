import { Controller, Get } from '@nestjs/common';
import type { OperatorPayoutsView } from '@hajjly/shared';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { CurrentUser, Roles, type AuthUser } from '../identity';

const SETTLEMENT_DAYS = 2;
const DAY_MS = 86_400_000;

@Roles('OPERATOR')
@Controller('operator')
export class OperatorPayoutsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('payouts')
  async payouts(@CurrentUser() user: AuthUser): Promise<OperatorPayoutsView> {
    if (!user.operatorId) throw ApiError.notFound('Operator workspace not found.');
    const [op, bookings, firstPkg] = await Promise.all([
      this.prisma.operator.findUnique({ where: { id: user.operatorId } }),
      this.prisma.booking.findMany({
        where: { cohort: { package: { operatorId: user.operatorId } }, status: 'PAID' },
        include: { user: true, cohort: true },
        orderBy: [{ fullyPaidAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        take: 300,
      }),
      this.prisma.package.findFirst({ where: { operatorId: user.operatorId }, orderBy: { updatedAt: 'desc' } }),
    ]);
    if (!op) throw ApiError.notFound('Operator not found.');

    const cutoff = new Date(Date.now() - SETTLEMENT_DAYS * DAY_MS);
    let inBankMinor = 0n;
    let inBankSeats = 0;
    let onItsWayMinor = 0n;
    let onItsWaySeats = 0;
    let stillPayingSeats = 0;

    const rows: OperatorPayoutsView['rows'] = [];
    for (const b of bookings) {
      if (!b.fullyPaidAt) {
        stillPayingSeats += 1;
        continue;
      }
      const onItsWay = b.fullyPaidAt >= cutoff;
      if (onItsWay) {
        onItsWayMinor += b.packagePriceMinor;
        onItsWaySeats += 1;
      } else {
        inBankMinor += b.packagePriceMinor;
        inBankSeats += 1;
      }
      rows.push({
        bookingId: b.id,
        reference: b.reference,
        travellerName: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || b.user.email || 'Traveller',
        cohortTitle: b.cohort.title,
        fullyPaidAt: b.fullyPaidAt.toISOString(),
        operatorShareMinor: b.packagePriceMinor.toString(),
        currency: b.currency,
        status: onItsWay ? 'ON_ITS_WAY' : 'IN_BANK',
      });
    }

    const pkgPrice = firstPkg?.priceMinor ?? 340_000_000n;
    const serviceFee = firstPkg?.serviceFeeMinor ?? 20_000_000n;

    return {
      inBankMinor: inBankMinor.toString(),
      inBankSeats,
      onItsWayMinor: onItsWayMinor.toString(),
      onItsWaySeats,
      stillPayingSeats,
      currency: firstPkg?.currency ?? 'NGN',
      sampleBreakdown: {
        travellerPaysMinor: (pkgPrice + serviceFee).toString(),
        serviceFeeMinor: serviceFee.toString(),
        operatorShareMinor: pkgPrice.toString(),
      },
      bank: {
        accountName: op.name,
        bankName: op.bankName,
        accountLast4: op.bankAccountLast4,
        subaccountCode: op.paystackSubaccount,
      },
      rows,
    };
  }
}
