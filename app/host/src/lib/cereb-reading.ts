import type { ChatMessage } from './types';

type Read = Pick<ChatMessage, 'cerebMemories' | 'decisions' | 'contextFolded' | 'contextParts' | 'cerebSettings'>;

/**
 * Cereb patch 0160: what the `cereb` field of a `done` frame puts on the reply: the memories the gateway used (the chip under the
 * answer), its decisions (what a thumb teaches), what compaction folded away and what filled the window (the counter and its
 * sheet), and the settings served. A turn the gateway did not read changes nothing on the reply.
 */
export function cerebReading(raw: unknown): Partial<Read> {
  if (!raw || typeof raw !== 'object') return {};
  const read = raw as { memories?: unknown; decisions?: unknown; folded?: unknown; context?: unknown; settings?: unknown };
  return {
    cerebMemories: Array.isArray(read.memories) ? read.memories as Read['cerebMemories'] : undefined,
    decisions: Array.isArray(read.decisions) ? read.decisions as string[] : undefined,
    contextFolded: Number(read.folded) || 0,
    contextParts: (read.context as Read['contextParts']) ?? undefined,
    cerebSettings: (read.settings as Read['cerebSettings']) ?? undefined,
  };
}
