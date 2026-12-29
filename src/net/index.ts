import { localNetwork } from './local';
import { peerNetwork } from './peer';
import type { Network } from './transport';

export const isLocalNet = new URLSearchParams(location.search).get('net') === 'local';
export const network: Network = isLocalNet ? localNetwork : peerNetwork;
