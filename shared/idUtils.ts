/**
 * Collision-resistant ID generator safe in both browser and Node environments.
 * Avoids `Date.now()` collisions when multiple items are created within the same millisecond.
 */

let fallbackCounter = 0;

export function createUniqueId(prefix = 'id'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `${cleanPrefix}-${cryptoObj.randomUUID().slice(0, 12)}`;
  }
  fallbackCounter = (fallbackCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}-${Date.now().toString(36)}-${fallbackCounter.toString(36)}-${rand}`;
}
