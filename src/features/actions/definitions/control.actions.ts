import { z } from 'zod';
import { defineControlAction } from '../define-action';
import { extractActivePage } from './page.actions';
import { isActive } from '@/features/agent/agent-state';
import { COMMAND_IDS, getCommand } from '@/features/triggers/commands';
import { settingsItem, TTS_RATE_RANGE, withDefaults } from '@/shared/config';
import { fail, ok } from '@/shared/result';

/** Actions de contrôle : jamais proposées au LLM, déclenchées par l'utilisateur (voix, clavier, boutons). */

export const startTask = defineControlAction({
  schema: z.object({ type: z.literal('start_task'), goal: z.string().trim().min(1) }),
  category: 'control',
  label: 'Lancer une tâche',
  human: 'always',
  manualFeedback: 'none',
  async execute(a, ctx) {
    const id = await ctx.agent.start(a.goal);
    return ok(`Tâche lancée (${id}).`);
  },
});

export const reply = defineControlAction({
  schema: z.object({ type: z.literal('reply'), text: z.string().trim().min(1) }),
  category: 'control',
  label: 'Répondre à l’assistant',
  human: 'always',
  manualFeedback: 'none',
  execute: async (a, ctx) => (ctx.agent.reply(a.text) ? ok('Réponse transmise.') : fail('Aucune question en attente.')),
});

export const stopTask = defineControlAction({
  schema: z.object({ type: z.literal('stop_task') }),
  category: 'control',
  label: 'Arrêter la tâche',
  human: 'always',
  manualFeedback: 'none',
  async execute(_a, ctx) {
    const session = ctx.agent.view();
    if (session && isActive(session.status)) {
      await ctx.agent.stop();
      return ok('Tâche arrêtée.');
    }
    ctx.speech.cancel();
    return ok('Aucune tâche en cours.');
  },
});

/** Remise à zéro : tâche en cours abandonnée et historique effacé (les réglages ne sont pas touchés). */
export const resetAssistant = defineControlAction({
  schema: z.object({ type: z.literal('reset') }),
  category: 'control',
  label: 'Tout effacer',
  human: 'always',
  manualFeedback: 'outcome',
  async execute(_a, ctx) {
    await ctx.agent.reset();
    return ok('Tâche en cours et historique effacés.');
  },
});

/** Consigne dictée pendant une pause (« plutôt la version rouge ») : ajoutée à la tâche, qui reprend. */
export const instructTask = defineControlAction({
  schema: z.object({ type: z.literal('instruct_task'), text: z.string().trim().min(1) }),
  category: 'control',
  label: 'Donner une consigne',
  human: 'always',
  manualFeedback: 'outcome',
  execute: (a, ctx) => ctx.agent.instruct(a.text),
});

export const resumeTask = defineControlAction({
  schema: z.object({ type: z.literal('resume_task') }),
  category: 'control',
  label: 'Reprendre',
  human: 'always',
  manualFeedback: 'outcome',
  execute: (_a, ctx) => ctx.agent.resume(),
});

export const togglePause = defineControlAction({
  schema: z.object({ type: z.literal('toggle_pause') }),
  category: 'control',
  label: 'Pause / reprise',
  human: 'always',
  // En pause, l'agent l'annonce lui-même quand elle devient effective (après l'étape en cours).
  manualFeedback: (_a, o) => (o.success && o.message.startsWith('Pause') ? undefined : o.message),
  execute: (_a, ctx) => (ctx.agent.view()?.status === 'paused' ? ctx.agent.resume() : ctx.agent.pause()),
});

export const silence = defineControlAction({
  schema: z.object({ type: z.literal('silence') }),
  category: 'control',
  label: 'Silence',
  human: 'always',
  manualFeedback: 'none',
  async execute(_a, ctx) {
    await ctx.agent.silence();
    const session = ctx.agent.view();
    return ok(
      session && isActive(session.status) ? 'Silence : je ne lis plus les étapes, seulement les questions et le résultat.' : 'Silence.',
    );
  },
});

/** Coupe la phrase en cours sans rendre la tâche silencieuse (ex. : l'utilisateur commence à parler). */
export const stopSpeaking = defineControlAction({
  schema: z.object({ type: z.literal('stop_speaking') }),
  category: 'control',
  label: 'Couper la phrase en cours',
  human: 'always',
  manualFeedback: 'none',
  async execute(_a, ctx) {
    ctx.speech.cancel();
    return ok('Voix coupée.');
  },
});

