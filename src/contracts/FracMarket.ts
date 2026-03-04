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

const pNftOwner:        u16 = Blockchain.nextPointer;
const pNftUri:          u16 = Blockchain.nextPointer;
const pFracSupply:      u16 = Blockchain.nextPointer;
const pFracBalance:     u16 = Blockchain.nextPointer;
const pVaultOwner:      u16 = Blockchain.nextPointer;
const pBuyOrder:        u16 = Blockchain.nextPointer;
const pSellOrder:       u16 = Blockchain.nextPointer;
const pSellOrderSeller: u16 = Blockchain.nextPointer;
const pNftPrice:        u16 = Blockchain.nextPointer;
const pNftSeller:       u16 = Blockchain.nextPointer;
const pNextTokenId:     u16 = Blockchain.nextPointer;
const pTotalNfts:       u16 = Blockchain.nextPointer;
const pFracListed:      u16 = Blockchain.nextPointer;
const pApproved:        u16 = Blockchain.nextPointer;

function addrToU256(addr: Address): u256 {
    return u256.fromBytes(changetype<Uint8Array>(addr), true);
}
function u256ToAddr(val: u256): Address {
    const bytes = val.toBytes();
    const addr = new Uint8Array(32);
    for (let i = 0; i < 32; i++) addr[i] = bytes[i];
    return changetype<Address>(addr);
}
function fracKey(tokenId: u256, addr: Address): u256 {
    const tBytes = tokenId.toBytes();
    const aBytes = changetype<Uint8Array>(addr);
    const combined = new Uint8Array(32);
    for (let i = 0; i < 16; i++) combined[i] = tBytes[i];
    for (let i = 0; i < 16; i++) combined[16 + i] = aBytes[i];
    return u256.fromBytes(combined, true);
}

class NFTMinted extends NetEvent {
    constructor(tokenId: u256, owner: Address) {
        const w = new BytesWriter(32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(owner);
        super('NFTMinted', w);
    }
}
class NFTFractionalized extends NetEvent {
    constructor(tokenId: u256, depositor: Address, fractions: u256) {
        const w = new BytesWriter(32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(depositor);
        w.writeU256(fractions);
        super('NFTFractionalized', w);
    }
}
class NFTReconstituted extends NetEvent {
    constructor(tokenId: u256, owner: Address) {
        const w = new BytesWriter(32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(owner);
        super('NFTReconstituted', w);
    }
}
class FractionsTransferred extends NetEvent {
    constructor(tokenId: u256, from: Address, to: Address, amount: u256) {
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(from);
        w.writeAddress(to);
        w.writeU256(amount);
        super('FractionsTransferred', w);
    }
}
class NFTListed extends NetEvent {
    constructor(tokenId: u256, seller: Address, price: u256) {
        const w = new BytesWriter(32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(seller);
        w.writeU256(price);
        super('NFTListed', w);
    }
}
class NFTSold extends NetEvent {
    constructor(tokenId: u256, seller: Address, buyer: Address, price: u256) {
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(seller);
        w.writeAddress(buyer);
        w.writeU256(price);
        super('NFTSold', w);
    }
}
class FractionOrderPlaced extends NetEvent {
    constructor(tokenId: u256, seller: Address, amount: u256, pricePerFrac: u256) {
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(seller);
        w.writeU256(amount);
        w.writeU256(pricePerFrac);
        super('FractionOrderPlaced', w);
    }
}
class FractionTraded extends NetEvent {
    constructor(tokenId: u256, buyer: Address, amount: u256, pricePerFrac: u256) {
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(tokenId);
        w.writeAddress(buyer);
        w.writeU256(amount);
        w.writeU256(pricePerFrac);
        super('FractionTraded', w);
    }
}

@final
export class FracMarket extends OP_NET {
    private nftOwner:        StoredMapU256 = new StoredMapU256(pNftOwner);
    private nftUri:          StoredMapU256 = new StoredMapU256(pNftUri);
    private approved:        StoredMapU256 = new StoredMapU256(pApproved);
    private fracSupply:      StoredMapU256 = new StoredMapU256(pFracSupply);
    private fracBalance:     StoredMapU256 = new StoredMapU256(pFracBalance);
    private vaultOwner:      StoredMapU256 = new StoredMapU256(pVaultOwner);
    private nftPrice:        StoredMapU256 = new StoredMapU256(pNftPrice);
    private nftSeller:       StoredMapU256 = new StoredMapU256(pNftSeller);
    private sellOrder:       StoredMapU256 = new StoredMapU256(pSellOrder);
    private sellOrderSeller: StoredMapU256 = new StoredMapU256(pSellOrderSeller);
    private fracListed:      StoredMapU256 = new StoredMapU256(pFracListed);
    private buyOrder:        StoredMapU256 = new StoredMapU256(pBuyOrder);
    private nextTokenId:     StoredMapU256 = new StoredMapU256(pNextTokenId);
    private totalNfts:       StoredMapU256 = new StoredMapU256(pTotalNfts);

