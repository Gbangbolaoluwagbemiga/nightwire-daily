// Reddit edition: this replaces the original X Layer client (chain.js). There is no wallet and no blockchain here.
// Runs are checked by the Devvit server, which replays every move with engine.js (src/server/server.ts), and are
// stored in Reddit's Redis. The shared game code still asks "is the chain on?", so every check below says no
// and every write fails with a clear message. Nothing in this file touches the network or window.ethereum.
import { DEPLOY } from './deploy.js';

const OFF = 'Not available in the Reddit edition.';
const no = async () => { throw new Error(OFF); };

export const NET = { chainId: 0, rpc: '', ladder: '', engine: '', raid: '', shop: '', explorer: DEPLOY.explorer };
export const FREE_PLAY = (1n << 256n) - 1n;

export const enabled = () => false;
export const hasWallet = () => false;
export const raidEnabled = () => false;
export const shopEnabled = () => false;
export const currentAccount = async () => null;

// pure helpers the shared code still imports
export const word = (v) => BigInt(v).toString(16).padStart(64, '0');
export const words = (hex) => { const h = hex.replace('0x', ''); return Array.from({ length: h.length / 64 }, (_, i) => h.slice(i * 64, i * 64 + 64)); };
export const encode = () => '0x';
export const short = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`;
export const okb = (wei) => (Number(wei) / 1e18).toLocaleString('en-US', { maximumFractionDigits: 4 });
export const txUrl = (h) => `${NET.explorer}/tx/${h}`;
export const processorUrl = (addr, id) => `${NET.explorer}/token/${addr}?a=${id}`;

// everything that would read or write a chain
export const rpc = no, call = no, connect = no, sendTx = no, waitFor = async () => false, today = no;
export const dailyBoard = no, allTimeBoard = no, checkRun = no, estimateFee = no, submitRun = no, submitRaidRun = no;
export const itemPrice = no, machinePrice = no, ownedItems = no, machinesOf = no, buyItem = no, tapeOutMachine = no;
export const raidPrizePool = no, fundRaid = no;
