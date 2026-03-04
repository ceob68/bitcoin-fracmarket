import {
    Address,
    Blockchain,
    BytesWriter,
    Calldata,
    NetEvent,
    OP_NET,
    Revert,
} from '@btc-vision/btc-runtime/runtime';
import { StoredMapU256 } from '@btc-vision/btc-runtime/runtime/storage/maps/StoredMapU256';
import { u256 } from '@btc-vision/as-bignum/assembly';

// ─── CONSTANTS ───────────────────────────────────────────────────
const PRECISION:         u64 = 1_000_000;
const LTV_NUM:           u64 = 75;
const LTV_DEN:           u64 = 100;
const LIQ_THRESH_NUM:    u64 = 80;
const LIQ_THRESH_DEN:    u64 = 100;
const LIQ_BONUS_NUM:     u64 = 105;
const LIQ_BONUS_DEN:     u64 = 100;
const INTEREST_PER_BLOCK: u64 = 951;   // scaled by 1_000_000_000 (~5% APR)
const RATE_SCALE:        u64 = 1_000_000_000;
const FEE_NUM:           u64 = 10;
const FEE_DEN:           u64 = 100;

// ─── STORAGE POINTERS ────────────────────────────────────────────
const pDeposit:       u16 = Blockchain.nextPointer;
const pBorrow:        u16 = Blockchain.nextPointer;
const pBorrowBlock:   u16 = Blockchain.nextPointer;
const pTotalDeposits: u16 = Blockchain.nextPointer;
const pTotalBorrows:  u16 = Blockchain.nextPointer;
const pProtocolFees:  u16 = Blockchain.nextPointer;
const pPaused:        u16 = Blockchain.nextPointer;
const pOwner:         u16 = Blockchain.nextPointer;

// ─── HELPER ──────────────────────────────────────────────────────
function addrKey(addr: Address): u256 {
    const w = new BytesWriter(32);
    w.writeAddress(addr);
    const bytes = w.getBuffer();
    return u256.fromBytes(bytes, true);
}

// ─── EVENTS ──────────────────────────────────────────────────────
class DepositEvent extends NetEvent {
    constructor(user: Address, amount: u256) {
        const w = new BytesWriter(32 + 32);
        w.writeAddress(user);
        w.writeU256(amount);
        super('Deposit', w);
    }
}

class WithdrawEvent extends NetEvent {
    constructor(user: Address, amount: u256) {
        const w = new BytesWriter(32 + 32);
        w.writeAddress(user);
        w.writeU256(amount);
        super('Withdraw', w);
    }
}

class BorrowEvent extends NetEvent {
    constructor(user: Address, amount: u256) {
        const w = new BytesWriter(32 + 32);
        w.writeAddress(user);
        w.writeU256(amount);
        super('Borrow', w);
    }
}

class RepayEvent extends NetEvent {
    constructor(user: Address, amount: u256) {
        const w = new BytesWriter(32 + 32);
        w.writeAddress(user);
        w.writeU256(amount);
        super('Repay', w);
    }
}

class LiquidateEvent extends NetEvent {
    constructor(liquidator: Address, borrower: Address, seized: u256) {
        const w = new BytesWriter(32 + 32 + 32);
        w.writeAddress(liquidator);
        w.writeAddress(borrower);
        w.writeU256(seized);
        super('Liquidate', w);
    }
}


function u256ToAddr(val: u256): Address {
    const bytes = val.toBytes();
    const addr = new Uint8Array(32);
    for (let i = 0; i < 32; i++) addr[i] = bytes[i];
    return changetype<Address>(addr);
}
function addrToU256(addr: Address): u256 {
    return u256.fromBytes(changetype<Uint8Array>(addr), true);
}
// ─── CONTRACT ────────────────────────────────────────────────────
@final
export class BTCLending extends OP_NET {

    private readonly KEY: u256 = u256.fromU32(1);