    private readonly COUNTER_KEY: u256 = u256.fromU32(1);
    private readonly DEFAULT_FRACTIONS: u256 = u256.fromU32(1000000);

    public override onDeployment(_calldata: Calldata): void {
        this.nextTokenId.set(this.COUNTER_KEY, u256.fromU32(1));
        this.totalNfts.set(this.COUNTER_KEY, u256.Zero);
    }

    public override execute(method: u32, calldata: Calldata): BytesWriter {
        switch (method) {
            case 0x40d096a5: return this.mintNFT(calldata);
            case 0xa22cb465: return this.approveNFT(calldata);
            case 0x23b872dd: return this.transferNFT(calldata);
            case 0xe4849b32: return this.listNFT(calldata);
            case 0x9d6dff07: return this.buyNFT(calldata);
            case 0x2b968958: return this.delistNFT(calldata);
            case 0x9b19f178: return this.fractionalizeNFT(calldata);
            case 0xc7b0e66d: return this.reconstituteNFT(calldata);
            case 0x6f70e8cc: return this.listFractions(calldata);
            case 0x7deb5c8a: return this.buyFractions(calldata);
            case 0x8c4f4dc8: return this.transferFractions(calldata);
            case 0x3d32bea6: return this.getNFTInfo(calldata);
            case 0x4d1a7b4c: return this.getFracInfo(calldata);
            case 0x1a2b3c4d: return this.getBalance(calldata);
            case 0x5f6e7d8c: return this.getMarketInfo(calldata);
            case 0x9a8b7c6d: return this.getTotalNFTs();
            default: throw new Revert('FracMarket: unknown method');
        }
    }

    private mintNFT(calldata: Calldata): BytesWriter {
        const uriHash: u256 = calldata.readU256();
        const minter: Address = Blockchain.tx.sender;
        const tokenId: u256 = this.nextTokenId.get(this.COUNTER_KEY);
        this.nftOwner.set(tokenId, addrToU256(minter));
        this.nftUri.set(tokenId, uriHash);
        this.nextTokenId.set(this.COUNTER_KEY, u256.add(tokenId, u256.fromU32(1)));
        const total = this.totalNfts.get(this.COUNTER_KEY);
        this.totalNfts.set(this.COUNTER_KEY, u256.add(total, u256.fromU32(1)));
        this.emitEvent(new NFTMinted(tokenId, minter));
        const w = new BytesWriter(32);
        w.writeU256(tokenId);
        return w;
    }

    private approveNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const approved: Address = calldata.readAddress();
        const caller: Address = Blockchain.tx.sender;
        const owner = u256ToAddr(this.nftOwner.get(tokenId));
        if (!this._addrEq(caller, owner)) throw new Revert('FracMarket: not owner');
        this.approved.set(tokenId, addrToU256(approved));
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private transferNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const to: Address = calldata.readAddress();
        const caller: Address = Blockchain.tx.sender;
        this._requireOwnerOrApproved(tokenId, caller);
        if (this._isVaulted(tokenId)) throw new Revert('FracMarket: NFT is vaulted');
        this.nftOwner.set(tokenId, addrToU256(to));
        this.approved.set(tokenId, u256.Zero);
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private listNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const price: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        this._requireOwnerOrApproved(tokenId, caller);
        if (this._isVaulted(tokenId)) throw new Revert('FracMarket: NFT is vaulted');
        if (u256.eq(price, u256.Zero)) throw new Revert('FracMarket: price must be > 0');
        this.nftPrice.set(tokenId, price);
        this.nftSeller.set(tokenId, addrToU256(caller));
        this.emitEvent(new NFTListed(tokenId, caller, price));
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private buyNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const buyer: Address = Blockchain.tx.sender;
        const price: u256 = this.nftPrice.get(tokenId);
        if (u256.eq(price, u256.Zero)) throw new Revert('FracMarket: not listed');
        const seller = u256ToAddr(this.nftSeller.get(tokenId));
        if (this._addrEq(buyer, seller)) throw new Revert('FracMarket: cannot buy own listing');
        this.nftOwner.set(tokenId, addrToU256(buyer));
        this.nftPrice.set(tokenId, u256.Zero);
        this.nftSeller.set(tokenId, u256.Zero);
        this.approved.set(tokenId, u256.Zero);
        this.emitEvent(new NFTSold(tokenId, seller, buyer, price));
        const w = new BytesWriter(32);
        w.writeU256(price);
        return w;
    }

