import { useState } from 'react';
import { agentMessaging } from '@/shared/messaging/protocol';
import type { PageSnapshot } from '@/features/dom/page-driver';
import { Icon } from './Icon';

/** Outil dev : voir exactement ce que le LLM reçoit pour l'onglet actif. */
export function DebugPanel() {
  const [snap, setSnap] = useState<PageSnapshot | null>(null);
  const [err, setErr] = useState('');
  const load = () =>
    agentMessaging
      .sendMessage('debugSnapshot')
      .then((s) => (setSnap(s), setErr('')))
      .catch((e: Error) => setErr(e.message));
  return (
    <details className="panel-section debug">
      <summary>
        <Icon name="code" /> Debug : page vue par l’IA
      </summary>
      <button type="button" onClick={load}>
        Capturer l’onglet actif
      </button>
      {err && <p role="alert">{err}</p>}
      {snap && <pre>{[snap.url, snap.header, snap.content, snap.footer].join('\n')}</pre>}
    </details>
  );
}