    // per-user maps
    private deposits:    StoredMapU256 = new StoredMapU256(pDeposit);
    private borrows:     StoredMapU256 = new StoredMapU256(pBorrow);
    private borrowBlock: StoredMapU256 = new StoredMapU256(pBorrowBlock);

    // global singletons
    private totDeposits: StoredMapU256 = new StoredMapU256(pTotalDeposits);
    private totBorrows:  StoredMapU256 = new StoredMapU256(pTotalBorrows);
    private protoFees:   StoredMapU256 = new StoredMapU256(pProtocolFees);
    private pausedStore: StoredMapU256 = new StoredMapU256(pPaused);
    private ownerStore:  StoredMapU256 = new StoredMapU256(pOwner);

    // ── helpers ──────────────────────────────────────────────────

    private userKey(addr: Address): u256 {
        return addrKey(addr);
    }

    private isPaused(): bool {
        return !u256.eq(this.pausedStore.get(this.KEY), u256.Zero);
    }

    private assertNotPaused(): void {
        if (this.isPaused()) throw new Revert('Protocol paused');
    }

    private accruedDebt(userK: u256): u256 {
        const principal = this.borrows.get(userK);
        if (u256.eq(principal, u256.Zero)) return u256.Zero;

        const borrowedAt = this.borrowBlock.get(userK);
        const currentBlock = u256.fromU64(Blockchain.block.number);

        if (u256.ge(borrowedAt, currentBlock)) return principal;

        const elapsed = u256.sub(currentBlock, borrowedAt);
        const interestRate = u256.fromU64(INTEREST_PER_BLOCK);
        const rateScale = u256.fromU64(RATE_SCALE);

        // interest = principal * rate * elapsed / scale
        const interest = u256.div(
            u256.mul(u256.mul(principal, interestRate), elapsed),
            rateScale
        );
        return u256.add(principal, interest);
    }

    private healthFactor100(userK: u256): u256 {
        const debt = this.accruedDebt(userK);
        if (u256.eq(debt, u256.Zero)) return u256.fromU32(9999);

        const deposit = this.deposits.get(userK);
        const threshold = u256.div(
            u256.mul(deposit, u256.fromU64(LIQ_THRESH_NUM)),
            u256.fromU64(LIQ_THRESH_DEN)
        );
        return u256.div(u256.mul(threshold, u256.fromU32(100)), debt);
    }

    // ── methods ──────────────────────────────────────────────────

    public override onDeployment(_calldata: Calldata): void {
        const w = new BytesWriter(32);
        w.writeAddress(Blockchain.tx.sender);
        this.ownerStore.set(this.KEY, u256.fromBytes(w.getBuffer(), true));
        this.pausedStore.set(this.KEY, u256.Zero);
        this.totDeposits.set(this.KEY, u256.Zero);
        this.totBorrows.set(this.KEY, u256.Zero);
        this.protoFees.set(this.KEY, u256.Zero);
    }

    private deposit(calldata: Calldata): BytesWriter {
        this.assertNotPaused();
        const amount = calldata.readU256();
        if (u256.eq(amount, u256.Zero)) throw new Revert('Amount must be > 0');

        const user = Blockchain.tx.sender;
        const uk = this.userKey(user);

        const newBal = u256.add(this.deposits.get(uk), amount);
        this.deposits.set(uk, newBal);
        this.totDeposits.set(this.KEY, u256.add(this.totDeposits.get(this.KEY), amount));

        this.emitEvent(new DepositEvent(user, amount));

        const w = new BytesWriter(32);
        w.writeU256(newBal);
        return w;
    }

