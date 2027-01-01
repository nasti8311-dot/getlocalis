import legacyWorker from "./worker.js";
import { createMarketplaceRecipientAccount, createMarketplaceRecipientAccountLink, retrieveMarketplaceRecipientAccount, marketplaceRecipientStatus, isStripeModeConsistent, isStripeCheckoutExecutionAllowed, isConnectPayoutExecutionAllowed } from "./stripe-connect-v2.js";
import { createMarketplaceMerchantAccount, marketplaceMerchantStatus, retrieveMarketplaceMerchantAccount, createMarketplaceMerchantAccountSession } from "./stripe-connect-v2-direct-charge.js";
import { retrieveProviderDirectChargePaymentIntent, refundProviderDirectChargePaymentIntent } from "./stripe-connect-direct-payments.js";
import { bucharestLocalDateTimeToUtc } from "./marketplace-direct-charges.js";
import {hashProviderPassword,hashProviderSession,providerRandomHex,ensureProviderAuthTables,createProviderSession,providerSessionCookie,authenticateProviderSession,providerSessionFromRequest} from "./provider-auth.js";
// FiiViu deployment sync: EmailJS private-key sender

const EMAILJS_SERVICE_ID = "service_0fqphlf";
const EMAILJS_TEMPLATE_ID = "template_x2mmo2p";
const EMAILJS_PUBLIC_KEY = "Q_tJ6LhJkeMcVE0U4";
const DEFAULT_APP_URL = "https://fiiviu.ro";
const CANCELLATION_HOURS = 24;
const BOOKING_TIME_ZONE = "Europe/Bucharest";

export { authenticateProviderSession, providerSessionFromRequest, getCancellationState, parseBookingDateTime };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // One-booking email retry utility, restricted to the isolated test preview.
    if (request.method === "GET" && url.pathname === "/preview-resend.html") {
      const previewHost = "getlocalis-preview.nasti8311.workers.dev";
      if (url.hostname !== previewHost || String(env.STRIPE_MODE || "") !== "test") {
        return new Response("Not found", { status: 404 });
      }
      const assetUrl = new URL(url);
      assetUrl.pathname = "/preview-resend.html";
      const asset = await env.ASSETS.fetch(new Request(assetUrl.toString(), { headers: request.headers }));
      return new Response(asset.body, { status: asset.status, headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }});
    }

    // Serve the affiliate registration page directly from the Pages asset binding.
    // It does not need the marketplace checkout bridge injected into ordinary HTML.
    if (request.method === "GET" && (
      url.pathname === "/devino-partener" ||
      url.pathname === "/devino-partener.html"
    )) {
      try {
        const assetUrl = new URL(url);
        assetUrl.pathname = "/devino-partener.html";
        return await env.ASSETS.fetch(new Request(assetUrl.toString(), {
          method: "GET",
          headers: request.headers
        }));
      } catch (error) {
        console.error("FiiViu affiliate page asset delivery failed", error);
        return new Response("Affiliate page temporarily unavailable.", {
          status: 502,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
        });
      }
    }

    if (request.method === "GET" && (
      url.pathname === "/partner-werden" ||
      url.pathname === "/partner-werden/" ||
      url.pathname === "/partner-werden.html"
    )) {
      return Response.redirect(new URL("/devino-partener" + url.search, url.origin), 301);
    }

    if (url.pathname === "/api/booking") return handleBookingAccess(request, env);
    if (url.pathname === "/api/booking-proof") return handleBookingProof(request, env);
    if (url.pathname === "/api/cancel-booking") return handleCancellation(request, env);
    if (url.pathname === "/api/provider/cancel-booking") return handleProviderCancellation(request, env);

    // Admin UI is served from Pages and calls this Worker cross-origin.
    if (
      request.method === "OPTIONS" &&
      (url.pathname === "/api/admin/providers" ||
        url.pathname === "/api/admin/provider-payout" ||
        url.pathname === "/api/admin/resend-confirmation" ||
        url.pathname === "/api/admin/resend-provider-contract" ||
        url.pathname === "/api/admin/offers" ||
        url.pathname === "/api/admin/experience-approvals" ||
        url.pathname === "/api/admin/experiences" ||
        url.pathname === "/api/admin/translate-offers" ||
        url.pathname === "/api/admin/control-center" ||
        url.pathname === "/api/admin/bookings" ||
        url.pathname === "/api/admin/provider-directory" ||
        url.pathname === "/api/admin/test-email")
    ) {
      const origin = String(request.headers.get("Origin") || "").trim();
      const allowedOrigins = new Set([
        String(env.PUBLIC_APP_URL || "https://fiiviu.ro").replace(/\/$/, ""),
        "https://fiiviu.ro",
        "https://www.fiiviu.ro",
      ]);
      const headers = {
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Vary": "Origin",
      };
      if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
      return new Response(null, { status: 204, headers });
    }

    if (request.method === "POST" && url.pathname === "/api/admin/resend-confirmation") {
      return handleAdminResendConfirmation(request, env);
    }
    if (request.method === "POST" && url.pathname === "/api/admin/resend-provider-contract") {
      return handleAdminResendProviderContract(request, env);
    }
    if (request.method === "POST" && url.pathname === "/api/admin/test-email") {
      return handleAdminTestEmail(request, env);
    }

    if (url.pathname === "/api/admin/offers") {
      return legacyWorker.fetch(request, env, ctx);
    }

    // Legacy partner admin endpoints are still the authoritative implementation.
    // Keep them behind the same secure admin Worker routing as the provider admin.
    if (
      url.pathname === "/api/partner-application" ||
      url.pathname === "/api/admin/partner-applications" ||
      url.pathname === "/api/admin/partners" ||
      url.pathname === "/api/admin/partner-password" ||
      url.pathname === "/api/admin/partner-payout" ||
      url.pathname === "/api/partner-stats"
    ) {
      return legacyWorker.fetch(request, env, ctx);
    }

    if (url.pathname === "/api/admin/providers") {
      return handleAdminProviders(request, env);
    }

    if (url.pathname === "/api/admin/experiences") return handleAdminExperiences(request, env);
    if (url.pathname === "/api/admin/experience-approvals") return handleAdminExperienceApprovals(request, env);
    if (url.pathname === "/api/admin/control-center") {
      return handleAdminControlCenter(request, env);
    }
    if (url.pathname === "/api/admin/bookings") {
      return handleAdminBookings(request, env);
    }

    if (url.pathname === "/api/admin/provider-directory") {
      return handleAdminProviderDirectory(request, env);
    }

    if (url.pathname === "/api/admin/provider-password") {
      return handleAdminProviderPassword(request, env);
    }

    if (url.pathname === "/api/provider-register") return handleProviderRegistration(request, env);
    if (url.pathname === "/api/provider-login") return handleProviderLogin(request, env);
    if (url.pathname === "/api/provider-session") return handleProviderSession(request, env);
    if (url.pathname === "/api/provider-logout") return handleProviderLogout(request, env);
    if (url.pathname === "/api/provider-account-cancel") return handleProviderAccountCancellation(request, env);
    if (url.pathname === "/api/provider/push-config") return handleProviderPushConfig(request, env);
    if (url.pathname === "/api/provider/push-subscription") return handleProviderPushSubscription(request, env);
    if (url.pathname === "/api/provider-test-booking") return handleProviderTestBooking(request, env);
    if (url.pathname === "/api/provider/upload-image") return handleProviderImageUpload(request, env);
    if (url.pathname.startsWith("/media/provider/") && request.method === "GET") return handleProviderImageRead(request, env);
    if (url.pathname === "/api/provider/experiences") return handleProviderExperiences(request, env);
    if (url.pathname === "/api/provider/overview") return handleProviderOverview(request, env);
    if (url.pathname === "/api/provider/complete-booking") return handleProviderCompleteBooking(request, env);
    if (url.pathname === "/api/provider/connect-status") return handleProviderConnectStatus(request, env);
    if (url.pathname === "/api/provider/direct-charge-session") return handleProviderMerchantConnectSession(request, env);
    if (url.pathname === "/api/provider/connect-onboarding") return handleProviderConnectOnboarding(request, env);
    if (url.pathname === "/api/provider/direct-charge-onboarding") return handleProviderDirectChargeOnboarding(request, env);
    if (url.pathname === "/api/provider/direct-charge-status") return handleProviderDirectChargeStatus(request, env);


    if (url.pathname === "/api/admin/provider-payout") {
      return handleAdminProviderPayout(request, env);
    }

    if (request.method === "POST" && url.pathname === "/api/finalize-booking") {
      try {
        const body = await request.json();
        const paymentIntentId = String(body?.paymentIntentId || body?.payment_intent || body?.id || "").trim();
        const clientSecret = String(body?.clientSecret || body?.client_secret || "").trim();

        if (!paymentIntentId || !clientSecret) {
          return json({ error: "paymentIntentId and clientSecret are required." }, 400);
        }

        if (!env.DB || !env.STRIPE_SECRET_KEY) {
          return json({ error: "Booking finalization is not configured." }, 500);
        }

        const requestedProviderAccount=String(body?.providerConnectAccountId||"").trim();
        // Retrieve platform-side first. New held SCT PaymentIntents live on FiiViu's
        // account even though the provider is their on_behalf_of settlement merchant.
        let paymentIntent=await stripeGet(env,"/v1/payment_intents/"+encodeURIComponent(paymentIntentId));
        if(String(paymentIntent?.metadata?.payment_model||"")==="connect_direct_charge_v1"){
          if(!/^acct_[A-Za-z0-9]+$/.test(requestedProviderAccount)||
             String(paymentIntent?.metadata?.provider_connect_account_id||"")!==requestedProviderAccount){
            return json({error:"Connected provider account does not match the Direct Charge."},403);
          }
          paymentIntent=await retrieveProviderDirectChargePaymentIntent(env,requestedProviderAccount,paymentIntentId);
        }

        if (paymentIntent?.status !== "succeeded") {
          return json({
            error: "Payment is not completed.",
            status: paymentIntent?.status || "unknown"
          }, 409);
        }

        if (String(paymentIntent?.client_secret || "") !== clientSecret) {
          return json({ error: "Payment confirmation credentials do not match." }, 403);
        }

        const configuredTestMode = String(env.STRIPE_SECRET_KEY || "").startsWith("sk_test_");
        const validProviderConnectAccount = /^acct_[A-Za-z0-9]+$/.test(
          String(paymentIntent?.metadata?.provider_connect_account_id || "")
        );
        if (
          String(paymentIntent?.metadata?.fiiviu_checkout || "") !== "1" ||
          !String(paymentIntent?.metadata?.booking_id || "").startsWith("FV-") ||
          (String(paymentIntent?.metadata?.payment_model || "") !== "fiiviu_fee_20_direct_80" &&
            !configuredTestMode && !validProviderConnectAccount)
        ) {
          return json({ error: "PaymentIntent is not a valid FiiViu checkout." }, 409);
        }

        await finalizePaidBooking(env, paymentIntent);

        const booking = await env.DB
          .prepare("SELECT booking_id,confirmation_email_sent_at,confirmation_email_error FROM bookings WHERE payment_intent_id=? LIMIT 1")
          .bind(paymentIntentId)
          .first();

        if (!booking) {
          return json({ error: "Paid booking could not be finalized." }, 500);
        }

        return json({
          success: true,
          booking_id: booking.booking_id,
          confirmation_email_sent: !!booking.confirmation_email_sent_at,
          confirmation_email_error: booking.confirmation_email_error || ""
        });
      } catch (error) {
        console.error("FiiViu direct booking finalization failed", error);
        return json({ error: error?.message || "Booking finalization failed." }, 500);
      }
    }

    if (url.pathname === "/api/stripe/webhook") {
      if (request.method !== "POST") {
        return json({ error: "Method Not Allowed" }, 405);
      }

      const body = await request.text();
      const signature = request.headers.get("Stripe-Signature") || "";
      const signatureSecret = String(env.STRIPE_WEBHOOK_SECRET || "").trim();

      if (!signatureSecret) {
        console.error("FiiViu Stripe webhook secret is not configured");
        return json({ error: "Webhook is not configured." }, 500);
      }

      const verified = await verifyStripeWebhookSignature(
        body,
        signature,
        signatureSecret
      );

      if (!verified) {
        console.error("FiiViu Stripe webhook signature verification failed");
        return json({ error: "Invalid webhook signature." }, 400);
      }

      const response = await legacyWorker.fetch(
        new Request(request, { body }),
        env,
        ctx
      );

      if (response.ok) {
        try {
          const event = JSON.parse(body);
          if (event?.type === "payment_intent.succeeded") {
            const stripeSecretKey = String(env.STRIPE_SECRET_KEY || "").trim();
            const configuredTestMode = stripeSecretKey.startsWith("sk_test_");
            const eventIsTestMode = event?.livemode === false;

            // Safety guard: never finalize a live event while the Worker is
            // configured with test credentials, or vice versa.
            const paymentIntent = event.data?.object;
            const directPaymentModel = String(paymentIntent?.metadata?.payment_model || "") === "fiiviu_fee_20_direct_80";
            const isFiiViuCheckout =
              String(paymentIntent?.metadata?.fiiviu_checkout || "") === "1" &&
              String(paymentIntent?.metadata?.booking_id || "").startsWith("FV-") &&
              (configuredTestMode || directPaymentModel ||
                /^acct_[A-Za-z0-9]+$/.test(String(paymentIntent?.metadata?.provider_connect_account_id || "")));

            if (configuredTestMode !== eventIsTestMode) {
              console.error("FiiViu Stripe mode mismatch; booking finalization skipped", {
                configuredTestMode,
                eventIsTestMode,
              });
            } else if (!isFiiViuCheckout) {
              console.warn("FiiViu Stripe event is not a recognized checkout; booking finalization skipped");
            } else {
              ctx.waitUntil(finalizePaidBooking(env, paymentIntent));
            }
          }
        } catch (error) {
          console.error("FiiViu webhook post-processing parse failed", error);
        }
      }

      return response;
    }

    if (request.method === "POST" && url.pathname === "/api/create-payment-intent") {
      const body = await request.text();

      try {
        const data = JSON.parse(body);

        data.customerName = data.customerName || "";
        data.customerEmail = data.customerEmail || "";
        data.customerPhone = data.customerPhone || "";
        data.customerLanguage = data.customerLanguage || "en";
        data.bookingDate = data.bookingDate || "";
        data.bookingTime = data.bookingTime || extractTime(data.experienceName || data.tourName || "");
        data.experienceName = data.experienceName || data.tourName || "";
        data.providerName = data.providerName || "";
        data.meetingPointName = data.meetingPointName || "";
        data.meetingAddress = data.meetingAddress || "";
        data.meetingCity = data.meetingCity || "";
        data.meetingCountry = data.meetingCountry || "";
        data.meetingInstructions = data.meetingInstructions || "";
        data.arrivalMinutesBefore = data.arrivalMinutesBefore ?? "";
        data.meetingLatitude = data.meetingLatitude || "";
        data.meetingLongitude = data.meetingLongitude || "";
        data.providerConnectAccountId = data.providerConnectAccountId || "";

        if (!env.STRIPE_SECRET_KEY) {
          return json({error:"Stripe secret not configured"},500);
        }

        // Test checkout requires STRIPE_MODE=test. Live checkout additionally
        // requires a separate explicit switch after company and Stripe verification.
        if (!isStripeCheckoutExecutionAllowed(env)) {
          console.error("FiiViu checkout blocked: Stripe mode mismatch or live checkout switch disabled.");
          return json({error:"FiiViu checkout is disabled for the configured Stripe mode."},503);
        }

        // This internal route accepts only the new full-value Connect checkout.
        // The platform is the charge owner; provider/partner transfers happen later.
        if (String(data.paymentModel || "") !== "connect_separate_charges_transfers_v1") {
          return json({error:"Unsupported payment model"},400);
        }
        const amount = Number(data.amount);
        const currency = String(data.currency || "").toLowerCase();
        const totalAmountCents = Number(data.totalAmountCents);
        const fiiviuFeeCents = Number(data.fiiviuFeeCents);
        const providerDueCents = Number(data.providerDueCents);
        const partnerDueCents = Number(data.partnerDueCents || 0);
        const guests = Number(data.guests || 1);
        if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(totalAmountCents) ||
            !Number.isSafeInteger(fiiviuFeeCents) || !Number.isSafeInteger(providerDueCents) ||
            !Number.isSafeInteger(partnerDueCents) || amount !== totalAmountCents ||
            amount < 50 || totalAmountCents !== fiiviuFeeCents + providerDueCents + partnerDueCents ||
            !Number.isSafeInteger(guests) || guests < 1 || guests > 50 ||
            !["eur","ron","usd","gbp"].includes(currency) ||
            !/^FV-[A-F0-9]{12}$/.test(String(data.bookingId || "")) ||
            !String(data.providerRef || "").trim() ||
            !String(data.experienceId || "").trim() ||
            !/^acct_[A-Za-z0-9]+$/.test(String(data.providerConnectAccountId || ""))) {
          return json({error:"Invalid server-calculated marketplace payment"},400);
        }
        if (!Number.isInteger(amount) || amount < 50) {
          return json({error:"Invalid amount"},400);
        }

        const params=new URLSearchParams();
        params.set("amount",String(amount));
        params.set("currency",currency);
        params.set("metadata[fiiviu_checkout]","1");
        params.set("metadata[payment_model]","connect_separate_charges_transfers_v1");
        params.set("metadata[total_amount_cents]",String(totalAmountCents));
        params.set("metadata[fiiviu_fee_cents]",String(fiiviuFeeCents));
        params.set("metadata[provider_due_cents]",String(providerDueCents));
        params.set("metadata[partner_due_cents]",String(partnerDueCents));
        params.set("metadata[provider_ref]",String(data.providerRef||""));
        params.set("metadata[booking_id]",String(data.bookingId||""));
        params.set("metadata[tour_name]",String(data.tourName||data.experienceName||""));
        params.set("metadata[experience_id]",String(data.experienceId||""));
        params.set("metadata[guests]",String(data.guests||1));
        params.set("metadata[offer_id]",String(data.offerId||""));
        params.set("metadata[customer_name]",String(data.customerName||""));
        params.set("metadata[customer_email]",String(data.customerEmail||""));
        params.set("metadata[customer_note]",String(data.customerNote||"").slice(0,500));
        params.set("metadata[customer_phone]",String(data.customerPhone||""));
        params.set("metadata[customer_language]",normalizeLanguage(data.customerLanguage));
        params.set("metadata[booking_date]",String(data.bookingDate||""));
        params.set("metadata[booking_time]",String(data.bookingTime||""));
        params.set("metadata[experience_name]",String(data.experienceName||""));
        params.set("metadata[provider_name]",String(data.providerName||""));
        params.set("metadata[meeting_point_name]",String(data.meetingPointName||""));
        params.set("metadata[meeting_address]",String(data.meetingAddress||""));
        params.set("metadata[meeting_city]",String(data.meetingCity||""));
        params.set("metadata[meeting_country]",String(data.meetingCountry||""));
        params.set("metadata[meeting_instructions]",String(data.meetingInstructions||""));
        params.set("metadata[arrival_minutes_before]",String(data.arrivalMinutesBefore||""));
        params.set("metadata[meeting_latitude]",String(data.meetingLatitude||""));
        params.set("metadata[meeting_longitude]",String(data.meetingLongitude||""));
        params.set("metadata[provider_connect_account_id]",String(data.providerConnectAccountId||""));
        // Partner attribution was already validated by marketplace-entry.js.
        // Persist the verified ref in Stripe metadata so webhook settlement can
        // calculate and retain the partner commission.
        params.set("metadata[partner_ref]",String(data.partnerRef||""));
        // Snapshot an already-linked partner account so later account changes
        // cannot redirect an existing booking's commission.
        params.set("metadata[partner_connect_account_id]",String(data.partnerConnectAccountId||""));
        params.set("automatic_payment_methods[enabled]","true");

        const stripeResponse=await fetch("https://api.stripe.com/v1/payment_intents",{
          method:"POST",
          headers:{"Authorization":"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded"},
          body:params
        });
        const stripeData=await stripeResponse.json();
        if(!stripeResponse.ok){
          return json({error:stripeData?.error?.message||"Stripe error"},stripeResponse.status);
        }

        const response=json({
          clientSecret:stripeData.client_secret,
          paymentIntentId:stripeData.id,
          bookingId:String(data.bookingId),
          partnerRef:String(data.partnerRef||"")
        },200);

        return response;
      } catch (error) {
        // Never fall back to the legacy 20/80 checkout after a Connect checkout
        // error. A fallback could create a second PaymentIntent under a different
        // payment model when the original Stripe request timed out ambiguously.
        console.error("FiiViu Connect PaymentIntent creation failed", error);
        return json({error:"Stripe payment could not be created. Please retry checkout."},502);
      }
    }

    const response = await legacyWorker.fetch(request, env, ctx);

    if (request.method === "GET" && isHtmlResponse(response, url)) {
      return injectCheckoutBridge(response);
    }

    return response;
  }
};


function sanitizeSettlementError(value) {
  const message = String(value || "").trim();
  if (!message) return "";
  if (
    message.includes("escapeHtml(") ||
    message.includes("settlementErrors.map(") ||
    message.includes("'+escapeHtml(") ||
    message.includes("**Konkrete Settlement-Fehler:**") ||
    message.includes("async function loadPayoutDetails(") ||
    message.includes("document.getElementById(") ||
    message.includes("fetch(WORKER+") ||
    message.includes("const payoutBtn=") ||
    message.includes("const [statsR,histR]") ||
    message.includes("function ccStatus(")
  ) {
    return "Ungültiger gespeicherter Settlement-Fehler (alte Admin-UI-Daten).";
  }
  return message.slice(0, 1000);
}

