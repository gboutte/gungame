// Lazy loader of the map dressing chunk (decor.ts + the kit props data), loaded once.
export type Decor = typeof import("./decor");

let mod: Promise<Decor> | null = null;
export function loadDecor(): Promise<Decor> {
  return (mod ??= import("./decor"));
}
