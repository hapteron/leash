import { decodeFunctionResult, encodeFunctionData, type Address, type Hex, type PublicClient } from 'viem'
import { leashAbi } from './abi.ts'
import { rootStopHashOf, stopHashOf } from './keys.ts'
import type { VaultId } from './request.ts'

/** A node of the tree, with the names of lean/Leash/Spec.lean. */
export type TreeNode = {
  id: number
  parent: number
  depth: number
  stopped: boolean
  restricted: boolean
  classical: boolean
  expiry: number
  epoch: number
  used: bigint
  cap: bigint
  floor: bigint
  childFloors: bigint
  /** The account that acts for it. */
  authority: Address
  stopHash: Hex
}

/** The money and all nodes of a vault, read at one block. */
export type Tree = {
  vault: VaultId
  now: number
  epoch: number
  /** `free` is not reserved. `total` is the money of `epoch`: the free money and what was spent or reserved in it. */
  funds: { free: bigint; total: bigint; epoch: number }
  reserved: bigint
  nodes: TreeNode[]
}

const NODES_PER_CALL = 100

export async function readTree(client: PublicClient, { chainId, factory, address }: VaultId): Promise<Tree> {
  const block = await client.getBlock()
  const at = { address, abi: leashAbi, blockNumber: block.number } as const
  const [funds, reserved, size, period] = await Promise.all([
    client.readContract({ ...at, functionName: 'funds' }),
    client.readContract({ ...at, functionName: 'reserved' }),
    client.readContract({ ...at, functionName: 'size' }),
    client.readContract({ ...at, functionName: 'period' }),
  ])
  const numbers = Array.from({ length: size }, (_, i) =>
    encodeFunctionData({ abi: leashAbi, functionName: 'node', args: [BigInt(i)] }),
  )
  const parts = await Promise.all(
    Array.from({ length: Math.ceil(size / NODES_PER_CALL) }, async (_, i) => {
      const args = [numbers.slice(i * NODES_PER_CALL, (i + 1) * NODES_PER_CALL)] as const
      const { result } = await client.simulateContract({ ...at, functionName: 'multicall', args })
      return result.map((data) => decodeFunctionResult({ abi: leashAbi, functionName: 'node', data }))
    }),
  )
  const now = Number(block.timestamp)
  return {
    vault: { chainId, factory, address },
    now,
    epoch: Math.floor(now / Number(period)),
    funds,
    reserved,
    nodes: parts.flat().map((n, id) => ({ id, ...n.status, ...n.limits, authority: n.authority, stopHash: n.stopHash })),
  }
}

const max = (a: bigint, b: bigint) => (a > b ? a : b)
const min = (a: bigint, b: bigint) => (a < b ? a : b)
const minus = (a: bigint, b: bigint) => max(a - b, 0n)

/** What counts against a node's cap now. A new epoch starts with the floors of the children already counted. */
export const usedNow = (tree: Tree, n: TreeNode): bigint => (n.epoch === tree.epoch ? n.used : n.childFloors)

/** From the node itself up to the root. */
export function pathOf(tree: Tree, id: number): TreeNode[] {
  const path = [tree.nodes[id]!]
  while (path.at(-1)!.id !== 0) path.push(tree.nodes[path.at(-1)!.parent]!)
  return path
}

export const isActive = (tree: Tree, id: number): boolean => pathOf(tree, id).every((n) => !n.stopped && tree.now < n.expiry)

/** Whether this secret stops the node. Try it when you store the secret, and not only when you need it. */
export function isStopSecret(tree: Tree, id: number, secret: Hex): boolean {
  const { parent, stopHash } = tree.nodes[id]!
  return stopHash === (id === 0 ? rootStopHashOf(secret) : stopHashOf(tree.vault, parent, secret))
}

/** The most a node can spend now. Same formula as `available` in the vault, proved exact in Lean (`pay_iff`). */
export function available(tree: Tree, id: number): bigint {
  if (!isActive(tree, id)) return 0n
  const money = tree.funds.epoch === tree.epoch ? tree.funds.total : tree.funds.free
  const room = pathOf(tree, id).reduceRight((above, n) => {
    const used = usedNow(tree, n)
    return n.id === 0 ? minus(min(n.cap, money), used) : min(minus(n.cap, used), minus(n.floor, used) + above)
  }, 0n)
  return min(tree.funds.free, room)
}

/**
 * The most that somebody can spend or reserve in one epoch who has the keys of these nodes, with the limits as they are now. The caps may
 * add up to much more, but no node can lose more than its own cap, and what is guaranteed to other nodes stays there, unless they are
 * stopped. This is the formula of lean/Leash/Risk.lean. It does not look at how much money there is, and whom a node may pay. With the key
 * of node 0, all free money can be withdrawn at once.
 */
export function possibleLoss(tree: Tree, stolen: (node: TreeNode) => boolean): bigint {
  if (stolen(tree.nodes[0]!)) return tree.funds.free
  // What can be lost at or below a node, and what stays guaranteed there to others. A child has a larger number than its parent.
  const lost = tree.nodes.map(() => 0n)
  const kept = tree.nodes.map(() => 0n)
  for (const n of tree.nodes.toReversed()) {
    if (!isActive(tree, n.id)) lost[n.id] = 0n
    else if (stolen(n)) [lost[n.id], kept[n.id]] = [n.cap, 0n]
    else lost[n.id] = min(lost[n.id]!, n.cap - kept[n.id]!)
    if (n.id === 0) break
    lost[n.parent]! += lost[n.id]!
    if (!n.stopped) kept[n.parent]! += max(n.floor - lost[n.id]!, kept[n.id]!)
  }
  return lost[0]!
}

/** The same if every classical signature can be forged. Zero for a tree with post-quantum keys only. */
export const quantumExposure = (tree: Tree): bigint => possibleLoss(tree, (n) => n.classical)