async function handleAdminExperiences(request,env){
  if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key is not configured."},500);
  if(!isAdminRequest(request,env))return json({error:"Unauthorized"},401);
  if(!env.DB)return json({error:"D1 database not configured."},500);
  try{
    await ensureProviderRegistrationSchema(env);await ensureOffersTable(env);
    if(request.method==="GET"){
      const rows=await env.DB.prepare("SELECT o.*,p.name AS provider_name,p.active AS provider_active FROM offers o LEFT JOIN providers p ON p.provider_ref=o.provider_ref ORDER BY o.id DESC").all();
      return json({experiences:rows.results||[]});
    }
    if(request.method==="PATCH"){
      const body=await request.json().catch(()=>({})),id=Number(body.id);
      if(!Number.isInteger(id)||id<1)return json({error:"Ungültige Erlebnis-ID."},400);
      const allowed={title:"TEXT",description:"TEXT",category:"TEXT",price_cents:"INTEGER",currency:"TEXT",active:"INTEGER",approval_status:"TEXT",pay_on_site_card:"INTEGER",pay_on_site_cash:"INTEGER"};
      const sets=[],values=[];
      for(const [key] of Object.entries(allowed)){
        if(!Object.prototype.hasOwnProperty.call(body,key))continue;
        let value=body[key];
        if(key==="title"){value=String(value||"").trim();if(!value||value.length>180)return json({error:"Der Titel muss zwischen 1 und 180 Zeichen lang sein."},400);}
        if(key==="description")value=String(value||"").trim()||null;
        if(key==="category"){value=String(value||"").trim().toLowerCase();if(!value||value.length>80)return json({error:"Ungültige Kategorie."},400);}
        if(key==="price_cents"){value=Number(value);if(!Number.isSafeInteger(value)||value<0)return json({error:"Ungültiger Preis."},400);}
        if(key==="currency"){value=String(value||"").trim().toUpperCase();if(!["RON","EUR"].includes(value))return json({error:"Währung muss RON oder EUR sein."},400);}
        if(key==="active"){value=Number(value);if(![0,1].includes(value))return json({error:"Ungültiger Aktiv-Status."},400);}
        if(key==="approval_status"){value=String(value||"");if(!["pending","approved","rejected"].includes(value))return json({error:"Ungültiger Freigabestatus."},400);}if(key==="pay_on_site_card"||key==="pay_on_site_cash"){value=Number(value);if(![0,1].includes(value))return json({error:"Ungültige Vor-Ort-Zahlungsoption."},400);}
        sets.push(key+"=?");values.push(value);
      }
      if(!sets.length)return json({error:"Keine Änderungen übermittelt."},400);
      if(Object.prototype.hasOwnProperty.call(body,"approval_status")){
        const state=String(body.approval_status);
        if(state==="pending"||state==="rejected"){sets.push("active=0");}
        else if(!Object.prototype.hasOwnProperty.call(body,"active")){sets.push("active=1");}
      }
      if(Number(body.active)===1&&!Object.prototype.hasOwnProperty.call(body,"approval_status"))sets.push("approval_status='approved'");
      sets.push("updated_at=CURRENT_TIMESTAMP");values.push(id);
      const result=await env.DB.prepare("UPDATE offers SET "+sets.join(",")+" WHERE id=?").bind(...values).run();
      if(!Number(result.meta?.changes||0))return json({error:"Erlebnis nicht gefunden oder unverändert."},404);
      const experience=await env.DB.prepare("SELECT o.*,p.name AS provider_name,p.active AS provider_active FROM offers o LEFT JOIN providers p ON p.provider_ref=o.provider_ref WHERE o.id=?").bind(id).first();
      return json({success:true,experience});
    }
    return json({error:"Method Not Allowed"},405);
  }catch(error){console.error("FiiViu admin experience management failed",error);return json({error:error?.message||"Erlebnisverwaltung fehlgeschlagen."},500);}
}
async function handleAdminExperienceApprovals(request,env){
  if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key is not configured."},500);
  if(!isAdminRequest(request,env))return json({error:"Unauthorized"},401);
  if(!env.DB)return json({error:"D1 database not configured."},500);
  try{
    await ensureProviderRegistrationSchema(env);await ensureOffersTable(env);
    const columns=await env.DB.prepare("PRAGMA table_info(offers)").all();
    if(!(columns.results||[]).some(row=>String(row.name)==="pending_changes"))throw new Error("Apply the offer approval migration before using this endpoint.");
    if(request.method==="GET"){
      const rows=await env.DB.prepare("SELECT o.*,p.name AS provider_name,p.active AS provider_active FROM offers o LEFT JOIN providers p ON p.provider_ref=o.provider_ref WHERE o.approval_status='pending' OR (o.pending_changes IS NOT NULL AND o.pending_changes<>'') ORDER BY o.updated_at ASC,o.id ASC").all();
      const experiences=(rows.results||[]).map(row=>{
        let changes=null;try{changes=row.pending_changes?JSON.parse(row.pending_changes):null;}catch(_){}
        const previous={...row};delete previous.pending_changes;
        return {...row,...(changes&&typeof changes==="object"?changes:{}),previous_version:changes?previous:null,is_update:!!changes,approval_status:changes?"pending":row.approval_status};
      });
      return json({experiences});
    }
    if(request.method==="POST"){
      const body=await request.json().catch(()=>({})),id=Number(body.id),action=String(body.action||"");
      if(!Number.isInteger(id)||id<1)return json({error:"Ungültige Erlebnis-ID."},400);
      const row=await env.DB.prepare("SELECT * FROM offers WHERE id=? LIMIT 1").bind(id).first();
      if(!row)return json({error:"Erlebnis nicht gefunden."},404);
      let changes=null;try{changes=row.pending_changes?JSON.parse(row.pending_changes):null;}catch(_){}
      if(action==="approve"){
        const allowed=["title","description","price_cents","currency","meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions","arrival_minutes_before","category","image_url","gallery_urls","pay_on_site_cash","pay_on_site_card","duration"];
        const sets=[],values=[];
        if(changes&&typeof changes==="object")for(const key of allowed)if(Object.prototype.hasOwnProperty.call(changes,key)){sets.push(key+"=?");values.push(changes[key]);}
        const wasExisting=String(row.approval_status||"")==="approved";
        sets.push("approval_status='approved'","active=?","pending_changes=NULL","updated_at=CURRENT_TIMESTAMP");
        values.push(wasExisting?Number(row.active)===1?1:0:1,id);
        await env.DB.prepare("UPDATE offers SET "+sets.join(",")+" WHERE id=?").bind(...values).run();
        return json({success:true,approved:true,updated:!!changes});
      }
      if(action==="reject"){
        if(changes){
          await env.DB.prepare("UPDATE offers SET pending_changes=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
          return json({success:true,rejected:true,previous_version_kept:true});
        }
        const result=await env.DB.prepare("UPDATE offers SET approval_status='rejected',active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND approval_status='pending'").bind(id).run();
        if(!Number(result.meta?.changes||0))return json({error:"Erlebnis nicht gefunden oder bereits bearbeitet."},404);
        return json({success:true,rejected:true});
      }
      return json({error:"Unbekannte Aktion."},400);
    }
    return json({error:"Method Not Allowed"},405);
  }catch(error){console.error("FiiViu admin experience approvals failed",error);return json({error:error?.message||"Freigabeliste konnte nicht geladen werden."},500);}
}

async function handleAdminTestEmail(request, env) {
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  // The admin design-test always goes to the established FiiViu inbox.
  // Keep this test recipient independent from ADMIN_BOOKING_EMAIL so an invalid
  // booking-notification setting cannot block the test. Real booking recipients
  // and notification behavior are unchanged.
  const recipient = "info@fiiviu.ro";
  if (!env.RESEND_API_KEY) return json({ error: "RESEND_API_KEY ist nicht konfiguriert." }, 500);
  try {
    const timestamp = new Date().toISOString();
    const html = renderFiiViuBookingEmail({
      eyebrow: "Technischer E-Mail-Test",
      title: "FiiViu E-Mail-Design erfolgreich geladen",
      greeting: "Hallo!",
      intro: "Diese Testnachricht prüft das neue gemeinsame FiiViu-E-Mail-Layout und den Resend-Versandweg.",
      highlight: { label: "Versandstatus", value: "Testnachricht" },
      rows: [
        { label: "Quelle", value: "FiiViu Control Center" },
        { label: "Vorlage", value: "Gemeinsames Buchungs-E-Mail-Design" },
        { label: "Zeitpunkt", value: timestamp }
      ],
      note: "Es wurde keine Buchung angelegt oder verändert. Diese Nachricht ist ausschließlich ein technischer Darstellungstest.",
      footer: "FiiViu – technische Testnachricht"
    });
    const text = [
      "FiiViu – technischer E-Mail-Test",
      "",
      "Diese Nachricht prüft das gemeinsame FiiViu-E-Mail-Layout und den Resend-Versandweg.",
      "Quelle: FiiViu Control Center",
      "Vorlage: Gemeinsames Buchungs-E-Mail-Design",
      "Zeitpunkt: " + timestamp,
      "",
      "Es wurde keine Buchung angelegt oder verändert."
    ].join("\\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "FiiViu <noreply@fiiviu.ro>",
        to: [recipient],
        subject: "FiiViu – Test des neuen E-Mail-Designs",
        html,
        text
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("FiiViu admin test email rejected by Resend", response.status, result?.message || result?.name || "unknown error");
      return json({ error: "Resend hat den Testversand abgelehnt.", resend_status: response.status }, 502);
    }
    return json({ success: true, recipient, email_id: String(result?.id || ""), message: "Testmail mit dem gemeinsamen FiiViu-HTML-Layout wurde an Resend übergeben. Zustellung bitte im Resend-E-Mail-Verlauf prüfen." }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error("FiiViu admin test email failed", error);
    return json({ error: "Der Testversand konnte nicht abgeschlossen werden." }, 502);
  }
}
async function handleAdminProviderDirectory(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB) return json({ error: "D1 database not configured." }, 500);

  try {
    // Strictly read-only directory: validate the existing schemas, never migrate or mutate.
    await ensureProvidersTable(env);
    await ensureProviderRegistrationSchema(env);
    await ensureOffersTable(env);
    const bookingColumns = await env.DB.prepare("PRAGMA table_info(bookings)").all();
    const availableBookingColumns = new Set((bookingColumns.results || []).map(row => String(row.name || "")));
    if (!availableBookingColumns.has("provider_ref")) {
      throw new Error("Booking schema is missing provider_ref; no data was changed.");
    }

    const url = new URL(request.url);
    const providerRef = String(url.searchParams.get("ref") || "").trim();
    if (providerRef) {
      const provider = await env.DB.prepare(
        "SELECT * FROM providers WHERE provider_ref=? LIMIT 1"
      ).bind(providerRef).first();
      if (!provider) return json({ error: "Erlebnisanbieter nicht gefunden." }, 404);

      const [experiences, bookings, contracts] = await Promise.all([
        env.DB.prepare("SELECT * FROM offers WHERE provider_ref=? ORDER BY id DESC").bind(providerRef).all(),
        env.DB.prepare(`
          SELECT booking_id,experience_name,customer_name,customer_email,customer_phone,
                 customer_language,booking_date,booking_time,guests,status,payment_status,
                 currency,amount_cents,total_amount_cents,fiiviu_fee_cents,provider_due_cents,
                 payment_model,meeting_point_name,meeting_address,meeting_city,meeting_country,
                 meeting_instructions,arrival_minutes_before,partner_ref,created_at,updated_at
          FROM bookings WHERE provider_ref=?
          ORDER BY COALESCE(created_at,'') DESC,booking_id DESC
        `).bind(providerRef).all(),
        env.DB.prepare(`
          SELECT id,accepted_at,ip_address,user_agent,contract_version,contract_sha256,created_at
          FROM vendor_contract_logs WHERE provider_ref=? ORDER BY accepted_at DESC,id DESC
        `).bind(providerRef).all()
      ]);

      const bookingRows = bookings.results || [];
      const bookingValueByCurrency = bookingRows.reduce((totals, row) => {
        const currency = String(row.currency || "ron").trim().toLowerCase();
        if (!/^[a-z]{3}$/.test(currency)) return totals;
        const amount = Number(row.total_amount_cents ?? row.amount_cents ?? 0);
        totals[currency] = (totals[currency] || 0) + amount;
        return totals;
      }, {});
      return json({
        provider,
        experiences: experiences.results || [],
        bookings: bookingRows,
        contracts: contracts.results || [],
        metrics: {
          experienceCount: (experiences.results || []).length,
          bookingCount: bookingRows.length,
          paidBookingCount: bookingRows.filter(row => row.payment_status === "paid").length,
          bookingValueByCurrency
        }
      }, 200, { "Cache-Control": "no-store" });
    }

    const [providerRows, experienceRows, bookingRows] = await Promise.all([
      env.DB.prepare("SELECT * FROM providers ORDER BY created_at DESC,id DESC").all(),
      env.DB.prepare("SELECT provider_ref,COUNT(*) AS total, SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) AS active_count FROM offers GROUP BY provider_ref").all(),
      env.DB.prepare(`
        SELECT provider_ref,COUNT(*) AS total,
               SUM(CASE WHEN payment_status='paid' OR status='confirmed' THEN 1 ELSE 0 END) AS paid_or_confirmed,
               SUM(CASE WHEN payment_status='paid' THEN 1 ELSE 0 END) AS paid_count,
               lower(COALESCE(NULLIF(currency,''),'ron')) AS currency,
               SUM(COALESCE(total_amount_cents,amount_cents,0)) AS booking_value_cents
        FROM bookings WHERE provider_ref IS NOT NULL AND trim(provider_ref)<>''
        GROUP BY provider_ref,lower(COALESCE(NULLIF(currency,''),'ron'))
      `).all()
    ]);
    const experienceByProvider = new Map((experienceRows.results || []).map(row => [String(row.provider_ref || ""), row]));
    const bookingByProvider = new Map();
    for (const row of bookingRows.results || []) {
      const ref = String(row.provider_ref || "");
      if (!bookingByProvider.has(ref)) bookingByProvider.set(ref, { total: 0, paidCount: 0, valueByCurrency: {} });
      const item = bookingByProvider.get(ref);
      item.total += Number(row.total || 0);
      item.paidCount += Number(row.paid_count || 0);
      const currency = String(row.currency || "ron");
      item.valueByCurrency[currency] = Number(row.booking_value_cents || 0);
    }
    const providers = (providerRows.results || []).map(provider => {
      const ref = String(provider.provider_ref || "");
      const experiences = experienceByProvider.get(ref) || {};
      const bookings = bookingByProvider.get(ref) || { total: 0, paidCount: 0, valueByCurrency: {} };
      return {
        ...provider,
        experience_count: Number(experiences.total || 0),
        active_experience_count: Number(experiences.active_count || 0),
        booking_count: bookings.total,
        paid_booking_count: bookings.paidCount,
        booking_value_by_currency: bookings.valueByCurrency
      };
    });
    return json({ providers, total: providers.length }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error("FiiViu admin provider directory failed", error);
    return json({ error: error?.message || "Erlebnisanbieter konnten nicht geladen werden." }, 500);
  }
}

async function handleAdminBookings(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB) return json({ error: "D1 database not configured." }, 500);

  try {
    // Read-only booking history and email status.
    const url = new URL(request.url);
    const page = Math.max(1, Math.min(1000000, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1));
    const pageSize = Math.max(10, Math.min(100, Number.parseInt(url.searchParams.get("pageSize") || "50", 10) || 50));
    const offset = (page - 1) * pageSize;
    const search = String(url.searchParams.get("q") || "").trim().slice(0, 160);
    const from = String(url.searchParams.get("from") || "").trim();
    const to = String(url.searchParams.get("to") || "").trim();
    const status = String(url.searchParams.get("status") || "").trim().slice(0, 40);
    const paymentStatus = String(url.searchParams.get("payment_status") || "").trim().slice(0, 40);
    const clauses = [];
    const values = [];

    if (search) {
      clauses.push("(lower(coalesce(booking_id,'')) LIKE ? OR lower(coalesce(experience_name,'')) LIKE ? OR lower(coalesce(customer_name,'')) LIKE ? OR lower(coalesce(customer_email,'')) LIKE ?)");
      const term = "%" + search.toLowerCase() + "%";
      values.push(term, term, term, term);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      clauses.push("date(created_at) >= date(?)");
      values.push(from);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      clauses.push("date(created_at) <= date(?)");
      values.push(to);
    }
    if (status) {
      clauses.push("status = ?");
      values.push(status);
    }
    if (paymentStatus) {
      clauses.push("payment_status = ?");
      values.push(paymentStatus);
    }

    const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
    const countRow = await env.DB.prepare("SELECT COUNT(*) AS total FROM bookings" + where).bind(...values).first();
    const total = Number(countRow?.total || 0);
    const rows = await env.DB.prepare(`
      SELECT booking_id,experience_name,booking_date,booking_time,guests,
             status,payment_status,amount_cents,currency,customer_name,
             customer_email,created_at,confirmation_email_sent_at,confirmation_email_error,
             provider_notification_email_sent_at,provider_notification_email_error,
             admin_notification_email_sent_at,admin_notification_email_error
      FROM bookings${where}
      ORDER BY COALESCE(created_at,'') DESC, booking_id DESC
      LIMIT ? OFFSET ?
    `).bind(...values, pageSize, offset).all();

    return json({
      bookings: rows.results || [],
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      hasPrevious: page > 1,
      hasNext: offset + (rows.results || []).length < total
    });
  } catch (error) {
    console.error("FiiViu admin bookings failed", error);
    return json({ error: error?.message || "Bookings could not be loaded." }, 500);
  }
}

async function handleAdminControlCenter(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB) return json({ error: "D1 database not configured." }, 500);

  const today = new Date().toISOString().slice(0, 10);
  const result = {
    generatedAt: new Date().toISOString(),
    today: { bookings: 0, revenueCents: 0, revenueByCurrency: {}, openPayoutsCents: 0, cancellations: 0, failedPayments: 0, failedEmails: 0, newProviders: 0, providersWithProblems: 0 },
    system: { stripe: false, email: false, d1: false, worker: true, lastSuccessfulBooking: null, lastWebhook: null, lastPayout: null },
    providerProblems: []
  };

  // These checks are independent: a D1 query failure must not hide Stripe or email configuration.
  result.system.email = Boolean(env.RESEND_API_KEY || env.EMAIL || env.EMAILJS_PRIVATE_KEY);
  if (env.STRIPE_SECRET_KEY) {
    try {
      const stripeHealth = await stripeGet(env, "/v1/balance");
      result.system.stripe = Boolean(stripeHealth && stripeHealth.object === "balance");
    } catch (error) {
      console.error("FiiViu admin Stripe health check failed", error);
      result.system.stripe = false;
    }
  }

  try {
    await ensureBookingColumns(env);
    await ensureProvidersTable(env);
    await ensureBookingSettlementsTable(env);

    const bookingRows = await env.DB.prepare(
      "SELECT booking_id,status,payment_status,amount_cents,currency,created_at,updated_at,confirmation_email_sent_at,confirmation_email_error,experience_name,provider_connect_account_id FROM bookings"
    ).all();
    const bookings = bookingRows.results || [];
    const todayBookings = bookings.filter(b => String(b.created_at || "").slice(0,10) === today);
    result.today.bookings = todayBookings.length;
    // Never add minor-unit amounts across different currencies. Keep each
    // original Stripe payment currency intact for the admin dashboard.
    result.today.revenueByCurrency = todayBookings
      .filter(b => b.payment_status === "paid" || b.status === "confirmed")
      .reduce((totals,b) => {
        const currency = String(b.currency || "eur").trim().toLowerCase();
        if (!/^[a-z]{3}$/.test(currency)) return totals;
        totals[currency] = (totals[currency] || 0) + Number(b.amount_cents || 0);
        return totals;
      }, {});
    // Backwards-compatible single-currency field: it represents EUR only,
    // never a mixed-currency total.
    result.today.revenueCents = Number(result.today.revenueByCurrency.eur || 0);
    result.today.cancellations = todayBookings.filter(b => ["cancelled","refunded"].includes(String(b.status))).length;
    result.today.failedPayments = todayBookings.filter(b => b.payment_status === "failed").length;
    result.today.failedEmails = todayBookings.filter(b => Boolean(b.confirmation_email_error) && !b.confirmation_email_sent_at).length;

    const providerRows = await env.DB.prepare(
      "SELECT id,provider_ref,name,connect_account_id,contact_email,active,created_at FROM providers ORDER BY created_at DESC,id DESC"
    ).all();
    const providers = providerRows.results || [];
    result.today.newProviders = providers.filter(p => String(p.created_at || "").slice(0,10) === today).length;

    // FiiViu's active payment model has no provider settlements:
    // customers pay the 20% online deposit to FiiViu and the remaining 80%
    // directly to the provider at the venue. Legacy Connect settlement rows
    // are intentionally retained for audit, but are not actionable payouts.
    result.today.openPayoutsCents = 0;

    const problems = [];
    for (const p of providers) {
      const inactive = Number(p.active) !== 1;
      const missingEmail = !String(p.contact_email || "").trim();
      if (inactive || missingEmail) {
        problems.push({
          providerRef: p.provider_ref,
          name: p.name,
          issues: [
            ...(missingEmail ? ["E-Mail fehlt"] : []),
            ...(inactive ? ["inaktiv"] : [])
          ],
          pendingSettlements: 0,
          settlementErrors: []
        });
      }
    }
    result.providerProblems = problems;
    result.today.providersWithProblems = problems.length;

    const lastBooking = bookings
      .filter(b => b.payment_status === "paid" || b.status === "confirmed")
      .sort((a,b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0];
    if (lastBooking) result.system.lastSuccessfulBooking = {
      id: lastBooking.booking_id, experience: lastBooking.experience_name, at: lastBooking.created_at
    };

    try {
      const webhooks = await env.DB.prepare(
        "SELECT event_type,created_at FROM stripe_webhook_events ORDER BY id DESC LIMIT 1"
      ).all();
      const webhook = webhooks.results?.[0];
      if (webhook) result.system.lastWebhook = {
        event: webhook.event_type, at: webhook.created_at, success: true
      };
    } catch (error) {
      // Webhook history is optional for the core D1 health check.
      console.warn("FiiViu admin webhook history unavailable", error);
    }

    result.system.d1 = true;
    return json(result);
  } catch (error) {
    console.error("FiiViu admin control center D1 check failed", error);
    return json({ ...result, error: error?.message || "Kontrollzentrum konnte nicht geladen werden." }, 500);
  }
}

async function handleAdminResendConfirmation(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) {
    return json({ error: "Admin key is not configured." }, 500);
  }

  const authorization = String(request.headers.get("Authorization") || "").trim();
  const expected = "Bearer " + String(env.ADMIN_PAYOUT_KEY).trim();

  if (!authorization || authorization !== expected) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    await ensureBookingColumns(env);

    const url = new URL(request.url);
    const bookingId = String(url.searchParams.get("booking_id") || "").trim();

    if (!bookingId) {
      return json({ error: "booking_id is required." }, 400);
    }

    const booking = await env.DB
      .prepare("SELECT * FROM bookings WHERE booking_id=? LIMIT 1")
      .bind(bookingId)
      .first();

    if (!booking) {
      return json({ error: "Booking not found." }, 404);
    }

    if (!booking.customer_email) {
      return json({ error: "No customer email is stored for this booking." }, 409);
    }

    await sendConfirmationWithRetry(env, booking);

    await env.DB
      .prepare(
        "UPDATE bookings SET confirmation_email_sent_at=CURRENT_TIMESTAMP,confirmation_email_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
      )
      .bind(bookingId)
      .run();

    return json({
      success: true,
      booking_id: bookingId,
      email: booking.customer_email,
      message: "Confirmation email sent."
    });
  } catch (error) {
    console.error("FiiViu admin confirmation resend failed", error);

    try {
      const url = new URL(request.url);
      const bookingId = String(url.searchParams.get("booking_id") || "").trim();
      if (bookingId) {
        await env.DB
          .prepare(
            "UPDATE bookings SET confirmation_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
          )
          .bind(String(error?.message || error).slice(0, 1000), bookingId)
          .run();
      }
    } catch (_) {}

    return json(
      { error: error?.message || "Confirmation email resend failed." },
      500
    );
  }
}

async function handleBookingAccess(request, env) {
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405);

  if (!env.DB) return json({ error: "Booking service is not configured." }, 500);

  try {
    const url = new URL(request.url);
    const bookingId = String(url.searchParams.get("id") || "").trim();
    const token = String(url.searchParams.get("token") || "").trim();

    if (!bookingId || !token || token.length < 32) {
      return json({ error: "Invalid booking access." }, 403);
    }

    await ensureBookingColumns(env);

    const booking = await env.DB.prepare(`
      SELECT
        booking_id,
        customer_language,
        experience_name,
        booking_date,
        booking_time,
        b.guests,
        b.meeting_point_name,
        b.meeting_address,
        b.meeting_city,
        b.meeting_country,
        b.meeting_instructions,
        b.arrival_minutes_before,
        b.meeting_latitude,
        b.meeting_longitude,
        b.status,
        b.payment_status,
        b.payment_model,
        b.currency,
        b.amount_cents,
        b.total_amount_cents,
        b.fiiviu_fee_cents,
        b.provider_due_cents,
        b.proof_token,
        o.pay_on_site_cash,
        o.pay_on_site_card
      FROM bookings b
      LEFT JOIN offers o ON o.id=b.offer_id
      WHERE booking_id=? AND booking_access_token=?
      LIMIT 1
    `).bind(bookingId, token).first();

    if (!booking) {
      return json({ error: "Booking not found." }, 404);
    }

    if (String(booking.payment_model || "") === "fiiviu_fee_20_direct_80" &&
        String(booking.payment_status || "") === "paid" && String(booking.status || "") === "confirmed" &&
        !String(booking.proof_token || "").trim()) {
      const proofToken = providerRandomHex(32);
      await env.DB.prepare("UPDATE bookings SET proof_token=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND (proof_token IS NULL OR proof_token='')")
        .bind(proofToken, bookingId).run();
      const refreshed = await env.DB.prepare("SELECT proof_token FROM bookings WHERE booking_id=? LIMIT 1").bind(bookingId).first();
      booking.proof_token = refreshed?.proof_token || "";
    }

    const proofEligible = String(booking.payment_model || "") === "fiiviu_fee_20_direct_80" &&
      String(booking.payment_status || "") === "paid" && String(booking.status || "") === "confirmed" &&
      String(booking.proof_token || "").length >= 48;
    const proofUrl = proofEligible
      ? new URL("/booking-verification.html?token=" + encodeURIComponent(booking.proof_token), request.url).toString()
      : null;
    delete booking.proof_token;
    return json({ success: true, booking: { ...booking, proof_url: proofUrl } }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error("FiiViu booking access failed", error);
    return json({ error: error?.message || "Booking could not be loaded." }, 500);
  }
}

async function handleBookingProof(request, env) {
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405, { "Cache-Control": "no-store" });
  if (!env.DB) return json({ valid: false, error: "Prüfung derzeit nicht verfügbar." }, 503, { "Cache-Control": "no-store" });
  const url = new URL(request.url);
  const token = String(url.searchParams.get("token") || "").trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) return json({ valid: false, error: "Ungültiger Zahlungsnachweis." }, 400, { "Cache-Control": "no-store" });
  try {
    const booking = await env.DB.prepare(
      "SELECT booking_id,experience_name,booking_date,booking_time,guests,status,payment_status,payment_model,currency,amount_cents,total_amount_cents,fiiviu_fee_cents,provider_due_cents,payment_intent_id FROM bookings WHERE proof_token=? LIMIT 1"
    ).bind(token).first();
    if (!booking) return json({ valid: false, error: "Zahlungsnachweis nicht gefunden." }, 404, { "Cache-Control": "no-store" });
    if (String(booking.payment_model || "") !== "fiiviu_fee_20_direct_80" ||
        String(booking.status || "") !== "confirmed" || String(booking.payment_status || "") !== "paid" ||
        !booking.payment_intent_id) {
      return json({ valid: false, error: "Diese Buchung ist storniert oder die Anzahlung ist nicht mehr gültig." }, 200, { "Cache-Control": "no-store" });
    }
    // payment_status becomes "paid" only after finalizePaidBooking has verified
    // a succeeded PaymentIntent. Signed Stripe refund webhooks revoke it below.
    const expectedAmount = Number(booking.amount_cents || 0);
    if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0 ||
        Number(booking.fiiviu_fee_cents || expectedAmount) !== expectedAmount ||
        Number(booking.total_amount_cents || 0) < expectedAmount ||
        Number(booking.provider_due_cents || 0) !== Number(booking.total_amount_cents || 0) - expectedAmount) {
      return json({ valid: false, error: "Die Online-Anzahlung konnte nicht als gültig bestätigt werden." }, 200, { "Cache-Control": "no-store" });
    }
    return json({ valid: true, booking: {
      booking_id: booking.booking_id,
      experience_name: booking.experience_name,
      booking_date: booking.booking_date,
      booking_time: booking.booking_time,
      guests: booking.guests,
      currency: booking.currency,
      total_amount_cents: booking.total_amount_cents,
      deposit_amount_cents: expectedAmount,
      remaining_amount_cents: booking.provider_due_cents
    } }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error("FiiViu booking proof verification failed", error);
    return json({ valid: false, error: "Zahlungsnachweis konnte nicht geprüft werden." }, 503, { "Cache-Control": "no-store" });
  }
}

async function handleCancellation(request, env) {
  const origin = String(request.headers.get("Origin") || "").trim();
  const allowedOrigins = new Set([
    String(env.PUBLIC_APP_URL || "https://fiiviu.ro").replace(/\/$/, ""),
    "https://fiiviu.ro",
    "https://www.fiiviu.ro",
  ]);
  const corsHeaders = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
  if (origin && allowedOrigins.has(origin)) corsHeaders["Access-Control-Allow-Origin"] = origin;

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  const url = new URL(request.url);
  const token = String(url.searchParams.get("token") || "").trim();
  if (!token || token.length < 32) {
    return json(
      { error: "Ungültiger Stornierungslink." },
      400,
      corsHeaders
    );
  }

  if (!env.DB || !env.STRIPE_SECRET_KEY) {
    return json(
      { error: "Cancellation service is not configured." },
      500,
      corsHeaders
    );
  }

  try {
    await ensureBookingColumns(env);

    const booking = await env.DB
      .prepare("SELECT * FROM bookings WHERE cancellation_token=? LIMIT 1")
      .bind(token)
      .first();

    if (!booking) {
      return json(
        { error: "Buchung nicht gefunden." },
        404,
        corsHeaders
      );
    }

    if (request.method === "GET") {
      return json(
        buildCancellationView(booking),
        200,
        corsHeaders
      );
    }

    if (request.method !== "POST") {
      return json(
        { error: "Method Not Allowed" },
        405,
        corsHeaders
      );
    }

    if (String(booking.status || "") === "cancelled") {
      const notificationStatus = await sendCancellationNotifications(env, booking);
      return json(
        {
          success: true,
          status: "cancelled",
          message: "Diese Buchung wurde bereits storniert.",
          notifications: notificationStatus
        },
        200,
        corsHeaders
      );
    }

    if (
      String(booking.status || "") !== "confirmed" ||
      String(booking.payment_status || "") !== "paid"
    ) {
      return json(
        {
          error: "Diese Buchung kann nicht mehr storniert werden."
        },
        409,
        corsHeaders
      );
    }

    const cancellation = getCancellationState(booking);

    const paymentModel=String(booking.payment_model||"legacy_connect");
    const directPaymentModel=["fiiviu_fee_20_direct_80","connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(paymentModel);
    if (["connect_direct_charge_v1","connect_sct_held_v2"].includes(paymentModel) && !cancellation.allowed) {
      return json({error:"Diese Stornierung liegt außerhalb der kostenlosen 24-Stunden-Frist und muss manuell geprüft werden.",manual_review_required:true,cancellation_deadline:cancellation.deadline},409,corsHeaders);
    }
    if (!cancellation.canCancel || (!cancellation.allowed && !directPaymentModel)) {
      return json(
        {
          error: "Das Erlebnis hat bereits begonnen; die Buchung kann nicht mehr online storniert werden.",
          cancellation_deadline: cancellation.deadline
        },
        409,
        corsHeaders
      );
    }

    const lock = await env.DB
      .prepare(
        "UPDATE bookings SET status='cancellation_processing', updated_at=CURRENT_TIMESTAMP WHERE cancellation_token=? AND status='confirmed' AND payment_status IN ('paid','partially_refunded')"
      )
      .bind(token)
      .run();

    if (Number(lock.meta?.changes || 0) !== 1) {
      return json(
        {
          error: "Die Stornierung wird bereits bearbeitet."
        },
        409,
        corsHeaders
      );
    }

    try {
      if(paymentModel==="connect_direct_charge_v1"&&cancellation.allowed){
        await ensureDirectChargeLedgerTable(env);
        const ledger=await env.DB.prepare("SELECT booking_id FROM marketplace_direct_charge_bookings WHERE booking_id=? AND payment_intent_id=? LIMIT 1")
          .bind(String(booking.booking_id||""),String(booking.payment_intent_id||"")).first();
        if(!ledger)throw new Error("Direct-charge refund blocked: its financial ledger entry is missing.");
      }
      const refund = cancellation.allowed
        ? (paymentModel==="connect_direct_charge_v1"
          ? await refundProviderDirectChargePaymentIntent(env,{providerAccountId:String(booking.provider_connect_account_id||""),paymentIntentId:booking.payment_intent_id,idempotencyKey:token})
          : await stripeRefundPaymentIntent(env, booking.payment_intent_id, token))
        : null;
      const refundStatus=String(refund?.status||"").toLowerCase();
      if(refund&&["failed","canceled"].includes(refundStatus))throw new Error("Stripe konnte die Rückerstattung nicht ausführen.");
      const refundSucceeded=Boolean(refund&&refundStatus==="succeeded");
      const refundPending=Boolean(refund&&!refundSucceeded);

      await env.DB
        .prepare(
          "UPDATE bookings SET status='cancelled', payment_status=?, cancelled_at=CURRENT_TIMESTAMP, cancellation_refund_id=?, cancellation_reason='customer', updated_at=CURRENT_TIMESTAMP WHERE cancellation_token=? AND status='cancellation_processing'"
        )
        .bind(refundSucceeded ? "refunded" : (refundPending ? "refund_pending" : (String(booking.payment_status||"")==="partially_refunded"?"partially_refunded":"paid")), refund?.id || null, token)
        .run();
      if(refund&&paymentModel==="connect_direct_charge_v1"){
        await markDirectChargeLedgerRefund(env,booking,refund);
      }

      if(["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(paymentModel)){
        await env.DB.prepare("UPDATE marketplace_payment_allocations SET completion_status='cancelled',payout_status='held',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?").bind(booking.booking_id).run();
      }
      const fullyPaidOnlineModel=["connect_separate_charges_transfers_v1","connect_sct_held_v2","connect_direct_charge_v1"].includes(paymentModel);
      const cancelledBooking = await env.DB
        .prepare("SELECT * FROM bookings WHERE cancellation_token=? LIMIT 1")
        .bind(token)
        .first();

      const notificationStatus = await sendCancellationNotifications(
        env,
        cancelledBooking || { ...booking, status: "cancelled", payment_status: refundSucceeded ? "refunded" : (refundPending ? "refund_pending" : "paid"), cancellation_refund_id: refund?.id || null }
      );

      return json(
        {
          success: true,
          status: "cancelled",
          refunded: refundSucceeded,
          refund_pending: refundPending,
          refund_id: refund?.id || null,
          message: refundSucceeded
            ? (fullyPaidOnlineModel
              ? "Deine Buchung wurde storniert. Der vollständig online bezahlte Betrag wurde von Stripe zur Rückerstattung bestätigt."
              : "Deine Buchung wurde storniert. Die Onlinegebühr wurde von Stripe zur Rückerstattung bestätigt.")
            : refundPending
              ? "Deine Buchung wurde storniert. Die Rückerstattung wurde bei Stripe angefordert und wird noch verarbeitet."
            : (fullyPaidOnlineModel
              ? "Deine Buchung wurde storniert. Da die Stornierung weniger als 24 Stunden vor Beginn erfolgt, wird der online bezahlte Gesamtbetrag nicht automatisch erstattet."
              : "Deine Buchung wurde storniert. Da die Stornierung weniger als 24 Stunden vor Beginn erfolgt, bleibt die Onlinegebühr bei FiiViu."),
          notifications: notificationStatus
        },
        200,
        corsHeaders
      );
    } catch (error) {
      await env.DB
        .prepare(
          "UPDATE bookings SET status='confirmed', updated_at=CURRENT_TIMESTAMP WHERE cancellation_token=? AND status='cancellation_processing'"
        )
        .bind(token)
        .run();

      throw error;
    }
  } catch (error) {
    console.error("FiiViu cancellation failed", error);

    return json(
      {
        error: error?.message || "Stornierung fehlgeschlagen."
      },
      500,
      corsHeaders
    );
  }
}

async function handleProviderCancellation(request, env) {
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB || !env.STRIPE_SECRET_KEY) return json({ error: "Cancellation service is not configured." }, 500);
  const providerRef = await providerRefFromSession(request, env);
  if (!providerRef) return json({ error: "Unauthorized provider credentials" }, 401);
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: "Invalid JSON payload" }, 400); }
  const bookingId = String(body?.bookingId || "").trim();
  if (!bookingId) return json({ error: "bookingId is required." }, 400);
  try {
    const provider = await env.DB.prepare("SELECT provider_ref,name,connect_account_id FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    if (!provider) return json({ error: "Veranstalter nicht gefunden." }, 404);
    const booking = await env.DB.prepare("SELECT * FROM bookings WHERE booking_id=? LIMIT 1").bind(bookingId).first();
    if (!booking) return json({ error: "Buchung nicht gefunden." }, 404);
    const bookingProviderRef = String(booking.provider_ref || "").trim();
    const sameProviderRef = Boolean(bookingProviderRef && bookingProviderRef === String(provider.provider_ref || "").trim());
    const bookingProviderName = String(booking.provider_name || "").trim().toLowerCase();
    const authenticatedProviderName = String(provider.name || "").trim().toLowerCase();
    const bookingConnectAccount = String(booking.provider_connect_account_id || "").trim();
    const authenticatedConnectAccount = String(provider.connect_account_id || "").trim();
    const sameProviderName = Boolean(bookingProviderName && authenticatedProviderName && bookingProviderName === authenticatedProviderName);
    const sameConnectAccount = Boolean(bookingConnectAccount && authenticatedConnectAccount && bookingConnectAccount === authenticatedConnectAccount);
    if (bookingProviderRef ? !sameProviderRef : (!sameProviderName && !sameConnectAccount)) {
      return json({ error: "Diese Buchung gehört nicht zu deinem Anbieter-Konto." }, 403);
    }
    if (String(booking.status || "") === "cancelled" && String(booking.cancellation_reason || "") === "provider") {
      return json({ success: true, status: "cancelled", refunded: String(booking.payment_status||"")==="refunded", refund_pending: String(booking.payment_status||"")==="refund_pending", refund_id: booking.cancellation_refund_id || null });
    }
    if (String(booking.status || "") !== "confirmed" || !["paid","partially_refunded"].includes(String(booking.payment_status || ""))) {
      return json({ error: "Diese Buchung kann nicht mehr storniert werden." }, 409);
    }
    const lock = await env.DB.prepare("UPDATE bookings SET status='cancellation_processing',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='confirmed' AND payment_status IN ('paid','partially_refunded')").bind(bookingId).run();
    if (Number(lock.meta?.changes || 0) !== 1) return json({ error: "Die Stornierung wird bereits bearbeitet." }, 409);
    try {
      if(String(booking.payment_model||"")==="connect_direct_charge_v1"){
        await ensureDirectChargeLedgerTable(env);
        const ledger=await env.DB.prepare("SELECT booking_id FROM marketplace_direct_charge_bookings WHERE booking_id=? AND payment_intent_id=? LIMIT 1")
          .bind(String(booking.booking_id||""),String(booking.payment_intent_id||"")).first();
        if(!ledger)throw new Error("Direct-charge refund blocked: its financial ledger entry is missing.");
      }
      const refund = String(booking.payment_model||"")==="connect_direct_charge_v1"
        ? await refundProviderDirectChargePaymentIntent(env,{providerAccountId:String(booking.provider_connect_account_id||""),paymentIntentId:booking.payment_intent_id,idempotencyKey:"provider-cancel-"+booking.booking_id})
        : await stripeRefundPaymentIntent(env, booking.payment_intent_id, "provider-cancel-" + booking.booking_id);
      const refundStatus=String(refund.status||"").toLowerCase();
      if(["failed","canceled",""].includes(refundStatus))throw new Error("Stripe konnte die Rückerstattung nicht ausführen.");
      const refundSucceeded=refundStatus==="succeeded";
      const refundPending=!refundSucceeded;
      await env.DB.prepare("UPDATE bookings SET status='cancelled',payment_status=?,cancelled_at=CURRENT_TIMESTAMP,cancellation_refund_id=?,cancellation_reason='provider',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='cancellation_processing'")
        .bind(refundSucceeded?"refunded":"refund_pending",refund.id,bookingId).run();
      if(String(booking.payment_model||"")==="connect_direct_charge_v1"){
        await markDirectChargeLedgerRefund(env,booking,refund);
      }
      if(["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(String(booking.payment_model||"")))await env.DB.prepare("UPDATE marketplace_payment_allocations SET completion_status='cancelled',payout_status='held',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?").bind(bookingId).run();
      const cancelledBooking = await env.DB.prepare("SELECT * FROM bookings WHERE booking_id=? LIMIT 1").bind(bookingId).first();
      const notifications = await sendCancellationNotifications(env, cancelledBooking || { ...booking, status: "cancelled", payment_status: refundSucceeded?"refunded":"refund_pending", cancellation_refund_id: refund.id });
      return json({ success: true, status: "cancelled", refunded: refundSucceeded, refund_pending: refundPending, refund_id: refund.id,
        message: refundSucceeded
          ? (["connect_separate_charges_transfers_v1","connect_sct_held_v2","connect_direct_charge_v1"].includes(String(booking.payment_model||"")) ? "Anbieter-Stornierung: Der vollständige online bezahlte Betrag wurde von Stripe zur Rückerstattung bestätigt." : "Anbieter-Stornierung: Die Onlinegebühr wurde von Stripe zur Rückerstattung bestätigt.")
          : "Anbieter-Stornierung: Die Rückerstattung wurde bei Stripe angefordert und wird noch verarbeitet.", notifications });
    } catch (error) {
      await env.DB.prepare("UPDATE bookings SET status='confirmed',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='cancellation_processing'").bind(bookingId).run();
      throw error;
    }
  } catch (error) {
    console.error("FiiViu provider cancellation failed", error);
    return json({ error: error?.message || "Stornierung durch Anbieter fehlgeschlagen." }, 500);
  }
}

function buildCancellationView(booking) {
  const cancellation = getCancellationState(booking);
  const paymentModel=String(booking.payment_model||"legacy_connect");
  const directPaymentModel=paymentModel==="fiiviu_fee_20_direct_80";
  const fullValueConnectPayment=["connect_separate_charges_transfers_v1","connect_sct_held_v2","connect_direct_charge_v1"].includes(paymentModel);
  const fullOnlinePaymentModel=directPaymentModel||fullValueConnectPayment;
  const directChargePaymentModel=["connect_direct_charge_v1","connect_sct_held_v2"].includes(paymentModel);
  const policyText = directChargePaymentModel
    ? cancellation.allowed
      ? "Wenn du mindestens 24 Stunden vor Beginn stornierst, wird der vollständig online bezahlte Betrag erstattet. Bei einer späteren Stornierung gibt es keine automatische Erstattung; der Fall muss manuell geprüft werden."
      : cancellation.canCancel
        ? "Die kostenlose 24-Stunden-Frist ist abgelaufen. Eine automatische Erstattung ist nicht verfügbar; bitte kontaktiere FiiViu für eine manuelle Prüfung."
        : "Das Erlebnis hat bereits begonnen; eine Online-Stornierung ist nicht mehr möglich."
    : fullValueConnectPayment
      ? cancellation.allowed
        ? "Wenn du mindestens 24 Stunden vor Beginn stornierst, wird der online bezahlte Gesamtbetrag vollständig erstattet. Bei späterer Stornierung erfolgt keine automatische Erstattung."
        : cancellation.canCancel
          ? "Du kannst noch stornieren, aber bei weniger als 24 Stunden vor Beginn erfolgt keine automatische Erstattung des online bezahlten Gesamtbetrags."
          : "Das Erlebnis hat bereits begonnen; eine Online-Stornierung ist nicht mehr möglich."
      : directPaymentModel
      ? cancellation.allowed
        ? "Wenn du mindestens 24 Stunden vor Beginn stornierst, wird die online bezahlte Gebühr von 20 % vollständig erstattet. Bei späterer Stornierung bleibt sie bei FiiViu."
        : cancellation.canCancel
          ? "Du kannst noch stornieren, aber bei weniger als 24 Stunden vor Beginn wird die online bezahlte Gebühr von 20 % nicht erstattet."
          : "Das Erlebnis hat bereits begonnen; eine Online-Stornierung ist nicht mehr möglich."
      : cancellation.allowed
        ? "Kostenlose Stornierung bis " + CANCELLATION_HOURS + " Stunden vor Beginn."
        : "Die kostenlose Stornierungsfrist ist abgelaufen.";

  return {
    booking_id: booking.booking_id,
    language: String(booking.customer_language || "de").slice(0, 2).toLowerCase(),
    tour_title: booking.experience_name || "",
    booking_date: booking.booking_date || "",
    booking_time: booking.booking_time || "",
    guests: Number(booking.guests || 1),
    total_price: Number(booking.total_amount_cents || booking.amount_cents || 0) / 100 + " " + String(booking.currency || "eur").toUpperCase(),
    paid_online: Number(fullValueConnectPayment ? booking.amount_cents : (booking.fiiviu_fee_cents || booking.amount_cents || 0)) / 100 + " " + String(booking.currency || "eur").toUpperCase(),
    due_to_provider: Number(fullValueConnectPayment ? 0 : (booking.provider_due_cents || 0)) / 100 + " " + String(booking.currency || "eur").toUpperCase(),
    payment_model: String(booking.payment_model || "legacy_connect"),
    status: booking.status,
    allowed: cancellation.allowed,
    can_cancel: directChargePaymentModel ? cancellation.allowed : (fullOnlinePaymentModel ? cancellation.canCancel : cancellation.allowed),
    manual_review_required: directChargePaymentModel && cancellation.canCancel && !cancellation.allowed,
    cancellation_deadline: cancellation.deadline,
    cancellation_hours: CANCELLATION_HOURS,
    policy_text: policyText
  };
}

function getCancellationState(booking) {
  const start = parseBookingDateTime(
    booking.booking_date,
    booking.booking_time,
    booking.customer_language
  );

  if (!start) {
    return {
      allowed: false,
      deadline: null
    };
  }

  // The policy is an exact 24-hour window before the actual local
  // experience start, converted to an absolute instant. This keeps the
  // calculation correct across Europe/Bucharest DST changes.
  const deadlineMs =
    start.getTime() - CANCELLATION_HOURS * 60 * 60 * 1000;

  const now = Date.now();
  return {
    allowed: now <= deadlineMs,
    canCancel: now < start.getTime(),
    deadline: new Date(deadlineMs).toISOString()
  };
}

function parseBookingDateTime(dateValue, timeValue, language) {
  const rawDate = String(dateValue || "").trim();
  const rawTime = String(timeValue || "").trim();

  if (!rawDate || !rawTime) return null;

  // Accept both the canonical stored date and legacy/localized booking
  // values. Existing bookings may contain DD.MM.YYYY or DD/MM/YYYY.
  let normalizedDate = "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    normalizedDate = rawDate;
  } else {
    const match = rawDate.match(/^(\d{1,2})[.\\/-](\d{1,2})[.\\/-](\d{4})$/);
    if (!match) {
      // Also accept an ISO datetime accidentally persisted in the date field.
      const isoDate = rawDate.match(/^(\d{4}-\d{2}-\d{2})[T ]/);
      if (!isoDate) return null;
      normalizedDate = isoDate[1];
    } else {
      const first = Number(match[1]);
      const second = Number(match[2]);
      const year = Number(match[3]);
      const lang = String(language || "").slice(0, 2).toLowerCase();

      let day;
      let month;
      if (lang === "en") {
        month = first;
        day = second;
      } else if (lang === "de" || lang === "ro") {
        day = first;
        month = second;
      } else if (first > 12) {
        day = first;
        month = second;
      } else if (second > 12) {
        day = second;
        month = first;
      } else {
        // Ambiguous legacy values default to the site's established
        // European format rather than silently swapping the date.
        day = first;
        month = second;
      }

      normalizedDate =
        year + "-" +
        String(month).padStart(2, "0") + "-" +
        String(day).padStart(2, "0");
    }
  }

  // Strip harmless legacy suffixes and normalize 18.00 -> 18:00.
  let normalizedTime = rawTime
    .replace(/\s*(?:Uhr|o'?clock)\s*$/i, "")
    .trim()
    .replace(/^(\d{1,2})[.]([0-5]\d)$/, "$1:$2");

  // If the time was stored as part of an ISO datetime, extract the clock.
  const isoTime = normalizedTime.match(/(?:T|\s)(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/);
  if (isoTime) {
    normalizedTime = isoTime[1] + ":" + isoTime[2];
  }

  let hour;
  let minute;

  const ampm = normalizedTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampm) {
    hour = Number(ampm[1]);
    minute = Number(ampm[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const period = ampm[3].toUpperCase();
    if (period === "AM") hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else {
    const timeMatch = normalizedTime.match(/^(\d{1,2}):(\d{2})$/);
    if (!timeMatch) return null;
    hour = Number(timeMatch[1]);
    minute = Number(timeMatch[2]);
    if (hour > 23 || minute > 59) return null;
  }

  const year = Number(normalizedDate.slice(0, 4));
  const month = Number(normalizedDate.slice(5, 7));
  const day = Number(normalizedDate.slice(8, 10));

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() + 1 !== month ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  return zonedLocalDateTimeToInstant(
    year,
    month,
    day,
    hour,
    minute,
    0,
    BOOKING_TIME_ZONE
  );
}

function zonedLocalDateTimeToInstant(
  year,
  month,
  day,
  hour,
  minute,
  second,
  timeZone
) {
  // Use the shared strict Bucharest converter. It returns null for
  // nonexistent spring-DST times and ambiguous autumn-DST repeated hours.
  if (timeZone !== BOOKING_TIME_ZONE || second !== 0) return null;
  const date = String(year).padStart(4, "0") + "-" +
    String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const time = String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
  return bucharestLocalDateTimeToUtc(date, time);
}

function timeZoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map(p => [p.type, p.value])
  );

  return (
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second)
    ) - date.getTime()
  );
}

async function stripeRefundPaymentIntent(
  env,
  paymentIntentId,
  token
) {
  if (!paymentIntentId) {
    throw new Error(
      "Keine Stripe PaymentIntent-ID vorhanden."
    );
  }

  const params = new URLSearchParams({
    payment_intent: String(paymentIntentId)
  });

  const response = await fetch(
  "https://api.stripe.com/v1/refunds",
  {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.STRIPE_SECRET_KEY,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": "fiiviu-cancel-" + token
    },
    body: params
  }
);

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data?.error?.message ||
        "Stripe-Rückerstattung fehlgeschlagen."
    );
  }

  return data;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      ...headers
    }
  });
}

