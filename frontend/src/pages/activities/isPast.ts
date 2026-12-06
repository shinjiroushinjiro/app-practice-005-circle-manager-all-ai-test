import type { Activity } from '../../api/activities';
import { todayInTokyo } from '../../format';

/** 「過ぎた」は昨日まで（今日の活動は、まだ来ていない。D-14） */
export const isPast = (a: Activity): boolean => a.heldOn < todayInTokyo();
