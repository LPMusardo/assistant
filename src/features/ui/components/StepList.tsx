import type { AgentSession } from '@/features/agent/agent-state';
import { describeAction } from '@/features/agent/observation';

export function StepList({ session }: { session: AgentSession }) {
  return (
    <section aria-labelledby="steps-title">
      <h2 id="steps-title">Tâche : {session.goal}</h2>
      {session.summary && <p className="summary">{session.summary}</p>}
      <ol className="steps">
        {session.steps.map((s) => (
          <li key={s.index} className={s.outcome.success ? 'ok' : 'ko'}>
            <strong>{s.decision.speak || describeAction(s.decision.action)}</strong>
            {s.source && s.source !== 'llm' && <em> (vous)</em>}
            <details>
              <summary>Détails</summary>
              <p>Action : {describeAction(s.decision.action)}</p>
              <p>Pensée : {s.decision.thought}</p>
              <p>Résultat : {s.outcome.message}</p>
              <p>Page : {s.url}</p>
            </details>
          </li>
        ))}
      </ol>
      {session.notes.length > 0 && (
        <>
          <h3>Notes</h3>
          <ul>
            {session.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
