import type { TransactionReceipt } from 'viem'
import type { Signer } from './keys.ts'
import type { Draft } from './request.ts'
import { receiptOf, type Vault } from './vault.ts'

type Waiting = { draft: Draft; resolve: (r: TransactionReceipt) => void; reject: (e: unknown) => void }

/**
 * Sends drafts in batches. Those that arrive while a transaction is on its way wait, and are sent together in the next one,
 * under one signature. The more there are, the less each of them costs. All nodes have to belong to `key`, and nothing else
 * should use this key at the same time: the requests of one key are carried out in the order of their numbers.
 */
export class BatchSender {
  readonly #vault: Vault
  readonly #key: Signer
  readonly #lifetime: number
  #waiting: Waiting[] = []
  #busy = false

  /** `lifetime`: for how many seconds a request may be carried out. */
  constructor(vault: Vault, key: Signer, lifetime = 600) {
    this.#vault = vault
    this.#key = key
    this.#lifetime = lifetime
  }

  /** Resolves when the draft was carried out, and otherwise rejects with the same errors as `Vault.send`. */
  send(draft: Draft): Promise<TransactionReceipt> {
    return new Promise((resolve, reject) => {
      this.#waiting.push({ draft, resolve, reject })
      if (!this.#busy) void this.#run()
    })
  }

  async #run(): Promise<void> {
    this.#busy = true
    await undefined // what is sent at the same moment is in the same batch
    while (this.#waiting.length > 0) {
      const batch = this.#waiting
      this.#waiting = []
      try {
        const outcomes = await this.#vault.sendAll(
          this.#key,
          batch.map((w) => w.draft),
          { lifetime: this.#lifetime },
        )
        batch.forEach(({ resolve, reject }, i) => {
          try {
            resolve(receiptOf(outcomes[i]!))
          } catch (e) {
            reject(e)
          }
        })
      } catch (e) {
        for (const { reject } of batch) reject(e)
      }
    }
    this.#busy = false
  }
}
