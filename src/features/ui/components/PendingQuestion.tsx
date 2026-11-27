import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from './Icon';

export function PendingQuestion({
  question,
  onReply,
}: {
  question: { kind: 'ask' | 'confirm'; text: string };
  onReply(text: string): void;
}) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), [question.text]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onReply(text.trim());
    setText('');
  };
  const confirm = question.kind === 'confirm';
  return (
    <section className={`question ${confirm ? 'confirm' : 'ask'}`} aria-labelledby="question-title">
      <h2 id="question-title" ref={ref} tabIndex={-1}>
        <Icon name={confirm ? 'alert' : 'question'} />
        {confirm ? 'Confirmation requise' : 'Question'}
      </h2>
      <p className="question-text">{question.text}</p>
      {confirm && (
        <div className="confirm-buttons">
          <button type="button" className="yes with-icon" onClick={() => onReply('oui')}>
            <Icon name="check" />
            Oui, je confirme
          </button>
          <button type="button" className="no with-icon" onClick={() => onReply('non')}>
            <Icon name="x" />
            Non
          </button>
        </div>
      )}
      <form onSubmit={submit} className="reply-form">
        <label htmlFor="reply">Votre réponse (ou parlez)</label>
        <div className="input-row">
          <input id="reply" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="with-icon">
            <Icon name="send" />
            Répondre
          </button>
        </div>
      </form>
    </section>
  );
}
