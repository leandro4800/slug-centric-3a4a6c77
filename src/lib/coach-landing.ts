/**
 * Divide a frase de destaque do site do coach em duas linhas:
 * na primeira pontuação forte, ou no meio quando não há pontuação.
 */
export function splitHeadline(text: string): [string, string] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["", ""];
  const sentence = clean.match(/^(.+?[.!?…])\s+(.+)$/);
  if (sentence) return [sentence[1], sentence[2]];
  const words = clean.split(" ");
  if (words.length < 3) return [clean, ""];
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(" "), words.slice(half).join(" ")];
}
