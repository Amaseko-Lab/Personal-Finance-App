/** The first letter or digit of a name, upper-cased, for a round avatar tile; `·` when there is none. */
export function initialOf(name: string): string {
  const match = /[\p{L}\p{N}]/u.exec(name);
  return match === null ? '·' : match[0].toLocaleUpperCase();
}
