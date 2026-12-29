# Design Overview

Every owner has a vault of their own. It holds the money, the tree of budgets, and what was reserved for payees. Its code can
never change: there is no proxy, no administrator and no upgrade.

| Contract | Job |
|---|---|
| `Leash` | One vault |
| `HashChains` | Checks what was paid in a stream |
| `Signers` | Makes a small contract for each post-quantum key and each group of keys, so that other contracts can check their signatures (ERC-1271) |
| `Forwarder` | Carries out signed requests, whoever sends them |
| `LeashFactory` | Makes vaults at addresses that commit to all their settings, and remembers them |

As much as possible comes from OpenZeppelin Contracts 5.6.1, which is used unchanged.

```mermaid
flowchart TB
    anybody([anybody]) -->|signed request| forwarder[Forwarder]
    holder([wallet or contract]) -->|calls for itself| vault[Leash, one vault]
    signers[Signers] -.->|makes| account[account of a key]
    factory[LeashFactory] -.->|makes| vault
    forwarder -->|is the signature right?| account
    forwarder -->|calls for the key| vault
    account -->|is it right?| precompiles[precompiles of X Layer]
    vault -->|pays| payee([payee])
```

## Budgets

Every agent is a node of a tree, and node 0 is the owner. Budgets are counted per epoch, for example per day. Each node has two
limits:

- The **cap** is the most that the node and everything below it can spend. The caps of its children may add up to more than its
  own cap, because not all of them spend everything on the same day.
- The **floor** is the part of its parent's budget that the node is guaranteed. The floors of its children may not add up to more
  than its own floor. What a node guarantees to its children it cannot spend itself.

A child counts against its parent for its floor or for what it has spent, whichever is more. A payment is accepted if the node and
all nodes above it are active (neither stopped nor expired), allow the payee and stay within their caps, and if there is enough
free money: for the payment, and beyond the floor of the node also for what is still guaranteed to others. So if the free money is
less than all floors together, those who pay first get it. `available` returns how much a node can spend at the moment.

A node can add nodes below itself. Only nodes above a node can change its limits, its key, its secret and its list of payees. They
can also stop it without its secret, and so can the node itself. The owner can change their own limits, key and secret. To stop a
node that is stopped already changes nothing and is not an error. Otherwise one node could stop itself first, and a request that
stops it together with others would fail.

## Who Can Act

Every node belongs to an account: a wallet, a contract, or a post-quantum key. The account calls the vault itself, or it signs a
request (EIP-712), and then anybody can send this request and pay for the gas. Several calls in one request are carried
out together or not at all (`multicall`), or each on its own (`tryMulticall`).

