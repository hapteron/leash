import { createBlock, type Block } from '@ethereumjs/block'
import { Hardfork, Mainnet, createCustomCommon } from '@ethereumjs/common'
import type { PrecompileInput } from '@ethereumjs/evm'
import { createLegacyTx, createTxFromRLP } from '@ethereumjs/tx'
import { createAccount, createAddressFromString } from '@ethereumjs/util'
import { createVM, runTx, type RunTxResult, type VM } from '@ethereumjs/vm'
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js'
import { createServer, type Server } from 'node:http'
import { bytesToHex, custom, hexToBytes, hexToNumber, keccak256, numberToHex, pad, trim, type Address, type Hex } from 'viem'

/**
 * A chain in one process, for tests and measurements. It is an ordinary EVM with what X Layer adds: precompiles for
 * ML-DSA-65 and SLH-DSA. They verify for real, with another library than the one that signs, and cost the gas that
 * was measured on X Layer on 2026-12-27. Every transaction is a block of its own. The clock can be moved forward.
 */
type Precompile = { address: Address; gas: bigint; verify: (input: Uint8Array) => boolean }
const PRECOMPILES: Precompile[] = [
  {
    address: '0x786c617965720000000000000000000000000100', // key, signature, a message of any length
    gas: 9006n,
    verify: (x) => ml_dsa65.verify(x.slice(1952, 5261), x.slice(5261), x.slice(0, 1952)),
  },
  {
    address: '0x786c617965720000000000000000000000000101', // key, a message of 32 bytes, signature
    gas: 30_000n,
    verify: (x) => x.length === 7920 && slh_dsa_sha2_128s.verify(x.slice(64), x.slice(32, 64), x.slice(0, 32)),
  },
]
const GAS_LIMIT = 210_000_000n
const BASE_FEE = 20_000_000n // 0.02 gwei, what X Layer charges
const NOBODY = pad('0x0', { size: 20 })

/** `root` stands for everything that was stored after this block. `made`: when, for nodes that learn of it later. */
type Sealed = { block: Block; hash: Hex; root: Uint8Array; made: number; receipt?: Receipt }
type Call = { from?: Address; to?: Address; data?: Hex; input?: Hex; value?: Hex; gas?: Hex }
type Changes = Record<Address, { stateDiff: Record<Hex, Hex> }>
type Log = {
  address: Hex
  topics: Hex[]
  data: Hex
  blockNumber: Hex
  blockHash: Hex
  transactionHash: Hex
  transactionIndex: Hex
  logIndex: Hex
}
type Receipt = { transactionHash: Hex; blockNumber: Hex; blockHash: Hex; status: Hex; gasUsed: Hex; logs: Log[] } & Record<
  string,
  unknown
>

export class RpcError extends Error {
  readonly code: number
  readonly data: Hex | undefined
  constructor(code: number, message: string, data?: Hex) {
    super(message)
    this.code = code
    this.data = data
  }
}

/** What a transaction costs before anything is carried out. */
const costOfData = (data: Uint8Array): bigint => data.reduce((sum, b) => sum + (b ? 16n : 4n), 21_000n)

/** One call of a precompile, and its answer. */
export type PrecompileCall = { address: Address; input: Hex; answer: Hex; gas: bigint }

export function callPrecompile(address: Address, data: Uint8Array): PrecompileCall {
  const { gas, verify } = PRECOMPILES.find((p) => p.address === address)!
  let valid = false
  try {
    valid = verify(data)
  } catch {} // malformed signatures count as wrong ones
  return { address, input: bytesToHex(data), answer: pad(valid ? '0x1' : '0x0'), gas }
}

export class Devnet {
  readonly chainId: number
  /** Whether the precompiles answer. X Layer's operators can switch them off, and so can a test. */
  precompiles = true
  /** Is called for every call of a precompile. */
  onPrecompileCall: ((call: PrecompileCall) => void) | undefined
  #vm!: VM
  #common
  #blocks: Sealed[] = []
  #receipts = new Map<Hex, Receipt>()
  #inputs = new Map<Hex, Hex>()
  #shift = 0
  #queue: Promise<unknown> = Promise.resolve()
  #server: Server | undefined

  private constructor(chainId: number) {
    this.chainId = chainId
    this.#common = createCustomCommon({ chainId, name: 'leash-devnet' }, Mainnet, { hardfork: Hardfork.Prague })
  }

