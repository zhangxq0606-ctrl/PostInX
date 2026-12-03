import type { CliStatus, NativeProvider } from './types';

/**
 * Remembers CLIs that already produced a real translation. Some CLIs (Antigravity via
 * ACP, OpenCode with a config-file provider) have no cheap non-interactive readiness
 * probe, so a successful real request is the strongest signal we can get.
 */
const VERIFIED_KEY = 'postinx_verified_clis_v1';
export const VERIFIED_CLIS_STORAGE_KEY = VERIFIED_KEY;

export async function loadVerifiedClis(): Promise<Partial<Record<NativeProvider, boolean>>> {
  const result = await chrome.storage.local.get([VERIFIED_KEY]);
  const raw = result[VERIFIED_KEY];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as Partial<Record<NativeProvider, boolean>>;
}

export async function markCliVerified(provider: NativeProvider): Promise<void> {
  const current = await loadVerifiedClis();
  if (current[provider]) {
    return;
  }
  await chrome.storage.local.set({ [VERIFIED_KEY]: { ...current, [provider]: true } });
}

/**
 * Upgrades CLIs the host could only report as `unknown` once they have really worked.
 * `needsLogin` / `missing` are deliberate negative results and stay untouched.
 */
export function applyVerifiedStatus(
  clis: CliStatus[],
  verified: Partial<Record<NativeProvider, boolean>>,
): CliStatus[] {
  return clis.map((cli) =>
    cli.installed && cli.login === 'unknown' && verified[cli.kind]
      ? { ...cli, login: 'ready' }
      : cli,
  );
}