export const repeatLast = defineControlAction({
  schema: z.object({ type: z.literal('repeat_last') }),
  category: 'control',
  label: 'Répéter',
  human: 'always',
  manualFeedback: 'failure-only',
  async execute(_a, ctx) {
    const text = ctx.agent.view()?.pendingQuestion?.text ?? ctx.speech.lastSpoken;
    if (!text) return fail('Je n’ai encore rien dit.');
    ctx.speech.cancel();
    await ctx.speech.speak(text);
    return ok(text);
  },
});

export const help = defineControlAction({
  schema: z.object({ type: z.literal('help') }),
  category: 'control',
  label: 'Aide',
  human: 'always',
  manualFeedback: 'outcome',
  async execute(_a, ctx) {
    const lines = COMMAND_IDS.flatMap((id) => {
      const command = getCommand(id);
      const phrase = (ctx.settings.triggers[id]?.voice ?? command.defaults.voice)[0];
      if (!phrase) return [];
      const arg = command.argument ? ` ${command.argument.hint}` : '';
      return [`« ${phrase} »${arg} : ${command.label.toLowerCase()}`];
    });
    return ok(
      `Vous pouvez dire, à tout moment : ${lines.join(' ; ')}. Pour une nouvelle demande, dites « assistant » ou appuyez sur Alt+Maj+V.`,
    );
  },
});

export const whereAmI = defineControlAction({
  schema: z.object({ type: z.literal('where_am_i') }),
  category: 'control',
  label: 'Où suis-je ?',
  human: 'always',
  manualFeedback: 'outcome',
  async execute(_a, ctx) {
    const tab = (await ctx.tabs.list(ctx.session.windowId)).find((t) => t.id === ctx.session.activeTabId);
    if (!tab) return fail('Je ne trouve pas d’onglet actif.');
    let site = '';
    try {
      site = new URL(tab.url).hostname.replace(/^www\./, '');
    } catch {
      site = tab.url;
    }
    const task = ctx.agent.view();
    const doing = task && isActive(task.status) ? ` Tâche en cours : ${task.goal}.` : '';
    return ok(`Vous êtes sur ${tab.title || 'une page sans titre'}, site ${site}.${doing}`);
  },
});

export const readPage = defineControlAction({
  schema: z.object({ type: z.literal('read_page') }),
  category: 'control',
  label: 'Lire la page',
  human: 'when-idle',
  manualFeedback: 'outcome',
  execute: (_a, ctx) => extractActivePage(ctx),
});

const RATE_STEP = 0.2;
const changeRate = (delta: number) =>
  defineControlAction({
    schema: z.object({ type: z.literal(delta > 0 ? 'speech_faster' : 'speech_slower') }),
    category: 'control',
    label: delta > 0 ? 'Parler plus vite' : 'Parler moins vite',
    human: 'always',
    manualFeedback: 'outcome',
    async execute(_a, ctx) {
      const ttsRate = Math.round(Math.min(TTS_RATE_RANGE.max, Math.max(TTS_RATE_RANGE.min, ctx.settings.ttsRate + delta)) * 10) / 10;
      await settingsItem.setValue(withDefaults({ ...ctx.settings, ttsRate }));
      return ok(
        ttsRate === ctx.settings.ttsRate
          ? `Vitesse déjà au ${delta > 0 ? 'maximum' : 'minimum'}.`
          : `D’accord, vitesse ${String(ttsRate).replace('.', ',')}.`,
      );
    },
  });
export const speechFaster = changeRate(+RATE_STEP);
export const speechSlower = changeRate(-RATE_STEP);

export const startDictation = defineControlAction({
  schema: z.object({ type: z.literal('start_dictation') }),
  category: 'control',
  label: 'Parler à l’assistant',
  human: 'always',
  manualFeedback: 'none',
  async execute(_a, ctx) {
    ctx.speech.cancel();
    ctx.ui.listen('user');
    return ok('Je vous écoute.');
  },
});

export const DISMISS_REPLY = 'D’accord. Dites « assistant » ou appuyez sur Alt+Maj+V quand vous voulez.';

export const dismiss = defineControlAction({
  schema: z.object({ type: z.literal('dismiss') }),
  category: 'control',
  label: 'C’est tout',
  human: 'always',
  manualFeedback: 'outcome',
  execute: async () => ok(DISMISS_REPLY),
});
