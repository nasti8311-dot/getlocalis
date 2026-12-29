import test from "node:test";
import assert from "node:assert/strict";
import { calculateMarketplaceShares, allocateProportionalRefund } from "../marketplace-financials.js";

test("marketplace split without QR partner is 80/0/20",()=>{
  assert.deepEqual(calculateMarketplaceShares(10000,false),{
    total:10000,provider:8000,partner:0,fiiviu:2000
  });
});

test("marketplace split with QR partner is 80/5/15",()=>{
  assert.deepEqual(calculateMarketplaceShares(10000,true),{
    total:10000,provider:8000,partner:500,fiiviu:1500
  });
});

test("marketplace split always balances odd-cent totals",()=>{
  for(const total of [50,51,99,101,999,10001]){
    const shares=calculateMarketplaceShares(total,true);
    assert.equal(shares.provider+shares.partner+shares.fiiviu,total);
  }
});

test("proportional refund shares balance exactly to the refund amount",()=>{
  const shares=calculateMarketplaceShares(10001,true);
  for(const refund of [1,2,7,500,3333,9999,10001]){
    const split=allocateProportionalRefund(shares,refund);
    assert.equal(split.provider+split.partner+split.fiiviu,refund);
    assert.ok(split.provider<=shares.provider);
    assert.ok(split.partner<=shares.partner);
    assert.ok(split.fiiviu<=shares.fiiviu);
  }
});

test("full refund reverses every share exactly",()=>{
  const shares=calculateMarketplaceShares(12345,true);
  assert.deepEqual(allocateProportionalRefund(shares,12345),{
    provider:shares.provider,partner:shares.partner,fiiviu:shares.fiiviu
  });
});

test("invalid refund amounts are rejected",()=>{
  const shares=calculateMarketplaceShares(1000,true);
  assert.throws(()=>allocateProportionalRefund(shares,-1));
  assert.throws(()=>allocateProportionalRefund(shares,1001));
});

test("gross allocation preserves exact 80/5/15 cents independently of Stripe fees",()=>{
  for(const total of [50,100,999,10000,2500,10001]){
    const withPartner=calculateMarketplaceShares(total,true);
    assert.equal(withPartner.provider,Math.round(total*0.80));
    assert.equal(withPartner.partner,Math.round(total*0.05));
    assert.equal(withPartner.fiiviu,total-withPartner.provider-withPartner.partner);
    const withoutPartner=calculateMarketplaceShares(total,false);
    assert.equal(withoutPartner.provider,Math.round(total*0.80));
    assert.equal(withoutPartner.partner,0);
    assert.equal(withoutPartner.fiiviu,total-withoutPartner.provider);
  }
});

test("every possible refund cent for representative bookings balances without over-refunding a share",()=>{
  for(const total of [50,101,2500,10001]){
    for(const hasPartner of [false,true]){
      const shares=calculateMarketplaceShares(total,hasPartner);
      for(let refund=0;refund<=total;refund++){
        const split=allocateProportionalRefund(shares,refund);
        assert.equal(split.provider+split.partner+split.fiiviu,refund);
        assert.ok(split.provider>=0&&split.provider<=shares.provider);
        assert.ok(split.partner>=0&&split.partner<=shares.partner);
        assert.ok(split.fiiviu>=0&&split.fiiviu<=shares.fiiviu);
        if(!hasPartner)assert.equal(split.partner,0);
      }
    }
  }
});

test("FiiViu 25 EUR direct booking allocates 20 EUR provider and 5 EUR platform",()=>{
  assert.deepEqual(calculateMarketplaceShares(2500,false),{
    total:2500,provider:2000,partner:0,fiiviu:500
  });
});

test("FiiViu 25 EUR QR or affiliate booking allocates 20/1.25/3.75 EUR",()=>{
  assert.deepEqual(calculateMarketplaceShares(2500,true),{
    total:2500,provider:2000,partner:125,fiiviu:375
  });
});
