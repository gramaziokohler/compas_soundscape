/** Unified listener card item type covering single and grid listeners. */

import type { ReceiverData, GridListenerData } from '@/types/receiver';

// Unified listener card item (single + grid) satisfying CardBaseConfig
type SingleListenerConfig = ReceiverData & { type: 'listener'; display_name?: string };
type GridListenerConfig = GridListenerData & { type: 'grid-listener'; display_name?: string };
export type ListenerItemConfig = SingleListenerConfig | GridListenerConfig;
