import { useState, type FormEvent } from 'react';

export function TaskForm({ onSubmit, disabled }: { onSubmit(goal: string): void; disabled: boolean }) {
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
        disabled={disabled}
      />
      <button type="submit" disabled={disabled || !goal.trim()}>
        Lancer
      </button>
    </form>
  );
}
