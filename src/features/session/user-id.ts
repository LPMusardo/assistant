import { storage } from 'wxt/utils/storage';

const userIdItem = storage.defineItem<string>('local:userId');

/** Identifiant utilisateur anonyme, généré une fois et conservé (pas d'auth pour l'instant). */
export async function getOrCreateUserId(): Promise<string> {
  const existing = await userIdItem.getValue();
  if (existing) return existing;
  const id = crypto.randomUUID();
  await userIdItem.setValue(id);
  return id;
}
