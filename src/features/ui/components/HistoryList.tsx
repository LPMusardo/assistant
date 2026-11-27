import { useEffect, useState } from 'react';
import type { AgentSession } from '@/features/agent/agent-state';
import { getHistoryRepository } from '@/features/session/history/history-factory';
import { getOrCreateUserId } from '@/features/session/user-id';
import { STATUS_META } from '../status';
import { Icon } from './Icon';

export function HistoryList({ refreshKey, onRerun }: { refreshKey: string; onRerun(goal: string): void }) {
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  useEffect(() => {
    void getOrCreateUserId()
      .then((id) => getHistoryRepository().list(id, 15))
      .then(setSessions)
      .catch(() => setSessions([]));
  }, [refreshKey]);

  if (!sessions.length) return null;
  return (
    <details className="panel-section history">
      <summary>
        <Icon name="history" /> Historique des tâches ({sessions.length})
      </summary>
      <ul>
        {sessions.map((s) => {
          const meta = STATUS_META[s.status];
          return (
            <li key={s.id}>
              <span className={`history-status tone-${meta.tone}`}>
                <Icon name={meta.icon} />
              </span>
              <span className="history-text">
                <span className="history-goal">{s.goal}</span>
                <small>
                  {meta.label} · {new Date(s.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                </small>
              </span>
              <button type="button" className="with-icon compact" onClick={() => onRerun(s.goal)} aria-label={`Relancer : ${s.goal}`}>
                <Icon name="refresh" />
                Relancer
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
