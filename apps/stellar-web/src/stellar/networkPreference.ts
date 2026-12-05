import { clientStellarDeploymentNetwork, resolveDeploymentNetwork } from '@multisig-tools/stellar-core/deploymentNetwork.js';
import type { StellarNetwork } from '@multisig-tools/stellar-core/types.js';

export function resolveStellarNetwork(
  explicitNetwork: string | null | undefined,
  walletNetwork: StellarNetwork | null | undefined,
): StellarNetwork {
  return resolveDeploymentNetwork(clientStellarDeploymentNetwork(), explicitNetwork, walletNetwork);
}
