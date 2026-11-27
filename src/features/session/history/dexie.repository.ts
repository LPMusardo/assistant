import Dexie, { type Table } from 'dexie';
import type { AgentSession } from '@/features/agent/agent-state';
import type { HistoryRepository } from './history.repository';

class HistoryDb extends Dexie {
  sessions!: Table<AgentSession, string>;
  constructor() {
    super('assistant-history');
    this.version(1).stores({ sessions: 'id, userId, startedAt, [userId+startedAt]' });
  }
}

/** IndexedDB (origine de l'extension) : partagé entre background, side panel et options. */
export class DexieHistoryRepository implements HistoryRepository {
  private readonly db = new HistoryDb();

  async save(session: AgentSession) {
    await this.db.sessions.put(structuredClone(session));
  }

  list(userId: string, limit = 20) {
    return this.db.sessions
      .where('[userId+startedAt]')
      .between([userId, Dexie.minKey], [userId, Dexie.maxKey])
      .reverse()
      .limit(limit)
      .toArray();
  }

  get(id: string) {
    return this.db.sessions.get(id);
  }

  async remove(id: string) {
    await this.db.sessions.delete(id);
  }
}
