import { usePanelStore } from '../store';
import { Icon } from './Icon';

export function MicButton({ onToggle, supported }: { onToggle(): void; supported: boolean }) {
  const listening = usePanelStore((s) => s.listening);
  const partial = usePanelStore((s) => s.partialTranscript);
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
        <span className="mic-icon">
          <Icon name={listening ? 'stop' : 'mic'} />
        </span>
        <span>
          {listening ? 'J’écoute…' : 'Parler'}
          <small>{listening ? 'Cliquer pour finir' : <kbd>Alt+Maj+V</kbd>}</small>
        </span>
      </button>
      {partial && <p className="transcript">« {partial} »</p>}
    </div>
  );
}
