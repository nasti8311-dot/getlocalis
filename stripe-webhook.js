import { finalizePaidBooking } from "./worker-entry.js";
import { allocateProportionalRefund } from "./marketplace-financials.js";
import { isConnectPayoutExecutionAllowed, isStripeModeConsistent } from "./stripe-connect-v2.js";
import { marketplaceMerchantStatus, retrieveMarketplaceMerchantAccount } from "./stripe-connect-v2-direct-charge.js";
const DEFAULT_TOLERANCE_SECONDS = 300;
export { calculateSettlementReleaseAt, parseBookingDateTime };
const PROVIDER_SHARE_PERCENT = 82.5;
const FIIVIU_SHARE_PERCENT = 12.5;
const PARTNER_SHARE_PERCENT = 5;
const CANCELLATION_HOURS = 24;
const BOOKING_TIME_ZONE = "Europe/Bucharest";

export async function handleStripeWebhook(request, env) {
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "Method Not Allowed" }), { status: 405, headers: { "Content-Type": "application/json" } });
  if (!env.STRIPE_WEBHOOK_SECRET) return webhookError("Stripe webhook secret not configured", 500);
  const signature = request.headers.get("Stripe-Signature");
  if (!signature) return webhookError("Missing Stripe-Signature", 400);
  const rawBody = await request.text();
  if (!await verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET, DEFAULT_TOLERANCE_SECONDS)) return webhookError("Invalid Stripe signature", 400);
  let event;
  try { event = JSON.parse(rawBody); } catch { return webhookError("Invalid JSON payload", 400); }
  if (!event?.id || !event?.type) return webhookError("Invalid Stripe event", 400);
  const stripeSecretKey = String(env.STRIPE_SECRET_KEY || "").trim();
  if (!stripeSecretKey) return webhookError("Stripe secret key not configured", 500);
  if (!isStripeModeConsistent(env)) return webhookError("Stripe webhook mode does not match STRIPE_MODE", 503);
  const configuredTestMode = stripeSecretKey.startsWith("sk_test_");
  const eventIsTestMode = event?.livemode === false;
  if (configuredTestMode !== eventIsTestMode) {
    console.error("Stripe webhook mode mismatch; event rejected", { configuredTestMode, eventIsTestMode });
    return webhookError("Stripe webhook mode mismatch", 400);
  }
  if (env.DB) {
    await ensureStripeWebhookEventsTable(env);
    await ensureBookingSettlementsTable(env);
    await ensureStripeRefundEventsTable(env);
    await ensureStripeTransferReversalEventsTable(env);
    await ensureStripePartnerReversalEventsTable(env);
    const claim = await env.DB.prepare(
      "INSERT OR IGNORE INTO stripe_webhook_events (event_id,event_type,created_at) VALUES (?,?,CURRENT_TIMESTAMP)"
    ).bind(event.id,event.type).run();
    if (Number(claim.meta?.changes || 0) !== 1) {
      // Stripe may redeliver an event that was recorded before booking
      // finalization was wired into this webhook. Retry the idempotent
      // finalizer for direct FiiViu checkouts even on duplicate event IDs.
      const paymentIntent = event.type === "payment_intent.succeeded" ? event.data?.object : null;
      const metadata = paymentIntent?.metadata || {};
      const duplicateDirectChargeAccountMatches=String(metadata.payment_model||"")!=="connect_direct_charge_v1" ||
        String(event.account||"")===String(metadata.provider_connect_account_id||"");
      if (
        paymentIntent?.id &&
        duplicateDirectChargeAccountMatches &&
        String(metadata.fiiviu_checkout || "") === "1" &&
        String(metadata.booking_id || "").startsWith("FV-") &&
        ["fiiviu_fee_20_direct_80","connect_separate_charges_transfers_v1","connect_sct_held_v2","connect_direct_charge_v1"].includes(String(metadata.payment_model || ""))
      ) {
        try {
          await finalizePaidBooking(env, paymentIntent);
          if (["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(String(metadata.payment_model || ""))) {
            await createMarketplacePaymentAllocation(env, paymentIntent);
          }
        } catch (error) {
          console.error("FiiViu duplicate payment event finalization failed", error);
          return webhookError(error?.message || "Booking finalization failed", 500);
        }
      }
      return webhookJson({ received: true, duplicate: true });
    }
  }
  try {
    if (event.type === "payment_intent.succeeded") {
      await recordPaymentIntentEvent(env,event);
      const paymentIntent = event.data?.object;
      const metadata = paymentIntent?.metadata || {};
      const paymentModel = String(metadata.payment_model || "");
      const legacyConnectPayment = paymentModel === "legacy_connect";
      const directProviderPayment = paymentModel === "fiiviu_fee_20_direct_80";
      const fullValueConnectPayment = ["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(paymentModel);
      const providerDirectCharge = paymentModel === "connect_direct_charge_v1";
      const providerAccountId = String(metadata.provider_connect_account_id || "").trim();
      const directChargeEventAccountMatches = providerDirectCharge &&
        /^acct_[A-Za-z0-9]+$/.test(providerAccountId) &&
        String(event.account || "") === providerAccountId;
      const isFiiViuCheckout =
        String(metadata.fiiviu_checkout || "") === "1" &&
        String(metadata.booking_id || "").startsWith("FV-") &&
        (directProviderPayment || fullValueConnectPayment || providerDirectCharge || /^acct_[A-Za-z0-9]+$/.test(providerAccountId));
      if (providerDirectCharge && !directChargeEventAccountMatches) {
        throw new Error("Direct-charge webhook account does not match the provider account in PaymentIntent metadata");
      }
      if (isFiiViuCheckout && providerDirectCharge) {
        await finalizePaidBooking(env, paymentIntent);
      } else if (isFiiViuCheckout && fullValueConnectPayment) {
        await finalizePaidBooking(env, paymentIntent);
        await createMarketplacePaymentAllocation(env, paymentIntent);
      } else if (isFiiViuCheckout && !directProviderPayment) {
        await createBookingSettlement(env,event);
      } else if (directProviderPayment) {
        // Historical 20/80 booking: preserve its original deposit semantics.
        await finalizePaidBooking(env, paymentIntent);
      } else {
        console.warn("FiiViu Stripe payment intent is not a recognized checkout; settlement skipped");
      }
    } else if (event.type === "payment_intent.payment_failed") await recordPaymentIntentEvent(env,event);
    else if (["charge.refunded","charge.refund.updated","refund.created","refund.updated"].includes(event.type)) await recordRefundEvent(env,event);
    else if (["charge.dispute.created","charge.dispute.updated","charge.dispute.closed","charge.dispute.funds_withdrawn","charge.dispute.funds_reinstated"].includes(event.type)) await recordMarketplaceDisputeEvent(env,event);
  } catch(error) {
    if (env.DB) {
      try {
        await env.DB.prepare("DELETE FROM stripe_webhook_events WHERE event_id = ?").bind(event.id).run();
      } catch (_) {}
    }
    console.error("Stripe webhook processing failed",error);
    return webhookError(error?.message||"Webhook processing failed",500);
  }
  return webhookJson({received:true});
}

export function isSupportedMarketplaceConnectV2Event(type){
  return new Set([
    "v2.core.account[requirements].updated",
    "v2.core.account[configuration.recipient].capability_status_updated",
    "v2.core.account[configuration.recipient].updated",
    "v2.core.account[configuration.merchant].capability_status_updated",
    "v2.core.account[configuration.merchant].updated"
  ]).has(String(type||""));
}

export async function handleStripeConnectV2Webhook(request,env){
  if(request.method!=="POST")return webhookError("Method Not Allowed",405);
  if(!env.STRIPE_CONNECT_V2_WEBHOOK_SECRET)return webhookError("Stripe Accounts v2 webhook secret not configured",503);
  const secretKey=String(env.STRIPE_SECRET_KEY||"").trim();
  if(!isStripeModeConsistent(env))return webhookError("Accounts v2 webhook Stripe mode does not match STRIPE_MODE",503);
  const signature=request.headers.get("Stripe-Signature");
  if(!signature)return webhookError("Missing Stripe-Signature",400);
  const rawBody=await request.text();
  if(!await verifyStripeSignature(rawBody,signature,env.STRIPE_CONNECT_V2_WEBHOOK_SECRET,DEFAULT_TOLERANCE_SECONDS))return webhookError("Invalid Stripe signature",400);
  let event;
  try{event=JSON.parse(rawBody)}catch{return webhookError("Invalid JSON payload",400)}
  const expectedLivemode=secretKey.startsWith("sk_live_");
  if(!event?.id||!event?.type||event.livemode!==expectedLivemode)return webhookError("Invalid Accounts v2 event or Stripe mode mismatch",400);
  if(!isSupportedMarketplaceConnectV2Event(event.type))return webhookJson({received:true,ignored:true});
  if(!env.DB)return webhookError("D1 database not configured",503);
  const accountId=String(event.related_object?.id||event.data?.related_object?.id||"").trim();
  if(!/^acct_[A-Za-z0-9]+$/.test(accountId))return webhookError("Accounts v2 event is missing a valid related account",400);
  try{
    await ensureStripeWebhookEventsTable(env);
    const claim=await env.DB.prepare("INSERT OR IGNORE INTO stripe_webhook_events (event_id,event_type,created_at) VALUES (?,?,CURRENT_TIMESTAMP)").bind(event.id,event.type).run();
    if(Number(claim.meta?.changes||0)!==1)return webhookJson({received:true,duplicate:true});
    const merchant=await env.DB.prepare("SELECT provider_ref FROM marketplace_provider_merchants WHERE stripe_account_id=? LIMIT 1").bind(accountId).first().catch(()=>null);
    if(merchant){
      const account=await retrieveMarketplaceMerchantAccount(env,accountId);
      const state=marketplaceMerchantStatus(account);
      await env.DB.prepare("UPDATE marketplace_provider_merchants SET onboarding_status=?,card_payments_enabled=?,requirements_json=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE provider_ref=? AND stripe_account_id=?")
        .bind(state.status,state.cardPaymentsActive?1:0,JSON.stringify(state.requirements||{}),merchant.provider_ref,accountId).run();
      return webhookJson({received:true,updated:true,account_role:"merchant"});
    }
    const recipient=await env.DB.prepare("SELECT recipient_kind,recipient_ref FROM connect_recipients WHERE stripe_account_id=? AND stripe_api_version='v2' LIMIT 1").bind(accountId).first();
    if(!recipient)return webhookJson({received:true,unmatched:true});
    const account=await retrieveMarketplaceRecipientAccount(env,accountId);
    const state=marketplaceRecipientStatus(account);
    await env.DB.prepare("UPDATE connect_recipients SET onboarding_status=?,charges_enabled=0,payouts_enabled=?,details_submitted=?,requirements_json=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE recipient_kind=? AND recipient_ref=? AND stripe_account_id=?")
      .bind(state.status,state.payoutsActive?1:0,state.status==="verified"?1:0,JSON.stringify(state.requirements||{}),recipient.recipient_kind,recipient.recipient_ref,accountId).run();
    return webhookJson({received:true,updated:true,account_role:"recipient"});
  }catch(error){
    try{await env.DB.prepare("DELETE FROM stripe_webhook_events WHERE event_id=?").bind(event.id).run()}catch(_){}
    console.error("Stripe Accounts v2 webhook processing failed",error);
    return webhookError(error?.message||"Accounts v2 webhook processing failed",500);
  }
}

async function recordPaymentIntentEvent(env,event){if(!env.DB)return;await ensureStripePaymentEventsTable(env);const p=event.data?.object||{},m=p.metadata||{};await env.DB.prepare(`INSERT INTO stripe_payment_events (event_id,payment_intent_id,event_type,booking_id,partner_ref,amount,currency,payment_status,created_at) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(event_id) DO NOTHING`).bind(event.id,p.id||null,event.type,m.booking_id||null,m.partner_ref||null,Number(p.amount||0),p.currency||null,p.status||null).run();}
export function resolveMarketplaceDisputeStatus(dispute,existingStatus="none"){
  const existing=String(existingStatus||"none").toLowerCase();
  // Stripe can deliver updated/funds-reinstated events after the closed event.
  // Never let an out-of-order non-terminal snapshot reopen a final decision.
  if(existing==="won"||existing==="lost")return existing;
  const stripeStatus=String(dispute?.status||"").toLowerCase();
  return stripeStatus==="won"||stripeStatus==="lost"?stripeStatus:"open";
}

export function resolveMarketplaceDisputePayoutStatus({disputeStatus,completionStatus,refundAmountCents=0,grossAmountCents=0,hasTransferredItems=false}){
  if(disputeStatus==="lost"&&hasTransferredItems)return "reconciliation_required";
  if(disputeStatus==="won")return completionStatus==="completed"&&Number(refundAmountCents)<Number(grossAmountCents)?"eligible":"held";
  return "held";
}

async function recordMarketplaceDisputeEvent(env,event){
  if(!env.DB)return;
  const dispute=event.data?.object||{};
  const paymentIntentId=String(dispute.payment_intent||"").trim();
  const chargeId=String(dispute.charge||"").trim();
  if(!paymentIntentId&&!chargeId)return;
  const direct=paymentIntentId
    ? await env.DB.prepare("SELECT booking_id,payment_intent_id,provider_connect_account_id,dispute_status,partner_transfer_id,partner_transfer_status FROM marketplace_direct_charge_bookings WHERE payment_intent_id=? LIMIT 1").bind(paymentIntentId).first().catch(()=>null)
    : null;
  if(direct){
    const connectedAccount=String(event.account||"").trim();
    if(connectedAccount&&connectedAccount!==String(direct.provider_connect_account_id||"")){
      throw new Error("Direct-charge dispute webhook account does not match the provider account.");
    }
    const status=resolveMarketplaceDisputeStatus(dispute,direct.dispute_status);
    await env.DB.prepare(`UPDATE marketplace_direct_charge_bookings
      SET dispute_id=?,dispute_status=?,disputed_amount_cents=?,partner_transfer_status=CASE
        WHEN ?='lost' THEN 'reconciliation_required' ELSE partner_transfer_status END,
        updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?`)
      .bind(String(dispute.id||""),status,Number(dispute.amount||0),status,paymentIntentId).run();
    if(status==="open"||status==="lost"){
      await env.DB.prepare("UPDATE bookings SET payment_status='disputed',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND payment_status IN ('paid','partially_refunded')")
        .bind(paymentIntentId).run();
    }else if(status==="won"){
      await env.DB.prepare("UPDATE bookings SET payment_status='paid',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND payment_status='disputed'")
        .bind(paymentIntentId).run();
    }
  }
  const allocations=await env.DB.prepare(`SELECT id,booking_id,completion_status,refund_amount_cents,gross_amount_cents,dispute_status,
    EXISTS(SELECT 1 FROM marketplace_payout_items mpi WHERE mpi.allocation_id=marketplace_payment_allocations.id
      AND mpi.transfer_id IS NOT NULL AND mpi.status IN ('transferred','reversed')) AS has_transferred_items
    FROM marketplace_payment_allocations WHERE payment_intent_id=? OR charge_id=?`).bind(paymentIntentId||"",chargeId||"").all();
  for(const allocation of allocations.results||[]){
    const status=resolveMarketplaceDisputeStatus(dispute,allocation.dispute_status);
    const payoutStatus=resolveMarketplaceDisputePayoutStatus({
      disputeStatus:status,completionStatus:allocation.completion_status,
      refundAmountCents:allocation.refund_amount_cents,grossAmountCents:allocation.gross_amount_cents,
      hasTransferredItems:Number(allocation.has_transferred_items)===1
    });
    await env.DB.prepare("UPDATE marketplace_payment_allocations SET dispute_status=?,payout_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(status,payoutStatus,allocation.id).run();
    if(status==="open"){
      await env.DB.prepare("UPDATE bookings SET payment_status='disputed',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND payment_status='paid'").bind(allocation.booking_id).run();
    }else if(status==="won"){
      await env.DB.prepare("UPDATE bookings SET payment_status='paid',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND payment_status='disputed'").bind(allocation.booking_id).run();
    }
  }
}

async function recordRefundEvent(env,event){
  if(!env.DB)return;
  const o=event.data?.object||{};
  const paymentIntentId=String(o.payment_intent||"").trim();
  const refundSucceeded=event.type==="charge.refunded"
    ? Number(o.amount_refunded||0)>0 || o.refunded===true
    : ["charge.refund.updated","refund.created","refund.updated"].includes(event.type) && String(o.status||"").toLowerCase()==="succeeded";
  const directLedger=paymentIntentId
    ? await env.DB.prepare("SELECT provider_connect_account_id FROM marketplace_direct_charge_bookings WHERE payment_intent_id=? LIMIT 1").bind(paymentIntentId).first().catch(()=>null)
    : null;
  if(directLedger&&String(event.account||"")!==String(directLedger.provider_connect_account_id||"")){
    throw new Error("Direct-charge refund webhook account does not match the provider account.");
  }
  if(!env.STRIPE_SECRET_KEY)return;
  const chargeId=["charge.refunded","charge.refund.updated"].includes(event.type)?String(o.id||"").trim():String(o.charge||"").trim();
  if(!chargeId)throw new Error("Refund event is missing a valid charge ID");
  const providerAccount=String(directLedger?.provider_connect_account_id||event.account||"").trim();
  await syncChargeRefunds(env,chargeId,providerAccount,paymentIntentId);
  if(refundSucceeded&&paymentIntentId&&!directLedger){
    const booking=await env.DB.prepare("SELECT payment_model FROM bookings WHERE payment_intent_id=? LIMIT 1").bind(paymentIntentId).first();
    if(!["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(String(booking?.payment_model||""))){
      await env.DB.prepare("UPDATE bookings SET payment_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND payment_status='paid'").bind(paymentIntentId).run();
    }
  }
}
async function syncChargeRefunds(env,chargeId,connectedAccountId="",fallbackPaymentIntentId=""){
  let startingAfter="",paymentIntentId=String(fallbackPaymentIntentId||""),pages=0;
  while(pages<20){
    const params=new URLSearchParams({charge:chargeId,limit:"100"});
    if(startingAfter)params.set("starting_after",startingAfter);
    const headers={Authorization:"Bearer "+env.STRIPE_SECRET_KEY};
    if(/^acct_[A-Za-z0-9]+$/.test(String(connectedAccountId||"")))headers["Stripe-Account"]=String(connectedAccountId);
    const response=await fetch(`https://api.stripe.com/v1/refunds?${params.toString()}`,{headers});
    const data=await response.json();
    if(!response.ok)throw new Error(data?.error?.message||"Stripe refund reconciliation failed");
    for(const refund of data.data||[]){
      const refundPaymentIntentId=String(refund.payment_intent||"").trim();
      if(refundPaymentIntentId)paymentIntentId=refundPaymentIntentId;
      if(!refund.id||!refundPaymentIntentId||!Number.isInteger(Number(refund.amount))||Number(refund.amount)<=0)continue;
      await env.DB.prepare(`INSERT INTO stripe_refund_events (refund_id,payment_intent_id,charge_id,amount,status,event_type,created_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(refund_id) DO UPDATE SET payment_intent_id=excluded.payment_intent_id,charge_id=excluded.charge_id,amount=excluded.amount,status=excluded.status,event_type=excluded.event_type`)
        .bind(String(refund.id),refundPaymentIntentId,chargeId,Number(refund.amount),String(refund.status||"").trim(),"refund.reconciled").run();
    }
    if(!data.has_more||!data.data?.length)break;
    startingAfter=String(data.data[data.data.length-1].id||"");
    if(!startingAfter)break;
    pages++;
  }
  if(paymentIntentId){
    await applyRefundToSettlement(env,paymentIntentId);
    await applyRefundToMarketplaceAllocation(env,paymentIntentId);
    await applyRefundToDirectChargeLedger(env,paymentIntentId);
  }
}
async function applyRefundToDirectChargeLedger(env,paymentIntentId){
  const ledger=await env.DB.prepare("SELECT * FROM marketplace_direct_charge_bookings WHERE payment_intent_id=? LIMIT 1").bind(paymentIntentId).first().catch(()=>null);
  if(!ledger)return;
  const total=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS refunded FROM stripe_refund_events WHERE payment_intent_id=? AND status='succeeded'").bind(paymentIntentId).first();
  const gross=Number(ledger.gross_amount_cents||0);
  const refunded=Math.min(gross,Math.max(0,Number(total?.refunded||0)));
  if(!Number.isSafeInteger(gross)||gross<=0||!Number.isSafeInteger(refunded))return;
  if(refunded<=0){
    const failed=await env.DB.prepare("SELECT refund_id FROM stripe_refund_events WHERE payment_intent_id=? AND status='failed' ORDER BY created_at DESC LIMIT 1").bind(paymentIntentId).first();
    if(failed&&String(ledger.refund_status||"") === "pending"){
      await env.DB.prepare("UPDATE marketplace_direct_charge_bookings SET refund_id=?,refund_status='failed',payment_status='paid',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?")
        .bind(String(failed.refund_id||""),paymentIntentId).run();
      await env.DB.prepare("UPDATE bookings SET payment_status='paid',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND payment_status='refund_pending'")
        .bind(paymentIntentId).run();
    }
    return;
  }
  if(refunded<gross){
    await env.DB.prepare(`UPDATE marketplace_direct_charge_bookings
      SET refunded_amount_cents=?,payment_status='partially_refunded',
          refund_status='reconciliation_required',
          partner_transfer_status=CASE WHEN partner_transfer_id IS NOT NULL THEN 'reconciliation_required' ELSE partner_transfer_status END,
          updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?`).bind(refunded,paymentIntentId).run();
    await env.DB.prepare("UPDATE bookings SET payment_status='partially_refunded',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(paymentIntentId).run();
    console.error("Partial refund on a Direct Charge requires manual allocation review",{payment_intent_id:paymentIntentId,refunded_cents:refunded,gross_cents:gross});
    return;
  }
  const applicationFee=Number(ledger.fiiviu_application_fee_cents||0);
  // A refund created by our Direct Charge helper explicitly sets
  // refund_application_fee=true; once Stripe reports that refund succeeded,
  // the corresponding application-fee refund has succeeded as well.
  const appFeeRefunded=Math.max(Number(ledger.application_fee_refunded_cents||0),
    String(ledger.refund_status||"")==="pending"?applicationFee:0);
  let transferStatus=String(ledger.partner_transfer_status||"not_required");
  let partnerReversed=Number(ledger.partner_transfer_reversed_cents||0);
  if(appFeeRefunded<applicationFee){
    transferStatus="reconciliation_required";
    console.error("Direct Charge customer refund detected without a matching full application-fee refund; manual reconciliation required",{payment_intent_id:paymentIntentId,application_fee_cents:applicationFee,application_fee_refunded_cents:appFeeRefunded});
  }else if(String(ledger.partner_transfer_id||"").startsWith("tr_")&&partnerReversed<Number(ledger.partner_amount_cents||0)){
    const remaining=Number(ledger.partner_amount_cents||0)-partnerReversed;
    const params=new URLSearchParams({amount:String(remaining),"metadata[payment_intent_id]":paymentIntentId,"metadata[reason]":"direct_charge_refund_webhook"});
    const response=await fetch("https://api.stripe.com/v1/transfers/"+encodeURIComponent(ledger.partner_transfer_id)+"/reversals",{
      method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":"fiiviu-direct-affiliate-reversal-"+paymentIntentId},body:params
    });
    const result=await response.json().catch(()=>({}));
    if(response.ok){partnerReversed+=Number(result.amount||remaining);transferStatus=partnerReversed>=Number(ledger.partner_amount_cents||0)?"reversed":"reversal_pending";}
    else{transferStatus="reconciliation_required";console.error("Direct Charge affiliate reversal failed",{payment_intent_id:paymentIntentId,stripe_error:result?.error?.message||"Unknown Stripe error"});}
  }else if(!String(ledger.partner_transfer_id||"").startsWith("tr_"))transferStatus="not_required";
  await env.DB.prepare(`UPDATE marketplace_direct_charge_bookings
    SET refunded_amount_cents=gross_amount_cents,application_fee_refunded_cents=?,
        provider_refund_cents=provider_amount_cents,partner_refund_cents=partner_amount_cents,
        fiiviu_refund_cents=fiiviu_application_fee_cents-partner_amount_cents,
        partner_transfer_reversed_cents=?,partner_transfer_status=?,refund_status=CASE WHEN ?='reconciliation_required' THEN 'reconciliation_required' ELSE 'succeeded' END,
        payment_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?`)
    .bind(appFeeRefunded,partnerReversed,transferStatus,transferStatus,paymentIntentId).run();
  await env.DB.prepare("UPDATE bookings SET payment_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(paymentIntentId).run();
}
async function applyRefundToMarketplaceAllocation(env,paymentIntentId){
  const allocation=await env.DB.prepare("SELECT id,gross_amount_cents,provider_amount_cents,partner_amount_cents,fiiviu_amount_cents,payout_status,completion_status,dispute_status FROM marketplace_payment_allocations WHERE payment_intent_id=? LIMIT 1").bind(paymentIntentId).first();
  if(!allocation)return;
  const refundRow=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS refunded_cents FROM stripe_refund_events WHERE payment_intent_id=? AND status='succeeded'").bind(paymentIntentId).first();
  const gross=Number(allocation.gross_amount_cents||0);
  const refunded=Math.min(gross,Math.max(0,Number(refundRow?.refunded_cents||0)));
  if(!Number.isSafeInteger(gross)||gross<=0||!Number.isSafeInteger(refunded))throw new Error("Invalid refund amount for Connect allocation");
  const refundMap=allocateProportionalRefund({
    provider:Number(allocation.provider_amount_cents||0),
    partner:Number(allocation.partner_amount_cents||0),
    fiiviu:Number(allocation.fiiviu_amount_cents||0)
  },refunded);
  const providerRefund=refundMap.provider;
  const partnerRefund=refundMap.partner;
  const fiiviuRefund=refundMap.fiiviu;
  await env.DB.prepare(`UPDATE marketplace_payment_allocations SET refund_amount_cents=?,
    provider_refund_cents=?,partner_refund_cents=?,fiiviu_refund_cents=?,
    payout_status=CASE WHEN ?>=gross_amount_cents THEN 'refunded' WHEN completion_status='completed' AND dispute_status IN ('none','won') THEN 'eligible' ELSE 'held' END,
    updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(refunded,providerRefund,partnerRefund,fiiviuRefund,refunded,allocation.id).run();
  await env.DB.prepare("UPDATE bookings SET payment_status=CASE WHEN ?>=total_amount_cents THEN 'refunded' WHEN ?>0 THEN 'partially_refunded' ELSE 'paid' END,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?")
    .bind(refunded,refunded,paymentIntentId).run();
  await reverseConnectTransfersForRefund(env,allocation.id,paymentIntentId,providerRefund,partnerRefund);
}

async function reverseConnectTransfersForRefund(env,allocationId,paymentIntentId,providerRefund,partnerRefund){
  const allocation=await env.DB.prepare("SELECT provider_amount_cents,partner_amount_cents FROM marketplace_payment_allocations WHERE id=? LIMIT 1").bind(allocationId).first();
  const items=await env.DB.prepare("SELECT * FROM marketplace_payout_items WHERE allocation_id=? AND status IN ('transferred','reversed') AND transfer_id IS NOT NULL").bind(allocationId).all();
  for(const item of items.results||[]){
    const originalShare=item.recipient_kind==="provider"?Number(allocation?.provider_amount_cents||0):(item.recipient_kind==="partner"?Number(allocation?.partner_amount_cents||0):0);
    const cumulativeRefund=item.recipient_kind==="provider"?providerRefund:(item.recipient_kind==="partner"?partnerRefund:0);
    const refundAlreadyAccountedAtPayout=Math.max(0,originalShare-Number(item.amount_cents||0));
    const target=Math.min(Number(item.amount_cents||0),Math.max(0,cumulativeRefund-refundAlreadyAccountedAtPayout));
    const already=Number(item.reversed_amount_cents||0);
    const delta=target-already;
    if(delta<=0)continue;
    if(!isConnectPayoutExecutionAllowed(env))throw new Error("Connect transfer reversals require a matching Stripe mode; live reversals additionally require STRIPE_CONNECT_PAYOUTS_ENABLED=true.");
    const params=new URLSearchParams();
    params.set("amount",String(delta));
    params.set("metadata[payment_intent_id]",paymentIntentId);
    params.set("metadata[recipient_kind]",String(item.recipient_kind));
    params.set("metadata[refund_reversal]","proportional_marketplace_refund");
    const idempotencyKey="fiiviu-refund-reversal-"+paymentIntentId+"-"+item.recipient_kind+"-"+target;
    const response=await fetch("https://api.stripe.com/v1/transfers/"+encodeURIComponent(item.transfer_id)+"/reversals",{
      method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":idempotencyKey},body:params
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result?.error?.message||"Stripe Connect transfer reversal failed");
    const newReversed=already+Number(result.amount||delta);
    await env.DB.prepare("UPDATE marketplace_payout_items SET reversed_amount_cents=?,status=CASE WHEN ?>=amount_cents THEN 'reversed' ELSE 'transferred' END,updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(newReversed,newReversed,item.id).run();
  }
}

async function applyRefundToSettlement(env,paymentIntentId){const refundRow=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS refunded_cents FROM stripe_refund_events WHERE payment_intent_id = ? AND status = 'succeeded'").bind(paymentIntentId).first();const refundedCents=Number(refundRow?.refunded_cents||0);const settlement=await env.DB.prepare("SELECT id,total_amount_cents,provider_amount_cents,provider_transfer_amount_cents,provider_transfer_id,partner_amount_cents,partner_ref,settlement_status FROM booking_settlements WHERE payment_intent_id = ? LIMIT 1").bind(paymentIntentId).first();if(!settlement)return;const totalCents=Number(settlement.total_amount_cents||0),providerTransferAmountCents=Number(settlement.provider_transfer_amount_cents||settlement.provider_amount_cents||0);if(totalCents<=0)return;const partnerAmountCents=Number(settlement.partner_amount_cents||0);if(partnerAmountCents>0){const targetPartnerReversal=Math.min(partnerAmountCents,Math.round(partnerAmountCents*Math.min(refundedCents,totalCents)/totalCents));const reversedPartnerRow=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS reversed_cents FROM stripe_partner_reversal_events WHERE payment_intent_id = ? AND status = 'succeeded'").bind(paymentIntentId).first();const reversedPartner=Number(reversedPartnerRow?.reversed_cents||0);const partnerDelta=targetPartnerReversal-reversedPartner;if(partnerDelta>0)await recordPartnerReversal(env,paymentIntentId,settlement.partner_ref,partnerDelta);await env.DB.prepare("UPDATE booking_settlements SET partner_reversal_amount_cents=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(Math.min(partnerAmountCents,reversedPartner+Math.max(partnerDelta,0)),settlement.id).run();}
if(providerTransferAmountCents<=0||!settlement.provider_transfer_id){if(refundedCents>=totalCents)await env.DB.prepare("UPDATE booking_settlements SET settlement_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(settlement.id).run();return;}const target=Math.min(providerTransferAmountCents,Math.round(providerTransferAmountCents*Math.min(refundedCents,totalCents)/totalCents));const reversedRow=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS reversed_cents FROM stripe_transfer_reversal_events WHERE payment_intent_id = ? AND status = 'succeeded'").bind(paymentIntentId).first();const reversed=Number(reversedRow?.reversed_cents||0),delta=target-reversed;if(delta>0)await reverseProviderTransfer(env,settlement.provider_transfer_id,delta,paymentIntentId,refundedCents,totalCents);const newReversed=reversed+Math.max(delta,0);if(refundedCents>=totalCents&&newReversed>=providerTransferAmountCents)await env.DB.prepare("UPDATE booking_settlements SET settlement_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(settlement.id).run();else if(refundedCents>0)await env.DB.prepare("UPDATE booking_settlements SET updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(settlement.id).run();}
async function recordPartnerReversal(env,paymentIntentId,partnerRef,amountCents){if(!env.DB||!Number.isInteger(amountCents)||amountCents<=0)return;await env.DB.prepare("INSERT OR IGNORE INTO stripe_partner_reversal_events (reversal_id,payment_intent_id,partner_ref,amount,status,event_type,created_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)").bind(`partner-reversal-${paymentIntentId}-${amountCents}`,paymentIntentId,partnerRef||null,amountCents,"succeeded","partner.refund.reversal").run();}
async function reverseProviderTransfer(env,transferId,amountCents,paymentIntentId,refundedCents,totalCents){if(!env.STRIPE_SECRET_KEY||!transferId||!Number.isInteger(amountCents)||amountCents<=0)return;const params=new URLSearchParams();params.set("amount",String(amountCents));params.set("metadata[payment_intent_id]",paymentIntentId);params.set("metadata[settlement]","provider_refund_reversal");params.set("metadata[refunded_cents]",String(refundedCents));params.set("metadata[total_cents]",String(totalCents));const response=await fetch(`https://api.stripe.com/v1/transfers/${encodeURIComponent(transferId)}/reversals`,{method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":`provider-reversal-${paymentIntentId}-${amountCents}`},body:params});const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"Stripe transfer reversal failed");await env.DB.prepare("INSERT OR IGNORE INTO stripe_transfer_reversal_events (reversal_id,payment_intent_id,transfer_id,amount,status,event_type,created_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)").bind(String(data.id),paymentIntentId,transferId,Number(data.amount||amountCents),"succeeded","transfer.reversed").run();}
async function getChargeBalanceTransaction(env,chargeId){if(!env.STRIPE_SECRET_KEY||!chargeId)return null;const response=await fetch(`https://api.stripe.com/v1/balance_transactions?${new URLSearchParams({source:String(chargeId),limit:"1"}).toString()}`,{headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY}});const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"Stripe balance transaction lookup failed");return data.data?.[0]||null;}
async function createBookingSettlement(env,event){if(!env.DB)return;await ensureBookingSettlementsTable(env);const paymentIntent=event.data?.object||{},metadata=paymentIntent.metadata||{},totalAmountCents=Number(paymentIntent.amount_received||paymentIntent.amount||0),bookingId=String(metadata.booking_id||paymentIntent.id||"").trim(),paymentIntentId=String(paymentIntent.id||"").trim();if(!bookingId||!paymentIntentId||!Number.isInteger(totalAmountCents)||totalAmountCents<=0)throw new Error("PaymentIntent is missing a valid booking or amount");const existing=await env.DB.prepare("SELECT id,provider_transfer_id,settlement_status FROM booking_settlements WHERE booking_id = ? OR payment_intent_id = ? LIMIT 1").bind(bookingId,paymentIntentId).first();if(existing?.provider_transfer_id||existing?.settlement_status==="transferred")return;let partnerRef=typeof metadata.partner_ref==="string"?metadata.partner_ref.trim():"";if(partnerRef){const partner=await env.DB.prepare("SELECT partner_ref FROM partners WHERE partner_ref = ? AND active = 1 LIMIT 1").bind(partnerRef).first();if(!partner)partnerRef="";}const partnerBusinessAmountCents=partnerRef?Math.round(totalAmountCents*PARTNER_SHARE_PERCENT/100):0,fiiviuBusinessAmountCents=partnerRef?Math.round(totalAmountCents*FIIVIU_SHARE_PERCENT/100):Math.round(totalAmountCents*(100-PROVIDER_SHARE_PERCENT)/100),providerBusinessAmountCents=totalAmountCents-fiiviuBusinessAmountCents-partnerBusinessAmountCents;if(providerBusinessAmountCents<0)throw new Error("Settlement amounts exceed payment amount");const providerConnectAccountId=String(metadata.provider_connect_account_id||"").trim();if(!/^acct_[A-Za-z0-9]+$/.test(providerConnectAccountId))throw new Error("PaymentIntent is missing a valid provider Connect account");let providerTransferId=existing?.provider_transfer_id||null,providerTransferAmountCents=null,providerTransferCurrency=null;const balanceTransaction=await getChargeBalanceTransaction(env,paymentIntent.latest_charge);const stripeGrossCents=Number(balanceTransaction?.amount||0),stripeFeeCents=Number(balanceTransaction?.fee||0),netSettlementAmountCents=Number(balanceTransaction?.net||stripeGrossCents-stripeFeeCents);if(!balanceTransaction?.currency||!Number.isInteger(stripeGrossCents)||stripeGrossCents<=0||!Number.isInteger(stripeFeeCents)||stripeFeeCents<0||!Number.isInteger(netSettlementAmountCents)||netSettlementAmountCents<=0)throw new Error("Stripe balance transaction is missing valid fee/net data for settlement");providerTransferCurrency=String(balanceTransaction.currency).toLowerCase();const partnerAmountCents=partnerRef?Math.round(netSettlementAmountCents*PARTNER_SHARE_PERCENT/100):0;const fiiviuAmountCents=partnerRef?Math.round(netSettlementAmountCents*FIIVIU_SHARE_PERCENT/100):Math.round(netSettlementAmountCents*(100-PROVIDER_SHARE_PERCENT)/100);const providerNetAmountCents=netSettlementAmountCents-fiiviuAmountCents-partnerAmountCents;providerTransferAmountCents=providerNetAmountCents;if(!Number.isInteger(providerTransferAmountCents)||providerTransferAmountCents<=0)throw new Error("Invalid provider transfer amount");const releaseAt=calculateSettlementReleaseAt(metadata.booking_date,metadata.booking_time);if(!releaseAt)throw new Error("Booking is missing a valid date/time for provider settlement");if(existing?.id){await env.DB.prepare("UPDATE booking_settlements SET payment_intent_id=?,total_amount_cents=?,provider_amount_cents=?,provider_transfer_amount_cents=?,provider_transfer_currency=?,fiiviu_amount_cents=?,partner_amount_cents=?,partner_ref=?,stripe_fee_cents=?,net_settlement_amount_cents=?,provider_transfer_id=NULL,settlement_status='pending',release_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(paymentIntentId,totalAmountCents,providerNetAmountCents,providerTransferAmountCents,providerTransferCurrency,fiiviuAmountCents,partnerAmountCents,partnerRef||null,stripeFeeCents,netSettlementAmountCents,releaseAt,existing.id).run();return;}await env.DB.prepare("INSERT INTO booking_settlements (booking_id,payment_intent_id,total_amount_cents,provider_amount_cents,provider_transfer_amount_cents,provider_transfer_currency,fiiviu_amount_cents,partner_amount_cents,partner_ref,stripe_fee_cents,net_settlement_amount_cents,provider_transfer_id,settlement_status,release_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,'pending',?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(booking_id) DO UPDATE SET payment_intent_id=excluded.payment_intent_id,total_amount_cents=excluded.total_amount_cents,provider_amount_cents=excluded.provider_amount_cents,provider_transfer_amount_cents=excluded.provider_transfer_amount_cents,provider_transfer_currency=excluded.provider_transfer_currency,fiiviu_amount_cents=excluded.fiiviu_amount_cents,partner_amount_cents=excluded.partner_amount_cents,partner_ref=excluded.partner_ref,settlement_status=excluded.settlement_status,release_at=excluded.release_at,updated_at=CURRENT_TIMESTAMP").bind(bookingId,paymentIntentId,totalAmountCents,providerNetAmountCents,providerTransferAmountCents,providerTransferCurrency,fiiviuAmountCents,partnerAmountCents,partnerRef||null,stripeFeeCents,netSettlementAmountCents,releaseAt).run();
}

async function createProviderTransfer(env,{amountCents,currency,destination,bookingId,paymentIntentId,sourceTransaction}){if(!env.STRIPE_SECRET_KEY)throw new Error("Stripe secret not configured");if(!sourceTransaction)throw new Error("Provider transfer is missing source transaction");const params=new URLSearchParams();params.set("amount",String(amountCents));params.set("currency",currency);params.set("destination",destination);params.set("source_transaction",sourceTransaction);params.set("metadata[booking_id]",bookingId);params.set("metadata[payment_intent_id]",paymentIntentId);params.set("metadata[settlement]","provider_82_5_percent_fiiviu_12_5_partner_5");const response=await fetch("https://api.stripe.com/v1/transfers",{method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":`provider-transfer-${paymentIntentId}`},body:params});const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"Stripe transfer failed");return data;}
async function requireTableColumns(env,table,required){
  const rows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=? LIMIT 1").bind(table).all();
  if(!(rows.results||[]).length)throw new Error("Required D1 table is missing: "+table);
  const columns=await env.DB.prepare("PRAGMA table_info("+table+")").all();
  const existing=new Set((columns.results||[]).map(row=>String(row.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("D1 table schema is incomplete: "+table+" missing "+missing.join(", "));
}


async function createMarketplacePaymentAllocation(env,paymentIntent){
  if(!env.DB)throw new Error("D1 database is not configured for Connect allocations");
  const metadata=paymentIntent?.metadata||{};
  const bookingId=String(metadata.booking_id||"").trim();
  const paymentIntentId=String(paymentIntent?.id||"").trim();
  const currency=String(paymentIntent?.currency||"eur").toLowerCase();
  const gross=Number(paymentIntent?.amount_received||paymentIntent?.amount||0);
  const providerRef=String(metadata.provider_ref||"").trim();
  const providerAccount=String(metadata.provider_connect_account_id||"").trim();
  const providerCents=Number(metadata.provider_due_cents);
  const partnerRef=String(metadata.partner_ref||"").trim().toUpperCase();
  const partnerCents=Number(metadata.partner_due_cents||0);
  const fiiviuCents=Number(metadata.fiiviu_fee_cents);
  const paymentModel=String(metadata.payment_model||"");
  if(!["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(paymentModel)||
     !/^FV-[A-F0-9]{12}$/.test(bookingId)||!paymentIntentId||!/^acct_[A-Za-z0-9]+$/.test(providerAccount)||
     !providerRef||!Number.isSafeInteger(gross)||gross<=0||
     !Number.isSafeInteger(providerCents)||!Number.isSafeInteger(partnerCents)||
     !Number.isSafeInteger(fiiviuCents)||providerCents+partnerCents+fiiviuCents!==gross||
     !["eur","ron","usd","gbp"].includes(currency)||
     (paymentModel==="connect_sct_held_v2" && (String(paymentIntent?.on_behalf_of||"")!==providerAccount||
       String(paymentIntent?.transfer_group||"")!==bookingId))){
    throw new Error("Invalid Connect marketplace allocation or settlement-merchant context");
  }


  let partnerAccount=String(metadata.partner_connect_account_id||"").trim()||null;
  if(partnerAccount&&!/^acct_[A-Za-z0-9]+$/.test(partnerAccount)){
    throw new Error("Invalid snapshotted partner Connect account");
  }
  // Older bookings without a snapshot may still be associated with a partner
  // account created later; new bookings retain the account chosen at checkout.
  if(partnerRef&&!partnerAccount){
    const partner=await env.DB.prepare("SELECT stripe_account_id FROM connect_recipients WHERE recipient_kind='partner' AND recipient_ref=? LIMIT 1").bind(partnerRef).first();
    partnerAccount=String(partner?.stripe_account_id||"").trim()||null;
  }
  let stripeFee=0;
  try{
    const charge=String(paymentIntent?.latest_charge||"").trim();
    if(charge){
      const balance=await getChargeBalanceTransaction(env,charge);
      const candidate=Number(balance?.fee||0);
      if(Number.isSafeInteger(candidate)&&candidate>=0)stripeFee=candidate;
    }
  }catch(error){console.warn("Connect allocation fee lookup deferred",error?.message||error);}
  await env.DB.prepare(`INSERT INTO marketplace_payment_allocations
    (booking_id,payment_intent_id,charge_id,currency,gross_amount_cents,provider_ref,provider_connect_account_id,
     provider_amount_cents,partner_ref,partner_connect_account_id,partner_amount_cents,fiiviu_amount_cents,
     stripe_fee_cents,payment_model,completion_status,payout_status,dispute_status,booking_date,booking_time)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending','held','none',?,?)
    ON CONFLICT(booking_id) DO UPDATE SET
      payment_intent_id=excluded.payment_intent_id,charge_id=excluded.charge_id,
      currency=excluded.currency,gross_amount_cents=excluded.gross_amount_cents,
      provider_ref=excluded.provider_ref,provider_connect_account_id=excluded.provider_connect_account_id,
      provider_amount_cents=excluded.provider_amount_cents,partner_ref=excluded.partner_ref,
      partner_connect_account_id=excluded.partner_connect_account_id,
      partner_amount_cents=excluded.partner_amount_cents,fiiviu_amount_cents=excluded.fiiviu_amount_cents,
      stripe_fee_cents=excluded.stripe_fee_cents,payment_model=excluded.payment_model,updated_at=CURRENT_TIMESTAMP`)
    .bind(bookingId,paymentIntentId,String(paymentIntent?.latest_charge||"")||null,currency,gross,providerRef,
      providerAccount,providerCents,partnerRef||null,partnerAccount,partnerCents,fiiviuCents,stripeFee,paymentModel,
      String(metadata.booking_date||"")||null,String(metadata.booking_time||"")||null).run();
  // Stripe does not guarantee webhook delivery order. Reconcile any refund that
  // may have arrived before this successful-payment event created the allocation.
  const chargeId=String(paymentIntent?.latest_charge||"").trim();
  if(chargeId)await syncChargeRefunds(env,chargeId);
}

async function ensureStripeWebhookEventsTable(env){await requireTableColumns(env,"stripe_webhook_events",["event_id","event_type","created_at"]);}
async function ensureStripePaymentEventsTable(env){await requireTableColumns(env,"stripe_payment_events",["event_id","payment_intent_id","event_type","booking_id","partner_ref","amount","currency","payment_status","created_at"]);}
async function ensureStripeRefundEventsTable(env){await requireTableColumns(env,"stripe_refund_events",["refund_id","payment_intent_id","charge_id","amount","status","event_type","created_at"]);}
async function ensureStripeTransferReversalEventsTable(env){await requireTableColumns(env,"stripe_transfer_reversal_events",["reversal_id","payment_intent_id","transfer_id","amount","status","event_type","created_at"]);}
async function ensureStripePartnerReversalEventsTable(env){await requireTableColumns(env,"stripe_partner_reversal_events",["reversal_id","payment_intent_id","partner_ref","amount","status","event_type","created_at"]);}
async function ensureBookingSettlementsTable(env){await requireTableColumns(env,"booking_settlements",["booking_id","payment_intent_id","total_amount_cents","provider_amount_cents","fiiviu_amount_cents","provider_connect_account_id","provider_transfer_id","settlement_status","release_at","settlement_error","settlement_test_transfer_id","stripe_fee_cents","net_settlement_amount_cents"]);}
async function verifyStripeSignature(payload,header,secret,tolerance){const parts=header.split(","),timestampPart=parts.find(part=>part.startsWith("t=")),signatures=parts.filter(part=>part.startsWith("v1=")).map(part=>part.slice(3));if(!timestampPart||!signatures.length)return false;const timestamp=Number(timestampPart.slice(2));if(!Number.isInteger(timestamp)||Math.abs(Math.floor(Date.now()/1000)-timestamp)>tolerance)return false;const expected=await hmacSha256Hex(secret,`${timestamp}.${payload}`);return signatures.some(signature=>timingSafeEqualHex(signature,expected));}
async function hmacSha256Hex(secret,message){const encoder=new TextEncoder(),key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]),signature=await crypto.subtle.sign("HMAC",key,encoder.encode(message));return [...new Uint8Array(signature)].map(byte=>byte.toString(16).padStart(2,"0")).join("");}
function timingSafeEqualHex(a,b){if(!/^[0-9a-f]+$/i.test(a)||!/^[0-9a-f]+$/i.test(b)||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function webhookError(message,status){return new Response(JSON.stringify({error:message}),{status,headers:{"Content-Type":"application/json"}})}
function webhookJson(data){return new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}})}

export async function releaseDueProviderSettlements(env){
  if(!env.DB||!env.STRIPE_SECRET_KEY)return {processed:0,transferred:0,tested:0};
  if(!isConnectPayoutExecutionAllowed(env))throw new Error("Provider settlement execution requires a matching Stripe mode; live transfers additionally require STRIPE_CONNECT_PAYOUTS_ENABLED=true.");
  await ensureBookingSettlementsTable(env);
  const rows=await env.DB.prepare("SELECT * FROM booking_settlements WHERE settlement_status='pending' AND release_at IS NOT NULL AND release_at<=CURRENT_TIMESTAMP AND provider_transfer_id IS NULL AND settlement_test_transfer_id IS NULL ORDER BY id ASC LIMIT 50").all();
  let transferred=0,tested=0,processed=0;
  for(const candidate of rows.results||[]){
    const claim=await env.DB.prepare("UPDATE booking_settlements SET settlement_status='releasing',settlement_last_attempt_at=CURRENT_TIMESTAMP,settlement_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='pending' AND provider_transfer_id IS NULL AND settlement_test_transfer_id IS NULL").bind(candidate.id).run();
    if(Number(claim.meta?.changes||0)!==1)continue;
    processed++;
    const row=await env.DB.prepare("SELECT * FROM booking_settlements WHERE id=? LIMIT 1").bind(candidate.id).first();
    try{
      const settlementTotalCents=Number(row?.total_amount_cents||0);
      if(Number.isInteger(settlementTotalCents)&&settlementTotalCents>0){
        // Final net shares are calculated from Stripe's actual fee/net data below.
      }
      const pi=await stripeGetPaymentIntent(env,row.payment_intent_id);
      if(pi?.status!=="succeeded")throw new Error("PaymentIntent is not succeeded");
      const latestChargeId=String(pi?.latest_charge||"").trim();
      if(latestChargeId)await syncChargeRefunds(env,latestChargeId);
      const refundRow=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS refunded_cents FROM stripe_refund_events WHERE payment_intent_id=? AND status='succeeded'").bind(String(row.payment_intent_id)).first();
      if(Number(refundRow?.refunded_cents||0)>0){
        await env.DB.prepare("UPDATE booking_settlements SET settlement_status='pending',settlement_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind("Refund detected before provider transfer; settlement held for refund reconciliation",row.id).run();
        continue;
      }
      const provider=String(pi?.metadata?.provider_connect_account_id||row.provider_connect_account_id||"").trim();
      if(!/^acct_[A-Za-z0-9]+$/.test(provider))throw new Error("Missing provider Connect account");
      if(provider!==String(row.provider_connect_account_id||"").trim())await env.DB.prepare("UPDATE booking_settlements SET provider_connect_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind(provider,row.id).run();
      const totalCents=Number(row.total_amount_cents||0),hasPartner=Boolean(String(row.partner_ref||"").trim()),transferCurrency=String(row.provider_transfer_currency||pi.currency||"eur").toLowerCase();
      const balanceTransaction=await getChargeBalanceTransaction(env,pi.latest_charge);
      const stripeGrossCents=Number(balanceTransaction?.amount||0),stripeFeeCents=Number(balanceTransaction?.fee||0),netSettlementAmountCents=Number(balanceTransaction?.net||stripeGrossCents-stripeFeeCents);
      if(!balanceTransaction?.currency||!Number.isInteger(stripeGrossCents)||stripeGrossCents<=0||!Number.isInteger(stripeFeeCents)||stripeFeeCents<0||!Number.isInteger(netSettlementAmountCents)||netSettlementAmountCents<=0)throw new Error("Stripe balance transaction is missing valid fee/net data for provider transfer");
      const partnerCents=hasPartner?Math.round(netSettlementAmountCents*PARTNER_SHARE_PERCENT/100):0,fiiviuCents=hasPartner?Math.round(netSettlementAmountCents*FIIVIU_SHARE_PERCENT/100):Math.round(netSettlementAmountCents*(100-PROVIDER_SHARE_PERCENT)/100),providerCents=netSettlementAmountCents-fiiviuCents-partnerCents;
      const providerTransferAmountCents=providerCents;
      if(!Number.isInteger(providerTransferAmountCents)||providerTransferAmountCents<=0)throw new Error("Invalid provider transfer amount");
      if(String(env.STRIPE_SECRET_KEY||"").startsWith("sk_test_")){
        const testTransferId="test_transfer_"+String(row.booking_id).replace(/[^A-Za-z0-9_-]/g,"_");
        await env.DB.prepare("UPDATE booking_settlements SET provider_amount_cents=?,fiiviu_amount_cents=?,partner_amount_cents=?,stripe_fee_cents=?,net_settlement_amount_cents=?,provider_transfer_amount_cents=?,provider_transfer_currency=?,settlement_test_transfer_id=?,settlement_status='pending',settlement_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind(providerCents,fiiviuCents,partnerCents,stripeFeeCents,netSettlementAmountCents,providerTransferAmountCents,transferCurrency,testTransferId,row.id).run();
        tested++;continue;
      }
      await env.DB.prepare("UPDATE booking_settlements SET provider_amount_cents=?,fiiviu_amount_cents=?,partner_amount_cents=?,stripe_fee_cents=?,net_settlement_amount_cents=?,provider_transfer_amount_cents=?,provider_transfer_currency=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind(providerCents,fiiviuCents,partnerCents,stripeFeeCents,netSettlementAmountCents,providerTransferAmountCents,transferCurrency,row.id).run();
      const transfer=await createProviderTransfer(env,{amountCents:providerTransferAmountCents,currency:transferCurrency,destination:provider,bookingId:String(row.booking_id),paymentIntentId:String(row.payment_intent_id),sourceTransaction:String(pi.latest_charge||"")});
      await env.DB.prepare("UPDATE booking_settlements SET provider_transfer_id=?,settlement_status='transferred',settlement_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind(String(transfer.id),row.id).run();
      transferred++;
    }catch(error){
      const message=String(error?.message||error||"Unknown settlement error").slice(0,1000);
      try{await env.DB.prepare("UPDATE booking_settlements SET settlement_status='pending',settlement_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND settlement_status='releasing'").bind(message,row.id).run();}catch{}
      console.error("Due provider settlement failed",row.booking_id,message);
    }
  }
  return {processed,transferred,tested};
}
export async function runMonthlyConnectPayouts(env,now=new Date()){
  if(!env.DB||!env.STRIPE_SECRET_KEY)return {processed:0,transferred:0,failed:0,skipped:0};
  if(!isConnectPayoutExecutionAllowed(env))throw new Error("Connect payout execution requires STRIPE_MODE to match the Stripe key; live payouts additionally require STRIPE_CONNECT_PAYOUTS_ENABLED=true.");
  const periodEnd=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0));
  const periodStart=new Date(Date.UTC(periodEnd.getUTCFullYear(),periodEnd.getUTCMonth(),1));
  const dateOnly=value=>value.toISOString().slice(0,10);
  const batchKey="connect-monthly-"+dateOnly(periodEnd).slice(0,7);



  await env.DB.prepare(`INSERT OR IGNORE INTO marketplace_payout_batches(batch_key,period_start,period_end,currency,status)
    VALUES(?,?,?,'mixed','processing')`).bind(batchKey,dateOnly(periodStart),dateOnly(periodEnd)).run();
  const batch=await env.DB.prepare("SELECT id FROM marketplace_payout_batches WHERE batch_key=? LIMIT 1").bind(batchKey).first();
  const rows=await env.DB.prepare(`SELECT * FROM marketplace_payment_allocations
    WHERE completion_status='completed' AND dispute_status IN ('none','won')
      AND payout_status IN ('eligible','partially_transferred')
      AND booking_date IS NOT NULL AND booking_date<=?
      AND refund_amount_cents<gross_amount_cents
    ORDER BY booking_date ASC,id ASC LIMIT 500`).bind(dateOnly(periodEnd)).all();
  let processed=0,transferred=0,failed=0,skipped=0,total=0;
  for(const allocation of rows.results||[]){
    const recipients=[
      {kind:"provider",ref:String(allocation.provider_ref||""),account:String(allocation.provider_connect_account_id||""),gross:Number(allocation.provider_amount_cents||0),refund:Number(allocation.provider_refund_cents||0)},
      {kind:"partner",ref:String(allocation.partner_ref||""),account:String(allocation.partner_connect_account_id||""),gross:Number(allocation.partner_amount_cents||0),refund:Number(allocation.partner_refund_cents||0)}
    ].filter(r=>r.ref&&r.gross>r.refund);
    let allocationTransferred=0,allocationPending=0;
    for(const recipient of recipients){
      const amount=recipient.gross-recipient.refund;
      const storedAccountId=recipient.account;
      let providerMerchant=null;
      if(recipient.kind==="provider"){
        providerMerchant=await env.DB.prepare("SELECT stripe_account_id,onboarding_status,stripe_api_version FROM marketplace_provider_merchants WHERE provider_ref=? LIMIT 1").bind(recipient.ref).first().catch(()=>null);
      }
      const verified=providerMerchant || await env.DB.prepare("SELECT stripe_account_id,payouts_enabled,onboarding_status,stripe_api_version FROM connect_recipients WHERE recipient_kind=? AND recipient_ref=? LIMIT 1").bind(recipient.kind,recipient.ref).first();
      const accountId=String(verified?.stripe_account_id||"").trim();
      let recipientReady=Number(verified?.payouts_enabled)===1&&String(verified?.onboarding_status)==="verified";
      if(providerMerchant&&String(providerMerchant.stripe_api_version||"v2")==="v2"&&/^acct_[A-Za-z0-9]+$/.test(accountId)){
        try{
          const liveAccount=await retrieveMarketplaceMerchantAccount(env,accountId);
          const liveStatus=marketplaceMerchantStatus(liveAccount);
          recipientReady=liveStatus.cardPaymentsActive&&liveStatus.transfersActive&&liveStatus.payoutsActive&&liveStatus.status==="verified";
          await env.DB.prepare("UPDATE marketplace_provider_merchants SET onboarding_status=?,card_payments_enabled=?,requirements_json=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE provider_ref=? AND stripe_account_id=?")
            .bind(liveStatus.status,liveStatus.cardPaymentsActive?1:0,JSON.stringify(liveStatus.requirements||{}),recipient.ref,accountId).run();
        }catch(error){
          console.error("FiiViu provider Merchant/Recipient status refresh failed; payout held",recipient.ref,error);
          recipientReady=false;
        }
      }else if(String(verified?.stripe_api_version||"v1")==="v2"&&/^acct_[A-Za-z0-9]+$/.test(accountId)){
        try{
          const liveAccount=await retrieveMarketplaceRecipientAccount(env,accountId);
          const liveStatus=marketplaceRecipientStatus(liveAccount);
          recipientReady=liveStatus.transfersActive&&liveStatus.payoutsActive&&liveStatus.status==="verified";
          await env.DB.prepare("UPDATE connect_recipients SET onboarding_status=?,payouts_enabled=?,details_submitted=?,requirements_json=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE recipient_kind=? AND recipient_ref=?")
            .bind(liveStatus.status,liveStatus.payoutsActive?1:0,liveStatus.status==="verified"?1:0,JSON.stringify(liveStatus.requirements||{}),recipient.kind,recipient.ref).run();
        }catch(error){
          console.error("FiiViu Connect v2 recipient status refresh failed; payout held",recipient.kind,recipient.ref,error);
          recipientReady=false;
        }
      }
      if(!/^acct_[A-Za-z0-9]+$/.test(accountId)||!recipientReady||(storedAccountId&&storedAccountId!==accountId)){
        skipped++;allocationPending++;
        if(storedAccountId&&storedAccountId!==accountId)console.error("FiiViu Connect payout held because allocation and verified recipient account IDs differ",allocation.booking_id,recipient.kind);
        continue;
      }
      const idempotencyKey="fiiviu-connect-"+recipient.kind+"-"+String(allocation.payment_intent_id);
      await env.DB.prepare(`INSERT OR IGNORE INTO marketplace_payout_items
        (batch_id,allocation_id,recipient_kind,recipient_ref,destination_account_id,amount_cents,currency,idempotency_key,status)
        VALUES(?,?,?,?,?,?,?,?, 'pending')`).bind(batch.id,allocation.id,recipient.kind,recipient.ref,accountId,amount,String(allocation.currency||"eur"),idempotencyKey).run();
      let item=await env.DB.prepare("SELECT * FROM marketplace_payout_items WHERE allocation_id=? AND recipient_kind=? LIMIT 1").bind(allocation.id,recipient.kind).first();
      if(["transferred","reversed"].includes(String(item?.status||""))){allocationTransferred++;continue;}
      if(item){
        await env.DB.prepare("UPDATE marketplace_payout_items SET batch_id=?,destination_account_id=?,amount_cents=?,currency=?,status='pending',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .bind(batch.id,accountId,amount,String(allocation.currency||"eur"),item.id).run();
        item=await env.DB.prepare("SELECT * FROM marketplace_payout_items WHERE id=? LIMIT 1").bind(item.id).first();
      }
      if(!allocation.charge_id){failed++;allocationPending++;continue;}
      processed++;
      try{
        const params=new URLSearchParams();
        params.set("amount",String(amount));
        params.set("currency",String(allocation.currency||"eur").toLowerCase());
        params.set("destination",accountId);
        params.set("source_transaction",String(allocation.charge_id));
        params.set("metadata[booking_id]",String(allocation.booking_id));
        params.set("metadata[payment_intent_id]",String(allocation.payment_intent_id));
        params.set("metadata[recipient_kind]",recipient.kind);
        params.set("metadata[recipient_ref]",recipient.ref);
        params.set("metadata[payment_model]",String(allocation.payment_model||"connect_separate_charges_transfers_v1"));
        const response=await fetch("https://api.stripe.com/v1/transfers",{
          method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":idempotencyKey},body:params
        });
        const result=await response.json();
        if(!response.ok)throw new Error(result?.error?.message||"Stripe transfer failed");
        await env.DB.prepare("UPDATE marketplace_payout_items SET transfer_id=?,status='transferred',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(String(result.id),item.id).run();
        allocationTransferred++;transferred++;total+=amount;
      }catch(error){
        failed++;allocationPending++;
        await env.DB.prepare("UPDATE marketplace_payout_items SET status='failed',error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(String(error?.message||error).slice(0,1000),item.id).run();
        console.error("FiiViu Connect monthly transfer failed",allocation.booking_id,recipient.kind,error);
      }
    }
    const requiredRecipients=recipients.length;
    const complete=requiredRecipients>0&&allocationTransferred===requiredRecipients&&allocationPending===0;
    const partial=allocationTransferred>0&&!complete;
    await env.DB.prepare("UPDATE marketplace_payment_allocations SET payout_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(complete?"transferred":partial?"partially_transferred":"eligible",allocation.id).run();
  }
  const status=(failed>0||skipped>0)?"partially_failed":"completed";
  const batchTotalRow=await env.DB.prepare("SELECT COALESCE(SUM(amount_cents-COALESCE(reversed_amount_cents,0)),0) AS total FROM marketplace_payout_items WHERE batch_id=? AND status IN ('transferred','reversed')").bind(batch.id).first();
  total=Number(batchTotalRow?.total||0);
  await env.DB.prepare("UPDATE marketplace_payout_batches SET status=?,total_amount_cents=?,processed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?")
    .bind(status,total,batch.id).run();
  return {period_start:dateOnly(periodStart),period_end:dateOnly(periodEnd),processed,transferred,failed,skipped,total_amount_cents:total};
}

async function stripeGetPaymentIntent(env,id){const response=await fetch("https://api.stripe.com/v1/payment_intents/"+encodeURIComponent(id),{headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY}});const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"PaymentIntent lookup failed");return data;}
function calculateSettlementReleaseAt(dateValue,timeValue){const start=parseBookingDateTime(dateValue,timeValue);if(!start)return null;return start.toISOString().replace("T"," ").replace("Z","");}
function parseBookingDateTime(dateValue,timeValue){let date=String(dateValue||"").trim(),time=String(timeValue||"").trim();if(/^\d{2}\.\d{2}\.\d{4}$/.test(date)){const p=date.split(".");date=p[2]+"-"+p[1]+"-"+p[0];}if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{1,2}:\d{2}$/.test(time))return null;const [h,m]=time.padStart(5,"0").split(":").map(Number);const guess=Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1,Number(date.slice(8,10)),h,m);const parts=new Intl.DateTimeFormat("en-US",{timeZone:BOOKING_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess));const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));const offset=Date.UTC(Number(v.year),Number(v.month)-1,Number(v.day),Number(v.hour),Number(v.minute),Number(v.second))-guess;return new Date(guess-offset);}