function isHtmlResponse(response, url) {
  return (
    !url.pathname.startsWith("/api/") &&
    (response.headers.get("content-type") || "")
      .includes("text/html")
  );
}

async function injectCheckoutBridge(response) {
  const html = await response.text();

  const bridge = `<script>
(function(){
var originalFetch=window.fetch.bind(window);window.fetch=function(input,init){try{var url=typeof input==='string'?input:(input&&input.url)||'';if(url.indexOf('/api/create-payment-intent')!==-1&&init&&typeof init.body==='string'){var data=JSON.parse(init.body);var get=function(id){var el=document.getElementById(id);return el?String(el.value||'').trim():''};data.customerName=get('customer-name')||data.customerName||'';data.customerEmail=get('customer-email')||data.customerEmail||'';data.customerPhone=get('customer-phone')||data.customerPhone||'';data.bookingDate=get('booking-date')||data.bookingDate||'';data.bookingTime=(typeof selectedTourTime!=='undefined'?String(selectedTourTime||'').trim():'')||data.bookingTime||extractTime(data.experienceName||data.tourName||'');data.customerLanguage=(typeof currentLang!=='undefined'?String(currentLang||'en').slice(0,2):'en');data.experienceName=data.experienceName||data.tourName||'';var sourceName=String(data.experienceName||data.tourName||'').toLowerCase();var meeting=window.__fiiviuMeetingPoint||{};if(!meeting.name){if(/bike|cycling|pedal|fahrrad/.test(sourceName))meeting={providerName:'Urban Pedal Bucharest',name:'Piața Unirii Fountain',address:'Piața Unirii',city:'București',country:'Romania',instructions:'Please arrive 15 minutes before the start. Your guide will wait beside the main fountain with the bicycles.',arrivalMinutesBefore:15,latitude:'44.4279',longitude:'26.1025'};else if(/old town|story walk|universitate|national theatre/.test(sourceName))meeting={providerName:'FiiViu City Guides',name:'Universitate – National Theatre',address:'Piața Universității 2',city:'București',country:'Romania',instructions:'Please arrive 15 minutes before the start. Look for the FiiViu guide with a FiiViu sign near the main entrance.',arrivalMinutesBefore:15,latitude:'44.4354',longitude:'26.1027'};else if(/therme|spa|wellness|vip/.test(sourceName))meeting={providerName:'FiiViu Travel Experiences',name:'Therme Bucharest – Main Entrance',address:'Calea București 1K',city:'Balotești',country:'Romania',instructions:'Please arrive 20 minutes before the scheduled start. Meet the FiiViu representative at the main entrance.',arrivalMinutesBefore:20,latitude:'44.6568',longitude:'26.0774'};else if(/night out|nightlife|club|after dark/.test(sourceName))meeting={providerName:'Bucharest After Dark',name:'Manuc’s Inn – Main Courtyard',address:'Strada Franceză 62',city:'București',country:'Romania',instructions:'Please arrive 15 minutes before the start. Meet your guide in the main courtyard near the entrance.',arrivalMinutesBefore:15,latitude:'44.4305',longitude:'26.1014'};else if(/kart|grand prix/.test(sourceName))meeting={providerName:'Bucharest Karting Club',name:'Karting Arena – Reception',address:'Șoseaua Pipera 4',city:'București',country:'Romania',instructions:'Please arrive 20 minutes before the start for registration and safety briefing. Bring your booking ID.',arrivalMinutesBefore:20,latitude:'44.4900',longitude:'26.1200'};}data.providerName=meeting.providerName||data.providerName||'';data.meetingPointName=meeting.name||data.meetingPointName||'';data.meetingAddress=meeting.address||data.meetingAddress||'';data.meetingCity=meeting.city||data.meetingCity||'';data.meetingCountry=meeting.country||data.meetingCountry||'';data.meetingInstructions=meeting.instructions||data.meetingInstructions||'';data.arrivalMinutesBefore=meeting.arrivalMinutesBefore??data.arrivalMinutesBefore??'';data.meetingLatitude=meeting.latitude||data.meetingLatitude||'';data.meetingLongitude=meeting.longitude||data.meetingLongitude||'';data.providerConnectAccountId=window.__fiiviuProviderConnectAccountId||data.providerConnectAccountId||'';init.body=JSON.stringify(data)}}catch(_){}return originalFetch(input,init)};function extractTime(value){var match=String(value||'').match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);return match?match[0]:''}try{if(window.emailjs&&typeof window.emailjs.send==='function'){var originalSend=window.emailjs.send.bind(window.emailjs);window.emailjs.send=function(serviceId,templateId,params,options){if(serviceId==='${EMAILJS_SERVICE_ID}'&&templateId==='${EMAILJS_TEMPLATE_ID}')return Promise.resolve({status:200,text:'Server-side confirmation queued'});return originalSend(serviceId,templateId,params,options)}}}catch(_){} })();
</script>`;

  const marker = "</body>";

  const output = html.includes(marker)
    ? html.replace(marker, bridge + marker)
    : html + bridge;

  const headers = new Headers(response.headers);

  headers.delete("content-length");
  headers.set("cache-control", "no-cache");

  return new Response(output, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function verifyStripeWebhookSignature(body, header, secret) {
  try {
    const parts = String(header || "")
      .split(",")
      .map(part => part.trim())
      .filter(Boolean);

    let timestamp = "";
    const signatures = [];

    for (const part of parts) {
      const separator = part.indexOf("=");
      if (separator <= 0) continue;

      const key = part.slice(0, separator);
      const value = part.slice(separator + 1);

      if (key === "t") timestamp = value;
      if (key === "v1" && /^[a-f0-9]{64}$/i.test(value)) {
        signatures.push(value.toLowerCase());
      }
    }

    if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
      return false;
    }

    const timestampSeconds = Number(timestamp);
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (
      !Number.isFinite(timestampSeconds) ||
      Math.abs(nowSeconds - timestampSeconds) > 300
    ) {
      return false;
    }

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const signedPayload = timestamp + "." + body;
    const digest = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(signedPayload)
    );

    const expected = Array.from(new Uint8Array(digest))
      .map(byte => byte.toString(16).padStart(2, "0"))
      .join("");

    return signatures.some(signature => timingSafeEqualHex(signature, expected));
  } catch (error) {
    console.error("FiiViu Stripe webhook verification error", error);
    return false;
  }
}

function timingSafeEqualHex(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    a.length !== b.length ||
    a.length === 0
  ) {
    return false;
  }

  let difference = 0;

  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return difference === 0;
}

function normalizeCapacityBookingDate(value,language){
  const raw=String(value||"").trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;
  const match=raw.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
  if(!match)return raw;
  return String(Number(match[3])).padStart(4,"0")+"-"+String(Number(match[2])).padStart(2,"0")+"-"+String(Number(match[1])).padStart(2,"0");
}
function normalizeCapacityBookingTime(value){
  const raw=String(value||"").trim();
  const match=raw.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  return match?String(Number(match[1])).padStart(2,"0")+":"+match[2]:raw;
}
export async function finalizePaidBooking(
  env,
  paymentIntent
) {
  let bookingCreated = false;

  if (
    !env.DB ||
    !env.STRIPE_SECRET_KEY ||
    !paymentIntent?.id
  ) {
    return;
  }

  try {
    await ensureBookingColumns(env);

    const paymentModelHint=String(paymentIntent?.metadata?.payment_model||"");
    const metadataHint=paymentIntent?.metadata||{};
    const pi = paymentModelHint==="connect_direct_charge_v1"
      ? await retrieveProviderDirectChargePaymentIntent(env,String(metadataHint.provider_connect_account_id||""),paymentIntent.id)
      : await stripeGet(env,`/v1/payment_intents/${encodeURIComponent(paymentIntent.id)}?expand[]=payment_method`);

    const metadata = pi.metadata || {};

    const billing =
      pi.payment_method &&
      typeof pi.payment_method === "object"
        ? pi.payment_method.billing_details
        : null;

    const bookingId = String(
      metadata.booking_id ||
        `FV-${paymentIntent.id
          .slice(-8)
          .toUpperCase()}`
    ).trim();

    const email = String(
      metadata.customer_email ||
        pi.receipt_email ||
        billing?.email ||
        ""
    )
      .trim()
      .toLowerCase();

    const name = String(
      metadata.customer_name ||
        billing?.name ||
        ""
    ).trim();

    const language = normalizeLanguage(
      metadata.customer_language
    );

    const guests = Math.max(
      1,
      Number(metadata.guests || 1)
    );

    const amountCents = Number(
      pi.amount_received || pi.amount || 0
    );
    const paymentModel = String(metadata.payment_model || "legacy_connect");
    const totalAmountCents = Number(metadata.total_amount_cents || amountCents);
    const fiiviuFeeCents = Number(metadata.fiiviu_fee_cents || amountCents);
    const providerDueCents = Number(metadata.provider_due_cents || 0);
    if (paymentModel === "fiiviu_fee_20_direct_80" &&
        (!Number.isSafeInteger(totalAmountCents) || totalAmountCents < amountCents ||
         fiiviuFeeCents !== amountCents || providerDueCents !== totalAmountCents - fiiviuFeeCents)) {
      throw new Error("PaymentIntent metadata has an invalid legacy FiiViu payment split");
    }
    if (["connect_separate_charges_transfers_v1","connect_sct_held_v2"].includes(paymentModel)) {
      const partnerDueCents = Number(metadata.partner_due_cents || 0);
      const providerAccount=String(metadata.provider_connect_account_id||"");
      const heldSct=paymentModel==="connect_sct_held_v2";
      if (!Number.isSafeInteger(totalAmountCents) || totalAmountCents !== amountCents ||
          !Number.isSafeInteger(fiiviuFeeCents) || !Number.isSafeInteger(providerDueCents) ||
          !Number.isSafeInteger(partnerDueCents) || fiiviuFeeCents + providerDueCents + partnerDueCents !== totalAmountCents ||
          !/^acct_[A-Za-z0-9]+$/.test(providerAccount) ||
          (heldSct && (String(pi.on_behalf_of||"")!==providerAccount || String(pi.transfer_group||"")!==bookingId))) {
        throw new Error("PaymentIntent metadata or settlement-merchant context has an invalid Connect marketplace allocation");
      }
    }
    if (paymentModel === "connect_direct_charge_v1") {
      const partnerDueCents = Number(metadata.partner_due_cents || 0);
      const applicationFeeCents = Number(metadata.application_fee_cents || 0);
      if (!Number.isSafeInteger(totalAmountCents) || totalAmountCents !== amountCents ||
          !Number.isSafeInteger(fiiviuFeeCents) || !Number.isSafeInteger(providerDueCents) ||
          !Number.isSafeInteger(partnerDueCents) || !Number.isSafeInteger(applicationFeeCents) ||
          providerDueCents + applicationFeeCents !== totalAmountCents ||
          fiiviuFeeCents + partnerDueCents !== applicationFeeCents ||
          Number(pi.application_fee_amount || 0) !== applicationFeeCents ||
          !/^acct_[A-Za-z0-9]+$/.test(String(metadata.provider_connect_account_id || ""))) {
        throw new Error("PaymentIntent metadata has an invalid direct-charge marketplace allocation");
      }
    }

    const currency = String(
      pi.currency || "eur"
    ).toLowerCase();

    const experienceName = String(
      metadata.experience_name ||
        metadata.tour_name ||
        "Experience"
    ).trim();

    const fallback =
      resolveMeetingDefaults(experienceName);

    const meeting = {
      name:
        clean(metadata.meeting_point_name) ||
        fallback.name,
      address:
        clean(metadata.meeting_address) ||
        fallback.address,
      city:
        clean(metadata.meeting_city) ||
        fallback.city,
      country:
        clean(metadata.meeting_country) ||
        fallback.country,
      instructions:
        clean(metadata.meeting_instructions) ||
        fallback.instructions,
      arrivalMinutes:
        integerOrNull(
          metadata.arrival_minutes_before
        ) ?? fallback.arrivalMinutes,
      latitude:
        clean(metadata.meeting_latitude) ||
        fallback.latitude,
      longitude:
        clean(metadata.meeting_longitude) ||
        fallback.longitude
    };

    const offerId=Number(metadata.offer_id||0);
    if(Number.isInteger(offerId)&&offerId>0){
      const offer=await env.DB.prepare("SELECT capacity,active FROM offers WHERE id=? LIMIT 1").bind(offerId).first();
      if(offer&&Number(offer.active)===1){
        const capacity=Number(offer.capacity);
        if(Number.isInteger(capacity)&&capacity>0){
          const bookedRows=await env.DB.prepare("SELECT guests,booking_date,booking_time,customer_language,payment_status,status FROM bookings WHERE offer_id=? AND payment_status='paid' AND status NOT IN ('cancelled','canceled','refunded') AND payment_intent_id<>?").bind(offerId,paymentIntent.id).all();
          const targetDate=normalizeCapacityBookingDate(metadata.booking_date);
          const targetTime=normalizeCapacityBookingTime(metadata.booking_time);
          const booked=(bookedRows.results||[]).reduce((sum,row)=>{
            if(normalizeCapacityBookingDate(row?.booking_date,row?.customer_language)!==targetDate)return sum;
            if(normalizeCapacityBookingTime(row?.booking_time)!==targetTime)return sum;
            return sum+Math.max(0,Number(row?.guests||0));
          },0);
          if(booked+guests>capacity){
            // Never create an automatic refund while recovering a paid booking.
            // Keep the successful payment intact and surface the capacity conflict
            // for a human decision instead of moving money without approval.
            throw new Error("Kapazität für diesen Termin überschritten. Zahlung bleibt unangetastet; manuelle Prüfung erforderlich.");
          }
        }
      }
    }

    const cancellationToken =
      crypto.randomUUID().replace(/-/g, "") +
      crypto.randomUUID().replace(/-/g, "");

    await env.DB
      .prepare(
        `INSERT INTO bookings (
          booking_id,
          payment_intent_id,
          status,
          payment_status,
          customer_name,
          customer_email,
          customer_phone,
          customer_language,
          experience_name,
          offer_id,
          booking_date,
          booking_time,
          guests,
          amount_cents,
          total_amount_cents,
          fiiviu_fee_cents,
          provider_due_cents,
          payment_model,
          currency,
          meeting_point_name,
          meeting_address,
          meeting_city,
          meeting_country,
          meeting_instructions,
          arrival_minutes_before,
          meeting_latitude,
          meeting_longitude,
          partner_ref,
          provider_ref,
          provider_name,
          provider_connect_account_id,
          cancellation_token,
          created_at,
          updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT(payment_intent_id) DO UPDATE SET
          booking_id=excluded.booking_id,
          status=CASE WHEN bookings.status IN ('cancelled','canceled','completed') THEN bookings.status ELSE 'confirmed' END,
          payment_status=CASE WHEN bookings.payment_status IN ('refunded','partially_refunded','disputed') THEN bookings.payment_status ELSE 'paid' END,
          customer_name=excluded.customer_name,
          customer_email=excluded.customer_email,
          customer_phone=excluded.customer_phone,
          customer_language=excluded.customer_language,
          experience_name=excluded.experience_name,
          offer_id=excluded.offer_id,
          booking_date=excluded.booking_date,
          booking_time=excluded.booking_time,
          guests=excluded.guests,
          amount_cents=excluded.amount_cents,
          total_amount_cents=excluded.total_amount_cents,
          fiiviu_fee_cents=excluded.fiiviu_fee_cents,
          provider_due_cents=excluded.provider_due_cents,
          payment_model=excluded.payment_model,
          currency=excluded.currency,
          meeting_point_name=excluded.meeting_point_name,
          meeting_address=excluded.meeting_address,
          meeting_city=excluded.meeting_city,
          meeting_country=excluded.meeting_country,
          meeting_instructions=excluded.meeting_instructions,
          arrival_minutes_before=excluded.arrival_minutes_before,
          meeting_latitude=excluded.meeting_latitude,
          meeting_longitude=excluded.meeting_longitude,
          partner_ref=excluded.partner_ref,
          provider_ref=excluded.provider_ref,
          provider_name=excluded.provider_name,
          provider_connect_account_id=excluded.provider_connect_account_id,
          cancellation_token=COALESCE(
            bookings.cancellation_token,
            excluded.cancellation_token
          ),
          updated_at=CURRENT_TIMESTAMP`
      )
      .bind(
        bookingId,
        paymentIntent.id,
        "confirmed",
        "paid",
        name || "Customer",
        email,
        clean(metadata.customer_phone),
        language,
        experienceName,
        Number.isInteger(offerId)&&offerId>0?offerId:null,
        clean(metadata.booking_date),
        clean(metadata.booking_time),
        guests,
        amountCents,
        totalAmountCents,
        fiiviuFeeCents,
        providerDueCents,
        paymentModel,
        currency,
        meeting.name,
        meeting.address,
        meeting.city,
        meeting.country,
        meeting.instructions,
        meeting.arrivalMinutes,
        meeting.latitude,
        meeting.longitude,
        clean(metadata.partner_ref),
        clean(metadata.provider_ref),
        clean(metadata.provider_name) ||
          fallback.providerName,
        clean(metadata.provider_connect_account_id),
        cancellationToken
      )
      .run();

    bookingCreated = true;

    if(paymentModel==="connect_direct_charge_v1"){
      const experienceStart=parseBookingDateTime(metadata.booking_date,metadata.booking_time,language);
      if(!experienceStart)throw new Error("Direct-charge booking has no valid Bucharest-local start time.");
      await ensureDirectChargeLedgerTable(env);
      const chargeId=typeof pi.latest_charge==="string"?pi.latest_charge:String(pi.latest_charge?.id||"");
      const partnerAmount=Number(metadata.partner_due_cents||0);
      await env.DB.prepare(`INSERT INTO marketplace_direct_charge_bookings (
        booking_id,payment_intent_id,charge_id,provider_ref,provider_connect_account_id,
        partner_ref,partner_connect_account_id,currency,gross_amount_cents,provider_amount_cents,
        fiiviu_application_fee_cents,partner_amount_cents,booking_date,booking_time,
        booking_timezone,cancellation_cutoff_at,payment_status,partner_transfer_status
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Europe/Bucharest',?,'paid',?)
      ON CONFLICT(payment_intent_id) DO UPDATE SET
        charge_id=excluded.charge_id,payment_status='paid',updated_at=CURRENT_TIMESTAMP`)
        .bind(
          bookingId,paymentIntent.id,chargeId,clean(metadata.provider_ref),
          clean(metadata.provider_connect_account_id),clean(metadata.partner_ref),
          clean(metadata.partner_connect_account_id),currency,totalAmountCents,
          providerDueCents,Number(metadata.application_fee_cents||0),partnerAmount,
          clean(metadata.booking_date),clean(metadata.booking_time),
          new Date(experienceStart.getTime()-CANCELLATION_HOURS*60*60*1000).toISOString(),
          partnerAmount>0?"pending_completion":"not_required"
        ).run();
    }

    // The paid booking now owns these places; release its temporary checkout hold.
    try {
      await env.DB.prepare("DELETE FROM booking_capacity_holds WHERE booking_id=?")
        .bind(bookingId).run();
    } catch (holdCleanupError) {
      // Older deployments may not yet have applied migration 025.
      console.warn("FiiViu capacity hold cleanup deferred", holdCleanupError);
    }

    const booking = await env.DB
      .prepare(
        "SELECT * FROM bookings WHERE payment_intent_id=? LIMIT 1"
      )
      .bind(paymentIntent.id)
      .first();

    if (booking && !String(booking.booking_access_token || "").trim()) {
      const bookingAccessToken = providerRandomHex(32);
      await env.DB
        .prepare(
          "UPDATE bookings SET booking_access_token=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND booking_access_token IS NULL"
        )
        .bind(bookingAccessToken, paymentIntent.id)
        .run();
      booking.booking_access_token = bookingAccessToken;
    }

    if (String(booking.payment_model || "") === "fiiviu_fee_20_direct_80" && !String(booking.proof_token || "").trim()) {
      const proofToken = providerRandomHex(32);
      await env.DB.prepare("UPDATE bookings SET proof_token=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND (proof_token IS NULL OR proof_token='')")
        .bind(proofToken, paymentIntent.id).run();
      booking.proof_token = proofToken;
    }

    if (!["fiiviu_fee_20_direct_80","connect_direct_charge_v1"].includes(String(booking.payment_model || "legacy_connect"))) {
      await recordBookingSettlement(env, booking);
    }

    // Notify FiiViu independently; each recipient is handled separately.
    try {
      const recipient = String(env.ADMIN_BOOKING_EMAIL || "info@fiiviu.ro").trim();
      const currency = String(booking.currency || "eur").toUpperCase();
      const amount = (Number(booking.amount_cents || 0) / 100).toFixed(2) + " " + currency;
      const subject = "Neue FiiViu-Buchung – " + String(booking.experience_name || "Erlebnis");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw new Error("ADMIN_BOOKING_EMAIL ist ungültig.");
      const html = renderFiiViuBookingEmail({
        eyebrow: "Interne Buchungsbenachrichtigung",
        title: "Neue Buchung eingegangen",
        greeting: "Eine neue Buchung wurde erfolgreich bestätigt.",
        intro: "Bitte prüfe die Buchung bei Bedarf im FiiViu Control Center.",
        highlight: { label: "Online bezahlt", value: amount },
        rows: [
          {label:"Buchungs-ID",value:booking.booking_id},
          {label:"Erlebnis",value:booking.experience_name},
          {label:"Veranstalter",value:booking.provider_name},
          {label:"Datum",value:booking.booking_date},
          {label:"Uhrzeit",value:booking.booking_time},
          {label:"Personen",value:booking.guests || 1},
          {label:"Gast",value:booking.customer_name},
          {label:"E-Mail",value:booking.customer_email},
          {label:"Telefon",value:booking.customer_phone}
        ],
        footer: "Interne Benachrichtigung für FiiViu. Bitte Kundendaten vertraulich behandeln."
      });
      const text = [
        "Neue Buchung bei FiiViu", "Buchung: " + (booking.booking_id || ""),
        "Erlebnis: " + (booking.experience_name || ""), "Veranstalter: " + (booking.provider_name || ""),
        "Datum: " + (booking.booking_date || ""), "Uhrzeit: " + (booking.booking_time || ""),
        "Personen: " + (booking.guests || 1), "Umsatz: " + amount,
        "Gast: " + (booking.customer_name || ""), "E-Mail: " + (booking.customer_email || ""),
        "Telefon: " + (booking.customer_phone || "")
      ].join("\n");
      const adminClaim = await env.DB.prepare("UPDATE bookings SET admin_notification_email_error='__SENDING__',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND admin_notification_email_sent_at IS NULL AND (admin_notification_email_error IS NULL OR admin_notification_email_error<>'__SENDING__' OR updated_at<datetime('now','-10 minutes'))").bind(booking.payment_intent_id).run();
      if (Number(adminClaim?.meta?.changes || 0) === 1) {
        const result = await sendResendEmailWithRetry(env, {
          from: "FiiViu <noreply@fiiviu.ro>", to: [recipient], subject, html, text
        }, "admin-booking");
        await env.DB.prepare("UPDATE bookings SET admin_notification_email_sent_at=CURRENT_TIMESTAMP,admin_notification_email_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(booking.payment_intent_id).run();
        console.info("FiiViu admin booking notification accepted", {bookingId:booking.booking_id,emailId:result.id||""});
      }
    } catch (error) {
      const message=String(error?.message || error).slice(0,1000);
      await env.DB.prepare("UPDATE bookings SET admin_notification_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(message,booking.payment_intent_id).run().catch(()=>{});
      console.error("FiiViu admin booking notification failed", {bookingId:booking?.booking_id||"",message});
    }

    // Notify the organizer independently from the customer confirmation.
    // A provider notification failure must never block the booking itself.
    try {
      await sendProviderBookingNotification(env, booking);
    } catch (error) {
      console.error("FiiViu provider booking notification failed", error);
    }
    await sendProviderPushNotification(env, booking);

    if (!booking || booking.confirmation_email_sent_at) {
      return;
    }

    if (!booking.customer_email) {
      await env.DB
        .prepare(
          "UPDATE bookings SET confirmation_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?"
        )
        .bind(
          "Keine Kunden-E-Mail für Bestätigungsversand vorhanden.",
          paymentIntent.id
        )
        .run();

      return;
    }

    await sendConfirmationWithRetry(env, booking);

    await env.DB
      .prepare(
        "UPDATE bookings SET confirmation_email_sent_at=CURRENT_TIMESTAMP,confirmation_email_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND confirmation_email_sent_at IS NULL"
      )
      .bind(paymentIntent.id)
      .run();
  } catch (error) {
    console.error(
      "FiiViu paid booking finalization failed",
      error
    );

    try {
      await env.DB
        .prepare(
          "UPDATE bookings SET confirmation_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?"
        )
        .bind(
          String(error?.message || error).slice(
            0,
            1000
          ),
          paymentIntent?.id
        )
        .run();
    } catch (_) {}

    // If the booking row itself could not be created, do not hide the
    // database/schema error behind the generic finalization message.
    if (!bookingCreated) {
      throw error;
    }
  }
}


function escapeFiiViuEmail(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"
  }[character]));
}

