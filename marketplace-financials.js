export function calculateMarketplaceShares(totalAmountCents,hasPartner){
  const total=Number(totalAmountCents);
  if(!Number.isSafeInteger(total)||total<50)throw new Error("Invalid marketplace amount");
  const provider=Math.round(total*0.80);
  const partner=hasPartner?Math.round(total*0.05):0;
  const fiiviu=total-provider-partner;
  if(provider<0||partner<0||fiiviu<0||provider+partner+fiiviu!==total)throw new Error("Invalid marketplace share calculation");
  return {total,provider,partner,fiiviu};
}

export function allocateProportionalRefund(shares,refundAmountCents){
  const total=Number(shares?.provider||0)+Number(shares?.partner||0)+Number(shares?.fiiviu||0);
  const refund=Number(refundAmountCents);
  if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(refund)||refund<0||refund>total)throw new Error("Invalid proportional refund input");
  const parts=["provider","partner","fiiviu"].map(key=>{
    const amount=Number(shares[key]||0);
    if(!Number.isSafeInteger(amount)||amount<0)throw new Error("Invalid share amount");
    const exact=amount*refund/total;
    return {key,amount:Math.floor(exact),fraction:exact-Math.floor(exact)};
  });
  let centsLeft=refund-parts.reduce((sum,part)=>sum+part.amount,0);
  parts.sort((a,b)=>b.fraction-a.fraction||["provider","partner","fiiviu"].indexOf(a.key)-["provider","partner","fiiviu"].indexOf(b.key));
  for(let i=0;i<parts.length&&centsLeft>0;i++,centsLeft--)parts[i].amount++;
  const result=Object.fromEntries(parts.map(part=>[part.key,part.amount]));
  if(result.provider+result.partner+result.fiiviu!==refund)throw new Error("Refund allocation does not balance");
  return result;
}