  static async start(chainId = 31337): Promise<Devnet> {
    const chain = new Devnet(chainId)
    const customPrecompiles = PRECOMPILES.map(({ address }) => ({
      address,
      function: ({ data }: PrecompileInput) => {
        if (!chain.precompiles) return { executionGasUsed: 0n, returnValue: new Uint8Array() }
        const call = callPrecompile(address, data)
        chain.onPrecompileCall?.(call)
        return { executionGasUsed: call.gas, returnValue: hexToBytes(call.answer) }
      },
    }))
    chain.#vm = await createVM({ common: chain.#common, evmOpts: { customPrecompiles } })
    await chain.#seal()
    return chain
  }

  /** Hand this to viem: `createPublicClient({ transport: chain.transport })`. */
  get transport() {
    return custom({ request: ({ method, params }) => this.request(method, params ?? []) }, { retryCount: 0 })
  }

  async fund(address: Address, wei: bigint): Promise<void> {
    await this.#alone(async () => {
      await this.#vm.stateManager.putAccount(createAddressFromString(address), createAccount({ balance: wei }))
      this.#blocks.at(-1)!.root = await this.#vm.stateManager.getStateRoot()
    })
  }

  get now(): number {
    return Math.floor(Date.now() / 1000) + this.#shift
  }

  /** Move the clock forward and make a block there. */
  async wait(seconds: number): Promise<void> {
    await this.#alone(async () => {
      this.#shift += seconds
      await this.#seal()
    })
  }

  /** Serve JSON-RPC over HTTP on this machine only. */
  async listen(port = 0): Promise<string> {
    const server = createServer(async (req, res) => {
      const headers = {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type',
      }
      if (req.method === 'OPTIONS') return void res.writeHead(204, headers).end()
      let body = ''
      for await (const chunk of req) body += chunk
      const answer = async ({ id, method, params }: { id: unknown; method: string; params?: unknown[] }) => {
        try {
          return { jsonrpc: '2.0', id, result: await this.request(method, params ?? []) }
        } catch (e) {
          const { code = -32603, message, data } = e as RpcError
          return { jsonrpc: '2.0', id, error: { code, message, data } }
        }
      }
      try {
        const calls = JSON.parse(body)
        res
          .writeHead(200, headers)
          .end(JSON.stringify(Array.isArray(calls) ? await Promise.all(calls.map(answer)) : await answer(calls)))
      } catch {
        res.writeHead(400, headers).end()
      }
    })
    this.#server = server
    await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
    return `http://127.0.0.1:${(server.address() as { port: number }).port}`
  }

  close(): void {
    this.#server?.close()
  }

  /** `behind`: the answer of a node that learns of every block only after so many milliseconds. */
  async request(method: string, params: readonly unknown[], behind = 0): Promise<unknown> {
    const p = params as [never, never]
    const known = behind ? this.#blocks.findLastIndex((b) => b.made <= performance.now() - behind) : this.#blocks.length - 1
    const last = Math.max(known, 0)
    /** The block that a question names, or undefined for what is there now. */
    const at = (which: Hex | 'latest' | 'pending' | undefined): Sealed | undefined => {
      if (!which?.startsWith('0x')) return behind ? this.#blocks[last] : undefined
      const block = hexToNumber(which as Hex) <= last && this.#blocks[hexToNumber(which as Hex)]
      if (!block) throw new RpcError(-32019, 'block is out of range') // the words of X Layer
      return block
    }
    const visible = <T extends { blockNumber?: unknown }>(x: T | null | undefined) =>
      x && hexToNumber(x.blockNumber as Hex) <= last ? x : null
    switch (method) {
      case 'eth_chainId':
        return numberToHex(this.chainId)
      case 'net_version':
        return String(this.chainId)
      case 'eth_blockNumber':
        return numberToHex(last)
      case 'eth_gasPrice':
        return numberToHex(BASE_FEE)
      case 'eth_maxPriorityFeePerGas':
        return '0x0'
      case 'eth_getBlockByNumber':
      case 'eth_getBlockByHash':
        return this.#format(p[0], last)
      case 'eth_getBalance':
        return numberToHex((await this.#account(p[0], at(p[1])))?.balance ?? 0n)
      case 'eth_getTransactionCount':
        return numberToHex((await this.#account(p[0], at(p[1])))?.nonce ?? 0n)
      case 'eth_getCode': {
        const block = at(p[1])
        const code = async () => (await this.#after(block)).stateManager.getCode(createAddressFromString(p[0]))
        return this.#alone(async () => bytesToHex(await code()))
      }
      case 'eth_call': {
        const block = at(p[1])
        return this.#alone(() => this.#call(p[0], params[2] as Changes | undefined, block))
      }
      case 'eth_estimateGas': {
        const block = at(p[1])
        return this.#alone(() => this.#estimate(p[0], block))
      }
      case 'eth_sendRawTransaction':
        return this.#alone(() => this.#send(p[0]))
      case 'eth_getTransactionReceipt':
        return visible(this.#receipts.get(p[0]))
      case 'eth_getTransactionByHash':
        return visible(this.#transaction(p[0]))
      case 'eth_getLogs':
        return this.#logs(p[0], last)
      default:
        throw new RpcError(-32601, `${method} is not supported here`)
    }
  }

  /** One thing at a time: calls and transactions share the VM's state. */
  #alone<T>(job: () => Promise<T>): Promise<T> {
    const turn = this.#queue.then(job)
    this.#queue = turn.catch(() => {})
    return turn
  }

  #next(): Block {
    const last = this.#blocks.at(-1)
    const timestamp = Math.max(this.now, last ? Number(last.block.header.timestamp) : 0)
    const header = {
      number: this.#blocks.length,
      timestamp,
      gasLimit: GAS_LIMIT,
      baseFeePerGas: BASE_FEE,
      ...(last && { parentHash: last.hash }),
    }
    return createBlock({ header }, { common: this.#common, skipConsensusFormatValidation: true })
  }

  async #seal(block = this.#next(), receipt?: Receipt): Promise<void> {
    const root = await this.#vm.stateManager.getStateRoot()
    this.#blocks.push({ block, hash: bytesToHex(block.hash()), root, made: performance.now(), ...(receipt && { receipt }) })
  }

  /** A copy of the chain as it was after a block, or as it is now. Nothing that is tried on the copy stays. */
  async #after(block: Sealed | undefined): Promise<VM> {
    const vm = await this.#vm.shallowCopy()
    if (block) await vm.stateManager.setStateRoot(block.root)
    return vm
  }

  /** Like on other nodes, some storage can be different for this call. */
  async #call(call: Call, changes: Changes = {}, at?: Sealed): Promise<Hex> {
    const { evm, stateManager } = await this.#after(at)
    for (const [address, { stateDiff }] of Object.entries(changes)) {
      for (const [slot, value] of Object.entries(stateDiff)) {
        await stateManager.putStorage(createAddressFromString(address), hexToBytes(slot as Hex), hexToBytes(trim(value)))
      }
    }
    const data = hexToBytes(call.data ?? call.input ?? '0x')
    const { execResult } = await evm.runCall({
      caller: createAddressFromString(call.from ?? NOBODY),
      ...(call.to && { to: createAddressFromString(call.to) }),
      data,
      value: BigInt(call.value ?? 0),
      gasLimit: BigInt(call.gas ?? GAS_LIMIT) - costOfData(data),
      block: at?.block ?? this.#next(),
      skipBalance: true,
    })
    return this.#answer(execResult)
  }

  /** The least gas with which it works, up to 1.5% more. Real nodes find it in the same way: by trying. */
  async #estimate(call: Call, at?: Sealed): Promise<Hex> {
    const from = createAddressFromString(call.from ?? NOBODY)
    const data = call.data ?? call.input ?? '0x'
    const run = async (gasLimit: bigint) => {
      const vm = await this.#after(at)
      const nonce = (await vm.stateManager.getAccount(from))?.nonce ?? 0n
      const tx = createLegacyTx(
        { nonce, gasLimit, gasPrice: BASE_FEE, data, value: BigInt(call.value ?? 0), ...(call.to && { to: call.to }) },
        { common: this.#common, freeze: false },
      )
      tx.getSenderAddress = () => from
      tx.isSigned = () => true
      return runTx(vm, { tx, block: at?.block ?? this.#next(), skipBalance: true })
    }
    const { execResult, totalGasSpent } = await run(GAS_LIMIT)
    this.#answer(execResult)
    let [low, high, guess] = [totalGasSpent - 1n, GAS_LIMIT, ((totalGasSpent + 2300n) * 64n) / 63n]
    while ((high - low) * 1000n > high * 15n) {
      const works = await run(guess).then(
        (r) => !r.execResult.exceptionError,
        () => false,
      )
      if (works) high = guess
      else low = guess
      guess = (low + high) / 2n < 2n * low ? (low + high) / 2n : 2n * low
    }
    return numberToHex(high)
  }

  #answer({ exceptionError, returnValue }: RunTxResult['execResult']): Hex {
    const data = bytesToHex(returnValue)
    if (exceptionError) throw new RpcError(3, `execution reverted (${exceptionError.error})`, data)
    return data
  }

  async #send(raw: Hex): Promise<Hex> {
    const tx = createTxFromRLP(hexToBytes(raw), { common: this.#common })
    const block = this.#next()
    let result: RunTxResult
    try {
      result = await runTx(this.#vm, { tx, block })
    } catch (e) {
      // the same words as on X Layer
      const { message } = e as Error
      const [, next, used] = message.match(/account has nonce of: (\d+) tx has nonce of: (\d+)/) ?? []
      const isLow = next !== undefined && Number(used) < Number(next)
      const isPoor = /doesn't have enough funds/.test(message)
      const words = isLow ? `nonce too low: next nonce ${next}, tx nonce ${used}` : message
      throw new RpcError(-32000, isPoor ? 'insufficient funds for gas * price + value' : words)
    }
    const transactionHash = keccak256(raw)
    const where = {
      blockNumber: numberToHex(block.header.number),
      blockHash: bytesToHex(block.hash()),
      transactionHash,
      transactionIndex: '0x0',
    } as const
    const logs = (result.execResult.logs ?? []).map(([address, topics, data], i) => ({
      address: bytesToHex(address),
      topics: topics.map((t) => bytesToHex(t)),
      data: bytesToHex(data),
      logIndex: numberToHex(i),
      ...where,
      removed: false,
    }))
    const receipt: Receipt = {
      ...where,
      type: numberToHex(tx.type),
      from: tx.getSenderAddress().toString(),
      to: tx.to?.toString() ?? null,
      contractAddress: result.createdAddress?.toString() ?? null,
      status: result.execResult.exceptionError ? '0x0' : '0x1',
      gasUsed: numberToHex(result.totalGasSpent),
      cumulativeGasUsed: numberToHex(result.totalGasSpent),
      effectiveGasPrice: numberToHex(BASE_FEE),
      logsBloom: pad('0x0', { size: 256 }),
      logs,
    }
    this.#receipts.set(transactionHash, receipt)
    this.#inputs.set(transactionHash, bytesToHex(tx.data))
    await this.#seal(block, receipt)
    return transactionHash
  }

  /** Only what is needed to find out what a transaction did. */
  #transaction(hash: Hex) {
    const receipt = this.#receipts.get(hash)
    if (!receipt) return null
    const { blockNumber, blockHash, type, from, to } = receipt
    const zero = { gas: '0x0', gasPrice: '0x0', nonce: '0x0', value: '0x0', r: '0x0', s: '0x0', v: '0x0' }
    return { hash, input: this.#inputs.get(hash), blockNumber, blockHash, type, from, to, transactionIndex: '0x0', ...zero }
  }

  async #account(address: Address, at: Sealed | undefined) {
    return this.#alone(async () => (await this.#after(at)).stateManager.getAccount(createAddressFromString(address)))
  }

  #format(which: Hex | 'latest' | 'pending' | 'earliest', last: number) {
    const blocks = this.#blocks.slice(0, last + 1)
    const entry = !which.startsWith('0x')
      ? blocks.at(which === 'earliest' ? 0 : -1)
      : which.length === 66
        ? blocks.find((b) => b.hash === which)
        : blocks[hexToNumber(which as Hex)]
    if (!entry) return null
    const { header } = entry.block
    const zero = pad('0x0')
    return {
      number: numberToHex(header.number),
      hash: entry.hash,
      parentHash: bytesToHex(header.parentHash),
      timestamp: numberToHex(header.timestamp),
      gasLimit: numberToHex(header.gasLimit),
      gasUsed: entry.receipt?.gasUsed ?? '0x0',
      baseFeePerGas: numberToHex(BASE_FEE),
      transactions: entry.receipt ? [entry.receipt.transactionHash] : [],
      miner: pad('0x0', { size: 20 }),
      extraData: '0x',
      difficulty: '0x0',
      nonce: '0x0000000000000000',
      sha3Uncles: zero,
      stateRoot: zero,
      receiptsRoot: zero,
      transactionsRoot: zero,
      mixHash: zero,
      logsBloom: pad('0x0', { size: 256 }),
      size: '0x0',
      uncles: [],
    }
  }

  #logs(
    f: { address?: Address | Address[]; topics?: (Hex | Hex[] | null)[]; fromBlock?: Hex; toBlock?: Hex },
    last: number,
  ): Log[] {
    const at = (x: Hex | string | undefined, otherwise: number) =>
      x?.startsWith('0x') ? hexToNumber(x as Hex) : x === 'earliest' ? 0 : otherwise
    const addresses = f.address && [f.address].flat().map((a) => a.toLowerCase())
    return this.#blocks
      .slice(at(f.fromBlock, last), Math.min(at(f.toBlock, last), last) + 1)
      .flatMap((b) => b.receipt?.logs ?? [])
      .filter((l) => !addresses || addresses.includes(l.address))
      .filter((l) => (f.topics ?? []).every((want, i) => !want || [want].flat().includes(l.topics[i]!)))
  }
}