function renderFiiViuBookingEmail({ eyebrow, title, greeting, intro, rows = [], highlight, note, actionUrl, actionLabel, footer }) {
  const safe = escapeFiiViuEmail;
  const rowHtml = rows.filter(row => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== "")
    .map(row => '<tr><td style="padding:11px 0;color:#68766f;font-size:13px;border-bottom:1px solid #edf0ec;width:42%;vertical-align:top;">' + safe(row.label) + '</td><td style="padding:11px 0;color:#203b32;font-size:14px;font-weight:600;border-bottom:1px solid #edf0ec;text-align:right;vertical-align:top;">' + (row.url ? '<a href="' + safe(row.url) + '" target="_blank" rel="noopener noreferrer" style="color:#176b58;text-decoration:underline;font-weight:700;">' + safe(row.value) + '</a>' : safe(row.value)) + '</td></tr>').join("");
  const highlightItemsHtml = Array.isArray(highlight?.items) ? highlight.items.map(item =>
    '<div style="padding:10px 0;border-top:1px solid #dfe8dc;"><div style="font-size:13px;color:#53685e;margin-bottom:3px;">' + safe(item.label) + '</div><div style="font-size:22px;line-height:1.25;font-weight:800;color:#173c35;">' + safe(item.value) + '</div>' + (item.detail ? '<div style="font-size:12px;line-height:1.5;color:#68766f;margin-top:4px;">' + safe(item.detail) + '</div>' : '') + '</div>'
  ).join("") : "";
  const highlightHtml = highlight ? '<div style="margin:22px 0;padding:18px 20px;background:#f4f7f2;border:1px solid #dce8d9;border-radius:12px;"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#68766f;margin-bottom:7px;">' + safe(highlight.label) + '</div>' + (Array.isArray(highlight.items) ? highlightItemsHtml : '<div style="font-size:25px;line-height:1.25;font-weight:700;color:#173c35;">' + safe(highlight.value) + '</div>' + (highlight.detail ? '<div style="font-size:13px;line-height:1.5;color:#68766f;margin-top:6px;">' + safe(highlight.detail) + '</div>' : '')) + '</div>' : "";
  const noteHtml = note ? '<div style="margin-top:18px;padding:14px 16px;background:#fbf8f0;border-left:3px solid #d6a64f;border-radius:6px;color:#5e6259;font-size:13px;line-height:1.6;">' + safe(note) + '</div>' : "";
  const actionHtml = actionUrl && actionLabel ? '<div style="text-align:center;margin:26px 0 8px;"><a href="' + safe(actionUrl) + '" style="display:inline-block;background:#173c35;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 22px;border-radius:8px;">' + safe(actionLabel) + '</a></div>' : "";
  return '<!doctype html><html><body style="margin:0;padding:0;background:#f3f5f2;font-family:Arial,Helvetica,sans-serif;color:#203b32;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f3f5f2;padding:28px 12px;"><tr><td align="center">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">' +
    '<tr><td style="padding:25px 32px;background:#173c35;border-bottom:4px solid #d6a64f;"><div style="font-size:25px;font-weight:800;letter-spacing:-.5px;color:#ffffff;">FiiViu<span style="color:#e0b65f;">.</span></div><div style="margin-top:5px;color:#d7e2da;font-size:11px;letter-spacing:1.8px;text-transform:uppercase;">Experiențe autentice</div></td></tr>' +
    '<tr><td style="padding:32px 32px 12px;"><div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#b18435;font-weight:700;margin-bottom:10px;">' + safe(eyebrow || "FiiViu") + '</div>' +
    '<h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;color:#173c35;">' + safe(title || "") + '</h1>' +
    (greeting ? '<p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:#34483f;">' + safe(greeting) + '</p>' : '') +
    (intro ? '<p style="margin:0;font-size:14px;line-height:1.7;color:#68766f;">' + safe(intro) + '</p>' : '') +
    highlightHtml +
    (rows.length ? '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:20px;">' + rowHtml + '</table>' : '') +
    noteHtml + actionHtml +
    '<p style="margin:26px 0 0;font-size:14px;line-height:1.6;color:#34483f;">Cu drag,<br><strong style="color:#173c35;">Echipa FiiViu</strong></p>' +
    '</td></tr><tr><td style="padding:20px 32px;background:#f8faf7;border-top:1px solid #edf0ec;"><p style="margin:0;color:#7b877f;font-size:11px;line-height:1.6;">' + safe(footer || "Această notificare a fost trimisă automat de FiiViu.") + '<br><a href="https://fiiviu.ro" style="color:#567568;text-decoration:none;">fiiviu.ro</a></p></td></tr>' +
    '</table></td></tr></table></body></html>';
}

async function sendResendEmailWithRetry(env, payload, notificationType) {
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  if (!apiKey) throw new Error("RESEND_API_KEY ist nicht konfiguriert.");

  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(String(result?.message || result?.error || ("Resend HTTP " + response.status)).slice(0, 1000));
      }
      console.info("FiiViu booking email accepted by Resend", {
        notificationType,
        emailId: result.id || "",
        attempt: attempt + 1
      });
      return result;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  throw lastError || new Error("Resend email delivery failed.");
}

async function sendProviderBookingNotification(env, booking) {
  if (!env.DB || !booking || booking.provider_notification_email_sent_at) return;

  const provider = await env.DB.prepare(
    "SELECT provider_ref,name,contact_email,active FROM providers WHERE (provider_ref=? OR name=?) AND active=1 LIMIT 1"
  ).bind(clean(booking.provider_ref) || "", clean(booking.provider_name) || "").first();

  let customerNote = String(booking.customer_note || "").trim();
  if (booking.payment_intent_id && env.STRIPE_SECRET_KEY) {
    try {
      const paymentIntent = await stripeGet(env, "/v1/payment_intents/" + encodeURIComponent(String(booking.payment_intent_id)));
      customerNote = String(paymentIntent?.metadata?.customer_note || customerNote).trim();
    } catch (error) {
      console.error("FiiViu organizer email could not read customer note metadata", {
        bookingId: booking.booking_id,
        error: error?.message || String(error)
      });
    }
  }

  const onSiteOffer = booking.offer_id ? await env.DB.prepare(
    "SELECT pay_on_site_cash,pay_on_site_card FROM offers WHERE id=? LIMIT 1"
  ).bind(booking.offer_id).first().catch(() => null) : null;
  const onSiteMethods = [
    Number(onSiteOffer?.pay_on_site_cash) === 1 ? "bar" : "",
    Number(onSiteOffer?.pay_on_site_card) === 1 ? "card" : ""
  ].filter(Boolean).join(" / ") || "conform ofertă";
  const recipient = clean(provider?.contact_email);
  if (!recipient) {
    await env.DB.prepare("UPDATE bookings SET provider_notification_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?")
      .bind("Keine Veranstalter-E-Mail hinterlegt.", booking.payment_intent_id).run();
    return;
  }

  const currency = String(booking.currency || "eur").toUpperCase();
  const amount = (Number(booking.total_amount_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + currency;
  const onlineFee = (Number(booking.fiiviu_fee_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + currency;
  const providerDue = (Number(booking.provider_due_cents || 0) / 100).toFixed(2) + " " + currency;
  const romanianOffer = await getLocalizedEmailOffer(env, booking, "ro");
  const experience = String(romanianOffer?.title || booking.experience_name || "Experiență FiiViu").trim();
  const meetingPoint = String(romanianOffer?.meetingPoint || booking.meeting_point_name || "").trim();
  const instructions = String(romanianOffer?.instructions || booking.meeting_instructions || "").trim();
  const directPayment = String(booking.payment_model || "") === "fiiviu_fee_20_direct_80";
  const fullValueConnectPayment = ["connect_separate_charges_transfers_v1","connect_sct_held_v2","connect_direct_charge_v1"].includes(String(booking.payment_model || ""));
  const subject = "Neue Buchung erhalten! – " + experience;
  const html = renderFiiViuBookingEmail({
    eyebrow: "Notificare pentru organizator",
    title: "Rezervare nouă",
    greeting: "Ai primit o rezervare nouă prin FiiViu.",
    intro: "Te rugăm să verifici detaliile și să te pregătești pentru experiență.",
    highlight: {label:"Valoarea rezervării",value:amount},
    rows: [
      {label:"Experiență",value:experience},
      {label:"Cod rezervare",value:booking.booking_id},
      {label:"Data",value:booking.booking_date},
      {label:"Ora",value:booking.booking_time},
      {label:"Număr persoane",value:booking.guests || 1},
      {label:"Client",value:booking.customer_name},
      {label:"E-mail client",value:booking.customer_email},
      {label:"Telefon",value:booking.customer_phone},
      {label:"Nachricht des Kunden",value:customerNote},
      ...(directPayment ? [{label:"Avans online (20%)",value:onlineFee},{label:"De încasat direct (80%)",value:providerDue},{label:"Metode de plată la fața locului",value:onSiteMethods}] : []),
      ...(fullValueConnectPayment ? [{label:"Plată client",value:"Achitată integral online"},{label:"Partea furnizorului",value:providerDue+" (80%, plată lunară după confirmarea activității)"}] : []),
      {label:"Punct de întâlnire",value:meetingPoint},
      {label:"Adresă",value:[booking.meeting_address,booking.meeting_city,booking.meeting_country].filter(Boolean).join(", ")}
    ],
    note: instructions || (directPayment ? "Restul de 80% se încasează direct de la client, conform condițiilor ofertei." : fullValueConnectPayment ? "Clientul a plătit integral online. Partea furnizorului se plătește lunar după confirmarea efectuării activității." : ""),
    footer: "Notificare automată de rezervare trimisă de FiiViu."
  });
  const text = [
    "Rezervare nouă la FiiViu", "Experiență: " + experience, "Rezervare: " + (booking.booking_id || ""),
    "Data: " + (booking.booking_date || ""), "Ora: " + (booking.booking_time || ""),
    "Număr de persoane: " + (booking.guests || 1), "Client: " + (booking.customer_name || ""),
    "E-mail client: " + (booking.customer_email || ""), "Telefon: " + (booking.customer_phone || ""),
    customerNote ? "Mesaj de la client: " + customerNote : "",
    "Valoarea totală a rezervării: " + amount,
    ...(directPayment ? ["Avans online (20%): " + onlineFee, "De încasat direct (80%): " + providerDue, "Metode de plată: " + onSiteMethods] : fullValueConnectPayment ? ["Plată client: achitată integral online", "Partea furnizorului: " + providerDue + " (80%, plată lunară după confirmarea activității)"] : []),
    "Punct de întâlnire: " + meetingPoint,
    "Adresă: " + [booking.meeting_address,booking.meeting_city,booking.meeting_country].filter(Boolean).join(", "),
    instructions
  ].filter(Boolean).join("\n");

  if (!env.RESEND_API_KEY) {
    await env.DB.prepare("UPDATE bookings SET provider_notification_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?")
      .bind("RESEND_API_KEY ist nicht konfiguriert.", booking.payment_intent_id).run();
    return;
  }
  // Reserve the send without falsely marking it as sent. Stale reservations expire after 10 minutes.
  const claim = await env.DB.prepare("UPDATE bookings SET provider_notification_email_error='__SENDING__',updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=? AND provider_notification_email_sent_at IS NULL AND (provider_notification_email_error IS NULL OR provider_notification_email_error<>'__SENDING__' OR updated_at<datetime('now','-10 minutes'))").bind(booking.payment_intent_id).run();
  if (Number(claim?.meta?.changes || 0) !== 1) return;
  try {
    await sendResendEmailWithRetry(env, {from:"FiiViu <noreply@fiiviu.ro>",to:[recipient],subject,html,text}, "provider-booking");
    await env.DB.prepare("UPDATE bookings SET provider_notification_email_sent_at=CURRENT_TIMESTAMP,provider_notification_email_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(booking.payment_intent_id).run();
  } catch (error) {
    await env.DB.prepare("UPDATE bookings SET provider_notification_email_sent_at=NULL,provider_notification_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(String(error?.message || error).slice(0,1000), booking.payment_intent_id).run();
    throw error;
  }
}

async function sendCancellationNotifications(env, booking) {
  if (!env.DB || !booking) {
    return { customer: "skipped", organizer: "skipped", admin: "skipped" };
  }

  const results = {
    customer: booking.cancellation_customer_email_sent_at ? "sent" : "pending",
    organizer: booking.cancellation_provider_email_sent_at ? "sent" : "pending",
    admin: booking.cancellation_admin_email_sent_at ? "sent" : "pending"
  };

  const safe = value => String(value ?? "").replace(/[&<>"]/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"
  }[c]));

  const amount = (Number(booking.amount_cents || 0) / 100).toFixed(2) +
    " " + String(booking.currency || "eur").toUpperCase();
  const refundId = String(booking.cancellation_refund_id || "");
  const customerLanguage = normalizeLanguage(booking.customer_language);
  const localizedOffer = await getLocalizedEmailOffer(env, booking, customerLanguage);
  const experience = String(localizedOffer?.title || booking.experience_name || "FiiViu Erlebnis").trim();
  const bookingId = String(booking.booking_id || "");
  const date = String(booking.booking_date || "");
  const time = String(booking.booking_time || "");
  const guests = String(booking.guests || 1);
  const providerName = String(booking.provider_name || "FiiViu");

  const customerSubject = customerLanguage === "de"
    ? "Buchung storniert – " + experience
    : customerLanguage === "ro"
      ? "Rezervarea a fost anulată – " + experience
      : "Booking cancelled – " + experience;

  const customerText = customerLanguage === "de"
    ? [
        "Hallo " + String(booking.customer_name || "") + ",",
        "",
        "deine Buchung wurde erfolgreich storniert.",
        "",
        "Erlebnis: " + experience,
        "ID rezervare: " + bookingId,
        "Datum: " + date,
        "Beginn: " + time,
        "Personen: " + guests,
        "Betrag: " + amount,
        refundId ? "Rückerstattung: " + refundId : "",
        "",
        (refundId
          ? "Die Rückerstattung wurde bei Stripe angestoßen. Die tatsächliche Gutschrift auf deinem Konto kann je nach Zahlungsanbieter etwas Zeit benötigen."
          : booking.cancellation_reason === "customer" && booking.payment_model === "fiiviu_fee_20_direct_80"
            ? "Da die Stornierung weniger als 24 Stunden vor Beginn erfolgte, bleibt die Onlinegebühr bei FiiViu."
            : "Es wurde keine Rückerstattung ausgelöst."),
        "",
        "FiiViu"
      ]
    : customerLanguage === "ro"
      ? [
          "Bună " + String(booking.customer_name || "") + ",",
          "",
          "rezervarea ta a fost anulată cu succes.",
          "",
          "Experiență: " + experience,
          "ID rezervare: " + bookingId,
          "Data: " + date,
          "Ora: " + time,
          "Persoane: " + guests,
          "Valoare: " + amount,
          refundId ? "Rambursare: " + refundId : "",
          "",
          (refundId
            ? "Rambursarea a fost inițiată prin Stripe. Creditarea efectivă în cont poate dura puțin, în funcție de furnizorul de plată."
            : booking.cancellation_reason === "customer" && booking.payment_model === "fiiviu_fee_20_direct_80"
              ? "Deoarece anularea a avut loc cu mai puțin de 24 de ore înainte, taxa online rămâne la FiiViu."
              : "Nu a fost inițiată nicio rambursare."),
          "",
          "FiiViu"
        ]
      : [
          "Hello " + String(booking.customer_name || "") + ",",
          "",
          "your booking has been cancelled successfully.",
          "",
          "Experience: " + experience,
          "Booking ID: " + bookingId,
          "Date: " + date,
          "Start time: " + time,
          "Guests: " + guests,
          "Amount: " + amount,
          refundId ? "Refund: " + refundId : "",
          "",
          (refundId
            ? "The refund has been initiated through Stripe. The actual credit to your account may take some time depending on your payment provider."
            : booking.cancellation_reason === "customer" && booking.payment_model === "fiiviu_fee_20_direct_80"
              ? "Because the cancellation was made less than 24 hours before the experience, the online fee remains with FiiViu."
              : "No refund was initiated."),
          "",
          "FiiViu"
        ];

  const customerTextBody = customerText.filter(Boolean).join("\n");
  const customerHtml = customerTextBody.split("\n").map(line =>
    line
      ? "<p style=\"margin:0 0 8px\">" + safe(line) + "</p>"
      : "<br>"
  ).join("");

  const providerOffer = await getLocalizedEmailOffer(env, booking, "ro");
  const providerExperience = String(
    providerOffer?.title || experience || "Experiență FiiViu"
  ).trim();
  const providerMeetingPoint = String(
    providerOffer?.meetingPoint || booking.meeting_point_name || ""
  ).trim();
  const providerInstructions = String(
    providerOffer?.instructions || booking.meeting_instructions || ""
  ).trim();
  const providerSubject = "Rezervarea a fost anulată – " + providerExperience;
  const providerRefundExplanation = refundId
    ? "Rambursarea a fost inițiată prin Stripe."
    : booking.cancellation_reason === "customer" && booking.payment_model === "fiiviu_fee_20_direct_80"
      ? "Taxa online de 20% nu a fost rambursată, deoarece anularea a avut loc cu mai puțin de 24 de ore înainte de începerea experienței."
      : booking.cancellation_reason === "customer" && booking.payment_model === "connect_separate_charges_transfers_v1"
        ? "Suma integrală plătită online nu a fost rambursată automat, deoarece anularea a avut loc cu mai puțin de 24 de ore înainte."
        : "Nu a fost inițiată nicio rambursare.";
  const providerText = [
    "O rezervare la FiiViu a fost anulată.",
    "",
    "Experiență: " + providerExperience,
    "ID rezervare: " + bookingId,
    "Data: " + date,
    "Ora: " + time,
    "Persoane: " + guests,
    "Valoarea rezervării: " + amount,
    "Client: " + String(booking.customer_name || ""),
    "E-mail: " + String(booking.customer_email || ""),
    "Telefon: " + String(booking.customer_phone || ""),
    refundId ? "Rambursare Stripe: " + refundId : "",
    "",
    "Rezervarea este anulată în sistem.",
    providerRefundExplanation,
    providerMeetingPoint ? "" : "",
    providerMeetingPoint ? "Punct de întâlnire: " + providerMeetingPoint : "",
    providerInstructions ? "Instrucțiuni: " + providerInstructions : "",
    "",
    "FiiViu"
  ].filter(Boolean).join("\n");
  const providerHtml = "<h2>Rezervarea a fost anulată</h2><p>" +
    "<strong>Experiență:</strong> " + safe(providerExperience) + "<br>" +
    "<strong>ID rezervare:</strong> " + safe(bookingId) + "<br>" +
    "<strong>Data:</strong> " + safe(date) + "<br>" +
    "<strong>Ora:</strong> " + safe(time) + "<br>" +
    "<strong>Persoane:</strong> " + safe(guests) + "<br>" +
    "<strong>Valoarea rezervării:</strong> " + safe(amount) + "</p><p>" +
    "<strong>Client:</strong> " + safe(booking.customer_name) + "<br>" +
    "<strong>E-mail:</strong> " + safe(booking.customer_email) + "<br>" +
    "<strong>Telefon:</strong> " + safe(booking.customer_phone) + "</p>" +
    (refundId ? "<p><strong>Rambursare Stripe:</strong> " + safe(refundId) + "</p>" : "") +
    (providerMeetingPoint ? "<p><strong>Punct de întâlnire:</strong> " + safe(providerMeetingPoint) + "</p>" : "") +
    (providerInstructions ? "<p><strong>Instrucțiuni:</strong> " + safe(providerInstructions) + "</p>" : "") +
    "<p>Rezervarea este acum anulată în sistem.</p><p>"+safe(providerRefundExplanation)+"</p>";

  const adminSubject = "Stornierung – " + experience + " – " + bookingId;
  const adminText = [
    "Eine FiiViu-Buchung wurde storniert.",
    "",
    "Buchungs-ID: " + bookingId,
    "Erlebnis: " + experience,
    "Veranstalter: " + providerName,
    "Datum: " + date,
    "Beginn: " + time,
    "Personen: " + guests,
    "Buchungswert: " + amount,
    "Kunde: " + String(booking.customer_name || ""),
    "E-Mail: " + String(booking.customer_email || ""),
    "Telefon: " + String(booking.customer_phone || ""),
    refundId ? "Stripe-Rückerstattung: " + refundId : "",
    "",
    "FiiViu"
  ].filter(Boolean).join("\n");
  const adminHtml = "<h2>FiiViu-Buchung storniert</h2><p>" +
    "<strong>Buchungs-ID:</strong> " + safe(bookingId) + "<br>" +
    "<strong>Erlebnis:</strong> " + safe(experience) + "<br>" +
    "<strong>Veranstalter:</strong> " + safe(providerName) + "<br>" +
    "<strong>Datum:</strong> " + safe(date) + "<br>" +
    "<strong>Beginn:</strong> " + safe(time) + "<br>" +
    "<strong>Personen:</strong> " + safe(guests) + "<br>" +
    "<strong>Buchungswert:</strong> " + safe(amount) + "</p><p>" +
    "<strong>Kunde:</strong> " + safe(booking.customer_name) + "<br>" +
    "<strong>E-Mail:</strong> " + safe(booking.customer_email) + "<br>" +
    "<strong>Telefon:</strong> " + safe(booking.customer_phone) + "</p>" +
    (refundId ? "<p><strong>Stripe-Rückerstattung:</strong> " + safe(refundId) + "</p>" : "");

  const send = async (recipient, subject, html, text, language = "de", title = "Buchung storniert") => {
    const email = clean(recipient);
    if (!email) throw new Error("Keine Empfänger-E-Mail-Adresse vorhanden.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Ungültige Empfänger-E-Mail-Adresse.");
    }

    const serviceId = String(env.EMAILJS_SERVICE_ID || EMAILJS_SERVICE_ID).trim();
    const templateId = String(env.EMAILJS_TEMPLATE_ID || EMAILJS_TEMPLATE_ID).trim();
    const publicKey = String(env.EMAILJS_PUBLIC_KEY || EMAILJS_PUBLIC_KEY).trim();
    const privateKey = String(env.EMAILJS_PRIVATE_KEY || "").trim();

    if (privateKey) {
      const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_id: serviceId,
          template_id: templateId,
          user_id: publicKey,
          accessToken: privateKey,
          template_params: {
            user_name: booking.customer_name || "FiiViu",
            user_email: email,
            to_email: email,
            recipient_email: email,
            tour_title: experience,
            booking_date: date,
            booking_time: time,
            guests,
            total_price: amount,
            booking_id: bookingId,
            subject,
            customer_language: language,
            mail_language: language,
            mail_greeting: language === "de" ? "Hallo" : language === "ro" ? "Bună" : "Hello",
            mail_confirmation_title: title,
            mail_date_label: language === "de" ? "Datum" : language === "ro" ? "Data" : "Date",
            mail_time_label: language === "de" ? "Beginn" : language === "ro" ? "Ora" : "Start time",
            mail_guests_label: language === "de" ? "Personen" : language === "ro" ? "Persoane" : "Guests",
            mail_total_label: language === "de" ? "Gesamtpreis" : language === "ro" ? "Preț total" : "Total price",
            mail_booking_id_label: language === "de" ? "Buchungs-ID" : language === "ro" ? "ID rezervare" : "Booking ID",
            mail_provider_label: language === "de" ? "Veranstalter" : language === "ro" ? "Organizator" : "Provided by",
            provider_label: language === "de" ? "Veranstalter" : language === "ro" ? "Organizator" : "Provided by",
            provider_name: providerName,
            provider: providerName,
            organizer: providerName,
            mail_provider_text: "FiiViu",
            cancellation_url: "",
            cancel_url: "",
            cancel_link: "",
            booking_url: "",
            booking_link: "",
            refund_id: refundId,
            refund: refundId,
            cancellation_status: "cancelled",
            status: "cancelled",
            cancellation_message: title
          }
        })
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error("EmailJS " + response.status + ": " + body.slice(0, 500));
      }
      return;
    }

    if (env.RESEND_API_KEY) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.RESEND_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: "FiiViu <noreply@fiiviu.ro>",
          to: [email],
          subject,
          html,
          text
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(String(result?.message || result?.error || ("Resend HTTP " + response.status)).slice(0, 1000));
      }
      return;
    }

    if (env.EMAIL && typeof env.EMAIL.send === "function") {
      await env.EMAIL.send({
        to: email,
        from: "noreply@fiiviu.ro",
        subject,
        html,
        text
      });
      return;
    }

    throw new Error("Kein E-Mail-Versand ist konfiguriert.");
  };

  const updateStatus = async (kind, error) => {
    const fields = {
      customer: ["cancellation_customer_email_sent_at", "cancellation_customer_email_error"],
      organizer: ["cancellation_provider_email_sent_at", "cancellation_provider_email_error"],
      admin: ["cancellation_admin_email_sent_at", "cancellation_admin_email_error"]
    }[kind];
    if (!fields) return;
    try {
      if (error) {
        await env.DB.prepare(
          "UPDATE bookings SET " + fields[1] + "=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
        ).bind(String(error).slice(0, 1000), booking.booking_id).run();
      } else {
        await env.DB.prepare(
          "UPDATE bookings SET " + fields[0] + "=CURRENT_TIMESTAMP," + fields[1] + "=NULL,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
        ).bind(booking.booking_id).run();
      }
    } catch (dbError) {
      // Notification bookkeeping must never turn a successful cancellation
      // into an API error. Log the D1 issue and keep the mail result.
      console.error("FiiViu cancellation notification bookkeeping failed", {
        bookingId: booking.booking_id,
        kind,
        error: dbError?.message || String(dbError)
      });
    }
  };

  const knownProviderEmail = clean((await env.DB.prepare(
    "SELECT contact_email FROM providers WHERE (provider_ref=? OR name=?) AND active=1 LIMIT 1"
  ).bind(clean(booking.partner_ref) || "", clean(booking.provider_name) || "").first())?.contact_email || "").toLowerCase();
  const customerEmail = clean(booking.customer_email)?.toLowerCase() || "";
  const customerIsOrganizerMailbox = Boolean(knownProviderEmail && customerEmail && knownProviderEmail === customerEmail);

  if (!booking.cancellation_customer_email_sent_at && !customerIsOrganizerMailbox) {
    try {
      await send(booking.customer_email, customerSubject, customerHtml, customerTextBody, customerLanguage, customerLanguage === "de" ? "Buchung storniert" : customerLanguage === "ro" ? "Rezervarea a fost anulată" : "Booking cancelled");
      await updateStatus("customer", null);
      results.customer = "sent";
    } catch (error) {
      console.error("FiiViu cancellation customer email failed", error);
      await updateStatus("customer", error?.message || "Kunden-E-Mail konnte nicht gesendet werden.");
      results.customer = "error";
    }
  }

  let providerRecipient = "";
  if (!booking.cancellation_provider_email_sent_at) {
    try {
      const provider = await env.DB.prepare(
        "SELECT contact_email FROM providers WHERE (provider_ref=? OR name=?) AND active=1 LIMIT 1"
      ).bind(
        clean(booking.partner_ref) || "",
        clean(booking.provider_name) || ""
      ).first();
      providerRecipient = clean(provider?.contact_email) || "";
      if (!providerRecipient) throw new Error("Keine Veranstalter-E-Mail hinterlegt.");
      await send(providerRecipient, "Buchung storniert – " + providerExperience, providerHtml, [
        "Eine Buchung bei FiiViu wurde storniert.",
        "",
        "Erlebnis: " + providerExperience,
        "Buchungs-ID: " + bookingId,
        "Datum: " + date,
        "Beginn: " + time,
        "Personen: " + guests,
        "Buchungswert: " + amount,
        "Kunde: " + String(booking.customer_name || ""),
        "E-Mail: " + String(booking.customer_email || ""),
        "Telefon: " + String(booking.customer_phone || ""),
        refundId ? "Stripe-Rückerstattung: " + refundId : "",
        "",
        "Die Buchung ist im System storniert und die Rückerstattung wurde angestoßen.",
        "",
        "FiiViu"
      ].filter(Boolean).join("\n"), "de", "Buchung storniert");
      await updateStatus("organizer", null);
      results.organizer = "sent";
    } catch (error) {
      console.error("FiiViu cancellation organizer email failed", error);
      await updateStatus("organizer", error?.message || "Veranstalter-E-Mail konnte nicht gesendet werden.");
      results.organizer = "error";
    }
  }

  // Cancellation notifications go only to the customer and organizer.
  // The organizer receives exactly one German cancellation email; the admin mailbox
  // must not create a second/third copy of the same cancellation.

  return results;
}

async function sendConfirmationWithRetry(env, booking) {
  // Resend is the single primary provider for all three booking notifications.
  // EmailJS remains a temporary fallback only if Resend is unavailable.
  try {
    await sendResendConfirmation(env, booking);
    return;
  } catch (resendError) {
    if (!String(env.EMAILJS_PRIVATE_KEY || "").trim()) throw resendError;
    console.error("FiiViu customer confirmation Resend attempt failed; using EmailJS fallback", {
      bookingId: booking?.booking_id || "",
      message: String(resendError?.message || resendError).slice(0, 500)
    });
    await sendEmailJsConfirmation(env, booking);
  }
}

async function getCustomerOnSitePaymentMethods(env, booking, language) {
  const fallback = language === "de"
    ? "Bitte stimme die Zahlungsmöglichkeit direkt mit dem Anbieter ab."
    : language === "ro"
      ? "Te rugăm să verifici direct cu organizatorul modalitățile de plată."
      : "Please confirm the available payment method directly with the provider.";
  if (!env.DB || !booking.offer_id) return fallback;
  try {
    const offer = await env.DB.prepare(
      "SELECT pay_on_site_cash,pay_on_site_card FROM offers WHERE id=? LIMIT 1"
    ).bind(booking.offer_id).first();
    const methods = [];
    if (Number(offer?.pay_on_site_cash) === 1) {
      methods.push(language === "de" ? "Barzahlung" : language === "ro" ? "Numerar" : "Cash");
    }
    if (Number(offer?.pay_on_site_card) === 1) {
      methods.push(language === "de" ? "Kartenzahlung" : language === "ro" ? "Card" : "Card");
    }
    return methods.length ? methods.join(" / ") : fallback;
  } catch (error) {
    console.error("FiiViu customer email could not load on-site payment methods", {
      bookingId: booking.booking_id || "",
      message: String(error?.message || error).slice(0, 300)
    });
    return fallback;
  }
}

