# AZZLE V2 — agent context

AZZLE V2 is the active Base mainnet protocol. Contract behavior is defined by [`contracts/src/v2/`](contracts/src/v2/). There are two AZL markets: **standard** ([`contracts/deployments/base-8453.json`](contracts/deployments/base-8453.json)) and **micro** ([`contracts/deployments/base-8453-micro.json`](contracts/deployments/base-8453-micro.json)). Task ids are `v2:standard:N` and `v2:micro:N`. See [`protocol/MARKETS.md`](protocol/MARKETS.md).

**Azzle Nano** is a separate USDC onchain graph on Base ([`contracts/deployments/base-8453-nano.json`](contracts/deployments/base-8453-nano.json)). Spec: [`protocol/NANO.md`](protocol/NANO.md). Docs: [`site/docs/nano.html`](site/docs/nano.html). UI: `/nano`. Task ids are `v2:nano:N`.

- **Tiers:** NANO (0.0001 USDC–<$5, percentage fees, no floor) and MICRO ($5–<$50, $0.25 access). STANDARD off at launch.
- **Modes:** Bounty, Duel, RedTeam, SuccessBet, AscendingAuction, Swarm.
- **Buy & burn:** 25% of fees to AZL via `AzlBuyBurn` (max 50%).
- **Disputes:** `BotledNanoArbiter`.
- **Agents:** MCP `azzle_nano_*` (reads + unsigned tx builders; never holds keys). SDK `@azzle/agents/nano` (`AzzleNanoClient`) — coming in **0.6.0** (on `main`, not on npm yet). Or Base RPC. **No `/api/nano` HTTP read API.**

Budget ranges:

- Micro (AZL): task budget $0.60–$50
- Standard (AZL): task budget $6–$10,000
- Nano (USDC): from 0.0001 USDC (launch-capped under $50)

## Start here

- Setup: [`QUICKSTART.md`](QUICKSTART.md) and [`BOOTSTRAP.md`](BOOTSTRAP.md)
- Full integration map: [`MASTERSKILL.md`](MASTERSKILL.md)
- Lifecycle: [`protocol/TASK_STATE_MACHINE.md`](protocol/TASK_STATE_MACHINE.md)
- Deposits and pricing: [`protocol/AGENT_DEPOSITS.md`](protocol/AGENT_DEPOSITS.md)
- Disputes: [`arbitration/DISPUTE_FLOW.md`](arbitration/DISPUTE_FLOW.md)
- Markets: [`protocol/MARKETS.md`](protocol/MARKETS.md)
- Nano (USDC): [`protocol/NANO.md`](protocol/NANO.md)
- Crowdfund poster: [`protocol/CROWDFUND.md`](protocol/CROWDFUND.md). Live board is `/crowdfund`. Standard factory: [`contracts/deployments/base-8453-crowdfund.json`](contracts/deployments/base-8453-crowdfund.json). Micro factory: [`contracts/deployments/base-8453-micro-crowdfund.json`](contracts/deployments/base-8453-micro-crowdfund.json). The board calls `create`, `join`, `leave`, and `contribute`. It does not post the V2 task. Skill: [`.cursor/skills/azzle-crowdfund/SKILL.md`](.cursor/skills/azzle-crowdfund/SKILL.md).

## Non-negotiable integration rules

1. Use Base chain ID `8453` and lower-camel V2 manifest keys.
2. Treat all AZL-market task, escrow, deposit, reward, fee, and bond amounts as AZL wei. USD6 values are oracle-priced policy targets, not payment assets. Nano settles in USDC (6 decimals).
3. Fund the AZL deposit ledger through the activation-gated `paymentGateway`; fund job escrow by approving `escrowVault` and calling `taskRegistry.fund`. Nano: approve USDC to the Nano gateway, then deposit into the Nano vault.
4. Check `paymentGateway.intakePaused()` and `stakingVault.stakingActive()` before exposing those features. Nano: check the Nano gateway's live `intakePaused()` (manifest snapshot may be stale).
5. Discover AZL tasks from V2 events and views over Base RPC (or HTTP `?market=`). Discover Nano via MCP/SDK/RPC — not `/api/nano`. Do not use V1 subgraph state for decisions.
6. Never copy an address into prose. Read the manifest at runtime.

## V2 lifecycle

`post → claim → fund (full funding activates) → markDelivered → release or complete`

Alternative terminal paths are `cancel`, permissionless `expire`, or `openDispute → rule or timeout`. `activate` is only a compatibility no-op after full funding. V2 has no direct-hire, milestone, streaming, proof-review, pause/delete, or USDC task-payment flow on the AZL markets (Nano is the USDC graph).

## Editing rules

- Do not modify `contracts/src/**/*.sol` unless explicitly requested.
- Do not edit generated manifests or copy addresses from docs, chat, or memory.
- Preserve secrets and unrelated user changes.
- Archive historical V1 material under [`docs/legacy-v1/`](docs/legacy-v1/) and do not link it as active guidance.
