import { useEffect, useState } from 'react';
import type { AgentSession } from '@/features/agent/agent-state';
import { getHistoryRepository } from '@/features/session/history/history-factory';
import { getOrCreateUserId } from '@/features/session/user-id';

export function HistoryList({ refreshKey, onRerun }: { refreshKey: string; onRerun(goal: string): void }) {
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  useEffect(() => {
    void getOrCreateUserId()
      .then((id) => getHistoryRepository().list(id, 15))
      .then(setSessions);
  }, [refreshKey]);

  if (!sessions.length) return null;
  return (
    <details className="history">
      <summary>Historique ({sessions.length})</summary>
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>
            <span>
              {new Date(s.startedAt).toLocaleString()} — {s.goal} — <em>{s.status}</em>
            </span>
            <button type="button" onClick={() => onRerun(s.goal)} aria-label={`Relancer : ${s.goal}`}>
              Relancer
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