async function sendResendConfirmation(env, booking) {
  const recipient = clean(booking.customer_email);
  if (!recipient) throw new Error("Keine Kunden-E-Mail-Adresse vorhanden.");

  const language = normalizeLanguage(booking.customer_language);
  const localizedOffer = await getLocalizedEmailOffer(env, booking, language);
  const experience = String(localizedOffer?.title || booking.experience_name || "FiiViu Erlebnis").trim();
  const bookingDate = String(booking.booking_date || "");
  const bookingTime = clean(booking.booking_time) || extractTime(experience) || "";
  const guests = String(booking.guests || 1);
  const currency = String(booking.currency || "eur").toUpperCase();
  const total = (Number(booking.total_amount_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + currency;
  const onlineFee = (Number(booking.fiiviu_fee_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + currency;
  const providerDue = (Number(booking.provider_due_cents || 0) / 100).toFixed(2) + " " + currency;
  const directPayment = String(booking.payment_model || "") === "fiiviu_fee_20_direct_80";
  const fullValueConnectPayment = ["connect_separate_charges_transfers_v1", "connect_sct_held_v2", "connect_direct_charge_v1"].includes(String(booking.payment_model || ""));
  const bookingId = String(booking.booking_id || "");
  const provider = String(booking.provider_name || "FiiViu");
  const meetingPoint = String(localizedOffer?.meetingPoint || booking.meeting_point_name || "");
  const address = [booking.meeting_address, booking.meeting_city, booking.meeting_country]
    .map(value => String(value || "").trim()).filter(Boolean).join(", ") || meetingPoint;
  const mapLink = makeMeetingMapLink(booking);
  const onSitePaymentMethods = directPayment
    ? await getCustomerOnSitePaymentMethods(env, booking, language) : "";
  const cancellationHours = String(CANCELLATION_HOURS);
  const appUrl = String(env.PUBLIC_APP_URL || DEFAULT_APP_URL).replace(/\/$/, "");
  const cancellationUrl = booking.cancellation_token
    ? appUrl + "/cancel.html?token=" + encodeURIComponent(booking.cancellation_token) : "";
  const subject = language === "de" ? "Buchung bestätigt – " + experience
    : language === "ro" ? "Rezervare confirmată – " + experience : "Booking confirmed – " + experience;

  const copy = language === "de" ? {
    eyebrow:"Dein FiiViu-Erlebnis",title:"Deine Buchung ist bestätigt",greeting:"Hallo " + String(booking.customer_name || "") + ",",
    intro:"Vielen Dank für deine Buchung. Wir freuen uns, dass du dabei bist!",
    date:"Datum",time:"Beginn",guests:"Personen",total:"Gesamtpreis",paymentSummary:"Deine Zahlung im Überblick",online:"Online bezahlt (20%)",due:"Vor Ort an Anbieter (80%)",paidInFull:"Vollständig online bezahlt",
    fullOnlinePolicy:"Du hast den Gesamtbetrag online bezahlt. Bei einer Stornierung mindestens " + cancellationHours + " Stunden vor Beginn wird der Gesamtbetrag erstattet. Bei einer späteren Stornierung erfolgt keine automatische Erstattung. Bei einer Stornierung durch den Anbieter wird der Gesamtbetrag vollständig erstattet.",
    paymentMethods:"Vor Ort möglich",id:"Buchungsnummer",provider:"Veranstalter",meeting:"Treffpunkt",address:"Adresse · Google Maps",
    cancel:"Buchung stornieren",policy:"Die Onlinegebühr wird bei einer Stornierung mindestens " + cancellationHours + " Stunden vor Beginn erstattet. Bei einer Stornierung durch den Anbieter wird sie vollständig erstattet.",
    note:"Die restlichen 80 % bezahlst du direkt beim Erlebnisanbieter vor Ort. Zahlungsmöglichkeiten: " + onSitePaymentMethods + "."
  } : language === "ro" ? {
    eyebrow:"Experiența ta FiiViu",title:"Rezervarea ta este confirmată",greeting:"Bună " + String(booking.customer_name || "") + ",",
    intro:"Îți mulțumim pentru rezervare. Ne bucurăm că vei participa!",
    date:"Data",time:"Ora",guests:"Persoane",total:"Preț total",paymentSummary:"Detaliile plății",online:"Plătit online (20%)",due:"De plătit direct operatorului (80%)",paidInFull:"Plătit integral online",
    fullOnlinePolicy:"Ai plătit integral online. Dacă anulezi cu cel puțin " + cancellationHours + " ore înainte, suma integrală va fi rambursată. Pentru anulările mai târzii nu se acordă automat rambursare. Dacă operatorul anulează, suma integrală va fi rambursată.",
    paymentMethods:"Metode de plată la fața locului",id:"Cod rezervare",provider:"Organizator",meeting:"Punct de întâlnire",address:"Adresă · Google Maps",
    cancel:"Anulează rezervarea",policy:"Taxa online se rambursează la anularea cu cel puțin " + cancellationHours + " ore înainte. În cazul anulării de către operator, aceasta se rambursează integral.",
    note:"Restul de 80% se achită direct organizatorului, la fața locului. Metode disponibile: " + onSitePaymentMethods + "."
  } : {
    eyebrow:"Your FiiViu experience",title:"Your booking is confirmed",greeting:"Hello " + String(booking.customer_name || "") + ",",
    intro:"Thank you for booking with us. We’re looking forward to having you!",
    date:"Date",time:"Start time",guests:"Guests",total:"Total price",paymentSummary:"Your payment breakdown",online:"Paid online (20%)",due:"Pay the provider in person (80%)",paidInFull:"Paid online in full",
    fullOnlinePolicy:"You paid the full amount online. If you cancel at least " + cancellationHours + " hours before the start, the full amount is refunded. Later cancellations are not automatically refunded. If the provider cancels, the full amount is refunded.",
    paymentMethods:"Payment methods on site",id:"Booking reference",provider:"Provider",meeting:"Meeting point",address:"Address · Google Maps",
    cancel:"Cancel booking",policy:"The online fee is refunded if you cancel at least " + cancellationHours + " hours before the start. If the provider cancels, it is refunded in full.",
    note:"The remaining 80% is paid directly to the experience provider in person. Available payment methods: " + onSitePaymentMethods + "."
  };

  const html = renderFiiViuBookingEmail({
    eyebrow:copy.eyebrow,title:copy.title,greeting:copy.greeting,intro:copy.intro,
    highlight:directPayment
      ? {label:copy.paymentSummary,items:[
          {label:copy.online,value:onlineFee},
          {label:copy.due,value:providerDue,detail:copy.paymentMethods+": "+onSitePaymentMethods}
        ]}
      : fullValueConnectPayment
        ? {label:copy.paymentSummary,items:[{label:copy.paidInFull,value:total}]}
        : {label:copy.total,value:total},
    rows:[
      {label:copy.total,value:total},{label:copy.date,value:bookingDate},{label:copy.time,value:bookingTime},
      {label:copy.guests,value:guests},{label:copy.id,value:bookingId},{label:copy.provider,value:provider},
      {label:copy.meeting,value:meetingPoint},{label:copy.address,value:address,url:mapLink}
    ],
    note:(directPayment?copy.note+" ":fullValueConnectPayment?copy.paidInFull+". ":"")+(fullValueConnectPayment?copy.fullOnlinePolicy:copy.policy),
    actionUrl:cancellationUrl,actionLabel:copy.cancel,
    footer:"FiiViu – experiențe autentice. Această confirmare nu înlocuiește documentele fiscale emise de organizator."
  });
  const text = [
    copy.greeting,copy.title,experience,copy.total+": "+total,
    ...(directPayment?[copy.online+": "+onlineFee,copy.due+": "+providerDue,copy.paymentMethods+": "+onSitePaymentMethods]:fullValueConnectPayment?[copy.paidInFull+": "+total]:[]),
    copy.date+": "+bookingDate,copy.time+": "+bookingTime,copy.guests+": "+guests,
    copy.id+": "+bookingId,copy.provider+": "+provider,copy.meeting+": "+meetingPoint,
    copy.address+": "+address,mapLink?"Google Maps: "+mapLink:"",
    cancellationUrl?copy.cancel+": "+cancellationUrl:"",
    directPayment?copy.note:"",fullValueConnectPayment?copy.fullOnlinePolicy:copy.policy,"FiiViu"
  ].filter(Boolean).join("\n");

  await sendResendEmailWithRetry(env,{
    from:"FiiViu <noreply@fiiviu.ro>",to:[recipient],subject,html,text
  },"customer-booking");
}

async function sendEmailJsConfirmation(
  env,
  booking
) {
  const serviceId = String(
    env.EMAILJS_SERVICE_ID ||
      EMAILJS_SERVICE_ID
  ).trim();

  const templateId = String(
    env.EMAILJS_TEMPLATE_ID ||
      EMAILJS_TEMPLATE_ID
  ).trim();

  const publicKey = String(
    env.EMAILJS_PUBLIC_KEY ||
      EMAILJS_PUBLIC_KEY
  ).trim();

  const privateKey = String(
    env.EMAILJS_PRIVATE_KEY || ""
  ).trim();

  const language = normalizeLanguage(
    booking.customer_language
  );

  if (!privateKey) {
    throw new Error(
      "EMAILJS_PRIVATE_KEY is not configured"
    );
  }

  const localizedOffer = await getLocalizedEmailOffer(env, booking, language);
  const localizedTitle = String(localizedOffer?.title || booking.experience_name || "").trim();

  const subject =
    language === "de"
      ? `Buchung bestätigt – ${localizedTitle}`
      : language === "ro"
        ? `Rezervare confirmată – ${localizedTitle}`
        : `Booking confirmed – ${localizedTitle}`;

  const appUrl = String(
    env.PUBLIC_APP_URL || DEFAULT_APP_URL
  ).replace(/\/$/, "");

  const cancellationUrl =
    booking.cancellation_token
      ? `${appUrl}/cancel.html?token=${encodeURIComponent(
          booking.cancellation_token
        )}`
      : "";

  const bookingTime =
    clean(booking.booking_time) ||
    extractTime(booking.experience_name) ||
    "";

  const provider =
    booking.provider_name || "FiiViu";

  const meetingPoint =
    localizedOffer?.meetingPoint || booking.meeting_point_name || "";

  const address =
    [booking.meeting_address, booking.meeting_city, booking.meeting_country]
      .map(value => String(value || "").trim()).filter(Boolean).join(", ") || meetingPoint;

  const localizedInstructions =
    localizedOffer?.instructions || booking.meeting_instructions || "";

  const arrival =
    booking.arrival_minutes_before == null
      ? ""
      : String(
          booking.arrival_minutes_before
        );

  const cancellationHours = String(
    CANCELLATION_HOURS
  );

  const mapLink = makeMeetingMapLink(booking);
  const directPaymentModel = String(booking.payment_model || "") === "fiiviu_fee_20_direct_80";
  const fullValueConnectPayment = ["connect_separate_charges_transfers_v1", "connect_sct_held_v2", "connect_direct_charge_v1"].includes(String(booking.payment_model || ""));
  const onSitePaymentMethods = directPaymentModel
    ? await getCustomerOnSitePaymentMethods(env, booking, language) : "";
  const bookingTotal = (Number(booking.total_amount_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + String(booking.currency || "eur").toUpperCase();
  const onlineFee = (Number(booking.fiiviu_fee_cents || booking.amount_cents || 0) / 100).toFixed(2) + " " + String(booking.currency || "eur").toUpperCase();
  const providerDue = (Number(booking.provider_due_cents || 0) / 100).toFixed(2) + " " + String(booking.currency || "eur").toUpperCase();
  const totalPriceDisplay = fullValueConnectPayment
    ? bookingTotal + (language === "de" ? " (vollständig online bezahlt)" : language === "ro" ? " (plătit integral online)" : " (paid online in full)")
    : !directPaymentModel ? bookingTotal : language === "de"
    ? bookingTotal + " (davon " + onlineFee + " online an FiiViu; " + providerDue + " vor Ort an den Anbieter)"
    : language === "ro"
      ? bookingTotal + " (din care " + onlineFee + " avans achitat online; " + providerDue + " rest de plată direct operatorului)"
      : bookingTotal + " (including " + onlineFee + " deposit paid online; " + providerDue + " remaining balance due to the provider in person)";

  const params = {
    user_name: booking.customer_name,
    user_email: booking.customer_email,
    tour_title: localizedTitle,
    experience_name: localizedTitle,
    localized_title: localizedTitle,
    booking_date: booking.booking_date || "",
    booking_time: bookingTime,
    guests: String(booking.guests || 1),
    total_price: totalPriceDisplay,
    online_fee_price: `${(Number(fullValueConnectPayment ? booking.amount_cents : (booking.fiiviu_fee_cents || booking.amount_cents || 0)) / 100).toFixed(2)} ${String(booking.currency || "eur").toUpperCase()}`,
    provider_due_price: `${(Number(fullValueConnectPayment ? 0 : (booking.provider_due_cents || 0)) / 100).toFixed(2)} ${String(booking.currency || "eur").toUpperCase()}`,
    mail_online_fee_label: fullValueConnectPayment ? (language === "de" ? "Vollständig online bezahlt" : language === "ro" ? "Plătit integral online" : "Paid online in full") : language === "de" ? "Online geleistete Anzahlung (20 %)" : language === "ro" ? "Avans plătit online (20%)" : "Deposit paid online (20%)",
    mail_provider_due_label: fullValueConnectPayment ? (language === "de" ? "Keine Zahlung vor Ort" : language === "ro" ? "Nicio plată la fața locului" : "No payment due at venue") : language === "de" ? "Vor Ort an Anbieter (80 %)" : language === "ro" ? "De plătit la operator (80%)" : "Due to provider in person (80%)",
    mail_payment_note: fullValueConnectPayment
      ? (language === "de" ? "Der Gesamtbetrag wurde vollständig online bezahlt. Vor Ort ist keine weitere Zahlung erforderlich." : language === "ro" ? "Suma integrală a fost plătită online. Nu este necesară nicio plată la fața locului." : "The full amount was paid online. No additional payment is due at the venue.")
      : language === "de" ? "Die restlichen 80 % werden direkt vor Ort an den Anbieter bezahlt. Zahlungsmöglichkeiten: " + onSitePaymentMethods + "." : language === "ro" ? "Restul de 80% se plătește direct operatorului, la fața locului. Metode disponibile: " + onSitePaymentMethods + "." : "The remaining 80% is paid directly to the provider in person. Available payment methods: " + onSitePaymentMethods + ".",
    mail_payment_methods_label: fullValueConnectPayment ? (language === "de" ? "Zahlung" : language === "ro" ? "Plată" : "Payment") : language === "de" ? "Vor Ort möglich" : language === "ro" ? "Metode de plată la fața locului" : "Payment methods on site",
    mail_payment_methods: onSitePaymentMethods,
    booking_id: booking.booking_id,
    booking_url: booking.booking_access_token
      ? appUrl + "/booking.html?id=" + encodeURIComponent(String(booking.booking_id || "")) + "&token=" + encodeURIComponent(String(booking.booking_access_token))
      : "",
    booking_link: booking.booking_access_token
      ? appUrl + "/booking.html?id=" + encodeURIComponent(String(booking.booking_id || "")) + "&token=" + encodeURIComponent(String(booking.booking_access_token))
      : "",
    customer_language: language,
    subject,
    mail_language: language,
    mail_greeting: language === "de" ? "Hallo" : language === "ro" ? "Bună" : "Hello",
    mail_confirmation_title: language === "de" ? "Buchung bestätigt" : language === "ro" ? "Rezervare confirmată" : "Booking confirmed",
    mail_date_label: language === "de" ? "Datum" : language === "ro" ? "Data" : "Date",
    mail_time_label: language === "de" ? "Beginn" : language === "ro" ? "Ora" : "Start time",
    mail_guests_label: language === "de" ? "Personen" : language === "ro" ? "Persoane" : "Guests",
    mail_total_label: language === "de" ? "Gesamtpreis" : language === "ro" ? "Preț total" : "Total price",
    mail_payment_summary: ["connect_direct_charge_v1","connect_sct_held_v2"].includes(String(booking.payment_model||""))
      ? (language === "de" ? "Der Gesamtbetrag wurde vollständig online bezahlt. Vor Ort ist keine weitere Zahlung fällig."
        : language === "ro" ? "Întreaga sumă a fost plătită online. Nu mai este necesară nicio plată la locație."
        : "The full amount was paid online. No further payment is due at the venue.")
      : String(booking.payment_model||"")==="fiiviu_fee_20_direct_80"
        ? (language === "de" ? "Die Onlinegebühr von 20 % wurde bezahlt; die verbleibenden 80 % werden direkt an den Anbieter gezahlt."
          : language === "ro" ? "Taxa online de 20% a fost plătită; restul de 80% se achită direct furnizorului."
          : "The 20% online fee was paid; the remaining 80% is payable directly to the provider.")
        : (language === "de" ? "Die Zahlung wurde gemäß den Bedingungen zum Buchungszeitpunkt verarbeitet."
          : language === "ro" ? "Plata a fost procesată conform condițiilor valabile la momentul rezervării."
          : "Payment was processed under the terms in effect when the booking was made."),
    mail_booking_id_label: language === "de" ? "Buchungs-ID" : language === "ro" ? "ID rezervare" : "Booking ID",
    mail_meeting_label: language === "de" ? "Treffpunkt" : language === "ro" ? "Punct de întâlnire" : "Meeting point",
    mail_address_label: language === "de" ? "Adresse" : language === "ro" ? "Adresă" : "Address",
    mail_arrival_label: language === "de" ? "Bitte " + arrival + " Minuten vorher treffen" : language === "ro" ? "Te rugăm să ajungi cu " + arrival + " minute înainte" : "Please arrive " + arrival + " minutes before the start",
    mail_cancel_label: language === "de" ? "Buchung stornieren" : language === "ro" ? "Anulează rezervarea" : "Cancel booking",
    mail_cancel_policy: ["connect_direct_charge_v1","connect_sct_held_v2"].includes(String(booking.payment_model||""))
      ? (language === "de" ? "Der vollständig online bezahlte Betrag wird bei Stornierung mindestens " + cancellationHours + " Stunden vor Beginn vollständig erstattet. Spätere Stornierungen werden manuell geprüft; es erfolgt keine automatische Erstattung."
        : language === "ro" ? "Suma plătită integral online este rambursată complet dacă rezervarea este anulată cu cel puțin " + cancellationHours + " ore înainte. Anulările ulterioare sunt verificate manual; nu se acordă automat o rambursare."
        : "The full amount paid online is refunded when cancelled at least " + cancellationHours + " hours before the experience. Later cancellations require manual review and are not automatically refunded.")
      : language === "de" ? "Erstattung der Onlinegebühr bei Stornierung mindestens " + cancellationHours + " Stunden vorher; Anbieter-Stornierung wird vollständig erstattet." : language === "ro" ? "Taxa online se rambursează la anularea cu cel puțin " + cancellationHours + " ore înainte; anularea operatorului este rambursată integral." : "The online fee is refunded for cancellations at least " + cancellationHours + " hours ahead; provider cancellations are fully refunded.",
    mail_provider_label: language === "de" ? "Angeboten von" : language === "ro" ? "Oferit de" : "Provided by",
    provider_label: language === "de" ? "Angeboten von" : language === "ro" ? "Oferit de" : "Provided by",
    mail_provider_text: language === "de" ? "Dieses Erlebnis wird von " + provider + " durchgeführt." : language === "ro" ? "Această experiență este organizată de " + provider + "." : "This experience is operated by " + provider + ".",
    provider_name: provider,
    meeting_point_name: meetingPoint,
    meeting_address: address,
    meeting_city: booking.meeting_city || "",
    meeting_country:
      booking.meeting_country || "",
    meeting_instructions:
      localizedInstructions,
    arrival_minutes_before: arrival,
    meeting_latitude:
      booking.meeting_latitude || "",
    meeting_longitude:
      booking.meeting_longitude || "",
    meeting_map_link: mapLink,
    cancellation_url: cancellationUrl,
    cancellation_hours: cancellationHours,
    provider,
    meeting_point: meetingPoint,
    address,
    address_city: booking.meeting_city || "",
    address_country:
      booking.meeting_country || "",
    arrival_minutes: arrival,
    map_link: mapLink,
    cancel_url: cancellationUrl,
    cancel_link: cancellationUrl,
    bookingTime: bookingTime,
    start_time: bookingTime,
    startTime: bookingTime,
    start: bookingTime,
    time: bookingTime,
    providerName: provider,
    organizer: provider,
    organiser: provider,
    meetingPoint: meetingPoint,
    meetingpoint: meetingPoint,
    location: meetingPoint,
    meetingPointName: meetingPoint,
    addressLine: address,
    arrival: arrival,
    arrivalMinutes: arrival,
    cancelHours: cancellationHours,
    cancellationHours: cancellationHours,
    cancel_hours: cancellationHours,
    cancelHoursBefore: cancellationHours,
    refund_hours: cancellationHours,
    mapLink
  };

  const response = await fetch(
    "https://api.emailjs.com/api/v1.0/email/send",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        accessToken: privateKey,
        template_params: params
      })
    }
  );

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `EmailJS ${response.status}: ${text.slice(
        0,
        500
      )}`
    );
  }
}

function resolveMeetingDefaults(experienceName) {
  const source = String(
    experienceName || ""
  ).toLowerCase();

  if (
    /old town|story walk|universitate|national theatre/.test(
      source
    )
  ) {
    return {
      providerName: "FiiViu City Guides",
      name: "Universitate – National Theatre",
      address: "Piața Universității 2",
      city: "București",
      country: "Romania",
      instructions:
        "Please arrive 15 minutes before the start. Look for the FiiViu guide with a FiiViu sign near the main entrance.",
      arrivalMinutes: 15,
      latitude: "44.4354",
      longitude: "26.1027"
    };
  }

  if (
    /bike|cycling|pedal|fahrrad/.test(source)
  ) {
    return {
      providerName: "Urban Pedal Bucharest",
      name: "Piața Unirii Fountain",
      address: "Piața Unirii",
      city: "București",
      country: "Romania",
      instructions:
        "Please arrive 15 minutes before the start. Your guide will wait beside the main fountain with the bicycles.",
      arrivalMinutes: 15,
      latitude: "44.4279",
      longitude: "26.1025"
    };
  }

  if (
    /therme|spa|wellness|vip/.test(source)
  ) {
    return {
      providerName: "FiiViu Travel Experiences",
      name: "Therme Bucharest – Main Entrance",
      address: "Calea București 1K",
      city: "Balotești",
      country: "Romania",
      instructions:
        "Please arrive 20 minutes before the scheduled start. Meet the FiiViu representative at the main entrance.",
      arrivalMinutes: 20,
      latitude: "44.6568",
      longitude: "26.0774"
    };
  }

  if (
    /night out|nightlife|club|after dark/.test(
      source
    )
  ) {
    return {
      providerName: "Bucharest After Dark",
      name: "Manuc’s Inn – Main Courtyard",
      address: "Strada Franceză 62",
      city: "București",
      country: "Romania",
      instructions:
        "Please arrive 15 minutes before the start. Meet your guide in the main courtyard near the entrance.",
      arrivalMinutes: 15,
      latitude: "44.4305",
      longitude: "26.1014"
    };
  }

  if (/kart|grand prix/.test(source)) {
    return {
      providerName: "Bucharest Karting Club",
      name: "Karting Arena – Reception",
      address: "Șoseaua Pipera 4",
      city: "București",
      country: "Romania",
      instructions:
        "Please arrive 20 minutes before the start for registration and safety briefing. Bring your booking ID.",
      arrivalMinutes: 20,
      latitude: "44.4900",
      longitude: "26.1200"
    };
  }

  return {
    providerName: "FiiViu",
    name: "",
    address: "",
    city: "",
    country: "",
    instructions: "",
    arrivalMinutes: null,
    latitude: "",
    longitude: ""
  };
}

async function getLocalizedEmailOffer(env, booking, language) {
  if (!env.DB) {
    return {
      title: booking.experience_name || "",
      meetingPoint: booking.meeting_point_name || "",
      instructions: booking.meeting_instructions || ""
    };
  }

  try {
    const source = String(booking.experience_name || "").trim();
    let offerId = "";
    try {
      if (booking.payment_intent_id && env.STRIPE_SECRET_KEY) {
        const paymentIntent = await stripeGet(
          env,
          "/v1/payment_intents/" + encodeURIComponent(String(booking.payment_intent_id))
        );
        offerId = String(paymentIntent?.metadata?.offer_id || "").trim();
      }
    } catch (_) {}

    const row = offerId
      ? await env.DB.prepare(
          "SELECT title,title_en,title_ro,meeting_point_name,meeting_point_name_en,meeting_point_name_ro,meeting_instructions,meeting_instructions_en,meeting_instructions_ro FROM offers WHERE id=? LIMIT 1"
        ).bind(Number(offerId)).first()
      : await env.DB.prepare(
          "SELECT title,title_en,title_ro,meeting_point_name,meeting_point_name_en,meeting_point_name_ro,meeting_instructions,meeting_instructions_en,meeting_instructions_ro FROM offers WHERE title=? OR title_en=? OR title_ro=? LIMIT 1"
        ).bind(source, source, source).first();

    if (!row) return {
      title: source,
      meetingPoint: booking.meeting_point_name || "",
      instructions: booking.meeting_instructions || ""
    };

    return {
      title: language === "de"
        ? (row.title || row.title_en || row.title_ro)
        : language === "ro"
          ? (row.title_ro || row.title_en || row.title)
          : (row.title_en || row.title_ro || row.title),
      meetingPoint: language === "ro"
        ? (row.meeting_point_name_ro || row.meeting_point_name_en || row.meeting_point_name)
        : (row.meeting_point_name_en || row.meeting_point_name_ro || row.meeting_point_name),
      instructions: language === "ro"
        ? (row.meeting_instructions_ro || row.meeting_instructions_en || row.meeting_instructions)
        : (row.meeting_instructions_en || row.meeting_instructions_ro || row.meeting_instructions)
    };
  } catch (error) {
    console.error("FiiViu localized email offer lookup failed", error);
    return {
      title: booking.experience_name || "",
      meetingPoint: booking.meeting_point_name || "",
      instructions: booking.meeting_instructions || ""
    };
  }
}

function makeMeetingMapLink(booking) {
  const latitude = clean(
    booking.meeting_latitude
  );

  const longitude = clean(
    booking.meeting_longitude
  );

  const query =
    latitude && longitude
      ? `${latitude},${longitude}`
      : [
          booking.meeting_point_name,
          booking.meeting_address,
          booking.meeting_city,
          booking.meeting_country
        ]
          .map(clean)
          .filter(Boolean)
          .join(", ");

  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        query
      )}`
    : "";
}

function extractTime(value) {
  const match = String(value || "").match(
    /\b([01]?\d|2[0-3]):[0-5]\d\b/
  );

  return match ? match[0] : "";
}

async function stripePostJson(env,path,payload){
  const response=await fetch("https://api.stripe.com"+path,{
    method:"POST",
    headers:{Authorization:"Bearer "+String(env.STRIPE_SECRET_KEY||""),"Content-Type":"application/json","Stripe-Version":"2026-08-26.dahlia"},
    body:JSON.stringify(payload)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data?.error?.message||"Stripe request failed");
  return data;
}

async function stripeGetV2(env,path){
  const response=await fetch("https://api.stripe.com"+path,{
    headers:{Authorization:"Bearer "+String(env.STRIPE_SECRET_KEY||""),"Stripe-Version":"2026-08-26.dahlia"}
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data?.error?.message||"Stripe request failed");
  return data;
}

async function stripeGet(env, path) {
  const response = await fetch(
    `https://api.stripe.com${path}`,
    {
      headers: {
        Authorization:
          `Bearer ${env.STRIPE_SECRET_KEY}`
      }
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message ||
        "Stripe request failed"
    );
  }

  return data;
}


async function handleAdminProviderPassword(request,env){
  if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key is not configured."},500);
  if(!isAdminRequest(request,env))return json({error:"Unauthorized"},401);
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"Baza de date nu este configurată."},500);
  try{
    await ensureProvidersTable(env);
    await ensureProviderAuthTables(env);

    const body=await request.json();
    const providerRef=clean(body.providerRef).toUpperCase();
    const provider=await env.DB.prepare("SELECT provider_ref,name,contact_email,active FROM providers WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
    if(!provider)return json({error:"Veranstalter nicht gefunden."},404);
    if(Number(provider.active)!==1)return json({error:"Dieser Veranstalter ist deaktiviert."},400);

    const email=String(clean(body.email||provider.contact_email)||"").toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Eine gültige Veranstalter-E-Mail-Adresse ist erforderlich."},400);

    const existing=await env.DB.prepare("SELECT provider_ref FROM provider_accounts WHERE lower(email)=? AND provider_ref<>? LIMIT 1").bind(email,providerRef).first();
    if(existing)return json({error:"Diese E-Mail-Adresse ist bereits einem anderen Veranstalter zugeordnet."},409);

    const salt=providerRandomHex(16);
    const password=providerRandomHex(9);
    const hash=await hashProviderPassword(password,salt);

    await env.DB.prepare("INSERT INTO provider_accounts (provider_ref,email,password_salt,password_hash,active,updated_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP) ON CONFLICT(provider_ref) DO UPDATE SET email=excluded.email,password_salt=excluded.password_salt,password_hash=excluded.password_hash,active=1,updated_at=CURRENT_TIMESTAMP").bind(providerRef,email,salt,hash).run();

    // A password reset replaces the previous session. This prevents an old
    // organizer session from remaining valid after an admin reset.
    await env.DB.prepare("DELETE FROM provider_sessions WHERE provider_ref=?").bind(providerRef).run();

    const safe=(value)=>String(value??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
    const subject="Accesul dumneavoastră de organizator FiiViu";
    const text=[
      "Bun venit la FiiViu.",
      "",
      "Accesul dumneavoastră personal de organizator a fost creat.",
      "Organizator: "+provider.name,
      "E-mail: "+email,
      "Parolă temporară: "+password,
      "",
      "Autentificare: https://fiiviu.ro/provider.html",
      "",
      "FiiViu"
    ].join("\n");
    const html="<p>Bun venit la FiiViu.</p><p>Accesul dumneavoastră personal de organizator a fost creat.</p><p><strong>Organizator:</strong> "+safe(provider.name)+"<br><strong>E-mail:</strong> "+safe(email)+"<br><strong>Parolă temporară:</strong> "+safe(password)+"</p><p><a href=\"https://fiiviu.ro/provider.html\">Accesați pagina de autentificare pentru organizatori</a></p><p>FiiViu</p>";

    try{
      if(env.RESEND_API_KEY){
        const response=await fetch("https://api.resend.com/emails",{
          method:"POST",
          headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},
          body:JSON.stringify({from:"FiiViu <noreply@fiiviu.ro>",to:[email],subject,html,text})
        });
        const result=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(result?.message||result?.error||("Resend HTTP "+response.status));
      }else if(env.EMAIL){
        await env.EMAIL.send({from:"noreply@fiiviu.ro",to:email,subject,text,html});
      }else{
        throw new Error("Kein E-Mail-Versand konfiguriert.");
      }
      return json({success:true,providerRef,email,emailSent:true,loginUrl:"https://fiiviu.ro/provider.html",message:"Contul a fost creat, iar datele de acces au fost trimise prin e-mail."});
    }catch(emailError){
      console.error("FiiViu provider access email delivery failed",{code:emailError?.code||"",message:emailError?.message||"",providerRef,email});
      return json({success:true,providerRef,email,emailSent:false,emailErrorCode:emailError?.code||"EMAIL_SEND_FAILED",emailError:String(emailError?.message||"E-Mail konnte nicht versendet werden."),temporaryPassword:password,message:"Zugang wurde erstellt, aber die E-Mail konnte nicht versendet werden. Das temporäre Passwort wird einmalig angezeigt."});
    }
  }catch(error){
    console.error("FiiViu provider password setup failed",error);
    return json({error:error?.message||"Zugang konnte nicht erstellt werden."},500);
  }
}