    private delistNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        const seller = u256ToAddr(this.nftSeller.get(tokenId));
        if (!this._addrEq(caller, seller)) throw new Revert('FracMarket: not your listing');
        this.nftPrice.set(tokenId, u256.Zero);
        this.nftSeller.set(tokenId, u256.Zero);
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private fractionalizeNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        const owner = u256ToAddr(this.nftOwner.get(tokenId));
        if (!this._addrEq(caller, owner)) throw new Revert('FracMarket: not owner');
        if (this._isVaulted(tokenId)) throw new Revert('FracMarket: already fractionalized');
        if (!u256.eq(this.nftPrice.get(tokenId), u256.Zero)) throw new Revert('FracMarket: delist first');
        this.vaultOwner.set(tokenId, addrToU256(caller));
        this.nftOwner.set(tokenId, addrToU256(Blockchain.contractAddress));
        const supply = this.DEFAULT_FRACTIONS;
        this.fracSupply.set(tokenId, supply);
        this.fracBalance.set(fracKey(tokenId, caller), supply);
        this.emitEvent(new NFTFractionalized(tokenId, caller, supply));
        const w = new BytesWriter(32);
        w.writeU256(supply);
        return w;
    }

    private reconstituteNFT(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        if (!this._isVaulted(tokenId)) throw new Revert('FracMarket: not fractionalized');
        const supply: u256 = this.fracSupply.get(tokenId);
        const held: u256 = this.fracBalance.get(fracKey(tokenId, caller));
        if (!u256.eq(held, supply)) throw new Revert('FracMarket: must hold 100% of fractions');
        this.fracBalance.set(fracKey(tokenId, caller), u256.Zero);
        this.fracSupply.set(tokenId, u256.Zero);
        this.vaultOwner.set(tokenId, u256.Zero);
        this.nftOwner.set(tokenId, addrToU256(caller));
        this.emitEvent(new NFTReconstituted(tokenId, caller));
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private listFractions(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const amount: u256 = calldata.readU256();
        const pricePerFrac: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        if (!this._isVaulted(tokenId)) throw new Revert('FracMarket: NFT not fractionalized');
        const bal: u256 = this.fracBalance.get(fracKey(tokenId, caller));
        if (u256.lt(bal, amount)) throw new Revert('FracMarket: insufficient fractions');
        if (u256.eq(amount, u256.Zero)) throw new Revert('FracMarket: amount must be > 0');
        if (u256.eq(pricePerFrac, u256.Zero)) throw new Revert('FracMarket: price must be > 0');
        this.fracBalance.set(fracKey(tokenId, caller), u256.sub(bal, amount));
        this.sellOrder.set(tokenId, pricePerFrac);
        this.sellOrderSeller.set(tokenId, addrToU256(caller));
        this.fracListed.set(fracKey(tokenId, caller), amount);
        this.emitEvent(new FractionOrderPlaced(tokenId, caller, amount, pricePerFrac));
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private buyFractions(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const amount: u256 = calldata.readU256();
        const buyer: Address = Blockchain.tx.sender;
        if (!this._isVaulted(tokenId)) throw new Revert('FracMarket: NFT not fractionalized');
        const pricePerFrac: u256 = this.sellOrder.get(tokenId);
        if (u256.eq(pricePerFrac, u256.Zero)) throw new Revert('FracMarket: no sell order');
        const seller = u256ToAddr(this.sellOrderSeller.get(tokenId));
        const listed: u256 = this.fracListed.get(fracKey(tokenId, seller));
        if (u256.lt(listed, amount)) throw new Revert('FracMarket: insufficient listed fractions');
        const buyerBal = this.fracBalance.get(fracKey(tokenId, buyer));
        this.fracBalance.set(fracKey(tokenId, buyer), u256.add(buyerBal, amount));
        const newListed = u256.sub(listed, amount);
        this.fracListed.set(fracKey(tokenId, seller), newListed);
        if (u256.eq(newListed, u256.Zero)) {
            this.sellOrder.set(tokenId, u256.Zero);
            this.sellOrderSeller.set(tokenId, u256.Zero);
        }
        this.emitEvent(new FractionTraded(tokenId, buyer, amount, pricePerFrac));
        const w = new BytesWriter(32);
        w.writeU256(pricePerFrac);
        return w;
    }

    private transferFractions(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const to: Address = calldata.readAddress();
        const amount: u256 = calldata.readU256();
        const caller: Address = Blockchain.tx.sender;
        const fromBal = this.fracBalance.get(fracKey(tokenId, caller));
        if (u256.lt(fromBal, amount)) throw new Revert('FracMarket: insufficient fractions');
        this.fracBalance.set(fracKey(tokenId, caller), u256.sub(fromBal, amount));
        const toBal = this.fracBalance.get(fracKey(tokenId, to));
        this.fracBalance.set(fracKey(tokenId, to), u256.add(toBal, amount));
        this.emitEvent(new FractionsTransferred(tokenId, caller, to, amount));
        const w = new BytesWriter(1);
        w.writeBoolean(true);
        return w;
    }

    private getNFTInfo(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const owner = this.nftOwner.get(tokenId);
        const uri = this.nftUri.get(tokenId);
        const vaulted: bool = this._isVaulted(tokenId);
        const price = this.nftPrice.get(tokenId);
        const w = new BytesWriter(32 + 32 + 1 + 32);
        w.writeU256(owner);
        w.writeU256(uri);
        w.writeBoolean(vaulted);
        w.writeU256(price);
        return w;
    }

    private getFracInfo(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const supply = this.fracSupply.get(tokenId);
        const vaultDep = this.vaultOwner.get(tokenId);
        const sellPrice = this.sellOrder.get(tokenId);
        const seller = u256ToAddr(this.sellOrderSeller.get(tokenId));
        const listed = this.fracListed.get(fracKey(tokenId, seller));
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(supply);
        w.writeU256(vaultDep);
        w.writeU256(sellPrice);
        w.writeU256(listed);
        return w;
    }

    private getBalance(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const addr: Address = calldata.readAddress();
        const bal = this.fracBalance.get(fracKey(tokenId, addr));
        const w = new BytesWriter(32);
        w.writeU256(bal);
        return w;
    }

    private getMarketInfo(calldata: Calldata): BytesWriter {
        const tokenId: u256 = calldata.readU256();
        const nftPrice = this.nftPrice.get(tokenId);
        const nftSeller = this.nftSeller.get(tokenId);
        const fracPrice = this.sellOrder.get(tokenId);
        const fracSeller = this.sellOrderSeller.get(tokenId);
        const w = new BytesWriter(32 + 32 + 32 + 32);
        w.writeU256(nftPrice);
        w.writeU256(nftSeller);
        w.writeU256(fracPrice);
        w.writeU256(fracSeller);
        return w;
    }

    private getTotalNFTs(): BytesWriter {
        const total = this.totalNfts.get(this.COUNTER_KEY);
        const nextId = this.nextTokenId.get(this.COUNTER_KEY);
        const w = new BytesWriter(32 + 32);
        w.writeU256(total);
        w.writeU256(nextId);
        return w;
    }

    private _isVaulted(tokenId: u256): bool {
        const owner = this.nftOwner.get(tokenId);
        return u256.eq(owner, addrToU256(Blockchain.contractAddress));
    }

    private _requireOwnerOrApproved(tokenId: u256, caller: Address): void {
        const owner = u256ToAddr(this.nftOwner.get(tokenId));
        if (this._addrEq(caller, owner)) return;
        const app = u256ToAddr(this.approved.get(tokenId));
        if (this._addrEq(caller, app)) return;
        throw new Revert('FracMarket: not authorized');
    }

    private _addrEq(a: Address, b: Address): bool {
        const aBytes = changetype<Uint8Array>(a);
        const bBytes = changetype<Uint8Array>(b);
        for (let i = 0; i < 32; i++) {
            if (aBytes[i] != bBytes[i]) return false;
        }
        return true;
    }
}
