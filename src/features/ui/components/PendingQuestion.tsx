import { useEffect, useRef, useState, type FormEvent } from 'react';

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
  return (
    <section className="question" aria-labelledby="question-title">
      <h2 id="question-title" ref={ref} tabIndex={-1}>
        {question.kind === 'confirm' ? 'Confirmation requise' : 'Question'}
      </h2>
      <p>{question.text}</p>
      {question.kind === 'confirm' && (
        <div className="confirm-buttons">
          <button type="button" className="yes" onClick={() => onReply('oui')}>
            Oui, je confirme
          </button>
          <button type="button" className="no" onClick={() => onReply('non')}>
            Non
          </button>
        </div>
      )}
      <form onSubmit={submit}>
        <label htmlFor="reply">Votre réponse (ou parlez)</label>
        <input id="reply" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit">Répondre</button>
      </form>
    </section>
  );
}