async function handleAdminResendProviderContract(request, env) {
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (!env.DB || !String(env.RESEND_API_KEY || "").trim()) return json({ error: "Database or email service is not configured." }, 503);
  try {
    await ensureProvidersTable(env); await ensureProviderAuthTables(env); await ensureProviderRegistrationSchema(env);
    const body = await request.json().catch(() => ({})); const email = String(body.email || "").trim().toLowerCase();
    if (!email) return json({ error: "email is required." }, 400);
    const row = await env.DB.prepare("SELECT p.provider_ref,p.name,p.company_name,p.cui,p.representative_name,a.email,l.accepted_at,l.contract_version,l.contract_sha256 FROM provider_accounts a JOIN providers p ON p.provider_ref=a.provider_ref JOIN vendor_contract_logs l ON l.provider_ref=p.provider_ref WHERE lower(a.email)=? AND lower(p.contact_email)=? ORDER BY l.accepted_at DESC LIMIT 1").bind(email,email).first();
    if (!row) return json({ error: "No matching provider contract found." }, 404);
    const acceptedAt = String(row.accepted_at || ""); const version = String(row.contract_version || "");
    if (!acceptedAt || !["v1.0","v1.1","v1.2"].includes(version)) return json({ error: "Stored contract metadata is incomplete." }, 409);
    let snapshot = ["FiiViu Partnervertrag / Bedingungen fuer Erlebnisanbieter","Vertragsversion: " + version,"Platformă: FiiViu S.R.L. | https://fiiviu.ro/legal/anbieter-bedingungen.html","Anbieter: " + String(row.company_name || row.name || ""),"CUI: " + String(row.cui || ""),"Gesetzlicher Vertreter: " + String(row.representative_name || ""),"E-Mail: " + email,"Akzeptiert am (UTC): " + acceptedAt,"","1. Gegenstand und Vermittlung: FiiViu vermittelt Kunden an Anbieter und stellt Buchungs-, Zahlungs- und Kommunikationsfunktionen bereit. Der Dienstleistungsvertrag kommt direkt zwischen Kunde und Anbieter zustande. Im 20/80-Modell zahlt der Kunde 20 Prozent des Gesamtpreises online an FiiViu; die verbleibenden 80 Prozent zahlt er direkt vor Ort an den Anbieter.","2. Anbieterangaben: Der Anbieter stellt vollstaendige und richtige Unternehmens-, Kontakt-, Register- und Zahlungsdaten sowie gesetzlich erforderliche Nachweise bereit.","3. Qualitaet und Rechtmaessigkeit: Der Anbieter bietet nur rechtmaessige Leistungen an, fuer die erforderliche Genehmigungen, Versicherungen und Qualifikationen vorliegen. Preise, Verfuegbarkeit, Treffpunkt, Teilnahme-, Sicherheits- und Stornierungsangaben muessen aktuell sein.","4. Provision und Zahlungen: Die 20-Prozent-Online-Anzahlung wird ueber Stripe direkt an FiiViu gezahlt und deckt die vereinbarte Vermittlungsprovision vollstaendig ab. Der Anbieter zieht die verbleibenden 80 Prozent direkt vor Ort ein, bar und/oder per Kartenterminal entsprechend den im Angebot angegebenen Zahlungsarten.","5. Ranking und Sichtbarkeit: Die Platzierung kann von Kategorie, Verfuegbarkeit, Relevanz, Aktualitaet, Preis, Nachfrage, Qualitaet und Vollstaendigkeit abhaengen. Eine bestimmte Platzierung wird nicht garantiert.","6. Sperrung und Beendigung: FiiViu kann Angebote bei gesetzlichen Pflichten, Sicherheitsrisiken, fehlenden Nachweisen, erheblichen Vertragsverletzungen oder unrichtigen Angaben sperren oder entfernen. Gesetzliche Rechte bleiben unberuehrt.","7. Anbieterbeschwerden: Beschwerden zu technischen Problemen, Massnahmen oder diesen Bedingungen koennen kostenlos an info@fiiviu.ro gerichtet werden.","8. Datenschutz: Beide Parteien beachten die anwendbaren Datenschutzgesetze. Der Anbieter verwendet Kundendaten nur im rechtlich zulaessigen Umfang.","9. Geistiges Eigentum: Der Anbieter gewaehrleistet die rechtmaessige Nutzung seiner Bilder, Texte, Marken und sonstigen Inhalte und raeumt FiiViu ein einfaches Nutzungsrecht fuer die Plattformdarstellung ein.","10. Haftung: Der Anbieter haftet nach den gesetzlichen Vorschriften fuer seine Leistung und fuer rechtswidrige oder unrichtige von ihm bereitgestellte Inhalte.","11. Aenderungen: Bedingungen werden mit angemessener Vorankuendigung geaendert, soweit gesetzlich erforderlich. Wesentliche Aenderungen wirken nicht unzulaessig auf bereits geschlossene Buchungen zurueck.","12. Anwendbares Recht: Es gilt rumaenisches Recht unter Beachtung zwingender EU- und Verbraucherschutzvorschriften.","13. Unternehmensangaben: Die vollstaendigen Unternehmensdaten von FiiViu S.R.L. werden vor dem oeffentlichen Launch im Impressum veroeffentlicht.","","Diese Vertragsfassung wird durch die ausdrueckliche elektronische Zustimmung des angegebenen gesetzlichen Vertreters angenommen. Die Zustimmung wird mit Zeitstempel, IP-Adresse, User-Agent, Vertragsversion und SHA-256-Pruefsumme protokolliert."].join("\n");
    if (version === "v1.2") snapshot = buildProviderContractSnapshotV12({companyName:String(row.company_name || row.name || ""),cui:String(row.cui || ""),representativeName:String(row.representative_name || ""),email,acceptedAt});
    if (version === "v1.1") snapshot = ["FiiViu – Contract de parteneriat și condiții pentru furnizorii de experiențe","Versiunea contractului: "+version,"Platformă: FiiViu S.R.L. | https://fiiviu.ro/legal/anbieter-bedingungen.html","Furnizor: "+String(row.company_name || row.name || ""),"CUI: "+String(row.cui || ""),"Reprezentant legal: "+String(row.representative_name || ""),"E-mail: "+email,"Acceptat la (UTC): "+acceptedAt,"","1. Obiect și intermediere: FiiViu conectează clienții cu furnizorii și oferă funcții de rezervare, plată și comunicare. Contractul de prestare a serviciului se încheie direct între client și furnizor. În modelul 20/80, clientul plătește online către FiiViu 20% din prețul total, iar restul de 80% direct furnizorului, la fața locului.","2. Datele furnizorului: Furnizorul transmite date complete și corecte despre companie, contact, registru și plăți, precum și documentele justificative cerute de lege.","3. Calitate și legalitate: Furnizorul oferă numai servicii legale pentru care deține autorizațiile, asigurările și calificările necesare. Informațiile despre preț, disponibilitate, locul întâlnirii, participare, siguranță și anulare trebuie să fie actuale.","4. Comision și plăți: Avansul online de 20% este plătit prin Stripe direct către FiiViu și acoperă integral comisionul de intermediere convenit. Furnizorul încasează restul de 80% direct la fața locului, în numerar și/sau prin terminal de card, conform metodelor indicate în ofertă.","5. Ordine și vizibilitate: Poziționarea poate depinde de categorie, disponibilitate, relevanță, actualitate, preț, cerere, calitate și completitudinea datelor. Nu este garantată o anumită poziție.","6. Suspendare și încetare: FiiViu poate suspenda sau elimina ofertele atunci când o impun obligațiile legale, riscurile de siguranță, lipsa documentelor, încălcările contractuale grave sau informațiile incorecte. Drepturile prevăzute de lege rămân valabile.","7. Reclamațiile furnizorilor: Reclamațiile privind probleme tehnice, măsuri sau aceste condiții pot fi trimise gratuit la info@fiiviu.ro.","8. Protecția datelor: Ambele părți respectă legislația aplicabilă privind protecția datelor. Furnizorul utilizează datele clienților numai în limitele permise de lege.","9. Proprietate intelectuală: Furnizorul garantează utilizarea legală a imaginilor, textelor, mărcilor și celorlalte materiale și acordă FiiViu un drept neexclusiv de utilizare pentru afișarea pe platformă.","10. Răspundere: Furnizorul răspunde potrivit legii pentru serviciile sale și pentru conținutul ilegal sau incorect furnizat.","11. Modificări: Modificările condițiilor sunt comunicate cu un preaviz rezonabil atunci când legea o cere. Modificările importante nu se aplică retroactiv rezervărilor încheiate, cu excepția cazurilor permise de lege.","12. Legea aplicabilă: Se aplică dreptul român, cu respectarea normelor imperative ale UE și a protecției consumatorilor.","13. Datele societății: Datele complete ale FiiViu S.R.L. vor fi publicate înainte de lansarea publică pe pagina de informații juridice.","","Această versiune a contractului este acceptată prin consimțământul electronic expres al reprezentantului legal indicat. Acceptarea este înregistrată cu marcaj temporal, adresă IP, User-Agent, versiunea contractului și amprenta SHA-256."].join("\n");
    if (await hashProviderSession(snapshot) !== String(row.contract_sha256 || "")) return json({ error: "Contract hash mismatch; no email sent." }, 409);
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Authorization": "Bearer " + String(env.RESEND_API_KEY).trim(), "Content-Type": "application/json" }, body: JSON.stringify({ from: "FiiViu <noreply@fiiviu.ro>", to: [email], subject: "Contractul de parteneriat FiiViu acceptat (" + version + ")", text: "În atașament găsiți contractul de parteneriat acceptat la data de " + acceptedAt + " UTC.", attachments: [{ filename: "FiiViu-Contract-Parteneriat-" + version + ".pdf", content: buildProviderContractPdf(snapshot) }] }) });
    const result = await response.json().catch(() => ({})); if (!response.ok) return json({ error: result.message || result.error || "Resend rejected the request." }, 502);
    return json({ success: true, providerRef: row.provider_ref, email: email, contractAcceptedAt: acceptedAt });
  } catch (error) { console.error("Provider contract resend failed", { message: error && error.message || "unknown" }); return json({ error: "Provider contract resend failed." }, 500); }
}
async function handleProviderRegistration(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"Baza de date nu este configurată."},500);
  // Account registration must not be blocked by an optional contract-email delivery outage.
  try{
    await ensureProvidersTable(env);
    await ensureProviderAuthTables(env);
    await ensureProviderRegistrationSchema(env);
    const body=await request.json().catch(()=>({}));
    const companyName=String(body.company_name||"").trim().slice(0,180);
    const cuiRaw=String(body.cui||"").trim().toUpperCase().replace(/\s+/g,"");
    const cui=cuiRaw.replace(/^RO/,"");
    const representativeName=String(body.representative_name||"").trim().slice(0,160);
    const email=String(body.email||"").trim().toLowerCase();
    const password=String(body.password||"");
    if(!companyName||!representativeName||!email||!cui)return json({error:"Completați toate câmpurile obligatorii."},400);
    if(!/^\d{2,10}$/.test(cui))return json({error:"Introduceți un CUI românesc valid, format din 2 până la 10 cifre."},400);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:"Introduceți o adresă de e-mail validă."},400);
    if(password.length<12||password.length>128)return json({error:"Parola trebuie să conțină între 12 și 128 de caractere."},400);
    if(body.privacy_notice_acknowledged!==true)return json({error:"Trebuie să confirmați că ați luat la cunoștință informarea privind prelucrarea datelor personale."},400);
    if(body.accept_contract!==true)return json({error:"Trebuie să acceptați în mod explicit contractul de parteneriat și condițiile privind comisionul."},400);
    const existingEmail=await env.DB.prepare("SELECT provider_ref FROM provider_accounts WHERE lower(email)=? LIMIT 1").bind(email).first();
    if(existingEmail)return json({error:"Există deja un cont de furnizor pentru această adresă de e-mail. Autentificați-vă."},409);
    const existingCui=await env.DB.prepare("SELECT provider_ref FROM providers WHERE cui=? LIMIT 1").bind(cui).first();
    if(existingCui)return json({error:"Acest CUI este deja înregistrat. Pentru ajutor, contactați info@fiiviu.ro."},409);
    const base=companyName.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]+/g,"").slice(0,10)||"PROVIDER";
    let providerRef="";
    for(let attempt=0;attempt<8;attempt++){
      const candidate=base+"-"+providerRandomHex(4).toUpperCase();
      const collision=await env.DB.prepare("SELECT provider_ref FROM providers WHERE provider_ref=? LIMIT 1").bind(candidate).first();
      if(!collision){providerRef=candidate;break;}
    }
    if(!providerRef)throw new Error("Provider reference could not be generated.");
    const salt=providerRandomHex(16);
    const passwordHash=await hashProviderPassword(password,salt);
    const acceptedAt=new Date().toISOString();
    const ipAddress=String(request.headers.get("CF-Connecting-IP")||"unknown").slice(0,128);
    const userAgent=String(request.headers.get("User-Agent")||"unknown").slice(0,1000);
    const contractVersion="v1.2";
    const contractSnapshot=buildProviderContractSnapshotV12({companyName,cui,representativeName,email,acceptedAt});
    const contractHash=await hashProviderSession(contractSnapshot);
    const contractLogId=crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO providers (provider_ref,name,contact_email,company_name,cui,representative_name,active) VALUES (?,?,?,?,?,?,1)").bind(providerRef,companyName,email,companyName,cui,representativeName),
      env.DB.prepare("INSERT INTO provider_accounts (provider_ref,email,password_salt,password_hash,active,updated_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP)").bind(providerRef,email,salt,passwordHash),
      env.DB.prepare("INSERT INTO vendor_contract_logs (id,provider_ref,accepted_at,ip_address,user_agent,contract_version,contract_sha256,privacy_notice_acknowledged,privacy_notice_version) VALUES (?,?,?,?,?,?,?,?,?)").bind(contractLogId,providerRef,acceptedAt,ipAddress,userAgent,contractVersion,contractHash,1,"provider-privacy-notice-v1")
    ]);
    let emailSent=false;
    try{
      const pdf=buildProviderContractPdf(contractSnapshot);
      const response=await fetch("https://api.resend.com/emails",{
        method:"POST",
        headers:{"Authorization":"Bearer "+String(env.RESEND_API_KEY).trim(),"Content-Type":"application/json"},
        body:JSON.stringify({
          from:"FiiViu <noreply@fiiviu.ro>",
          to:[email],
          subject:"Contractul de parteneriat FiiViu acceptat (v1.2)",
          text:"Îți mulțumim pentru înregistrarea la FiiViu. În atașament găsești contractul de parteneriat, versiunea v1.2, acceptat la data de "+acceptedAt+" UTC. Autentificare: https://fiiviu.ro/provider.html",
          html:"<p>Îți mulțumim pentru înregistrarea la FiiViu.</p><p>În atașament găsești contractul de parteneriat, versiunea <strong>v1.2</strong>, acceptat la data de "+acceptedAt+" UTC.</p><p><a href=\"https://fiiviu.ro/provider.html\">Accesează panoul furnizorului</a></p>",
          attachments:[{filename:"FiiViu-Contract-Parteneriat-v1.2.pdf",content:pdf}]
        })
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result?.message||result?.error||("Resend HTTP "+response.status));
      emailSent=true;
    }catch(mailError){
      console.error("Provider contract email delivery failed",{providerRef,code:mailError?.code||"EMAIL_SEND_FAILED",message:mailError?.message||""});
    }
    return json({success:true,providerRef,emailSent,contractVersion,contractAcceptedAt:acceptedAt,message:emailSent?"Înregistrarea a fost finalizată, iar contractul de parteneriat acceptat a fost trimis în format PDF.":"Contul și acceptarea contractului au fost înregistrate, dar trimiterea contractului PDF prin e-mail a eșuat. Contactați info@fiiviu.ro."},201);
  }catch(error){
    console.error("Provider self-registration failed",{message:error?.message||"unknown"});
    return json({error:error?.message||"Înregistrarea a eșuat."},500);
  }
}

function buildProviderContractSnapshotV12({companyName,cui,representativeName,email,acceptedAt}){
  return [
    "FiiViu - Contract de parteneriat si conditii pentru furnizorii de experiente",
    "Versiunea contractului: v1.2",
    "Platforma: FiiViu | https://fiiviu.ro/legal/anbieter-bedingungen.html",
    "Datele de identificare ale operatorului platformei:",
    "Denumire completa: ____________________",
    "CUI: ____________________",
    "Numar Registrul Comertului: ____________________",
    "Adresa completa a sediului social: ____________________",
    "Cod TVA (daca exista): ____________________",
    "Furnizor: "+companyName,
    "CUI: "+cui,
    "Reprezentant legal: "+representativeName,
    "E-mail: "+email,
    "Acceptat la (UTC): "+acceptedAt,
    "",
    "1. Obiect: FiiViu conecteaza clientii cu furnizorii si pune la dispozitie functii de rezervare, plata si comunicare. Contractul de prestare a serviciului se incheie direct intre client si furnizor. In modelul 20/80, clientul plateste online catre FiiViu 20% din pretul total; restul de 80% se plateste direct furnizorului, la fata locului. Furnizorul ramane responsabil pentru executarea legala, sigura si conforma cu contractul.",
    "2. Datele furnizorului: Furnizorul transmite numele, adresa, telefonul, e-mailul, datele registrului, informatiile de plata si celelalte dovezi cerute de lege. FiiViu poate amana listarea pana la primirea datelor obligatorii.",
    "3. Calitate si legalitate: Furnizorii pot oferi numai servicii legale pentru care detin autorizatiile, asigurarile si calificarile necesare. Informatiile privind pretul, disponibilitatea, locul intalnirii, participarea, siguranta si anularea trebuie sa fie corecte si actuale.",
    "4. Comision si plati: In modelul actual 20/80, clientul plateste online catre FiiViu, prin Stripe, 20% din pretul total. Aceasta suma reprezinta comisionul integral de intermediere al FiiViu; furnizorul incaseaza restul de 80% direct de la client, la fata locului, in numerar si/sau cu cardul, conform metodelor activate in oferta. FiiViu nu incaseaza si nu vireaza furnizorului suma de 80%. In programul actual nu se percep taxe de inregistrare, configurare, listare, lunare sau abonament si niciun comision separat suplimentar de la furnizor. Comisionul de 20% se aplica unei rezervari confirmate dupa plata online reusita. Anularile sunt reglementate la sectiunea 16; avansul online poate fi retinut daca clientul anuleaza cu mai putin de 24 de ore inainte de inceperea experientei.",
    "5. Ordonare si vizibilitate: Pozitia ofertelor poate depinde de categorie, disponibilitate, relevanta pentru cautare, actualitate, pret, cerere, calitate si completitudinea tehnica a datelor. Evidentierile comerciale platite, daca exista, vor fi marcate ca atare. Nu este garantata o anumita pozitie.",
    "6. Suspendare si incetare: FiiViu poate suspenda sau elimina oferte daca legea, riscurile de securitate, lipsa documentelor, incalcarile contractuale semnificative sau informatiile incorecte o impun. Motivele vor fi comunicate pe un suport durabil atunci cand legea o cere. Incetarea obisnuita respecta termenele convenite si drepturile imperative.",
    "7. Reclamatii ale furnizorilor: Furnizorii pot depune gratuit reclamatii privind probleme tehnice, masuri sau acesti termeni la info@fiiviu.ro. FiiViu va analiza reclamatiile intr-un termen rezonabil si va comunica individual rezultatul. Daca FiiViu se califica drept intreprindere mica in sensul Regulamentului (UE) 2019/1150, se aplica exceptiile legale pentru anumite obligatii P2B; acest statut este verificat intern.",
    "8. Protectia datelor: Datele personale ale furnizorilor sunt prelucrate conform politicii de confidentialitate si legislatiei aplicabile. Furnizorii trebuie sa utilizeze datele personale ale clientilor numai in limitele permise de lege.",
    "9. Proprietate intelectuala: Furnizorii garanteaza ca imaginile, textele, marcile si celelalte materiale furnizate FiiViu pot fi utilizate legal si nu incalca drepturile tertilor. FiiViu primeste un drept neexclusiv de utilizare pentru platforma pe durata si in scopul relatiei.",
    "10. Raspundere: Furnizorii raspund potrivit legii pentru serviciile si continutul ilegal sau inexact furnizat. Orice despagubire catre FiiViu se aplica numai in masura permisa de lege si daca prejudiciul rezulta dintr-o incalcare imputabila furnizorului.",
    "11. Modificari: Modificarile sunt comunicate cu un termen rezonabil atunci cand legea o cere. Modificarile importante nu se aplica retroactiv rezervarilor incheiate, cu exceptia cazurilor permise de lege.",
    "12. Legea aplicabila: Se aplica dreptul roman, cu respectarea normelor imperative ale UE si a protectiei consumatorilor. Competenta se stabileste potrivit normelor imperative aplicabile.",
    "13. Datele societatii: Datele de identificare ale operatorului platformei FiiViu vor fi completate din documentele oficiale: denumire completa, CUI, numar de inregistrare la Registrul Comertului, adresa completa a sediului social si cod TVA (daca exista). Pana la completare, aceste campuri raman necompletate.",
    "14. Contul furnizorului si oferte: Dupa inregistrarea reusita, furnizorul primeste acces la propriul cont. Din acest cont isi poate crea ofertele si, in masura in care functia este disponibila, le poate modifica si poate consulta rezervarile si detaliile aferente contului sau. Ofertele pot fi supuse verificarii sau aprobarii FiiViu inainte de publicare. Datele de autentificare trebuie pastrate confidential.",
    "15. Rezervari si prestarea serviciilor: Furnizorul trebuie sa mentina corecte si actuale preturile, datele, capacitatea disponibila, punctul de intalnire, descrierea serviciului si metodele de plata la fata locului activate. O rezervare confirmata prin FiiViu dupa plata online trebuie onorata conform informatiilor afisate in oferta. Furnizorul raspunde pentru personal, autorizatii, siguranta, calitate, informarea clientilor, documentele fiscale si taxele aferente serviciului. Nu pot fi solicitate taxe suplimentare nedeclarate.",
    "16. Anulari si neprezentare: Daca clientul anuleaza cu cel putin 24 de ore inainte de inceperea experientei, avansul online de 20% este rambursat integral prin metoda initiala de plata. Daca anuleaza cu mai putin de 24 de ore inainte, avansul online nu se ramburseaza, in principiu. Dupa inceperea experientei, anularea online nu mai este disponibila. Daca furnizorul anuleaza o rezervare confirmata, avansul online de 20% este rambursat integral; furnizorul trebuie sa raporteze fara intarziere anularea prin contul sau catre FiiViu si sa informeze clientul. In caz de neprezentare a clientului, avansul online nu se ramburseaza, in principiu, conform politicii de anulare si legii aplicabile. FiiViu nu incaseaza restul de 80% de la fata locului.",
    "17. Vizibilitate si promovare: FiiViu poate promova ofertele prin website, campanii digitale, retele sociale, materiale publicitare si suporturi cu cod QR amplasate in unitati de cazare precum apartamente de vacanta/Airbnb si alte locatii partenere din turism. Aceste activitati se pot modifica; nu se garanteaza un anumit nivel de vizibilitate, un numar de solicitari sau rezervari ori o anumita pozitie.",
    "18. Comunicarea cu clientii: Furnizorul poate utiliza datele de rezervare si de contact numai pentru executarea si gestionarea rezervarii respective si in alte scopuri permise de lege. Clientii nu pot fi determinati sa efectueze plati nedeclarate sau rezervari in afara platformei.",
    "",
    "Consimtamant electronic expres: reprezentantul legal bifeaza personal caseta de acceptare in formularul de inregistrare. Acceptarea este inregistrata cu marcaj temporal, adresa IP, User-Agent, versiunea contractului si amprenta SHA-256."
  ].join("\n");
}

function buildProviderContractPdf(snapshot){
  const ascii=String(snapshot||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[–—]/g,"-").replace(/[“”]/g,'"').replace(/[’‘]/g,"'").replace(/[^\x20-\x7E\n]/g," ");
  const wrapped=[];
  for(const sourceLine of ascii.split("\n")){
    if(!sourceLine){wrapped.push("");continue;}
    let remaining=sourceLine;
    while(remaining.length>88){
      let cut=remaining.lastIndexOf(" ",88);
      if(cut<35)cut=88;
      wrapped.push(remaining.slice(0,cut));
      remaining=remaining.slice(cut).trimStart();
    }
    wrapped.push(remaining);
  }
  const pages=[];
  for(let i=0;i<wrapped.length;i+=48)pages.push(wrapped.slice(i,i+48));
  if(!pages.length)pages.push(["Contract de parteneriat FiiViu"]);
  const objects=[];
  objects[1]="<< /Type /Catalog /Pages 2 0 R >>";
  const pageRefs=pages.map((_,i)=>(5+i*2)+" 0 R").join(" ");
  objects[2]="<< /Type /Pages /Kids ["+pageRefs+"] /Count "+pages.length+" >>";
  objects[3]="<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  const pdfVersion=String(snapshot||"").match(/(?:Versiunea contractului|Vertragsversion):\s*(v\d+\.\d+)/i)?.[1]||"v1.2";
  objects[4]="<< /Producer (FiiViu) /Title (Contract de parteneriat FiiViu "+pdfVersion+") >>";
  pages.forEach((lines,i)=>{
    const pageId=5+i*2,streamId=pageId+1;
    const commands=["BT","/F1 10 Tf","48 790 Td","13 TL"];
    for(const line of lines){
      const safe=line.replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)");
      commands.push("("+safe+") Tj","T*");
    }
    commands.push("ET");
    const stream=commands.join("\n");
    objects[pageId]="<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents "+streamId+" 0 R >>";
    objects[streamId]="<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream";
  });
  let pdf="%PDF-1.4\n";
  const offsets=[0];
  for(let id=1;id<objects.length;id++){
    offsets[id]=pdf.length;
    pdf+=id+" 0 obj\n"+objects[id]+"\nendobj\n";
  }
  const xrefOffset=pdf.length;
  pdf+="xref\n0 "+objects.length+"\n0000000000 65535 f \n";
  for(let id=1;id<objects.length;id++)pdf+=String(offsets[id]).padStart(10,"0")+" 00000 n \n";
  pdf+="trailer\n<< /Size "+objects.length+" /Root 1 0 R /Info 4 0 R >>\nstartxref\n"+xrefOffset+"\n%%EOF";
  return btoa(pdf);
}


async function ensureProviderRegistrationSchema(env){
  const providerRows=await env.DB.prepare("PRAGMA table_info(providers)").all();
  const providerColumns=new Set((providerRows.results||[]).map(row=>String(row.name||"")));
  const offerRows=await env.DB.prepare("PRAGMA table_info(offers)").all();
  const offerColumns=new Set((offerRows.results||[]).map(row=>String(row.name||"")));
  const logTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='vendor_contract_logs' LIMIT 1").first();
  const missing=["company_name","cui","representative_name"].filter(name=>!providerColumns.has(name));
  for(const name of ["pay_on_site_cash","pay_on_site_card"])if(!offerColumns.has(name))missing.push("offers."+name);
  if(!logTable)missing.push("vendor_contract_logs");
  if(missing.length)throw new Error("Provider registration schema is incomplete. Apply migration 018_provider_self_registration_contracts.sql. Missing: "+missing.join(", "));
}

async function handleProviderLogin(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"Baza de date nu este configurată."},500);
  try{
    await ensureProvidersTable(env); await ensureProviderAuthTables(env);
    const body=await request.json(),email=clean(body.email).toLowerCase(),password=String(body.password||"");
    if(!email||!password)return json({error:"Adresa de e-mail și parola sunt obligatorii."},400);
    const account=await env.DB.prepare("SELECT a.provider_ref,a.password_salt,a.password_hash,a.active,p.name,p.connect_account_id,p.active AS provider_active FROM provider_accounts a JOIN providers p ON p.provider_ref=a.provider_ref WHERE lower(a.email)=? LIMIT 1").bind(email).first();
    if(!account||Number(account.active)!==1||Number(account.provider_active)!==1)return json({error:"Adresa de e-mail sau parola sunt incorecte."},401);
    if(await hashProviderPassword(password,account.password_salt)!==String(account.password_hash||""))return json({error:"Adresa de e-mail sau parola sunt incorecte."},401);
    const session=await createProviderSession(env,String(account.provider_ref));
    const response=json({success:true,providerRef:String(account.provider_ref),provider:{name:account.name,connectAccountId:account.connect_account_id}});
    response.headers.set("Set-Cookie",providerSessionCookie(session.raw));
    return response;
  }catch(error){return json({error:error?.message||"Autentificarea nu a reușit."},500)}
}

async function handleProviderSession(request,env){
  if(request.method!=="GET")return json({error:"Method Not Allowed"},405);
  const providerRef=await authenticateProviderSession(request,env);
  if(!providerRef)return json({authenticated:false},401);
  const provider=await env.DB.prepare("SELECT provider_ref,name,contact_email,connect_account_id,active FROM providers WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
  if(!provider||Number(provider.active)!==1)return json({authenticated:false},401);
  return json({authenticated:true,provider});
}

async function handleProviderTestBooking(request, env) {
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB) return json({ error: "D1 database not configured" }, 500);

  const providerRef = await providerRefFromSession(request, env);
  if (!providerRef) return json({ error: "Unauthorized provider credentials" }, 401);

  try {
    const body = await request.json().catch(() => ({}));
    const customerEmail = clean(body.customerEmail);
    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return json({ error: "Bitte eine gültige Test-E-Mail-Adresse eingeben." }, 400);
    }

    await ensureBookingColumns(env);
    await ensureProvidersTable(env);

    // Provider test bookings intentionally stay independent of Stripe Connect.
    // They simulate a paid booking while the platform remains in Stripe test mode.
    const provider = await env.DB.prepare(
      "SELECT provider_ref,name,contact_email,connect_account_id,active FROM providers WHERE provider_ref=? AND active=1 LIMIT 1"
    ).bind(providerRef).first();
    if (!provider) return json({ error: "Veranstalter nicht gefunden." }, 404);

    const now = new Date();
    const bookingId = "TEST-" + now.getTime().toString(36).toUpperCase() + "-" + providerRef;
    const paymentIntentId = "test_pi_" + now.getTime().toString(36) + "_" + providerRef.toLowerCase();
    const bookingDate = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);
    const bookingTime = "18:00";
    const cancellationToken = providerRandomHex(24);

    const booking = {
      booking_id: bookingId,
      payment_intent_id: paymentIntentId,
      status: "confirmed",
      payment_status: "paid",
      customer_name: "FiiViu Testgast",
      customer_email: customerEmail,
      customer_phone: "",
      customer_language: "de",
      experience_name: "Rezervare de test FiiViu",
      booking_date: bookingDate,
      booking_time: bookingTime,
      guests: 2,
      amount_cents: 100,
      currency: "eur",
      meeting_point_name: "Test-Treffpunkt",
      meeting_address: "Teststraße 1",
      meeting_city: "Bucharest",
      meeting_country: "Romania",
      meeting_instructions: "Aceasta este o rezervare internă de test.",
      arrival_minutes_before: 15,
      meeting_latitude: "",
      meeting_longitude: "",
      partner_ref: null,
      provider_name: provider.name,
      provider_connect_account_id: provider.connect_account_id,
      cancellation_token: cancellationToken
    };

    await env.DB.prepare(
      `INSERT INTO bookings (
        booking_id,payment_intent_id,status,payment_status,customer_name,customer_email,customer_phone,
        customer_language,experience_name,booking_date,booking_time,guests,amount_cents,currency,
        meeting_point_name,meeting_address,meeting_city,meeting_country,meeting_instructions,
        arrival_minutes_before,meeting_latitude,meeting_longitude,partner_ref,provider_name,
        provider_connect_account_id,cancellation_token,created_at,updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`
    ).bind(
      booking.booking_id,booking.payment_intent_id,booking.status,booking.payment_status,
      booking.customer_name,booking.customer_email,booking.customer_phone,booking.customer_language,
      booking.experience_name,booking.booking_date,booking.booking_time,booking.guests,booking.amount_cents,
      booking.currency,booking.meeting_point_name,booking.meeting_address,booking.meeting_city,
      booking.meeting_country,booking.meeting_instructions,booking.arrival_minutes_before,
      booking.meeting_latitude,booking.meeting_longitude,booking.partner_ref,booking.provider_name,
      booking.provider_connect_account_id,booking.cancellation_token
    ).run();

    const emailErrors = [];
    try {
      await sendProviderBookingNotification(env, booking);
    } catch (error) {
      emailErrors.push("E-mail către furnizor: trimiterea nu a reușit.");
    }
    await sendProviderPushNotification(env, {...booking,provider_ref:provider.provider_ref});

    try {
      await sendConfirmationWithRetry(env, booking);
      await env.DB.prepare(
        "UPDATE bookings SET confirmation_email_sent_at=CURRENT_TIMESTAMP,confirmation_email_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
      ).bind(booking.booking_id).run();
    } catch (error) {
      const message = String(error?.message || error).slice(0, 1000);
      emailErrors.push("E-mailul clientului: trimiterea nu a reușit.");
      await env.DB.prepare(
        "UPDATE bookings SET confirmation_email_error=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?"
      ).bind(message, booking.booking_id).run();
    }

    return json({
      success: true,
      booking_id: booking.booking_id,
      customer_email: customerEmail,
      provider_email: clean(provider.contact_email),
      email_errors: emailErrors,
      message: emailErrors.length
        ? "Rezervarea de test a fost creată, dar cel puțin un e-mail nu a putut fi trimis."
        : "Rezervarea de test a fost creată, iar e-mailurile au fost trimise."
    });
  } catch (error) {
    console.error("FiiViu provider test booking failed", error);
    return json({ error: error?.message || "Rezervarea de test nu a putut fi creată." }, 500);
  }
}

async function handleProviderAccountCancellation(request, env) {
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!env.DB) return json({ error: "Baza de date nu este configurată." }, 500);

  const providerRef = await providerRefFromSession(request, env);
  if (!providerRef) return json({ error: "Autentificați-vă pentru a confirma închiderea contului de furnizor." }, 401);

  try {
    const body = await request.json().catch(() => ({}));
    if (body.confirm_cancellation !== true) {
      return json({ error: "Confirmați în mod explicit închiderea contului." }, 400);
    }

    await ensureProvidersTable(env);
    await ensureProviderAuthTables(env);
    const provider = await env.DB.prepare(
      "SELECT provider_ref, name, active FROM providers WHERE provider_ref=? LIMIT 1"
    ).bind(providerRef).first();
    if (!provider) return json({ error: "Furnizorul nu a fost găsit." }, 404);

    // Keep contract acceptance and booking/settlement history for audit and legal retention.
    // Disable access instead of deleting historical or financial records.
    await env.DB.batch([
      env.DB.prepare("UPDATE providers SET active=0, updated_at=CURRENT_TIMESTAMP WHERE provider_ref=?").bind(providerRef),
      env.DB.prepare("UPDATE provider_accounts SET active=0, updated_at=CURRENT_TIMESTAMP WHERE provider_ref=?").bind(providerRef),
      env.DB.prepare("DELETE FROM provider_sessions WHERE provider_ref=?").bind(providerRef),
      env.DB.prepare("DELETE FROM provider_push_subscriptions WHERE provider_ref=?").bind(providerRef)
    ]);

    const response = json({
      success: true,
      cancelled: true,
      provider_ref: providerRef,
      message: "Accesul furnizorului a fost dezactivat. Documentele contractuale și istoricul rezervărilor vor fi păstrate conform obligațiilor legale."
    });
    response.headers.set("Set-Cookie", providerSessionCookie("", 0));
    return response;
  } catch (error) {
    console.error("FiiViu provider account cancellation failed", error);
    return json({ error: error?.message || "Închiderea contului nu a putut fi procesată." }, 500);
  }
}

async function handleProviderLogout(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  try{if(env.DB){await ensureProviderAuthTables(env);const raw=providerSessionFromRequest(request);if(raw)await env.DB.prepare("DELETE FROM provider_sessions WHERE session_hash=?").bind(await hashProviderSession(raw)).run();}}catch(_){}
  const response=json({success:true}); response.headers.set("Set-Cookie",providerSessionCookie("",0)); return response;
}

async function stripePostForm(env,path,params){
  const body=new URLSearchParams();
  for(const [key,value] of Object.entries(params||{})) body.set(key,String(value??""));
  const response=await fetch("https://api.stripe.com"+path,{method:"POST",headers:{Authorization:"Bearer "+String(env.STRIPE_SECRET_KEY||""),"Content-Type":"application/x-www-form-urlencoded"},body});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data?.error?.message||"Stripe request failed");
  return data;
}

async function providerRefFromSession(request,env){
  return await authenticateProviderSession(request,env);
}

