/** Coupe un texte court (libellés, résumés) avec une ellipse. */
export const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** Tronque un texte en indiquant au LLM qu'il reste du contenu. max <= 0 = pas de limite. */
export function truncate(text: string, max: number, hint = 'faites défiler'): string {
  if (max <= 0 || text.length <= max) return text;
  return `${text.slice(0, max)}\n… [contenu tronqué, ${text.length - max} caractères de plus — ${hint}]`;
}
