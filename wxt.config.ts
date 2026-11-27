import { defineConfig } from 'wxt';
import { COMMAND_IDS, COMMANDS, type CommandDefinition } from './src/features/triggers/commands';

/** Raccourcis globaux Chrome, générés depuis le catalogue des commandes (source unique). */
function manifestCommands() {
  const commands: Record<string, { description: string; suggested_key?: { default: string } }> = {};
  for (const id of COMMAND_IDS) {
    const { global, label, description }: CommandDefinition = COMMANDS[id];
    if (!global) continue;
    commands[global.name] = {
      description: `${label} — ${description}`,
      ...(global.suggestedKey && { suggested_key: { default: global.suggestedKey } }),
    };
  }
  const suggested = Object.values(commands).filter((c) => c.suggested_key).length;
  if (suggested > 4) throw new Error(`Chrome n'accepte que 4 raccourcis suggérés (${suggested} dans commands.ts)`);
  return commands;
}

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Assistant vocal web',
    description: 'Assistant vocal agentique pour naviguer sur le web à la voix (malvoyants).',
    permissions: ['sidePanel', 'tabs', 'scripting', 'storage', 'tts', 'activeTab', 'unlimitedStorage'],
    host_permissions: ['<all_urls>'],
    action: { default_title: "Ouvrir l'assistant vocal" },
    commands: manifestCommands(),
  },
});