    private withdraw(calldata: Calldata): BytesWriter {
        this.assertNotPaused();
        const amount = calldata.readU256();
        const user = Blockchain.tx.sender;
        const uk = this.userKey(user);

        const bal = this.deposits.get(uk);
        if (u256.lt(bal, amount)) throw new Revert('Insufficient deposit');

        const newDeposit = u256.sub(bal, amount);
        const debt = this.accruedDebt(uk);

        if (!u256.eq(debt, u256.Zero)) {
            const newThresh = u256.div(
                u256.mul(newDeposit, u256.fromU64(LIQ_THRESH_NUM)),
                u256.fromU64(LIQ_THRESH_DEN)
            );
            if (u256.lt(newThresh, debt)) throw new Revert('Would breach health factor');
        }

        this.deposits.set(uk, newDeposit);
        const td = this.totDeposits.get(this.KEY);
        this.totDeposits.set(this.KEY, u256.gt(td, amount) ? u256.sub(td, amount) : u256.Zero);

        this.emitEvent(new WithdrawEvent(user, amount));

        const w = new BytesWriter(32);
        w.writeU256(newDeposit);
        return w;
    }

    private borrow(calldata: Calldata): BytesWriter {
        this.assertNotPaused();
        const amount = calldata.readU256();
        if (u256.eq(amount, u256.Zero)) throw new Revert('Amount must be > 0');

        const user = Blockchain.tx.sender;
        const uk = this.userKey(user);

        const deposit = this.deposits.get(uk);
        const maxBorrow = u256.div(
            u256.mul(deposit, u256.fromU64(LTV_NUM)),
            u256.fromU64(LTV_DEN)
        );

        const currentDebt = this.accruedDebt(uk);
        const newDebt = u256.add(currentDebt, amount);

        if (u256.gt(newDebt, maxBorrow)) throw new Revert('Exceeds max borrow (75% LTV)');

        const td = this.totDeposits.get(this.KEY);
        const tb = this.totBorrows.get(this.KEY);
        const available = u256.gt(td, tb) ? u256.sub(td, tb) : u256.Zero;
        if (u256.gt(amount, available)) throw new Revert('Insufficient liquidity');

        this.borrows.set(uk, newDebt);
        this.borrowBlock.set(uk, u256.fromU64(Blockchain.block.number));
        this.totBorrows.set(this.KEY, u256.add(tb, amount));

        this.emitEvent(new BorrowEvent(user, amount));

        const w = new BytesWriter(32);
        w.writeU256(newDebt);
        return w;
    }

    private repay(calldata: Calldata): BytesWriter {
        const amount = calldata.readU256();
        const user = Blockchain.tx.sender;
        const uk = this.userKey(user);

        const debt = this.accruedDebt(uk);
        if (u256.eq(debt, u256.Zero)) throw new Revert('No active loan');

        const repayAmt = u256.gt(amount, debt) ? debt : amount;

        const principal = this.borrows.get(uk);
        const interest = u256.gt(debt, principal) ? u256.sub(debt, principal) : u256.Zero;
        const fee = u256.div(
            u256.mul(interest, u256.fromU64(FEE_NUM)),
            u256.fromU64(FEE_DEN)
        );

        const remaining = u256.ge(repayAmt, debt) ? u256.Zero : u256.sub(debt, repayAmt);
        this.borrows.set(uk, remaining);

        if (u256.eq(remaining, u256.Zero)) {
            this.borrowBlock.set(uk, u256.Zero);
        } else {
            this.borrowBlock.set(uk, u256.fromU64(Blockchain.block.number));
        }

        const principalPaid = u256.gt(repayAmt, interest) ? u256.sub(repayAmt, interest) : u256.Zero;
        const tb = this.totBorrows.get(this.KEY);
        this.totBorrows.set(this.KEY, u256.gt(tb, principalPaid) ? u256.sub(tb, principalPaid) : u256.Zero);
        this.protoFees.set(this.KEY, u256.add(this.protoFees.get(this.KEY), fee));

        this.emitEvent(new RepayEvent(user, repayAmt));

        const w = new BytesWriter(32);
        w.writeU256(remaining);
        return w;
    }

