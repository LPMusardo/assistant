import type { HistoryRepository } from './history.repository';
import { DexieHistoryRepository } from './dexie.repository';

let instance: HistoryRepository | null = null;

/** Brancher ici un ApiHistoryRepository (Spring Boot) le moment venu. */
export function getHistoryRepository(): HistoryRepository {
  return (instance ??= new DexieHistoryRepository());
}
