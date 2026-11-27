import type { AgentSession, AgentStep } from '@/features/agent/agent-state';
import { describeAction } from '@/features/agent/observation';
import { actionIcon, actionLabel, STATUS_META } from '../status';
import { Icon } from './Icon';
import { LlmIndicator } from './LlmIndicator';

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const byUser = (s: AgentStep) => !!s.source && s.source !== 'llm';

/**
 * Carte de la tâche : l'objectif (ce que l'utilisateur a demandé) en tête, bien séparé de la frise
 * des étapes (ce que l'assistant a fait pour y arriver). Le statut et les contrôles sont dans la zone haute.
 */
export function StepList({ session }: { session: AgentSession }) {
  const meta = STATUS_META[session.status];
  const count = session.steps.length;
  const finished = session.status === 'done' || session.status === 'failed' || session.status === 'stopped';
  return (
    <section className="task-card" aria-labelledby="task-goal">
      <header className="task-header">
        <span className="task-icon">
          <Icon name="target" />
        </span>
        <div>
          <p className="eyebrow">Objectif</p>
          <h2 id="task-goal" className="task-goal">
            {session.goal}
          </h2>
          <p className="task-meta">
            <span>
              {count} étape{count > 1 ? 's' : ''}
            </span>
            <span>depuis {time(session.startedAt)}</span>
          </p>
        </div>
      </header>

      {session.summary && finished && (
        <div className={`task-result tone-${meta.tone}`}>
          <Icon name={meta.icon} />
          <div>
            <p className="eyebrow">Résultat</p>
            <p>{session.summary}</p>
          </div>
        </div>
      )}

      <h3 className="steps-title">Étapes</h3>
      {count === 0 && session.status !== 'running' ? (
        <p className="steps-empty">Aucune étape pour le moment.</p>
      ) : (
        <ol className="timeline">
          {session.steps.map((s, i) => {
            const failed = !s.outcome.success;
            const latest = i === count - 1;
            return (
              <li key={s.index} className={`step ${failed ? 'ko' : 'ok'} ${latest ? 'latest' : ''}`}>
                <span className="step-marker">
                  <Icon name={failed ? 'x' : actionIcon(s.decision.action.type)} />
                </span>
                <div className="step-body">
                  <p className="step-title">
                    {s.decision.speak || actionLabel(s.decision.action)}
                    {failed && <span className="visually-hidden"> (échec)</span>}
                  </p>
                  <p className="step-meta">
                    <span>Étape {s.index}</span>
                    {s.decision.speak && <span>{actionLabel(s.decision.action)}</span>}
                    {byUser(s) && (
                      <span className="badge-user">
                        <Icon name="user" />
                        Vous
                      </span>
                    )}
                  </p>
                  {failed && <p className="step-error">{s.outcome.message}</p>}
                  <details className="step-details">
                    <summary>Détails</summary>
                    <dl>
                      <dt>Pensée</dt>
                      <dd>{s.decision.thought || '—'}</dd>
                      {s.spoken && (
                        <>
                          <dt>Prononcé</dt>
                          <dd>
                            {s.spoken.length === 0
                              ? 'Rien'
                              : s.spoken.map((t, k) => (
                                  <p key={k} className="step-spoken">
                                    « {t} »
                                  </p>
                                ))}
                          </dd>
                        </>
                      )}
                      <dt>Action</dt>
                      <dd>
                        <code>{describeAction(s.decision.action)}</code>
                      </dd>
                      <dt>Résultat</dt>
                      <dd>{s.outcome.message}</dd>
                      <dt>Page</dt>
                      <dd className="url">{s.url}</dd>
                    </dl>
                  </details>
                </div>
              </li>
            );
          })}
          <LlmIndicator />
        </ol>
      )}

      {session.notes.length > 0 && (
        <details className="notes">
          <summary>
            <Icon name="note" /> Notes ({session.notes.length})
          </summary>
          <ul>
            {session.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
