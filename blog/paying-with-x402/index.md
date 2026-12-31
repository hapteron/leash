# How an agent pays a shop that accepts x402

[Read on the LEASH website](https://leash.hapteron.org/blog/paying-with-x402/)

The steps of one payment of 50 cents, what a shop has to check before it delivers, and what has not been tried yet.

Part 5 of 7, 5 minutes, 31 December 2026

An agent needs a report that a shop sells for 0.50 dollars. The agent has no credit card and no account at this shop. It asks for the web address of the report. The shop does not send the report. It answers with the status code 402, which means “Payment Required”, and with a price.

[x402](https://www.x402.org) is a standard for this conversation. It says how a shop names a price, and how a program sends a payment with its next request. LEASH uses it, so that an agent can pay with the budget of a vault.

## Five steps for one report

1. The agent asks for the report. The shop answers with the price, the stablecoin and its own address.
2. The agent signs a request to its vault: reserve 0.50 dollars for this shop. The contract checks all limits, as for every payment.
3. The agent asks for the report again and sends the payment along, in the header of the request.
4. The shop gives the payment to the contract of the stablecoin. This contract asks the vault if the payment is right. The vault says yes, and the money moves.
5. The shop sees that the money has come and sends the report.

The reservation in step 2 protects the shop. The vault always has the money for it, and before it expires, only the shop can give it back. If the shop never collects it, it expires. Then anybody can release it, and it can be spent again.

## A contract confirms the payment

Usually, an x402 payment is signed by a wallet. The standard [EIP-3009](https://eips.ethereum.org/EIPS/eip-3009) lets the holder of a stablecoin sign a transfer that somebody else sends to the chain. But a vault is a contract. It has no private key and cannot sign.

For this case there is [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271): the stablecoin asks the contract if a signature is right. LEASH puts a secret in the place of the signature. The secret is good for this one payment only. The vault knows its hash and says yes when it sees the secret.

The format stays the usual one. But two things have to be true: the stablecoin has EIP-3009 and accepts signatures of contracts, and so does the service that collects the money, if the shop uses one.

## A transaction can succeed without any money

What happens if the same payment is given to the stablecoin twice? Some tokens refuse the second try. Others, such as USDG, do not: the transaction succeeds, but no money moves. A shop that only looks at the transaction would deliver twice for one payment.

An example with a budget of 2 dollars a day and a report for 0.50 dollars:

1. The vault reserves 0.50 dollars for the shop.
2. The agent sends the payment with its next request.
3. The shop collects the payment, and 0.50 dollars move from the vault to the shop.
4. The shop delivers one report.
5. Somebody uses the same payment again. The transaction succeeds, but no money moves. If the shop looks only at the transaction, it delivers a second report for nothing. If it looks for the event of the token, it delivers nothing.

One square is 10 cents. This is an example with a token that behaves like USDG. The page does not send anything to a chain.

So the shop has to look for the event `AuthorizationUsed` of the token. An event is an entry that a contract writes when something has happened. The function `wasCollected` in the library does this, and it also compares the payee and the amount. An earlier version did not compare them. After a crash of the shop, a cheap payment could then count for something expensive. [This was corrected](https://github.com/hapteron/leash/commit/63c0068) after tests with whole applications.

## Programs can stop in the middle

The program of the shop can stop after it has sent the transaction and before it has seen the result. Then the agent has paid and has no report. So that nobody pays for nothing, the shop does three things:

- It stores the payment, with what was ordered, before it collects the money.
- After a restart, it looks for the transaction that has collected the money, whoever sent it.
- It delivers once for each payment, and gives the same answer again if the same payment comes again.

The agent has a rule too. If it got nothing, it asks for the state of its payment before it pays again. While the state is `Open`, the shop can still collect the money.

## What it costs

It costs 208,897 gas to reserve the money and 73,906 gas to collect it, [measured on a local chain](https://github.com/hapteron/leash/blob/main/contracts/README.md#gas-costs). On the testnet of X Layer, collecting cost 90,971 gas with the test USDT and 94,958 with the test USDC, because these coins are other contracts. For a report this may be fine. For thousands of small purchases it is too much, and the next part shows another way.

## What was tried and what was not

| What | Result |
| --- | --- |
| USDT and USDC on the testnet of X Layer | A shop could collect the payments |
| USDG on the testnet | Does not work. This coin does not ask contracts if a signature is right |
| The published code of USDT0, and two versions of USDG | Work with a vault, tried on a local machine |
| A service that collects x402 payments for shops | Not tried |
| Any payment on the mainnet of X Layer | Not tried |

So we cannot say that LEASH works with a certain shop that exists today. If the shop uses a service to collect, this service has to accept signatures of contracts, and none has been tried with LEASH.

The vault also cannot find out if a token refuses signatures of contracts. Then nobody can collect the payment, and the money is free again only after the reservation has expired, unless the shop gives it back earlier. So [try a new token](https://github.com/hapteron/leash/blob/main/contracts/README.md#what-is-not-guaranteed) with a small amount.

And the contract does not know if the report was any good, or if it came at all. It limits what an agent can spend and who can receive it. The code for both sides, agent and shop, is in the [programming guide](https://github.com/hapteron/leash/blob/main/sdk/README.md#one-time-payments-for-x402).

LEASH runs on the testnet of X Layer. It is not on the mainnet yet, and no third party has audited it.
