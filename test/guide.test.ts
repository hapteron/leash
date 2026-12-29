import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import * as viem from 'viem'
import { startEnvironment } from '../devnet/environment.ts'
import * as sdk from '../sdk/index.ts'

/** The examples of a guide as one program, without the imports. */
const program = (guide: string) =>
  [...guide.matchAll(/^```ts\n([^]*?)^```$/gm)].map(([, code]) => code!.replace(/^import [^]*? from '.*'\n/gm, '')).join('\n')

test('the examples of the guide work', async () => {
  const env = await startEnvironment()
  const [shop, emergencyAddress]: viem.Address[] = [
    '0x5409000000000000000000000000000000005409',
    '0x4ef6e00000000000000000000000000000004ef6',
  ]
  const printed: unknown[][] = []
  /** The guide says that money goes in with a transfer. */
  class Vault extends sdk.Vault {
    static override async create(...args: Parameters<typeof sdk.Vault.create>) {
      const vault = await sdk.Vault.create(...args)
      await env.usd.write.mint([vault.address, 500_000_000n])
      return vault
    }
  }
  const names = {
    ...viem,
    ...sdk,
    Vault,
    shop,
    emergencyAddress,
    token: env.usd.address,
    factory: env.factory,
    reader: env.reader,
    relayer: env.relayer,
    shopKey: sdk.Key.generate(sdk.Algorithm.ML_DSA_65),
    console: { log: (...x: unknown[]) => printed.push(x) },
  }
  const code = stripTypeScriptTypes(
    `async function run() {\n${program(readFileSync(new URL('../sdk/README.md', import.meta.url), 'utf8'))}\n}`,
  )
  await new Function(...Object.keys(names), `${code}; return run()`)(...Object.values(names))

  const byAgent = 250_000n + 100_000n + 100_000n + 6n + 100_000n + 100_000n + 100_000n + 500_000n
  const paid = byAgent + 1_000_000n + 104n * 100n
  assert.equal(await env.usd.read.balanceOf([shop!]), paid)
  assert.equal(
    await env.usd.read.balanceOf([emergencyAddress!]),
    500_000_000n - paid - (60_160n - 104n) * 100n,
    'the rest of the stream is still reserved',
  )
  assert.deepEqual(printed, [
    [true],
    ['OverCap 1'],
    [1n],
    [['paid', 'OverCap']],
    [true],
    ['success'],
    [`node 2 pays 1 USD to ${shop}`],
    [`node 2 pays 1 USD to ${shop}`],
    ['Collected'],
    [60_160],
    [104, 100],
    [10_000_000n - byAgent - 60_160n * 100n],
    [10_000_000n],
    [0n],
  ])
})