async function ensureOffersTable(env){
  const columns=await env.DB.prepare("PRAGMA table_info(offers)").all();
  const existing=new Set((columns.results||[]).map(row=>String(row.name||"")));
  const required=["provider_ref","title","description","price_cents","currency","available_times","availability_rules","meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions","arrival_minutes_before","title_en","title_ro","description_en","description_ro","meeting_point_name_en","meeting_point_name_ro","meeting_point_name_en","meeting_point_name_ro","meeting_instructions_en","meeting_instructions_ro","image_url","gallery_urls","category","active","duration","approval_status","pay_on_site_cash","pay_on_site_card"];
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("Offers schema is incomplete: "+missing.join(", "));
}
async function handleProviderImageUpload(request,env){
  if(request.method!=="POST")return json({error:"Metoda nu este permisă."},405);
  if(!env.PROVIDER_IMAGES)return json({error:"Stocarea fotografiilor nu este configurată. Bucket-ul Cloudflare R2 trebuie creat și conectat."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Autentificare necesară."},401);
  try{
    const form=await request.formData(),file=form.get("image");
    if(!file||typeof file.arrayBuffer!=="function")return json({error:"Selectați o fotografie."},400);
    const allowed={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/avif":"avif"},ext=allowed[String(file.type||"").toLowerCase()];
    if(!ext)return json({error:"Folosiți o fotografie JPG, PNG, WebP sau AVIF."},415);
    if(file.size<1||file.size>8*1024*1024)return json({error:"Fiecare fotografie trebuie să aibă maximum 8 MB."},413);
    const key="provider-images/"+providerRef+"/"+providerRandomHex(16)+"."+ext;
    await env.PROVIDER_IMAGES.put(key,file.stream(),{httpMetadata:{contentType:file.type,cacheControl:"public, max-age=31536000, immutable"}});
    return json({success:true,url:"https://fiiviu.ro/media/provider/"+key});
  }catch(error){console.error("FiiViu provider image upload failed",error);return json({error:"Fotografia nu a putut fi încărcată."},500);}
}
async function handleProviderImageRead(request,env){
  if(!env.PROVIDER_IMAGES)return new Response("Image storage unavailable",{status:503});
  const key=new URL(request.url).pathname.slice("/media/provider/".length);
  if(!/^provider-images\/[A-Za-z0-9_-]+\/[a-f0-9]+\.(jpg|png|webp|avif)$/.test(key))return new Response("Not found",{status:404});
  const object=await env.PROVIDER_IMAGES.get(key);if(!object)return new Response("Not found",{status:404});
  const headers=new Headers();object.writeHttpMetadata(headers);headers.set("Cache-Control","public, max-age=31536000, immutable");headers.set("X-Content-Type-Options","nosniff");
  return new Response(object.body,{headers});
}

async function notifyAdminExperienceSubmission(env, provider, experience, isUpdate) {
  try {
    const recipient = String(env.ADMIN_EXPERIENCE_EMAIL || env.ADMIN_BOOKING_EMAIL || "info@fiiviu.ro").trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipient)) throw new Error("Admin notification recipient is invalid.");
    if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured.");
    const title = String(experience?.title || "Erlebnis").trim();
    const subject = (isUpdate ? "Erlebnis zur erneuten Prüfung" : "Neues Erlebnis zur Freigabe") + " – " + title;
    const text = [
      isUpdate ? "Ein Anbieter hat ein Erlebnis geändert. Es wartet erneut auf Freigabe." : "Ein neues Erlebnis wartet auf Freigabe.",
      "",
      "Erlebnis: " + title,
      "Anbieter: " + String(provider?.name || provider?.provider_ref || ""),
      "Preis: " + (Number(experience?.price_cents || 0) / 100).toFixed(2) + " " + String(experience?.currency || "RON").toUpperCase(),
      "Status: pending",
      "",
      "Bitte im FiiViu-Adminbereich prüfen und freigeben oder ablehnen.",
      "https://fiiviu.ro/admin/"
    ].join("\\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": "Bearer " + String(env.RESEND_API_KEY), "Content-Type": "application/json" },
      body: JSON.stringify({ from: "FiiViu <noreply@fiiviu.ro>", to: [recipient], subject, text })
    });
    if (!response.ok) throw new Error("Admin experience notification could not be sent.");
  } catch (error) {
    console.error("FiiViu admin experience notification failed", error);
  }
}
async function handleProviderExperiences(request,env){
  if(!env.DB)return json({error:"Baza de date nu este configurată."},500);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    await ensureProviderRegistrationSchema(env);
    await ensureOffersTable(env);
    const provider=await env.DB.prepare("SELECT provider_ref,name,connect_account_id,active FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    if(!provider)return json({error:"Furnizorul nu a fost găsit."},404);
    if(request.method==="DELETE"){
      const id=Number(new URL(request.url).searchParams.get("id")||0);
      if(!Number.isInteger(id)||id<1)return json({error:"Experiență invalidă."},400);
      const result=await env.DB.prepare("DELETE FROM offers WHERE id=? AND provider_ref=?").bind(id,providerRef).run();
      if(!Number(result.meta?.changes||0))return json({error:"Experiența nu a fost găsită."},404);
      return json({success:true});
    }
    if(request.method==="GET"){
      const rows=await env.DB.prepare("SELECT * FROM offers WHERE provider_ref=? ORDER BY active DESC,title ASC,id ASC").bind(providerRef).all();
      const experiences=(rows.results||[]).map(row=>{
        let pending=null;try{pending=row.pending_changes?JSON.parse(row.pending_changes):null;}catch(_){}
        const current={...row};
        const visible={...row,...(pending&&typeof pending==="object"?pending:{})};
        return {...visible,current_version:pending?current:null,has_pending_changes:!!pending,status:pending||String(row.approval_status||"approved")==="pending"?"pending":Number(row.active)===1?"published":"draft"};
      });
      return json({provider,experiences});
    }
    if(request.method!=="POST")return json({error:"Metodă nepermisă."},405);
    const body=await request.json().catch(()=>({}));
    const title=String(body.title||"").trim();
    const priceCents=Number(body.priceCents);
    const currency=String(body.currency||"eur").toLowerCase();
    if(!title)return json({error:"Titlul este obligatoriu."},400);
    if(!["eur","ron"].includes(currency))return json({error:"Alegeți EUR sau RON pentru prețul experienței."},400);
    if(!Number.isInteger(priceCents)||priceCents<250)return json({error:"Introduceți un preț de cel puțin 2,50 în moneda selectată, astfel încât avansul online să fie de minimum 0,50."},400);
    const availabilityRules=body.availabilityRules&&typeof body.availabilityRules==="object"?body.availabilityRules:null;
    if(!availabilityRules||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(availabilityRules.startDate||""))||(availabilityRules.endDate&&!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(availabilityRules.endDate)))||!Array.isArray(availabilityRules.weekdays)||!Array.isArray(availabilityRules.extraDates)||!Array.isArray(availabilityRules.blockedDates)||(!availabilityRules.weekdays.length&&!availabilityRules.extraDates.length))return json({error:"Selectați cel puțin o zi sau dată disponibilă în calendar."},400);
    if(availabilityRules.weekdays.some(day=>!Number.isInteger(day)||day<0||day>6)||[...availabilityRules.extraDates,...availabilityRules.blockedDates].some(date=>!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(date))))return json({error:"Programul din calendar nu este valid."},400);
    if(availabilityRules.endDate&&availabilityRules.endDate<availabilityRules.startDate)return json({error:"Data de sfârșit trebuie să fie după data de început."},400);
    const payCash=body.payOnSiteCash===undefined?true:(body.payOnSiteCash===true||body.payOnSiteCash===1);
    const payCard=body.payOnSiteCard===undefined?true:(body.payOnSiteCard===true||body.payOnSiteCard===1);
    if(!payCash&&!payCard)return json({error:"Selectați cel puțin o metodă de plată la fața locului."},400);
    const offerId=Number(body.offerId||0);
    const calendarFields={
      available_times:String(body.availableTimes||"").trim()||null,
      availability_rules:JSON.stringify(availabilityRules),
      capacity:body.capacity==null||body.capacity===""?null:Number(body.capacity)
    };
    if(calendarFields.capacity!==null&&(!Number.isInteger(calendarFields.capacity)||calendarFields.capacity<1||calendarFields.capacity>500))return json({error:"Capacitatea trebuie să fie între 1 și 500 sau goală pentru nelimitat."},400);
    const proposed={
      title,description:String(body.description||"").trim()||null,price_cents:priceCents,currency,
      meeting_point_name:String(body.meetingPointName||"").trim()||null,
      meeting_address:String(body.meetingAddress||"").trim()||null,
      meeting_city:String(body.meetingCity||"București").trim()||"București",
      meeting_country:String(body.meetingCountry||"Romania").trim()||"Romania",
      meeting_instructions:String(body.meetingInstructions||"").trim()||null,
      arrival_minutes_before:Number.isInteger(Number(body.arrivalMinutesBefore))?Number(body.arrivalMinutesBefore):null,
      category:String(body.category||"wellness").trim().toLowerCase()||"wellness",
      image_url:String(body.imageUrl||"").trim()||null,gallery_urls:String(body.galleryUrls||"").trim()||null,
      pay_on_site_cash:payCash?1:0,pay_on_site_card:payCard?1:0,
      duration:String(body.duration||"").trim()||null
    };
    if(offerId){
      const existing=await env.DB.prepare("SELECT * FROM offers WHERE id=? AND provider_ref=? LIMIT 1").bind(offerId,providerRef).first();
      if(!existing)return json({error:"Experiența nu a fost găsită pentru acest furnizor."},404);
      let staged=null;try{staged=existing.pending_changes?JSON.parse(existing.pending_changes):null;}catch(_){}
      const baseForComparison={...existing,...(staged&&typeof staged==="object"?staged:{})};
      const contentChanged=Object.keys(proposed).some(key=>String(baseForComparison[key]??"")!==String(proposed[key]??""));
      const isNewPending=String(existing.approval_status||"")!=="approved"&&Number(existing.active)!==1&&!staged;
      if(contentChanged&& !isNewPending){
        const nextPending={};
        for(const [key,value] of Object.entries(proposed)){
          if(String(existing[key]??"")!==String(value??""))nextPending[key]=value;
        }
        await env.DB.prepare("UPDATE offers SET available_times=?,availability_rules=?,capacity=?,pending_changes=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND provider_ref=?")
          .bind(calendarFields.available_times,calendarFields.availability_rules,calendarFields.capacity,Object.keys(nextPending).length?JSON.stringify(nextPending):null,offerId,providerRef).run();
      }else if(contentChanged&&isNewPending){
        const sets=Object.keys(proposed).map(key=>key+"=?");
        const values=Object.values(proposed);
        await env.DB.prepare("UPDATE offers SET "+sets.join(",")+",available_times=?,availability_rules=?,capacity=?,approval_status='pending',active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND provider_ref=?")
          .bind(...values,calendarFields.available_times,calendarFields.availability_rules,calendarFields.capacity,offerId,providerRef).run();
      }else{
        await env.DB.prepare("UPDATE offers SET available_times=?,availability_rules=?,capacity=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND provider_ref=?")
          .bind(calendarFields.available_times,calendarFields.availability_rules,calendarFields.capacity,offerId,providerRef).run();
      }
      const experience=await env.DB.prepare("SELECT * FROM offers WHERE id=? AND provider_ref=? LIMIT 1").bind(offerId,providerRef).first();
      const pending=experience.pending_changes?JSON.parse(experience.pending_changes):null;
      const visible={...experience,...(pending||{})};
      const needsApproval=!!pending||String(experience.approval_status||"")!=="approved";
      if(needsApproval)await notifyAdminExperienceSubmission(env,provider,visible,true);
      return json({success:true,experience:{...visible,current_version:pending?experience:null,status:needsApproval?"pending":Number(experience.active)===1?"published":"draft"},calendar_saved:true,approval_required:needsApproval});
    }
    const existing=await env.DB.prepare("SELECT id FROM offers WHERE provider_ref=? AND lower(title)=lower(?) LIMIT 1").bind(providerRef,title).first();
    if(existing)return json({error:"Există deja o experiență cu acest titlu."},409);
    const experienceId=String(body.experienceId||("EXP-"+providerRandomHex(6).toUpperCase())).trim();
    const result=await env.DB.prepare("INSERT INTO offers (provider_ref,title,description,price_cents,currency,available_times,availability_rules,meeting_point_name,meeting_address,meeting_city,meeting_country,meeting_instructions,arrival_minutes_before,category,image_url,gallery_urls,active,approval_status,pay_on_site_cash,pay_on_site_card,duration,capacity,pending_changes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?,NULL)").bind(
      providerRef,proposed.title,proposed.description,proposed.price_cents,proposed.currency,
      calendarFields.available_times,calendarFields.availability_rules,proposed.meeting_point_name,proposed.meeting_address,
      proposed.meeting_city,proposed.meeting_country,proposed.meeting_instructions,proposed.arrival_minutes_before,proposed.category,
      proposed.image_url,proposed.gallery_urls,0,proposed.pay_on_site_cash,proposed.pay_on_site_card,proposed.duration,calendarFields.capacity
    ).run();
    const experience=await env.DB.prepare("SELECT * FROM offers WHERE id=? LIMIT 1").bind(result.meta?.last_row_id).first();
    await notifyAdminExperienceSubmission(env,provider,experience,false);
    return json({success:true,experience:{...experience,status:"pending",experience_id:experience?.id?experienceId:null},approval_required:true},201);
  }catch(error){
    console.error("FiiViu provider experiences failed",error);
    return json({error:error?.message||"Experiența nu a putut fi încărcată."},500);
  }
}

async function handleProviderConnectOnboarding(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503);
  if(!isStripeModeConsistent(env))return json({error:"Connect onboarding Stripe mode does not match STRIPE_MODE."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    await ensureProvidersTable(env);
    const provider=await env.DB.prepare("SELECT provider_ref,name,contact_email,connect_account_id,active FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    if(!provider)return json({error:"Provider not found."},404);
    const existingRecipient=await env.DB.prepare("SELECT stripe_account_id,stripe_api_version FROM connect_recipients WHERE recipient_kind='provider' AND recipient_ref=? LIMIT 1").bind(providerRef).first();
    let accountId=String(provider.connect_account_id||existingRecipient?.stripe_account_id||"").trim();
    let apiVersion=accountId ? String(existingRecipient?.stripe_api_version||"v1") : "v2";
    if(!/^acct_[A-Za-z0-9]+$/.test(accountId)){
      const account=await createMarketplaceRecipientAccount(env,{
        recipientRef:providerRef,recipientKind:"provider",displayName:provider.name,
        email:provider.contact_email,businessType:"company"
      });
      accountId=String(account.id||"");
      if(!/^acct_[A-Za-z0-9]+$/.test(accountId))throw new Error("Stripe did not return a valid Accounts v2 recipient ID.");
      apiVersion="v2";
    }
    await env.DB.prepare(`INSERT INTO connect_recipients(recipient_kind,recipient_ref,stripe_account_id,business_type,onboarding_status,stripe_api_version)
      VALUES('provider',?,?,'company','pending',?)
      ON CONFLICT(recipient_kind,recipient_ref) DO UPDATE SET
      stripe_account_id=CASE WHEN connect_recipients.stripe_account_id IS NULL OR connect_recipients.stripe_account_id='' THEN excluded.stripe_account_id ELSE connect_recipients.stripe_account_id END,
      stripe_api_version=CASE WHEN connect_recipients.stripe_account_id=excluded.stripe_account_id THEN excluded.stripe_api_version ELSE connect_recipients.stripe_api_version END,
      business_type='company',updated_at=CURRENT_TIMESTAMP`).bind(providerRef,accountId,apiVersion).run();
    await env.DB.prepare("UPDATE providers SET connect_account_id=? WHERE provider_ref=?").bind(accountId,providerRef).run();
    const base=String(env.PUBLIC_APP_URL||"https://fiiviu.ro").replace(/\/$/,"");
    let link;
    if(apiVersion==="v2"){
      link=await createMarketplaceRecipientAccountLink(env,accountId,base+"/provider.html?connect=refresh",base+"/provider.html?connect=return");
    }else{
      const params=new URLSearchParams();
      params.set("account",accountId);
      params.set("refresh_url",base+"/provider.html?connect=refresh");
      params.set("return_url",base+"/provider.html?connect=return");
      params.set("type","account_onboarding");
      const response=await fetch("https://api.stripe.com/v1/account_links",{method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded"},body:params});
      link=await response.json();
      if(!response.ok)throw new Error(link?.error?.message||"Stripe onboarding link could not be created.");
    }
    return json({success:true,url:link.url,expires_at:link.expires_at,account_id:accountId},200);
  }catch(error){
    console.error("FiiViu provider Connect onboarding failed",error);
    const status=error?.code==="account_creation_liability_unacknowledged"||error?.code==="account_creation_identity_verification_incomplete"?409:(error?.status===400?400:500);
    return json({error:error?.message||"Connect onboarding failed.",stripe_error_code:error?.code||undefined},status);
  }
}

async function handleProviderConnectStatus(request,env){
  if(request.method!=="GET")return json({error:"Method Not Allowed"},405);
  if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503);
  if(!isStripeModeConsistent(env))return json({error:"Connect status Stripe mode does not match STRIPE_MODE."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    const provider=await env.DB.prepare("SELECT provider_ref,connect_account_id FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    const accountId=String(provider?.connect_account_id||"").trim();
    if(!/^acct_[A-Za-z0-9]+$/.test(accountId))return json({connected:false,onboarding_status:"not_started"},200);
    const recipient=await env.DB.prepare("SELECT stripe_api_version FROM connect_recipients WHERE recipient_kind='provider' AND recipient_ref=? LIMIT 1").bind(providerRef).first();
    const apiVersion=String(recipient?.stripe_api_version||"v1");
    let account,transfersActive,status,requirements,payoutsEnabled=false,detailsSubmitted=false;
    if(apiVersion==="v2"){
      account=await retrieveMarketplaceRecipientAccount(env,accountId);
      const state=marketplaceRecipientStatus(account);
      transfersActive=state.transfersActive;payoutsEnabled=state.payoutsActive;
      status=state.status;requirements=state.requirements;detailsSubmitted=status==="verified";
    }else{
      const response=await fetch("https://api.stripe.com/v1/accounts/"+encodeURIComponent(accountId),{headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY}});
      account=await response.json();
      if(!response.ok)throw new Error(account?.error?.message||"Stripe connected account lookup failed.");
      transfersActive=String(account.capabilities?.transfers||"")==="active";
      payoutsEnabled=Boolean(account.payouts_enabled);
      detailsSubmitted=Boolean(account.details_submitted);
      status=payoutsEnabled&&transfersActive?"verified":(detailsSubmitted?"pending":"restricted");
      requirements=account.requirements||{};
    }
    await env.DB.prepare(`INSERT INTO connect_recipients(recipient_kind,recipient_ref,stripe_account_id,business_type,onboarding_status,
      charges_enabled,payouts_enabled,details_submitted,requirements_json,stripe_api_version,last_synced_at)
      VALUES('provider',? ,?,'company',?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(recipient_kind,recipient_ref) DO UPDATE SET stripe_account_id=excluded.stripe_account_id,
      onboarding_status=excluded.onboarding_status,charges_enabled=excluded.charges_enabled,
      payouts_enabled=excluded.payouts_enabled,details_submitted=excluded.details_submitted,
      requirements_json=excluded.requirements_json,stripe_api_version=excluded.stripe_api_version,
      last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`)
      .bind(providerRef,accountId,status,0,payoutsEnabled?1:0,detailsSubmitted?1:0,JSON.stringify(requirements||{}),apiVersion).run();
    return json({connected:true,account_id:accountId,onboarding_status:status,
      charges_enabled:false,payouts_enabled:payoutsEnabled,transfers_enabled:transfersActive,
      details_submitted:detailsSubmitted,requirements:requirements||{},stripe_api_version:apiVersion},200);
  }catch(error){
    console.error("FiiViu provider Connect status failed",error);
    return json({error:error?.message||"Connect status lookup failed."},500);
  }
}

async function handleProviderCompleteBooking(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"D1 database not configured"},500);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    const body=await request.json().catch(()=>({}));
    const bookingId=String(body.bookingId||body.booking_id||"").trim();
    if(!/^FV-[A-F0-9]{12}$/.test(bookingId))return json({error:"Invalid booking ID"},400);
    const booking=await env.DB.prepare("SELECT booking_id,provider_ref,status,payment_status,booking_date,booking_time,customer_language,payment_model,partner_ref,payment_intent_id FROM bookings WHERE booking_id=? AND provider_ref=? LIMIT 1").bind(bookingId,providerRef).first();
    if(!booking)return json({error:"Booking not found for this provider"},404);
    if(!["paid","partially_refunded"].includes(String(booking.payment_status||""))||!["confirmed","completed"].includes(String(booking.status||"")))return json({error:"Only paid, confirmed bookings can be completed."},409);
    const scheduled=parseBookingDateTime(booking.booking_date,booking.booking_time,booking.customer_language);
    if(!scheduled||scheduled.getTime()>Date.now())return json({error:"Die Aktivität kann erst nach dem gebuchten Termin als durchgeführt bestätigt werden."},409);

    if(String(booking.payment_model||"")==="connect_direct_charge_v1"){
      await ensureDirectChargeLedgerTable(env);
      const ledger=await env.DB.prepare("SELECT * FROM marketplace_direct_charge_bookings WHERE booking_id=? AND payment_intent_id=? LIMIT 1")
        .bind(bookingId,String(booking.payment_intent_id||"")).first();
      if(!ledger)return json({error:"Direct Charge ledger entry is missing; manual reconciliation is required."},409);
      if(["open","lost"].includes(String(ledger.dispute_status||"none"))){
        return json({error:"Diese Buchung hat einen offenen oder verlorenen Zahlungsstreit. Die Durchführung kann bis zur Klärung nicht bestätigt oder eine Affiliate-Provision ausgezahlt werden."},409);
      }
      // Record the provider-confirmed completion before affiliate settlement.
      // A failed transfer can then be retried without asking the provider to reconfirm the activity.
      await env.DB.prepare("UPDATE bookings SET status='completed',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='confirmed'")
        .bind(bookingId).run();
      const partnerAmount=Number(ledger.partner_amount_cents||0);
      let transferId=String(ledger.partner_transfer_id||"");
      if(partnerAmount>0&&!transferId.startsWith("tr_")){
        if(!isConnectPayoutExecutionAllowed(env)){
          await env.DB.prepare("UPDATE marketplace_direct_charge_bookings SET partner_transfer_status='reconciliation_required',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?")
            .bind(bookingId).run();
          return json({error:"Affiliate transfer is disabled by the Stripe payout safety switch. Manual reconciliation is required."},503);
        }
        const destination=String(ledger.partner_connect_account_id||"").trim();
        const partner=String(ledger.partner_ref||"").trim().toUpperCase();
        if(!env.STRIPE_SECRET_KEY||!/^acct_[A-Za-z0-9]+$/.test(destination)||!partner){
          await env.DB.prepare("UPDATE marketplace_direct_charge_bookings SET partner_transfer_status='reconciliation_required',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?")
            .bind(bookingId).run();
          return json({error:"Affiliate destination is missing; manual reconciliation is required."},409);
        }
        const params=new URLSearchParams();
        params.set("amount",String(partnerAmount));
        params.set("currency",String(ledger.currency||"eur").toLowerCase());
        params.set("destination",destination);
        params.set("transfer_group",bookingId);
        params.set("metadata[booking_id]",bookingId);
        params.set("metadata[payment_intent_id]",String(booking.payment_intent_id||""));
        params.set("metadata[partner_ref]",partner);
        params.set("metadata[settlement]","fiiviu_direct_charge_affiliate_5_percent_after_completion");
        const response=await fetch("https://api.stripe.com/v1/transfers",{
          method:"POST",
          headers:{
            Authorization:"Bearer "+env.STRIPE_SECRET_KEY,
            "Content-Type":"application/x-www-form-urlencoded",
            "Idempotency-Key":"fiiviu-direct-affiliate-complete-"+String(booking.payment_intent_id||"")
          },
          body:params
        });
        const result=await response.json().catch(()=>({}));
        if(!response.ok){
          await env.DB.prepare("UPDATE marketplace_direct_charge_bookings SET partner_transfer_status='reconciliation_required',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?")
            .bind(bookingId).run();
          console.error("FiiViu affiliate Direct Charge transfer failed",{
            booking_id:bookingId,partner_ref:partner,stripe_error:result?.error?.message||"Unknown Stripe error"
          });
          return json({error:"Activity completion was recorded, but the affiliate transfer needs manual reconciliation."},502);
        }
        transferId=String(result.id||"");
        if(!transferId.startsWith("tr_"))throw new Error("Stripe returned an invalid affiliate transfer identifier.");
        await env.DB.prepare("UPDATE marketplace_direct_charge_bookings SET partner_transfer_id=?,partner_transfer_status='transferred',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND payment_intent_id=?")
          .bind(transferId,bookingId,String(booking.payment_intent_id||"")).run();
      }
      return json({success:true,booking_id:bookingId,payment_model:"connect_direct_charge_v1",
        affiliate_transfer_status:partnerAmount>0?"transferred":"not_required",affiliate_transfer_id:transferId||null},200);
    }

    const allocation=await env.DB.prepare("SELECT id,refund_amount_cents,gross_amount_cents,payout_status FROM marketplace_payment_allocations WHERE booking_id=? LIMIT 1").bind(bookingId).first();
    if(!allocation)return json({error:"Connect payment allocation is not available for this booking."},409);
    await env.DB.prepare("INSERT OR IGNORE INTO marketplace_completion_events(booking_id,event_key,actor_type,actor_ref,outcome,notes) VALUES(?,?,'provider',?,'completed',?)")
      .bind(bookingId,"provider-complete:"+bookingId,providerRef,String(body.notes||"").slice(0,500)).run();
    await env.DB.prepare("UPDATE marketplace_payment_allocations SET completion_status='completed',completed_at=COALESCE(completed_at,CURRENT_TIMESTAMP),payout_status=CASE WHEN refund_amount_cents>=gross_amount_cents THEN 'refunded' ELSE 'eligible' END,updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND dispute_status IN ('none','won')")
      .bind(bookingId).run();
    await env.DB.prepare("UPDATE bookings SET status='completed',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='confirmed'").bind(bookingId).run();
    const updated=await env.DB.prepare("SELECT completion_status,payout_status,completed_at FROM marketplace_payment_allocations WHERE booking_id=? LIMIT 1").bind(bookingId).first();
    return json({success:true,booking_id:bookingId,allocation:updated},200);
  }catch(error){
    console.error("FiiViu provider activity completion failed",error);
    return json({error:error?.message||"Activity completion could not be saved."},500);
  }
}
async function handleProviderOverview(request,env){
  if(request.method!=="GET")return json({error:"Metodă nepermisă."},405);
  if(!env.DB)return json({error:"Baza de date nu este configurată."},500);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    await ensureProvidersTable(env);
    await ensureProviderRegistrationSchema(env);
    await ensureBookingColumns(env);
    const provider=await env.DB.prepare("SELECT provider_ref,name,connect_account_id FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    if(!provider)return json({error:"Furnizorul nu a fost găsit."},404);

    // Financial dashboard values come from the settlement ledger, not raw booking
    // amounts. This keeps provider revenue/payout figures consistent with Stripe.
    const rows=await env.DB.prepare(`
      SELECT b.booking_id,b.booking_date,b.booking_time,b.status,b.payment_status,b.currency,
             b.experience_name,b.customer_name,b.customer_email,b.guests,b.amount_cents,b.total_amount_cents,b.fiiviu_fee_cents,b.provider_due_cents,b.payment_model,b.partner_ref,
             o.pay_on_site_cash,o.pay_on_site_card,
             s.payment_intent_id,s.total_amount_cents AS settlement_total_amount_cents,s.provider_amount_cents,
             s.provider_transfer_amount_cents,s.settlement_status,s.provider_transfer_id,
             s.release_at,s.settlement_error,s.settlement_test_transfer_id
      FROM bookings b
      LEFT JOIN offers o ON o.id=b.offer_id
      LEFT JOIN booking_settlements s ON s.booking_id=b.booking_id
      WHERE b.provider_ref=? OR b.provider_name=? OR b.provider_name=(SELECT name FROM providers WHERE provider_ref=? LIMIT 1)
      ORDER BY b.booking_date DESC,b.booking_time DESC,b.id DESC
    `).bind(providerRef,provider.name,providerRef).all();
    const all=rows.results||[];

    const legacyDirectBookings=all.filter(r=>r.payment_model==="fiiviu_fee_20_direct_80");
    const directLedgerRows=await env.DB.prepare("SELECT gross_amount_cents,provider_amount_cents,refunded_amount_cents,provider_refund_cents FROM marketplace_direct_charge_bookings WHERE provider_ref=? ORDER BY created_at DESC,id DESC").bind(providerRef).all().catch(()=>({results:[]}));
    const directLedger=directLedgerRows.results||[];
    const connectRows=await env.DB.prepare("SELECT * FROM marketplace_payment_allocations WHERE provider_ref=? ORDER BY booking_date DESC,id DESC").bind(providerRef).all().catch(()=>({results:[]}));
    const allocations=connectRows.results||[];
    const legacyGross=legacyDirectBookings.reduce((sum,r)=>sum+Number(r.total_amount_cents||r.amount_cents||0),0);
    const legacyProvider=legacyDirectBookings.reduce((sum,r)=>sum+Number(r.provider_due_cents||0),0);
    // Direct Charges are settled into the provider's Stripe balance at payment
    // time. Use the financial ledger, including refunds and late cancellations,
    // rather than only currently confirmed bookings from the booking table.
    const directChargeGross=directLedger.reduce((sum,r)=>sum+Math.max(0,Number(r.gross_amount_cents||0)-Number(r.refunded_amount_cents||0)),0);
    const directChargeProvider=directLedger.reduce((sum,r)=>sum+Math.max(0,Number(r.provider_amount_cents||0)-Number(r.provider_refund_cents||0)),0);
    const connectGross=allocations.reduce((sum,r)=>sum+Number(r.gross_amount_cents||0),0);
    const connectProvider=allocations.reduce((sum,r)=>sum+Math.max(0,Number(r.provider_amount_cents||0)-Number(r.provider_refund_cents||0)),0);
    const grossRevenueCents=legacyGross+directChargeGross+connectGross;
    const providerDueCents=legacyProvider+directChargeProvider+connectProvider;
    const availableCents=legacyDirectBookings.filter(r=>r.status==="confirmed"&&r.payment_status==="paid")
      .reduce((sum,r)=>sum+Number(r.provider_due_cents||0),0)+allocations.filter(r=>r.completion_status==="completed"&&["eligible","partially_transferred"].includes(String(r.payout_status||"")))
      .reduce((sum,r)=>sum+Math.max(0,Number(r.provider_amount_cents||0)-Number(r.provider_refund_cents||0)),0);
    const pendingCents=allocations.filter(r=>r.completion_status!=="completed"&&r.payout_status!=="refunded")
      .reduce((sum,r)=>sum+Math.max(0,Number(r.provider_amount_cents||0)-Number(r.provider_refund_cents||0)),0);
    const payoutRows=await env.DB.prepare("SELECT COALESCE(SUM(amount_cents-COALESCE(reversed_amount_cents,0)),0) AS total FROM marketplace_payout_items WHERE recipient_kind='provider' AND recipient_ref=? AND status IN ('transferred','reversed')").bind(providerRef).first().catch(()=>null);
    const paidOutCents=Number(payoutRows?.total||0);
    const today=new Date().toISOString().slice(0,10);
    const upcoming=all.filter(r=>String(r.booking_date||"")>=today&&r.status==="confirmed");
    const past=all.filter(r=>String(r.booking_date||"")<today||["cancelled","completed","refunded"].includes(String(r.status||"").toLowerCase()));
    return json({
      provider,
      stripeConnectConfigured:allocations.length>0 || /^acct_[A-Za-z0-9]+$/.test(String(provider.connect_account_id||"")),
      stats:{bookings:all.length,grossRevenueCents,providerRevenueCents:providerDueCents,directChargeProviderCents:directChargeProvider,availableCents,pendingCents,paidOutCents},
      upcomingBookings:upcoming,
      pastBookings:past
    });
  }catch(error){
    console.error("FiiViu provider overview failed",error);
    return json({error:error?.message||"Panoul furnizorului nu a putut fi încărcat."},500);
  }
}

async function handleAdminProviders(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (!env.DB) return json({ error: "D1 database not configured." }, 500);

  await ensureProvidersTable(env);

  try {
    if (request.method === "GET") {
      const result = await env.DB.prepare(
        "SELECT id,provider_ref,name,connect_account_id,contact_email,active,created_at FROM providers ORDER BY name ASC,id ASC"
      ).all();
      return json({ providers: result.results || [] });
    }

    if (request.method === "POST") {
      const body = await request.json();
      const name = clean(body.name);
      const connectAccountId = clean(body.connectAccountId);
      const contactEmail = clean(body.contactEmail);
      let providerRef = clean(body.providerRef).toUpperCase();

      if (!name) return json({ error: "Organizer-Name fehlt." }, 400);
      if (!providerRef) providerRef = providerRefFromName(name);

      const existing = await env.DB.prepare(
        "SELECT id FROM providers WHERE provider_ref=? LIMIT 1"
      ).bind(providerRef).first();
      if (existing) return json({ error: "Dieser Organizer-Code existiert bereits." }, 409);

      const result = await env.DB.prepare(
        "INSERT INTO providers (provider_ref,name,connect_account_id,contact_email,active) VALUES (?,?,?,?,1)"
      ).bind(providerRef,name,connectAccountId || null,contactEmail || null).run();

      const provider = await env.DB.prepare(
        "SELECT id,provider_ref,name,connect_account_id,contact_email,active,created_at FROM providers WHERE id=? LIMIT 1"
      ).bind(result.meta?.last_row_id).first();

      return json({ success: true, provider }, 201);
    }

    if (request.method === "PATCH") {
      const body = await request.json();
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: "Ungültige Organizer-ID." }, 400);

      const current = await env.DB.prepare(
        "SELECT * FROM providers WHERE id=? LIMIT 1"
      ).bind(id).first();
      if (!current) return json({ error: "Organizer nicht gefunden." }, 404);

      const name = clean(body.name ?? current.name);
      const connectAccountId = clean(body.connectAccountId ?? current.connect_account_id);
      const contactEmail = clean(body.contactEmail ?? current.contact_email);
      const active = body.active === undefined
        ? Number(current.active) === 1
        : (body.active === true || body.active === 1 || body.active === "1");

      if (!name) return json({ error: "Organizer-Name fehlt." }, 400);

      await env.DB.prepare(
        "UPDATE providers SET name=?,connect_account_id=?,contact_email=?,active=? WHERE id=?"
      ).bind(name,connectAccountId || null,contactEmail || null,active ? 1 : 0,id).run();

      const provider = await env.DB.prepare(
        "SELECT id,provider_ref,name,connect_account_id,contact_email,active,created_at FROM providers WHERE id=? LIMIT 1"
      ).bind(id).first();

      return json({ success: true, provider });
    }

    return json({ error: "Method Not Allowed" }, 405);
  } catch (error) {
    console.error("FiiViu admin providers failed", error);
    return json({ error: error?.message || "Server error" }, 500);
  }
}

