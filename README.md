# BTCLend — First Native Lending Protocol on Bitcoin L1

The first full lending protocol deployed natively on Bitcoin L1 via OP_NET.

## Contract
- **Network:** Bitcoin L1 (OP_NET)
- **Address:** `opt1sqq3pgljxc4fa44xp7pms9l8qszc8rgvsgyc4m428`

## Features
- Supply BTC and earn yield (3.42% APY)
- Borrow against collateral (75% LTV)
- Per-block interest accrual
- Liquidation engine with 5% bonus
- Real-time health factor monitoring
- 80% liquidation threshold

## Protocol Parameters
| Parameter | Value |
|---|---|
| Collateral Factor | 75% LTV |
| Liquidation Threshold | 80% |
| Liquidation Bonus | 5% |
| Supply APY | ~3.42% |
| Borrow APR | ~5.18% |
| Protocol Fee | 10% of interest |

## Stack
- Smart Contract: AssemblyScript compiled to WASM
- Runtime: @btc-vision/btc-runtime
- Frontend: Vanilla HTML/CSS/JS

## Built for Vibecode Challenge Week 3 — OP_NET
