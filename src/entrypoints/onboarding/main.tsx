import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import '@/features/ui/theme.css';

/**
 * Le side panel ne peut pas afficher la demande d'autorisation micro : on la demande ici, une fois.
 * L'autorisation est ensuite valable pour toutes les pages de l'extension (même origine).
 */
function Onboarding() {
  const [state, setState] = useState<'idle' | 'granted' | 'denied'>('idle');
  const ask = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setState('granted');
    } catch {
      setState('denied');
    }
  };
  return (
    <main>
      <h1>Bienvenue dans l’assistant vocal</h1>
      <p>Pour que je puisse vous entendre, autorisez l’accès au microphone.</p>
      <button type="button" className="mic-button" onClick={ask} autoFocus>
        Autoriser le microphone
      </button>
      <p role="status" aria-live="polite">
        {state === 'granted' && 'Micro autorisé. Vous pouvez fermer cet onglet et appuyer sur Alt+Maj+V pour me parler.'}
        {state === 'denied' && 'Autorisation refusée. Réessayez, ou autorisez le micro dans les paramètres du site de l’extension.'}
      </p>
      <h2>Raccourcis</h2>
      <ul>
        <li>Alt+Maj+V : parler à l’assistant</li>
        <li>Alt+Maj+S ou Échap dans le panneau : arrêter la tâche en cours</li>
        <li>Alt+Maj+P : mettre en pause / reprendre ; Alt+Maj+M : silence</li>
        <li>
          Panneau ouvert, je reconnais en permanence les commandes courtes sans les envoyer à l’IA : « stop »,
          « silence », « pause », « reprends », « descends », « retour », « où suis-je », « lis la page »… Dites « aide »
          pour la liste.
        </li>
      </ul>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Onboarding />
  </React.StrictMode>,
);
