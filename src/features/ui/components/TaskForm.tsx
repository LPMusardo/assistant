import { useState, type FormEvent } from 'react';
import { Icon } from './Icon';

export function TaskForm({ onSubmit }: { onSubmit(goal: string): void }) {
  const [goal, setGoal] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    onSubmit(goal.trim());
    setGoal('');
  };
  return (
    <form onSubmit={submit} className="task-form">
      <label htmlFor="goal">Ou écrivez votre demande</label>
      <textarea
        id="goal"
        rows={3}
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && submit(e)}
        placeholder="Ex : achète des bottes en taille 42"
      />
      <button type="submit" className="primary with-icon" disabled={!goal.trim()}>
        <Icon name="send" />
        Lancer
      </button>
    </form>
  );
}
