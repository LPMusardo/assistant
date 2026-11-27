import type { PageSnapshot } from './page-driver';
import { truncate } from '@/shared/text';

/** Applique la limite de taille (Settings.llmMaxPageChars) au contenu de page envoyé au LLM. */
export function limitSnapshot(snapshot: PageSnapshot, maxChars: number): PageSnapshot {
  return { ...snapshot, content: truncate(snapshot.content, maxChars) };
}
