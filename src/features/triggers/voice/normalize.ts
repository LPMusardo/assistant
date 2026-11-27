/** Minuscules, sans accents ni ponctuation, espaces simples. « Arrête-toi ! » → « arrete toi ». */
export const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const LEADING_FILLER = /^(?:(?:ok|dis|hey|he) )?assistant /;
const TRAILING_FILLER = / (?:s'il te plait|s'il vous plait|stp|svp)$/;

/** normalize() + retrait des mots d'adresse et de politesse qui ne changent pas la commande. */
export function normalizeUtterance(text: string): string {
  let said = normalize(text);
  for (let prev = ''; prev !== said; ) {
    prev = said;
    said = said.replace(LEADING_FILLER, '').replace(TRAILING_FILLER, '').trim();
  }
  return said;
}