The account of a post-quantum key is a small contract at an address that is computed from the public key. It confirms
signatures (ERC-1271) and asks the precompiles of X Layer for that: ML-DSA-65 at `0x786C617965720000000000000000000000000100`,
SLH-DSA-SHA2-128s at `0x786C617965720000000000000000000000000101`. What is signed has the format of
[Hapteron](https://github.com/hapteron/hapteron).

A quantum computer could forge the signatures of ordinary wallets. So a node counts as classical unless its account is a
post-quantum key, or a group made by `Signers` that cannot sign without one. With the setting `pqOnly`, a vault refuses
classical nodes. This cannot be changed later. The key of the owner always has to be post-quantum.

## Reservations

Money can be reserved for a payee who collects it later. It counts against the budget at once. A reservation has to expire later
than now, but not later than the `maxTerm` of the vault allows. After it has expired, anybody can call `release`, and then what is
left can be spent again.

- A **one-time payment** is a transfer with EIP-3009. The vault confirms it to the token when somebody shows the secret of this
  payment. This is how agents pay shops that accept x402.
- A **stream** pays for many small units. The buyer makes hash chains and puts only the root of a Merkle tree on the chain. Each
  payment is one more link of a chain, and the last link is worth everything before it. The seller claims all of it at once.

## Secrets

The chain stores the hash of a secret for every node, and another one for the vault. Whoever shows the secret of a node stops it
and everything below it. Whoever shows the emergency secret sends the free money to an address that was fixed when the vault was
made. Both work without any signature, also when the precompiles are switched off.

Everybody can read the hashes, and an agent chooses the hash for every node that it adds. If it could copy the hash of another
secret, and somebody then showed this secret to stop the agent's node, everybody would know it. So each hash is made for one
purpose, and for the secret of a node also for one vault and for the number of the node above it. A copied hash then fits only
where the one who copied it could have stopped the node anyway. The hash for node 0 and that for an emergency cannot contain the
vault, because its address depends on them. So use new secrets for every vault, and show a secret only for the vault for which it
was made, even if another one has the same hash: anybody can make a vault for anybody.

## Gas Costs

Whole transactions with real signatures, on the local chain of [`devnet/`](../devnet/chain.ts). Its precompiles cost what those of
X Layer cost in December 2026. `npm run gas` prints this table.

| | Gas |
|---|---|
| create the account of an ML-DSA-65 key, once for all vaults | 512,868 |
| create a vault | 3,454,451 |
| record a deposit | 52,773 |
| add a node whose account exists | 242,514 |
| pay, ML-DSA-65, 1 level below the owner | 159,030 |
| pay, ML-DSA-65, 2 levels below the owner | 158,940 |
| pay, ML-DSA-65, 4 levels below the owner | 165,259 |
| pay, ML-DSA-65, 8 levels below the owner | 188,147 |
| pay inside a floor | 159,060 |
| pay, SLH-DSA-128s | 341,000 |
| pay, ML-DSA-65 and SLH-DSA-128s both | 478,780 |
| pay, signed by a wallet (classical) | 82,828 |
| pay, called by the account of the node itself (classical) | 59,343 |
| ten payments in one request of one agent | 258,157 |
| 2 agents with the same key pay, one signature (84,766 each) | 169,532 |
| 10 agents with the same key pay, one signature (31,395 each) | 313,952 |
| 50 agents with the same key pay, one signature (20,735 each) | 1,036,792 |
| reserve a one-time payment (x402) | 208,897 |
| the shop collects the one-time payment | 73,906 |
| release the collected payment | 42,451 |
| reserve a stream of 1,048,576 units | 209,175 |
| claim all of it, with one link | 73,490 |
| stop a node with its secret | 34,047 |
| emergency withdrawal | 40,998 |

## What Is Guaranteed

- In one epoch, a node and everything below it never spend or reserve more than the cap of the node. If the cap was changed in
  this epoch, the highest one counts. What was reserved in an earlier epoch can be collected in addition.
- An active node can spend its floor in every epoch, less what it guarantees to its children and what the nodes below it have
  spent. What all other nodes spend, also those above it, does not change this. The free money has to cover the floors of the
  owner's children when the epoch begins, and must not be withdrawn, neither by the owner nor with the emergency secret.
- A node that was stopped, or one below it, never pays or reserves again. Nobody can undo this. Whoever has the secret can always
  stop the node, unless a node above it has replaced the secret before.
- The vault always has the money for all reservations. Before a reservation expires, only its payee can give it back.
- From a reservation, nobody receives more than was reserved, and a one-time payment is collected at most once.
- Free money leaves the vault only through payments and reservations within the budgets, a withdrawal by the owner, or the emergency
  secret. No node can prevent that the owner withdraws everything that is free.
- If somebody adds a node with the hash of another secret, from this vault or another one, that secret does not fit there. Only the
  children of one node can have the same hash, and whoever can add them can also stop them all.
- A signed request happens at most once, unchanged, before its deadline, on one chain and for one vault. Whoever sends it can only
  choose the moment. In a list of independent calls, the moment can decide which of them are skipped.
- A node that is not marked as classical cannot act without a signature of its own ML-DSA-65 or SLH-DSA key.

This holds under the following conditions. The token is an ordinary ERC-20 token without fees, which calls nobody when it moves
money, and its issuer takes nothing away. The precompiles give the right answers. ML-DSA-65 and SLH-DSA cannot be forged, and
SHA-256 and Keccak-256 are not broken.

The rules for budgets, reservations and stopping are [proven in Lean](../lean/README.md). That the contracts follow these rules is
tested and not proven. What this list says about signatures, secrets, signed requests and the collection of one-time payments is
only tested.

## What Is Not Guaranteed

- That an agent spends its budget well. The vault only limits how much an agent can spend and who can receive it.
- Around the end of an epoch, a node can spend its cap twice within seconds: once before the new epoch begins and once after.
- With the stolen key of an agent, up to one cap per epoch is lost until the node is stopped. What was reserved with it stays
  reserved until the reservations expire, at most for the `maxTerm` of the vault.
- With the stolen key of the owner, all free money can be withdrawn at once, also after node 0 was stopped. Only the emergency
  secret helps, if it is used first. If the owner's key is lost, the emergency secret is also the only way to get the money out.
- After an emergency withdrawal, everybody knows the emergency secret and can send every later deposit to the same address. Do not
  pay into this vault any more.
- A lower cap does not take back what was already spent. To close a branch at once, stop it.
- The floor of a node cannot be lowered below the floors of its children, and the node can add children again and again to prevent
  that. Its cap can always be lowered to its floor, and the node can always be stopped.
- With the key of an agent, somebody can make a request of a node above it fail: by adding a node first, if the request adds one
  and names it in other calls; by paying first, if the request withdraws an exact amount or adds a node with a floor; or by
  stopping the agent, if the request changes its limits. So stop this agent first, in a request of its own. The largest amount
  that `withdraw` accepts means everything that is free, and this cannot be prevented. But what was reserved before is not free.
- The floor of a stopped node is only free for others in the next epoch, so a new node with the same floor may not fit before. A
  node that has expired keeps its floor until a node above it changes that.
- A seller who does not claim before the reservation expires can lose the money. Claim hours before, not minutes, because
  somebody could fill the blocks until then.
- The vault also confirms a one-time payment that the token cannot carry out. And some tokens, such as USDG, do not fail if a
  payment is collected a second time, but then no money moves. So a shop delivers only if the transaction that collects the
  payment contains the event `AuthorizationUsed` of the token.
- A one-time payment that was collected counts as reserved until somebody calls `release`. Until then, `recordDeposit` counts new
  deposits too low. In an emergency, call `release` first, then `recordDeposit`, then `emergencyWithdraw`.
- Anybody can make a vault for anybody, also with an emergency address of their own. Pay only into the address that `predict`
  gives for your settings. `Vault.create` in the SDK returns this address.
- Tokens that are sent to the account of a post-quantum key come out again only if the token accepts signatures of contracts.
- After 7 February 2106, no node can pay any more, because times are stored in 32 bits. The owner can still withdraw.
- The issuer of the token can freeze the money of the vault, destroy it, or change the token. If some of it is destroyed, the
  rest does not cover all reservations any more, and a withdrawal of everything that is free can take it. If a change removes
  EIP-3009, money that is reserved for one-time payments stays locked, also if it is reserved later.
- A token can have EIP-3009 and still refuse signatures of contracts. The vault cannot find this out. Then nobody can collect a
  one-time payment, and its money comes back only after it has expired, unless the payee releases it. So try a new token with a
  small amount first.
- Amounts have limits: a cap and a payment stay below 2^80 units, and the money of a vault below 2^112. With a token of 18 decimals,
  a whole vault can spend fewer than 1,208,926 tokens in one epoch.
- A wallet that has got code through EIP-7702 can sign requests only if this code confirms the signature (ERC-1271). Otherwise it
  has to call the vault itself. A group cannot do that. So if a group needs the signature of a wallet, whoever has the key of this
  wallet can block the group.
- A signature counts for every account that it is enough for: for the account of the key, and for every group in which this key, or
  this key together with others that signed the same, is enough. Requests to a vault say which account they are from, but what other
  contracts let you sign may not. So use each key for one account.
- X Layer can switch its precompiles off. Then agents with post-quantum keys cannot pay, and the owner cannot withdraw. Only the
  secrets still work.
- LEASH only protects the vault. The chain itself, the issuer of the token and the accounts of payees also have to withstand a
  quantum computer.

## What Was Tested and What Was Not

The tests of the contracts run in Foundry, where stand-ins answer for the precompiles, without real signatures. The tests of the SDK
use the same contracts on the local chain in `devnet/`, with real signatures that another library checks. Long random runs compare
the contracts with [the rules in Lean](../CONTRIBUTING.md#comparing-the-contract-with-the-rules) and with a second model of the
budgets.

The tests of the contracts were also run with real stablecoins in place of the test coin, on the local machine: with the source code
that is published for USDT0 on X Layer, and with two versions of USDG. A vault works in the same way with all of them. The only
difference is that USDG does not fail if a payment is collected a second time.

### On the Testnet

On the testnet of X Layer, chain 1952, there is a `LeashFactory` at `0xdb1de0a8e9cd2749ea723f0accffcd600b91b3f0`, made from this
code. With it, these things were tried in December 2026, with the real precompiles and with the test coins USDT, USDC and USDG:
payments with every kind of key, many payments with one signature, one-time payments, streams, stops, and withdrawals by the owner
and with the emergency secret. The precompiles refused signatures with one wrong bit.

- The gas is close to the table above: a payment with ML-DSA-65 cost 159,750. Collecting a one-time payment cost 90,971 with the
  test USDT and 94,958 with the test USDC. This is more than in the table, because these coins are other contracts.
- 40 agents sent 200 transactions with 50 payments each. All 10,000 payments were on the chain within 4 seconds, up to 6,350 of
  them in one block, which used 45% of its gas.
- 20 agents tried to spend 60 at the same moment from a budget of 30. Exactly 30 were paid.
- The USDG of the testnet does not ask contracts whether a signature is right. So a shop cannot collect one-time payments in it. The
  test USDT and USDC ask, and so do the USDT0 and the USDG of the mainnet.

The contracts have not run on the mainnet of X Layer, and no service that collects x402 payments for shops has been tried.
