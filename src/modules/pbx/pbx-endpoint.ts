import { isIPv4 } from 'node:net';

// Preserve the existing WireGuard destination policy.
export function allowedHost(host: string): boolean {
  return isIPv4(host) && host.startsWith('10.90.0.') &&
    Number(host.split('.')[3]) >= 2 && Number(host.split('.')[3]) <= 254;
}