    private liquidate(calldata: Calldata): BytesWriter {
        this.assertNotPaused();
        const borrowerAddrVal = calldata.readU256();
        const borrower: Address = u256ToAddr(borrowerAddrVal);
        const bk = this.userKey(borrower);

        const hf = this.healthFactor100(bk);
        if (u256.ge(hf, u256.fromU32(100))) throw new Revert('Position is healthy');

        const debt = this.accruedDebt(bk);
        const liquidator = Blockchain.tx.sender;
        const lk = this.userKey(liquidator);

        const seized = u256.div(
            u256.mul(debt, u256.fromU64(LIQ_BONUS_NUM)),
            u256.fromU64(LIQ_BONUS_DEN)
        );

        const borrowerDeposit = this.deposits.get(bk);
        const actualSeized = u256.gt(seized, borrowerDeposit) ? borrowerDeposit : seized;

        this.borrows.set(bk, u256.Zero);
        this.borrowBlock.set(bk, u256.Zero);
        this.deposits.set(bk, u256.gt(borrowerDeposit, actualSeized) ? u256.sub(borrowerDeposit, actualSeized) : u256.Zero);
        this.deposits.set(lk, u256.add(this.deposits.get(lk), actualSeized));

        const tb = this.totBorrows.get(this.KEY);
        this.totBorrows.set(this.KEY, u256.gt(tb, debt) ? u256.sub(tb, debt) : u256.Zero);

        this.emitEvent(new LiquidateEvent(liquidator, borrower, actualSeized));

        const w = new BytesWriter(64);
        w.writeU256(actualSeized);
        w.writeU256(this.deposits.get(bk));
        return w;
    }

    private getAccount(calldata: Calldata): BytesWriter {
        const addrVal = calldata.readU256();
        const user: Address = u256ToAddr(addrVal);
        const uk = this.userKey(user);

        const deposit = this.deposits.get(uk);
        const debt    = this.accruedDebt(uk);
        const hf      = this.healthFactor100(uk);
        const maxB    = u256.div(u256.mul(deposit, u256.fromU64(LTV_NUM)), u256.fromU64(LTV_DEN));

        const w = new BytesWriter(128);
        w.writeU256(deposit);
        w.writeU256(debt);
        w.writeU256(hf);
        w.writeU256(maxB);
        return w;
    }

    private getStats(): BytesWriter {
        const td = this.totDeposits.get(this.KEY);
        const tb = this.totBorrows.get(this.KEY);
        const fees = this.protoFees.get(this.KEY);
        const util = u256.eq(td, u256.Zero)
            ? u256.Zero
            : u256.div(u256.mul(tb, u256.fromU32(100)), td);

        const w = new BytesWriter(128);
        w.writeU256(td);
        w.writeU256(tb);
        w.writeU256(fees);
        w.writeU256(util);
        return w;
    }

    private setPaused(val: u256): BytesWriter {
        this.pausedStore.set(this.KEY, val);
        const w = new BytesWriter(32);
        w.writeU256(val);
        return w;
    }

    private collectFees(): BytesWriter {
        const fees = this.protoFees.get(this.KEY);
        this.protoFees.set(this.KEY, u256.Zero);
        const w = new BytesWriter(32);
        w.writeU256(fees);
        return w;
    }

    // ── ROUTER ───────────────────────────────────────────────────
    public override execute(method: u32, calldata: Calldata): BytesWriter {
        switch (method) {
            case 0x4c454e44: return this.deposit(calldata);      // LEND
            case 0x4c454e45: return this.withdraw(calldata);     // LENE
            case 0x4c454e46: return this.borrow(calldata);       // LENF
            case 0x4c454e47: return this.repay(calldata);        // LENG
            case 0x4c454e48: return this.liquidate(calldata);    // LENH
            case 0x4c454e49: return this.getAccount(calldata);   // LENI
            case 0x4c454e4a: return this.getStats();             // LENJ
            case 0x4c454e4b: return this.setPaused(u256.fromU32(1)); // LENK
            case 0x4c454e4c: return this.setPaused(u256.Zero);   // LENL
            case 0x4c454e4d: return this.collectFees();          // LENM
            default: throw new Revert('Unknown method');
        }
    }
}
