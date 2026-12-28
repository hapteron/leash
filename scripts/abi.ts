// Writes sdk/abi.ts from the compiled contracts. `npm run build` does it after `forge build`.
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
type Entry = { type: string; name?: string }
const read = (file: string, name = file) =>
  JSON.parse(readFileSync(new URL(`contracts/out/${file}.sol/${name}.json`, root), 'utf8')) as {
    abi: Entry[]
    bytecode: { object: string }
  }

// A contract also reverts with the errors of those that it creates or calls.
const errors = (abi: Entry[]) => abi.filter((x) => x.type === 'error')
const [leash, signers, forwarder, factory] = ['Leash', 'Signers', 'Forwarder', 'LeashFactory'].map((name) => read(name).abi) as [
  Entry[],
  Entry[],
  Entry[],
  Entry[],
]
const parts = { leashAbi: leash, signersAbi: signers, forwarderAbi: forwarder, factoryAbi: [...factory, ...errors(leash)] }

let out = '// Written by scripts/abi.ts. Do not edit.\n'
for (const [name, abi] of Object.entries(parts)) {
  const unique = abi.filter((x, i) => x.type !== 'error' || abi.findIndex((y) => y.name === x.name && y.type === 'error') === i)
  out += `\nexport const ${name} = ${JSON.stringify(unique, null, 1)} as const\n`
}
out += '\n/** The code that creates a group. With it, the address of a group can be computed without asking anybody. */\n'
out += `export const signerGroupCode = '${read('Signers', 'SignerGroup').bytecode.object}'\n`
writeFileSync(new URL('sdk/abi.ts', root), out)
