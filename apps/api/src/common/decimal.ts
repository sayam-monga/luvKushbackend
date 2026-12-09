import { Prisma } from '@prisma/client';

export const D = Prisma.Decimal;
export type Decimal = Prisma.Decimal;
export const dec = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);
/** Serialise to a fixed 4-place string, matching NUMERIC(19,4). */
export const s4 = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toFixed(4));
