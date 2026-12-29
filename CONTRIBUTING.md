# Building and Testing

LEASH needs [Foundry](https://getfoundry.sh), Node 24 or later, and [Hapteron](https://github.com/hapteron/hapteron) in the folder
next to it. To build Hapteron, Rust 1.90 or later and `rustup target add wasm32-wasip1` are needed. The proofs need
[Lean](https://lean-lang.org), whose tool `elan` picks the right version.

```sh
git clone https://github.com/hapteron/hapteron
git clone https://github.com/hapteron/leash
sh hapteron/bindings/build.sh
(cd hapteron/bindings/typescript && npm install && npm run build)

cd leash
npm install                     # also gets OpenZeppelin Contracts and forge-std
npm run build                   # the contracts, sdk/abi.ts and dist/
npm test                        # the SDK on a local chain, with real signatures, and the examples of its guide
npm run check                   # types
(cd contracts && forge test)    # the contracts
(cd lean && lake build)         # checks all proofs
```

One test of the SDK is skipped unless `HAPTERON` and `HAPTEROND` are set to the paths of the programs `hapteron` and `hapterond`.
`cargo build --release` in the folder of Hapteron makes them.

## Comparing the Contract with the Rules

The rules in `lean/` and the contract have to give the same answers. `Conformance.t.sol` gives the contract the requests in
`contracts/test/runs.txt`, which the rules have answered before. For each of them, the contract has to accept or refuse in the same
way, and afterwards every node, every reservation, the money and what every node can still spend have to be the same. The first
command makes the file in the repository. Other seeds make other requests. This one was chosen because its requests noticed all 150
mistakes that were put into copies of the rules, one at a time.

```sh
cd lean
lake exe runs 278 60 100 > ../contracts/test/runs.txt     # seed, number of vaults, requests for each
cd ../contracts && forge test --match-contract Conformance -vv
```

`Model.t.sol` compares the contract with a second model of the budgets, which was written without looking at the contract and
recomputes everything from the beginning after every step. At the end of every run, all reservations are released, all nodes stopped
and all the money withdrawn.

## Before You Send a Change

- A change of the rules goes into `lean/` first, with its proof, and then into the contract.
- Commit `sdk/abi.ts` if `npm run build` changes it.
- A correction comes with a test that fails without it.
- `npm run format` formats the code.
- The compiler settings in `foundry.toml` leave out one step of the optimizer, because it can remove code that is needed. Do not
  put it back before the compiler is corrected.
