import { usePanelStore } from '../store';

export function MicButton({ onToggle, supported }: { onToggle(): void; supported: boolean }) {
  const listening = usePanelStore((s) => s.listening);
  const partial = usePanelStore((s) => s.partialTranscript);
  const alwaysOn = usePanelStore((s) => s.alwaysOn);
  return (
    <div className="mic">
      <button
        type="button"
        className={`mic-button ${listening ? 'listening' : ''}`}
        onClick={onToggle}
        disabled={!supported}
        aria-pressed={listening}
        aria-keyshortcuts="Alt+Shift+V"
      >
        {listening ? 'J’écoute… (cliquer pour finir)' : 'Parler (Alt+Maj+V)'}
      </button>
      <p className="always-on" aria-live="polite">
        {alwaysOn ? 'Écoute des commandes active (dites « aide »)' : 'Écoute des commandes inactive'}
      </p>
      {partial && <p className="transcript">« {partial} »</p>}
    </div>
  );
}
