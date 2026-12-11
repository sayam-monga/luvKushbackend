import type { QrStatus } from '@wholesaleos/contracts';
import { Badge, type BadgeTone } from './ui';

const TONE: Record<QrStatus, BadgeTone> = { BLANK: 'gray', ACTIVE: 'green', EMPTY: 'amber', VOID: 'red' };
export const STICKER_STATUS_LABEL: Record<QrStatus, string> = { BLANK: 'Blank', ACTIVE: 'In a box', EMPTY: 'Empty', VOID: 'Voided' };

export function StickerStatus({ status }: { status: QrStatus }) {
  return <Badge tone={TONE[status]}>{STICKER_STATUS_LABEL[status]}</Badge>;
}
