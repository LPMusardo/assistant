import React, { useEffect, useState, type FormEvent } from 'react';
import ReactDOM from 'react-dom/client';
import { DEFAULT_SETTINGS, getSettings, settingsItem, TTS_RATE_RANGE, type ListeningMode, type Settings } from '@/shared/config';
import { getOrCreateUserId } from '@/features/session/user-id';
import '@/features/ui/theme.css';
import { DEFAULT_TRIGGERS } from '@/features/triggers/commands';
import { TriggersTable } from './TriggersTable';

function Options() {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const [userId, setUserId] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void getSettings().then(setS);
    void getOrCreateUserId().then(setUserId);
  }, []);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => (setS((prev) => ({ ...prev, [k]: v })), setSaved(false));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    await settingsItem.setValue(s);
    setSaved(true);
  };

  return (
    <main>
      <h1>Réglages</h1>
      <form onSubmit={save} className="task-form">
        <label htmlFor="url">URL du webhook n8n</label>
        <input id="url" type="url" value={s.n8nWebhookUrl} onChange={(e) => set('n8nWebhookUrl', e.target.value)} required />

        <label htmlFor="hname">Nom du header d’authentification (n8n Header Auth)</label>
        <input id="hname" value={s.n8nAuthHeaderName} onChange={(e) => set('n8nAuthHeaderName', e.target.value)} />

        <label htmlFor="hval">Valeur du header (vide = pas d’auth)</label>
        <input id="hval" type="password" value={s.n8nAuthHeaderValue} onChange={(e) => set('n8nAuthHeaderValue', e.target.value)} />

        <label htmlFor="listening">Écoute du micro (panneau ouvert)</label>
        <select id="listening" value={s.listeningMode} onChange={(e) => set('listeningMode', e.target.value as ListeningMode)}>
          <option value="always-on">Permanente : les commandes (stop, silence, descends…) marchent sans appuyer sur Parler</option>
          <option value="push-to-talk">Sur demande : le micro ne s’ouvre qu’avec « Parler » ou Alt+Maj+V</option>
        </select>

        <label htmlFor="lang">Langue</label>
        <input id="lang" value={s.language} onChange={(e) => set('language', e.target.value)} />

        <label htmlFor="rate">Vitesse de la voix ({s.ttsRate})</label>
        <input
          id="rate"
          type="range"
          min={TTS_RATE_RANGE.min}
          max={TTS_RATE_RANGE.max}
          step={TTS_RATE_RANGE.step}
          value={s.ttsRate}
          onChange={(e) => set('ttsRate', Number(e.target.value))}
        />

        <label htmlFor="steps">Nombre maximum d’étapes par tâche</label>
        <input id="steps" type="number" min={5} max={100} value={s.maxSteps} onChange={(e) => set('maxSteps', Number(e.target.value))} />

        <fieldset>
          <legend>Throttling des appels LLM (0 = désactivé)</legend>
          <label htmlFor="minInterval">Délai minimum entre deux appels (ms)</label>
          <input
            id="minInterval"
            type="number"
            min={0}
            step={500}
            value={s.llmMinIntervalMs}
            onChange={(e) => set('llmMinIntervalMs', Number(e.target.value))}
          />
          <label htmlFor="rpm">Appels maximum par minute</label>
          <input
            id="rpm"
            type="number"
            min={0}
            value={s.llmMaxCallsPerMinute}
            onChange={(e) => set('llmMaxCallsPerMinute', Number(e.target.value))}
          />
          <label htmlFor="maxPage">Taille max de la page envoyée au LLM (caractères, ~4 car. = 1 token ; 0 = illimité)</label>
          <input
            id="maxPage"
            type="number"
            min={0}
            step={1000}
            value={s.llmMaxPageChars}
            onChange={(e) => set('llmMaxPageChars', Number(e.target.value))}
          />
          <label htmlFor="maxExtract">Taille max du texte lu par « lecture de page » (caractères ; 0 = illimité)</label>
          <input
            id="maxExtract"
            type="number"
            min={0}
            step={1000}
            value={s.llmMaxExtractChars}
            onChange={(e) => set('llmMaxExtractChars', Number(e.target.value))}
          />
        </fieldset>

        <label>
          <input type="checkbox" checked={s.quietMode} onChange={(e) => set('quietMode', e.target.checked)} style={{ width: 'auto' }} />{' '}
          Mode discret : ne pas lire les étapes intermédiaires (j’utilise déjà un lecteur d’écran)
        </label>

        <label>
          <input
            type="checkbox"
            checked={s.autoListenAfterTask}
            onChange={(e) => set('autoListenAfterTask', e.target.checked)}
            style={{ width: 'auto' }}
          />{' '}
          Après une tâche (finie, échouée ou arrêtée), me demander la suivante et rouvrir le micro
        </label>

        <TriggersTable value={s.triggers} onChange={(t) => set('triggers', t)} />
        <button type="button" onClick={() => set('triggers', DEFAULT_TRIGGERS)}>
          Rétablir les commandes par défaut
        </button>

        <button type="submit">Enregistrer</button>
        <p role="status">{saved && 'Réglages enregistrés.'}</p>
      </form>
      <p>
        Identifiant utilisateur : <code>{userId}</code>
      </p>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Options />
  </React.StrictMode>,
);
