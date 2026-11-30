import { call } from './api';

export class WalletError extends Error {}

const declined = (e: { message?: string; code?: number } | undefined) => !!e && (e.code === -4 || /declin|reject|denied/i.test(e.message ?? ''));

/** Whether the Freighter browser wallet is installed here. */
export async function walletPresent(): Promise<boolean> {
  const { isConnected } = await import('@stellar/freighter-api');
  return (await isConnected()).isConnected;
}

/**
 * Asks the wallet for the exact payment the order needs. The server builds it, the wallet signs it, and the
 * server sends it. Keys never leave the wallet, and the reference cannot be forgotten.
 */
export async function payWithWallet(token: string, onStep: (step: 'connect' | 'approve' | 'send') => void): Promise<'accepted' | 'pending'> {
  const freighter = await import('@stellar/freighter-api');
  onStep('connect');
  const access = await freighter.requestAccess();
  if (access.error || !access.address) throw new WalletError(declined(access.error) ? 'You did not connect the wallet. Nothing was sent.' : 'Could not connect to the wallet. Unlock it and try again.');
  const { xdr, networkPassphrase } = await call<{ xdr: string; networkPassphrase: string }>(`/pay/${token}/transaction`, { from: access.address });
  const network = await freighter.getNetworkDetails();
  if (network.networkPassphrase !== networkPassphrase) throw new WalletError('Your wallet is on a different network. Switch it to its test network and try again.');
  onStep('approve');
  const signed = await freighter.signTransaction(xdr, { networkPassphrase, address: access.address });
  if (signed.error || !signed.signedTxXdr) throw new WalletError(declined(signed.error) ? 'You did not approve the payment. Nothing was sent.' : 'The wallet could not sign the payment. Nothing was sent.');
  onStep('send');
  return (await call<{ status: 'accepted' | 'pending' }>(`/pay/${token}/submit`, { xdr: signed.signedTxXdr })).status;
}

/** A payment sent from this browser, so a reload does not invite a second one. Prepared payments expire in five minutes. */
const KEEP_MS = 6 * 60_000;
export function sentAt(token: string): number | null {
  try {
    const at = Number(localStorage.getItem(`sent:${token}`));
    return at && Date.now() - at < KEEP_MS ? at : null;
  } catch {
    return null;
  }
}
export function markSent(token: string): void {
  try { localStorage.setItem(`sent:${token}`, String(Date.now())); } catch { /* private window */ }
}