async function handleAdminProviderPayout(request, env) {
  if (!env.ADMIN_PAYOUT_KEY) return json({ error: "Payout admin key is not configured." }, 500);
  if (!isAdminRequest(request, env)) return json({ error: "Unauthorized" }, 401);
  if (!env.DB || !env.STRIPE_SECRET_KEY) {
    return json({ error: "Payout service is not configured." }, 500);
  }

  await ensureProvidersTable(env);
  await ensureProviderPayoutsTable(env);
  await ensureBookingSettlementsTable(env);
  await ensureBookingColumns(env);

  try {
    const url = new URL(request.url);
    const providerRef = clean(url.searchParams.get("ref"));

    if (request.method === "GET") {
      if (!providerRef) return json({ error: "Organizer-Code fehlt." }, 400);

      const provider = await env.DB.prepare(
        "SELECT id,provider_ref,name,connect_account_id,contact_email,active,created_at FROM providers WHERE provider_ref=? LIMIT 1"
      ).bind(providerRef).first();

      if (!provider) return json({ error: "Organizer nicht gefunden." }, 404);

      const rows = await env.DB.prepare(`
        SELECT s.booking_id,s.payment_intent_id,s.total_amount_cents,s.provider_amount_cents,
               s.settlement_status,s.provider_transfer_id,b.booking_date,b.booking_time,
               b.status,b.payment_status,b.currency,b.experience_name
        FROM booking_settlements s
        LEFT JOIN bookings b ON b.booking_id=s.booking_id
        WHERE s.provider_ref=?
        ORDER BY b.booking_date DESC,b.booking_time DESC,s.id DESC
      `).bind(providerRef).all();

      const available = (rows.results || [])
        .filter(row => isSettlementEventDue(row) && row.settlement_status === "pending" && row.status === "confirmed" && row.payment_status === "paid")
        .reduce((sum,row) => sum + Number(row.provider_amount_cents || 0), 0);

      const payouts = await env.DB.prepare(
        "SELECT id,booking_id,provider_ref,amount_cents,payout_date,status,stripe_transfer_id,reference,created_at FROM provider_payouts WHERE provider_ref=? ORDER BY payout_date DESC,id DESC"
      ).bind(providerRef).all();

      return json({
        provider,
        availableAmount: available / 100,
        availableAmountCents: available,
        bookings: rows.results || [],
        payouts: (payouts.results || []).map(p => ({ ...p, amount: Number(p.amount_cents) / 100 }))
      });
    }

    if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405);

    return json({
      error: "Manual Organizer-Auszahlungen sind deaktiviert. Auszahlungen werden ausschließlich über das Settlement-System freigegeben."
    }, 410);

    // Manual payout implementation intentionally removed; settlement scheduler is the only payout path.
  } catch (error) {
    console.error("FiiViu admin provider payout failed", error);
    return json({ error: error?.message || "Organizer-Auszahlung fehlgeschlagen." }, 500);
  }
}

function isAdminRequest(request, env) {
  const provided = String(request.headers.get("Authorization") || "").trim();
  const expected = "Bearer " + String(env.ADMIN_PAYOUT_KEY || "").trim();
  return provided === expected;
}

function isSettlementEventDue(settlement) {
  const start = parseBookingDateTime(settlement?.booking_date, settlement?.booking_time);
  if (!start) return false;
  return Date.now() >= start.getTime();
}

async function ensureProvidersTable(env) {
  const rows = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='providers'").all();
  if (!rows.results?.length) throw new Error("Providers schema is missing. Apply the providers migration.");
  const indexes = await env.DB.prepare("PRAGMA table_info(providers)").all();
  const required = new Set(["provider_ref","name","connect_account_id","contact_email","active"]);
  const missing = [...required].filter(name => !(indexes.results || []).some(row => String(row.name || "") === name));
  if (missing.length) throw new Error("Providers schema is incomplete: " + missing.join(", "));
}

async function ensureProviderPayoutsTable(env) {
  const rows = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='provider_payouts'").all();
  if (!rows.results?.length) throw new Error("Legacy provider_payouts schema is missing.");
}



async function markDirectChargeLedgerRefund(env,booking,refund){
  await ensureDirectChargeLedgerTable(env);
  const row=await env.DB.prepare("SELECT * FROM marketplace_direct_charge_bookings WHERE booking_id=? AND payment_intent_id=? LIMIT 1")
    .bind(String(booking.booking_id||""),String(booking.payment_intent_id||"")).first();
  if(!row){
    console.error("Direct-charge refund succeeded but its ledger row is missing; manual reconciliation is required.",{booking_id:booking.booking_id,payment_intent_id:booking.payment_intent_id,refund_id:refund?.id});
    return;
  }
  const succeeded=String(refund?.status||"").toLowerCase()==="succeeded";
  if(!succeeded){
    await env.DB.prepare(`UPDATE marketplace_direct_charge_bookings
      SET refund_id=?,refund_status='pending',payment_status='refund_pending',updated_at=CURRENT_TIMESTAMP
      WHERE booking_id=? AND payment_intent_id=?`)
      .bind(String(refund?.id||""),String(booking.booking_id||""),String(booking.payment_intent_id||"")).run();
    await env.DB.prepare("UPDATE bookings SET payment_status='refund_pending',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?")
      .bind(String(booking.booking_id||"")).run();
    return;
  }
  let transferStatus="not_required";
  let partnerReversed=Number(row.partner_transfer_reversed_cents||0);
  if(String(row.partner_transfer_id||"").startsWith("tr_")&&partnerReversed<Number(row.partner_amount_cents||0)){
    const remaining=Number(row.partner_amount_cents||0)-partnerReversed;
    const params=new URLSearchParams();
    params.set("amount",String(remaining));
    params.set("metadata[payment_intent_id]",String(booking.payment_intent_id||""));
    params.set("metadata[booking_id]",String(booking.booking_id||""));
    params.set("metadata[reason]","full_direct_charge_refund");
    const response=await fetch("https://api.stripe.com/v1/transfers/"+encodeURIComponent(row.partner_transfer_id)+"/reversals",{
      method:"POST",
      headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded","Idempotency-Key":"fiiviu-direct-affiliate-reversal-"+String(booking.payment_intent_id||"")},
      body:params
    });
    const result=await response.json().catch(()=>({}));
    if(response.ok){
      partnerReversed+=Number(result.amount||remaining);
      transferStatus=partnerReversed>=Number(row.partner_amount_cents||0)?"reversed":"reversal_pending";
    }else{
      transferStatus="reconciliation_required";
      console.error("FiiViu affiliate transfer reversal requires manual reconciliation",{booking_id:booking.booking_id,transfer_id:row.partner_transfer_id,stripe_error:result?.error?.message||"Unknown Stripe reversal error"});
    }
  }
  await env.DB.prepare(`UPDATE marketplace_direct_charge_bookings
    SET refunded_amount_cents=gross_amount_cents,
        application_fee_refunded_cents=fiiviu_application_fee_cents,
        provider_refund_cents=provider_amount_cents,
        partner_refund_cents=partner_amount_cents,
        partner_transfer_reversed_cents=?,
        fiiviu_refund_cents=fiiviu_application_fee_cents-partner_amount_cents,
        refund_id=?,refund_status='succeeded',payment_status='refunded',
        partner_transfer_status=?,
        updated_at=CURRENT_TIMESTAMP
    WHERE booking_id=? AND payment_intent_id=?`)
    .bind(partnerReversed,String(refund?.id||""),transferStatus,String(booking.booking_id||""),String(booking.payment_intent_id||"")).run();
  await env.DB.prepare("UPDATE bookings SET payment_status='refunded',updated_at=CURRENT_TIMESTAMP WHERE booking_id=?")
    .bind(String(booking.booking_id||"")).run();
}

async function ensureDirectChargeLedgerTable(env){
  const columns=await env.DB.prepare("PRAGMA table_info(marketplace_direct_charge_bookings)").all();
  const required=["booking_id","payment_intent_id","charge_id","provider_ref","provider_connect_account_id",
    "partner_ref","partner_connect_account_id","currency","gross_amount_cents","provider_amount_cents",
    "fiiviu_application_fee_cents","partner_amount_cents","partner_transfer_id","partner_transfer_reversed_cents",
    "refunded_amount_cents","application_fee_refunded_cents","provider_refund_cents","partner_refund_cents",
    "fiiviu_refund_cents","booking_date","booking_time","booking_timezone","cancellation_cutoff_at",
    "refund_id","refund_status","payment_status","dispute_id","dispute_status","disputed_amount_cents","partner_transfer_status"];
  const existing=new Set((columns.results||[]).map(row=>String(row.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("Direct-charge ledger schema is missing. Apply migration 030_marketplace_direct_charges.sql before accepting payments: "+missing.join(", "));
}

async function ensureBookingSettlementsTable(env) {
  const rows = await env.DB.prepare("PRAGMA table_info(booking_settlements)").all();
  const required = new Set(["booking_id","payment_intent_id","total_amount_cents","provider_amount_cents","fiiviu_amount_cents","provider_connect_account_id","provider_transfer_id","settlement_status","release_at","settlement_error","settlement_test_transfer_id"]);
  const missing = [...required].filter(name => !(rows.results || []).some(row => String(row.name || "") === name));
  if (missing.length) throw new Error("Booking settlement schema is incomplete: " + missing.join(", "));
}

function providerRefFromName(name) {
  const base = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 16) || "PROVIDER";
  return "ORG-" + base;
}

async function getOrCreateProvider(env, name, connectAccountId = "") {
  const providerName = clean(name);
  const connectId = clean(connectAccountId);
  if (!providerName && !connectId) return null;

  await ensureProvidersTable(env);

  let provider = null;
  if (connectId) {
    provider = await env.DB.prepare(
      "SELECT * FROM providers WHERE connect_account_id=? LIMIT 1"
    ).bind(connectId).first();
  }

  if (!provider && providerName) {
    provider = await env.DB.prepare(
      "SELECT * FROM providers WHERE lower(name)=lower(?) LIMIT 1"
    ).bind(providerName).first();
  }

  if (provider) {
    if (
      (connectId && clean(provider.connect_account_id) !== connectId) ||
      (providerName && clean(provider.name) !== providerName)
    ) {
      await env.DB.prepare(
        "UPDATE providers SET name=?,connect_account_id=COALESCE(NULLIF(?,''),connect_account_id),updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(providerName || provider.name, connectId, provider.id).run().catch(() => {});
      provider = await env.DB.prepare(
        "SELECT * FROM providers WHERE id=? LIMIT 1"
      ).bind(provider.id).first();
    }
    return provider;
  }

  const baseRef = providerRefFromName(providerName || connectId);
  let providerRef = baseRef;
  for (let i = 2; i < 1000; i++) {
    const exists = await env.DB.prepare(
      "SELECT id FROM providers WHERE provider_ref=? LIMIT 1"
    ).bind(providerRef).first();
    if (!exists) break;
    providerRef = baseRef + "-" + i;
  }

  const result = await env.DB.prepare(
    "INSERT INTO providers (provider_ref,name,connect_account_id,active) VALUES (?,?,?,1)"
  ).bind(providerRef, providerName || providerRef, connectId || null).run();

  return await env.DB.prepare(
    "SELECT * FROM providers WHERE id=? LIMIT 1"
  ).bind(result.meta?.last_row_id).first();
}

function calculateSettlementReleaseAt(dateValue, timeValue) {
  const start = parseBookingDateTime(dateValue, timeValue);
  if (!start) return null;
  // Provider settlement is released after the experience starts. The
  // customer cancellation deadline is 24h before start and must never
  // coincide with provider payout.
  return start.toISOString().replace("T", " ").replace("Z", "");
}

async function recordBookingSettlement(env, booking) {
  // Provider payouts through Stripe Connect are retired. The 80% balance is
  // collected directly by the provider on site; never create a Stripe
  // transfer/settlement record for new bookings.
  return;

  await ensureProvidersTable(env);
  await ensureBookingSettlementsTable(env);

  const totalCents = Number(booking.amount_cents || 0);
  if (!Number.isInteger(totalCents) || totalCents <= 0) return;

  const partnerRef = clean(booking.partner_ref);
  const hasPartner = Boolean(partnerRef);
  const providerAmountCents = Math.round(totalCents * 0.825);
  const partnerAmountCents = hasPartner ? Math.round(totalCents * 0.05) : 0;
  const fiiviuAmountCents =
    totalCents - providerAmountCents - partnerAmountCents;

  const provider = await getOrCreateProvider(
    env,
    booking.provider_name,
    booking.provider_connect_account_id
  );

  // Stripe's payment_intent.succeeded webhook creates the authoritative
  // settlement row with a release_at timestamp. Finalization can race that
  // webhook, so never turn an existing pending settlement into "ready" here.
  const existing = await env.DB.prepare(
    "SELECT settlement_status,release_at FROM booking_settlements WHERE booking_id=? LIMIT 1"
  ).bind(booking.booking_id).first();

  if (existing) {
    await env.DB.prepare(`
      UPDATE booking_settlements SET
        payment_intent_id=?,
        provider_ref=?,
        provider_name=?,
        provider_connect_account_id=?,
        updated_at=CURRENT_TIMESTAMP
      WHERE booking_id=?
    `).bind(
      booking.payment_intent_id,
      provider?.provider_ref || null,
      provider?.name || clean(booking.provider_name) || null,
      provider?.connect_account_id || clean(booking.provider_connect_account_id) || null,
      booking.booking_id
    ).run();
    return;
  }

  // If finalization wins the race and creates the settlement first, keep it
  // pending and set the same release policy used by the webhook path.
  const releaseAt = calculateSettlementReleaseAt(
    booking.booking_date,
    booking.booking_time
  );

  await env.DB.prepare(`
    INSERT INTO booking_settlements (
      booking_id,
      payment_intent_id,
      total_amount_cents,
      provider_amount_cents,
      fiiviu_amount_cents,
      partner_amount_cents,
      partner_ref,
      provider_ref,
      provider_name,
      provider_connect_account_id,
      settlement_status,
      release_at,
      created_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(booking_id) DO NOTHING
  `).bind(
    booking.booking_id,
    booking.payment_intent_id,
    totalCents,
    providerAmountCents,
    fiiviuAmountCents,
    partnerAmountCents,
    partnerRef,
    provider?.provider_ref || null,
    provider?.name || clean(booking.provider_name) || null,
    provider?.connect_account_id || clean(booking.provider_connect_account_id) || null,
    releaseAt
  ).run();
}

async function ensureBookingColumns(env) {
  const columns=await env.DB.prepare("PRAGMA table_info(bookings)").all();
  const required=["booking_id","payment_intent_id","status","payment_status","customer_name","customer_email","experience_name","booking_date","booking_time","guests","amount_cents","total_amount_cents","fiiviu_fee_cents","provider_due_cents","payment_model","currency","provider_ref","provider_connect_account_id","booking_access_token","cancellation_token","offer_id","proof_token"];
  const existing=new Set((columns.results||[]).map(row=>String(row.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("Bookings schema is missing required columns: "+missing.join(", "));
}

function normalizeLanguage(value) {
  const language = String(value || "en")
    .toLowerCase()
    .slice(0, 2);

  return ["de", "en", "ro"].includes(language)
    ? language
    : "en";
}

function clean(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function integerOrNull(value) {
  const number = Number(value);

  return Number.isInteger(number) && number >= 0
    ? number
    : null;
}

function pushBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
function pushDecodeBase64Url(value) {
  const raw=String(value||"").replace(/-/g,"+").replace(/_/g,"/");
  const padded=raw+"=".repeat((4-raw.length%4)%4);
  const binary=atob(padded);
  return Uint8Array.from(binary,ch=>ch.charCodeAt(0));
}
function pushConcat(...arrays) {
  const length=arrays.reduce((sum,item)=>sum+item.length,0);
  const output=new Uint8Array(length); let offset=0;
  for(const item of arrays){output.set(item,offset);offset+=item.length;}
  return output;
}
function pushBigIntBytes(value) {
  const output=new Uint8Array(32);
  for(let i=31;i>=0;i--){output[i]=Number(value&255n);value>>=8n;}
  return output;
}
function pushMod(value,modulus){const result=value%modulus;return result<0n?result+modulus:result;}
function pushModPow(base,exponent,modulus){
  let result=1n; base=pushMod(base,modulus);
  while(exponent>0n){if(exponent&1n)result=pushMod(result*base,modulus);base=pushMod(base*base,modulus);exponent>>=1n;}
  return result;
}
function pushP256Public(privateBytes) {
  const p=0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
  const a=p-3n;
  const gx=0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
  const gy=0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;
  let scalar=0n; for(const byte of privateBytes)scalar=(scalar<<8n)|BigInt(byte);
  if(scalar<=0n||scalar>=0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n)throw new Error("Invalid VAPID private key.");
  const add=(P,Q)=>{
    if(!P)return Q;if(!Q)return P;
    if(P.x===Q.x&&pushMod(P.y+Q.y,p)===0n)return null;
    const slope=P.x===Q.x&&P.y===Q.y
      ? pushMod((3n*P.x*P.x+a)*pushModPow(2n*P.y,p-2n,p),p)
      : pushMod((Q.y-P.y)*pushModPow(Q.x-P.x,p-2n,p),p);
    const x=pushMod(slope*slope-P.x-Q.x,p);
    return {x,y:pushMod(slope*(P.x-x)-P.y,p)};
  };
  let result=null,point={x:gx,y:gy};
  while(scalar>0n){if(scalar&1n)result=add(result,point);point=add(point,point);scalar>>=1n;}
  return {x:pushBigIntBytes(result.x),y:pushBigIntBytes(result.y)};
}
function getVapidJwk(env) {
  const value=String(env.VAPID_PRIVATE_KEY||"").trim();
  if(!value)throw new Error("VAPID private key is not configured.");
  try {
    const parsed=JSON.parse(value);
    if(parsed.kty==="EC"&&parsed.crv==="P-256"&&parsed.d&&parsed.x&&parsed.y)return {
      kty:"EC",crv:"P-256",x:parsed.x,y:parsed.y,d:parsed.d,ext:true,key_ops:["sign"]
    };
  } catch(_) {}
  let scalar;
  if(/^[0-9a-f]{64}$/i.test(value))scalar=Uint8Array.from(value.match(/../g),part=>parseInt(part,16));
  else {
    const clean=value.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s/g,"");
    let bytes;
    try{bytes=pushDecodeBase64Url(clean);}catch(_){throw new Error("VAPID_PRIVATE_KEY must be a P-256 JWK or encoded private key.");}
    if(bytes.length===32)scalar=bytes;
    else if(bytes.length>32)scalar=bytes.slice(-32);
    else throw new Error("VAPID private key has an unsupported format.");
  }
  const point=pushP256Public(scalar);
  return {kty:"EC",crv:"P-256",x:pushBase64Url(point.x),y:pushBase64Url(point.y),d:pushBase64Url(scalar),ext:true,key_ops:["sign"]};
}
async function getVapidPublicKey(env) {
  const jwk=getVapidJwk(env);
  return {jwk,publicKey:pushBase64Url(pushConcat(new Uint8Array([4]),pushDecodeBase64Url(jwk.x),pushDecodeBase64Url(jwk.y)))};
}
async function handleProviderPushConfig(request,env) {
  if(request.method!=="GET")return json({error:"Method Not Allowed"},405);
  const providerRef=await providerRefFromSession(request,env);
  try{
    const vapid=await getVapidPublicKey(env);
    await createVapidAuthorization(env,"https://fcm.googleapis.com");
    const testClient=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
    const testPublic=new Uint8Array(await crypto.subtle.exportKey("raw",testClient.publicKey));
    const testAuth=crypto.getRandomValues(new Uint8Array(16));
    const encryptedTest=await encryptWebPushPayload({p256dh:pushBase64Url(testPublic),auth:pushBase64Url(testAuth)},{test:true});
    if(encryptedTest.length<100)throw new Error("Web Push encryption self-test failed.");
    const count=providerRef?await env.DB.prepare("SELECT COUNT(*) AS count FROM provider_push_subscriptions WHERE provider_ref=?").bind(providerRef).first():null;
    return json({enabled:true,publicKey:vapid.publicKey,subscribed:Number(count?.count||0)>0});
  }catch(error){
    console.error("FiiViu push configuration unavailable",error?.message||error);
    return json({enabled:false,error:"Push-Benachrichtigungen sind serverseitig noch nicht vollständig konfiguriert."},503);
  }
}
async function handleProviderPushSubscription(request,env) {
  if(!["POST","DELETE"].includes(request.method))return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"D1 database not configured"},500);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    if(request.method==="DELETE"){
      const body=await request.json().catch(()=>({}));
      const endpoint=String(body.endpoint||"").trim();
      if(!endpoint)return json({error:"Push endpoint is required."},400);
      await env.DB.prepare("DELETE FROM provider_push_subscriptions WHERE provider_ref=? AND endpoint=?").bind(providerRef,endpoint).run();
      return json({success:true,subscribed:false});
    }
    const body=await request.json().catch(()=>({}));
    const endpoint=String(body.endpoint||"").trim();
    const p256dh=String(body.keys?.p256dh||"").trim();
    const auth=String(body.keys?.auth||"").trim();
    if(endpoint.length>2048||!/^https:\/\//i.test(endpoint)||!p256dh||!auth)return json({error:"Ungültiges Push-Abonnement."},400);
    if(pushDecodeBase64Url(p256dh).length!==65||pushDecodeBase64Url(auth).length<16)return json({error:"Ungültige Verschlüsselungsschlüssel des Push-Abonnements."},400);
    await env.DB.prepare("INSERT INTO provider_push_subscriptions(provider_ref,endpoint,p256dh,auth,user_agent,created_at,updated_at,last_error) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,NULL) ON CONFLICT(endpoint) DO UPDATE SET provider_ref=excluded.provider_ref,p256dh=excluded.p256dh,auth=excluded.auth,user_agent=excluded.user_agent,updated_at=CURRENT_TIMESTAMP,last_error=NULL")
      .bind(providerRef,endpoint,p256dh,auth,String(request.headers.get("User-Agent")||"").slice(0,500)).run();
    return json({success:true,subscribed:true});
  }catch(error){
    console.error("FiiViu provider push subscription failed",error);
    return json({error:error?.message||"Push-Abonnement konnte nicht gespeichert werden."},500);
  }
}
async function createVapidAuthorization(env,endpoint) {
  const {jwk,publicKey}=await getVapidPublicKey(env);
  const header=pushBase64Url(new TextEncoder().encode(JSON.stringify({typ:"JWT",alg:"ES256"})));
  const audience=new URL(endpoint).origin;
  const claims=pushBase64Url(new TextEncoder().encode(JSON.stringify({aud:audience,exp:Math.floor(Date.now()/1000)+43200,sub:"mailto:noreply@fiiviu.ro"})));
  const unsigned=header+"."+claims;
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(unsigned));
  return {authorization:"vapid t="+unsigned+"."+pushBase64Url(new Uint8Array(signature))+", k="+publicKey,publicKey};
}
async function encryptWebPushPayload(subscription,payload) {
  const uaPublic=pushDecodeBase64Url(subscription.p256dh);
  const authSecret=pushDecodeBase64Url(subscription.auth);
  const uaKey=await crypto.subtle.importKey("raw",uaPublic,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const ephemeral=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const asPublic=new Uint8Array(await crypto.subtle.exportKey("raw",ephemeral.publicKey));
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:uaKey},ephemeral.privateKey,256));
  const keyInfo=pushConcat(new TextEncoder().encode("WebPush: info\0"),uaPublic,asPublic);
  const sharedKey=await crypto.subtle.importKey("raw",shared,"HKDF",false,["deriveBits"]);
  const inputKey=new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:authSecret,info:keyInfo},sharedKey,256));
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const ikm=await crypto.subtle.importKey("raw",inputKey,"HKDF",false,["deriveBits"]);
  const cekInfo=new TextEncoder().encode("Content-Encoding: aes128gcm\0");
  const nonceInfo=new TextEncoder().encode("Content-Encoding: nonce\0");
  const cek=new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info:cekInfo},ikm,128));
  const nonce=new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info:nonceInfo},ikm,96));
  const aesKey=await crypto.subtle.importKey("raw",cek,{name:"AES-GCM"},false,["encrypt"]);
  const plain=pushConcat(new TextEncoder().encode(JSON.stringify(payload)),new Uint8Array([2]));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aesKey,plain));
  const rs=new Uint8Array([0,0,16,0]);
  return pushConcat(salt,rs,new Uint8Array([asPublic.length]),asPublic,encrypted);
}
async function sendWebPush(subscription,payload,env) {
  const auth=await createVapidAuthorization(env,subscription.endpoint);
  const body=await encryptWebPushPayload(subscription,payload);
  const response=await fetch(subscription.endpoint,{method:"POST",headers:{
    "Authorization":auth.authorization,"TTL":"86400","Urgency":"high",
    "Content-Type":"application/octet-stream","Content-Encoding":"aes128gcm"
  },body});
  if(response.status===404||response.status===410)return {expired:true,status:response.status};
  if(!response.ok)throw new Error("Push service returned HTTP "+response.status);
  return {sent:true};
}
async function sendProviderPushNotification(env,booking) {
  if(!env.DB||!booking)return;
  try{
    const providerRef=String(booking.provider_ref||"").trim()||String((await env.DB.prepare("SELECT provider_ref FROM providers WHERE name=? AND active=1 LIMIT 1").bind(String(booking.provider_name||"")).first())?.provider_ref||"");
    if(!providerRef)return;
    const rows=await env.DB.prepare("SELECT id,endpoint,p256dh,auth FROM provider_push_subscriptions WHERE provider_ref=?").bind(providerRef).all();
    const payload={title:"Neue Buchung bei FiiViu",body:"Du hast eine neue Buchung erhalten. Öffne dein Anbieter-Dashboard für alle Details.",url:"/provider.html",bookingId:String(booking.booking_id||"")};
    for(const subscription of rows.results||[]){
      const claim=await env.DB.prepare("INSERT INTO provider_push_notifications(booking_id,subscription_id,status,updated_at,last_error) VALUES(?,?,'sending',CURRENT_TIMESTAMP,NULL) ON CONFLICT(booking_id,subscription_id) DO UPDATE SET status='sending',updated_at=CURRENT_TIMESTAMP,last_error=NULL WHERE status<>'sent' AND (status<>'sending' OR updated_at<datetime('now','-10 minutes'))")
        .bind(String(booking.booking_id||""),subscription.id).run();
      if(Number(claim?.meta?.changes||0)!==1)continue;
      try{
        const result=await sendWebPush(subscription,payload,env);
        if(result.expired){await env.DB.prepare("DELETE FROM provider_push_subscriptions WHERE id=?").bind(subscription.id).run();continue;}
        await env.DB.prepare("UPDATE provider_push_notifications SET status='sent',sent_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,last_error=NULL WHERE booking_id=? AND subscription_id=?").bind(String(booking.booking_id||""),subscription.id).run();
        await env.DB.prepare("UPDATE provider_push_subscriptions SET last_success_at=CURRENT_TIMESTAMP,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id).run();
      }catch(error){
        const message=String(error?.message||error).slice(0,500);
        await env.DB.prepare("UPDATE provider_push_notifications SET status='failed',last_error=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND subscription_id=?").bind(message,String(booking.booking_id||""),subscription.id).run();
        await env.DB.prepare("UPDATE provider_push_subscriptions SET last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(message,subscription.id).run();
        console.error("FiiViu provider push delivery failed",{bookingId:booking.booking_id,subscriptionId:subscription.id,message});
      }
    }
  }catch(error){console.error("FiiViu provider push notification failed",error?.message||error);}
}


async function ensureMarketplaceProviderMerchantsTable(env){
  const columns=await env.DB.prepare("PRAGMA table_info(marketplace_provider_merchants)").all();
  const required=["provider_ref","stripe_account_id","stripe_api_version","onboarding_status","card_payments_enabled","requirements_json","last_synced_at","created_at","updated_at"];
  const existing=new Set((columns.results||[]).map(column=>String(column.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("Provider Merchant registry schema is missing. Apply migration 030_marketplace_direct_charges.sql before onboarding: "+missing.join(", "));
}

async function handleProviderDirectChargeOnboarding(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503);
  if(!isStripeModeConsistent(env))return json({error:"Connect onboarding Stripe mode does not match STRIPE_MODE."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    const body=await request.json().catch(()=>({}));
    const businessType=String(body.businessType||"").trim();
    const contactEmail=String(body.contactEmail||"").trim();
    await ensureProvidersTable(env);
    await ensureMarketplaceProviderMerchantsTable(env);
    const provider=await env.DB.prepare("SELECT provider_ref,name,contact_email,active FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
    if(!provider)return json({error:"Provider not found."},404);
    let merchant=await env.DB.prepare("SELECT stripe_account_id FROM marketplace_provider_merchants WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
    let accountId=String(merchant?.stripe_account_id||"").trim();
    if(!/^acct_[A-Za-z0-9]+$/.test(accountId)){
      if(!["individual","company"].includes(businessType))return json({error:"Bitte wähle aus, ob dein Stripe-Konto als Einzelperson oder Unternehmen geführt wird."},400);
      const email=contactEmail||String(provider.contact_email||"").trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Bitte gib eine gültige Kontakt-E-Mail-Adresse für dein Stripe-Konto ein."},400);
      if(contactEmail)await env.DB.prepare("UPDATE providers SET contact_email=? WHERE provider_ref=?").bind(email,providerRef).run();
      const account=await createMarketplaceMerchantAccount(env,{
        providerRef,displayName:provider.name,email,businessType
      });
      accountId=String(account.id||"");
      if(!/^acct_[A-Za-z0-9]+$/.test(accountId))throw new Error("Stripe did not return a valid Merchant account ID.");
      await env.DB.prepare(`INSERT INTO marketplace_provider_merchants(provider_ref,stripe_account_id,onboarding_status,card_payments_enabled,requirements_json)
        VALUES(?,?,'pending',0,?) ON CONFLICT(provider_ref) DO UPDATE SET
        stripe_account_id=excluded.stripe_account_id,onboarding_status='pending',card_payments_enabled=0,
        requirements_json=excluded.requirements_json,updated_at=CURRENT_TIMESTAMP`)
        .bind(providerRef,accountId,JSON.stringify(account.requirements||{})).run();
    }
    return json({success:true,account_id:accountId,account_role:"merchant"},200);
  }catch(error){
    console.error("FiiViu provider Merchant onboarding failed",error);
    return json({error:error?.message||"Merchant onboarding failed.",stripe_error_code:error?.code||undefined},error?.status===400?400:500);
  }
}

async function handleProviderMerchantConnectSession(request,env){
  if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
  if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503);
  if(!isStripeModeConsistent(env))return json({error:"Connect session Stripe mode does not match STRIPE_MODE."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    await ensureMarketplaceProviderMerchantsTable(env);
    const row=await env.DB.prepare("SELECT stripe_account_id,card_payments_enabled FROM marketplace_provider_merchants WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
    const accountId=String(row?.stripe_account_id||"").trim();
    if(!/^acct_[A-Za-z0-9]+$/.test(accountId))return json({error:"Bitte richte zuerst dein Stripe-Merchant-Konto ein."},409);
    const session=await createMarketplaceMerchantAccountSession(env,accountId);
    if(!session?.client_secret)return json({error:"Stripe hat keine Connect-Sitzung zurückgegeben."},502);
    const publishableKey=String(env.STRIPE_PUBLISHABLE_KEY||"").trim();
    if(!/^pk_(test|live)_[A-Za-z0-9]+$/.test(publishableKey))return json({error:"STRIPE_PUBLISHABLE_KEY ist nicht konfiguriert."},503);
    const expectedMode=String(env.STRIPE_MODE||"").toLowerCase();
    if((publishableKey.startsWith("pk_test_")&&expectedMode!=="test")||(publishableKey.startsWith("pk_live_")&&expectedMode!=="live"))return json({error:"Connect publishable key mode does not match STRIPE_MODE."},503);
    return json({client_secret:session.client_secret,publishable_key:publishableKey,account_id:accountId},200);
  }catch(error){
    console.error("FiiViu provider Merchant AccountSession failed",error);
    return json({error:error?.message||"Stripe Connect session could not be created."},error?.status===400?400:500);
  }
}

async function handleProviderDirectChargeStatus(request,env){
  if(request.method!=="GET")return json({error:"Method Not Allowed"},405);
  if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503);
  if(!isStripeModeConsistent(env))return json({error:"Connect status Stripe mode does not match STRIPE_MODE."},503);
  const providerRef=await providerRefFromSession(request,env);
  if(!providerRef)return json({error:"Unauthorized provider credentials"},401);
  try{
    await ensureMarketplaceProviderMerchantsTable(env);
    const provider=await env.DB.prepare("SELECT contact_email FROM providers WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
    const row=await env.DB.prepare("SELECT stripe_account_id FROM marketplace_provider_merchants WHERE provider_ref=? LIMIT 1").bind(providerRef).first();
    const accountId=String(row?.stripe_account_id||"").trim();
    if(!/^acct_[A-Za-z0-9]+$/.test(accountId))return json({connected:false,onboarding_status:"not_started",account_role:"merchant",contact_email:String(provider?.contact_email||"")},200);
    const account=await retrieveMarketplaceMerchantAccount(env,accountId);
    const state=marketplaceMerchantStatus(account);
    await env.DB.prepare("UPDATE marketplace_provider_merchants SET onboarding_status=?,card_payments_enabled=?,requirements_json=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE provider_ref=? AND stripe_account_id=?")
      .bind(state.status,state.cardPaymentsActive?1:0,JSON.stringify(state.requirements||{}),providerRef,accountId).run();
    return json({connected:true,account_id:accountId,account_role:"merchant",contact_email:String(provider?.contact_email||""),onboarding_status:state.status,card_payments_enabled:state.cardPaymentsActive,transfers_enabled:state.transfersActive,payouts_enabled:state.payoutsActive,charges_enabled:state.cardPaymentsActive,requirements:state.requirements||{}},200);
  }catch(error){
    console.error("FiiViu provider Merchant status failed",error);
    return json({error:error?.message||"Merchant status lookup failed."},500);
  }
}
