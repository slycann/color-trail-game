// Dashboard sign-in rules. Pure (no Worker types), so the game's unit tests can import it.

/** Shortest dashboard password the server accepts. */
export const MIN_KEY_LENGTH = 4;
/** Wrong passwords allowed from one place in an hour, so a short password can't be found by trying them all. */
export const MAX_LOGIN_FAILS = 10;

/** The network an address belongs to: the whole IPv4 address, or the first half (/64) of an IPv6 one. */
export function loginNetwork(ip: string): string {
  if (!ip.includes(':')) return ip;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1); // IPv4 written as IPv6
  const [head, tail] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}
