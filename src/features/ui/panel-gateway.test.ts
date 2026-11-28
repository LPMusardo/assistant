import { describe, expect, it } from 'vitest';
import type { AgentSession } from '@/features/agent/agent-state';
import { AGENT_PORT_NAME, type PortMessage } from '@/shared/messaging/protocol';
import { PanelGateway, type PanelConnection } from './panel-gateway';

function fakePort(name = AGENT_PORT_NAME) {
  const received: PortMessage[] = [];
  let disconnect = () => {};
  const port: PanelConnection = {
    name,
    postMessage: (m) => void received.push(m),
    onDisconnect: { addListener: (cb) => void (disconnect = cb) },
  };
  return { port, received, disconnect: () => disconnect() };
}

const START: PortMessage = { kind: 'command', command: 'start-listening' };
const session = { id: 's', status: 'running' } as AgentSession;

describe('PanelGateway', () => {
  it('diffuse les événements et ouvre le micro dans les panneaux connectés', () => {
    const g = new PanelGateway(() => null);
    const a = fakePort();
    const b = fakePort();
    g.attach(a.port);
    g.attach(b.port);
    g.emit({ type: 'speak', text: 'Bonjour' });
    g.listen('follow-up');
    for (const p of [a, b]) expect(p.received).toEqual([{ kind: 'event', event: { type: 'speak', text: 'Bonjour' } }, START]);
  });

  it('ignore les ports d’un autre nom et oublie les panneaux déconnectés', () => {
    const g = new PanelGateway(() => null);
    const other = fakePort('autre');
    const p = fakePort();
    g.attach(other.port);
    expect(g.connected).toBe(false);
    g.attach(p.port);
    p.disconnect();
    expect(g.connected).toBe(false);
    g.emit({ type: 'speak', text: 'x' });
    expect(p.received).toEqual([]);
  });

  it('panneau fermé : une demande explicite ou une question attend la connexion, rejouée une seule fois', () => {
    const g = new PanelGateway(() => session);
    g.listen('question');
    const p = fakePort();
    g.attach(p.port);
    expect(p.received).toEqual([{ kind: 'event', event: { type: 'session', session } }, START]);
    const q = fakePort();
    g.attach(q.port);
    expect(q.received).toEqual([{ kind: 'event', event: { type: 'session', session } }]);
  });

  it('panneau fermé : une fenêtre de follow-up est abandonnée', () => {
    const g = new PanelGateway(() => null);
    g.listen('follow-up');
    const p = fakePort();
    g.attach(p.port);
    expect(p.received).toEqual([]);
  });
});
