import { handleStripeWebhook, handleStripeConnectV2Webhook } from "./stripe-webhook.js";
import { createMarketplaceRecipientAccount, createMarketplaceRecipientAccountLink, retrieveMarketplaceRecipientAccount, marketplaceRecipientStatus, isStripeModeConsistent } from "./stripe-connect-v2.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = String(request.headers.get("Origin") || "").trim();
    const allowedAdminOrigins = new Set([
      String(env.PUBLIC_APP_URL || "https://fiiviu.ro").replace(/\/$/, ""),
      "https://fiiviu.ro",
      "https://www.fiiviu.ro",
    ]);
    const isAdminPath = url.pathname.startsWith("/api/admin/");
    const corsHeaders = {
      "Access-Control-Allow-Methods":"GET, POST, PATCH, DELETE, OPTIONS",
      "Cache-Control":"no-store",
      "Access-Control-Allow-Headers":"Content-Type, Authorization",
      "Vary":"Origin"
    };
    if (isAdminPath) {
      if (origin && allowedAdminOrigins.has(origin)) corsHeaders["Access-Control-Allow-Origin"] = origin;
    }
    if (request.method === "OPTIONS") return new Response(null,{status:204,headers:corsHeaders});

    if (url.pathname === "/api/partner-application") {
      if (request.method !== "POST") return json({error:"Metodă nepermisă"},405,corsHeaders);
      if (!env.DB) return json({error:"Formularul de solicitare nu este disponibil momentan."},503,corsHeaders);
      try {
        const body=await request.json();
        if (String(body.website||"").trim()) return json({success:true},200,corsHeaders);
        const name=String(body.name||"").trim().slice(0,120);
        const email=String(body.email||"").trim().toLowerCase().slice(0,190);
        const company=String(body.company||"").trim().slice(0,160);
        const type=String(body.type||"").trim().slice(0,60);
        const message=String(body.message||"").trim().slice(0,2000);
        const standCount=Number(body.standCount);
        const shippingAddress=String(body.shippingAddress||"").trim().slice(0,600);
        if(name.length<2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          return json({error:"Te rugăm să introduci numele și o adresă de e-mail validă."},400,corsHeaders);
        if(!Number.isInteger(standCount)||standCount<1||standCount>500||shippingAddress.length<5)
          return json({error:"Te rugăm să indici numărul de suporturi QR (1–500) și o adresă completă de livrare."},400,corsHeaders);
        if(String(body.privacyNoticeAcknowledged||"")!=="yes")
          return json({error:"Este necesar să confirmi luarea la cunoștință a politicii de confidențialitate."},400,corsHeaders);
        if(String(body.affiliateTermsAccepted||"")!=="yes")
          return json({error:"Este necesar să accepți contractul de parteneriat afiliat."},400,corsHeaders);
        const affiliateContractVersion="affiliate-v1.0-2026-11-07";
        const affiliateContractBlobSha="52342f8c28cd5fdb3c6c8cee79370a5c06c4e9ee";
        const affiliateContractLanguage=["ro","en","de"].includes(String(body.affiliateTermsLanguage||"ro").trim().toLowerCase())
          ? String(body.affiliateTermsLanguage||"ro").trim().toLowerCase() : "ro";
        const affiliateAcceptedAt=new Date().toISOString();
        const affiliateIp=String(request.headers.get("CF-Connecting-IP")||"").slice(0,64);
        const affiliateUserAgent=String(request.headers.get("User-Agent")||"").slice(0,500);
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS partner_applications (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
          company TEXT, partner_type TEXT, message TEXT, stand_count INTEGER NOT NULL DEFAULT 1, shipping_address TEXT,
          status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`).run();
        const applicationColumns=await env.DB.prepare("PRAGMA table_info(partner_applications)").all();
        const columnNames=new Set((applicationColumns.results||[]).map(column=>column.name));
        if(!columnNames.has("stand_count")) await env.DB.prepare("ALTER TABLE partner_applications ADD COLUMN stand_count INTEGER NOT NULL DEFAULT 1").run();
        if(!columnNames.has("shipping_address")) await env.DB.prepare("ALTER TABLE partner_applications ADD COLUMN shipping_address TEXT").run();
        const recent=await env.DB.prepare("SELECT COUNT(*) AS total FROM partner_applications WHERE email=? AND created_at >= datetime('now','-1 hour')").bind(email).first();
        if(Number(recent?.total||0)>=3) return json({error:"Au fost trimise deja mai multe solicitări de la această adresă de e-mail. Te rugăm să încerci din nou mai târziu."},429,corsHeaders);
        const saved=await env.DB.prepare("INSERT INTO partner_applications (name,email,company,partner_type,message,stand_count,shipping_address) VALUES (?,?,?,?,?,?,?)").bind(name,email,company||null,type||null,message||null,standCount,shippingAddress).run();
        const applicationId=Number(saved.meta?.last_row_id||0);
        if(!applicationId)throw new Error("Partner application ID was not returned.");
        try{
          await env.DB.prepare(`INSERT INTO affiliate_contract_acceptances
            (application_id,contract_version,contract_blob_sha,contract_language,accepted_at,ip_address,user_agent,privacy_notice_acknowledged)
            VALUES (?,?,?,?,?,?,?,1)`).bind(applicationId,affiliateContractVersion,affiliateContractBlobSha,affiliateContractLanguage,affiliateAcceptedAt,affiliateIp,affiliateUserAgent).run();
        }catch(acceptanceError){
          await env.DB.prepare("DELETE FROM partner_applications WHERE id=?").bind(applicationId).run();
          throw acceptanceError;
        }
        return json({success:true,id:applicationId,contractVersion:affiliateContractVersion,contractAcceptedAt:affiliateAcceptedAt},201,corsHeaders);
      } catch(error) { return json({error:"Solicitarea nu a putut fi salvată momentan. Te rugăm să încerci din nou mai târziu."},500,corsHeaders); }
    }

    if (url.pathname === "/api/admin/partner-applications") {
      if (!env.ADMIN_PAYOUT_KEY) return json({error:"Admin key not configured"},500,corsHeaders);
      if (!isAdmin(request,env)) {
        const authorization = String(request.headers.get("Authorization") || "").trim();
        return json({error: authorization ? "Unauthorized: Admin-Schlüssel stimmt nicht mit dem in Cloudflare hinterlegten Schlüssel überein." : "Unauthorized: Der Browser hat keinen Authorization-Header gesendet."},401,corsHeaders);
      }
      if (!env.DB) return json({error:"D1 database not configured"},500,corsHeaders);
      try {
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS partner_applications (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
          company TEXT, partner_type TEXT, message TEXT, stand_count INTEGER NOT NULL DEFAULT 1, shipping_address TEXT,
          status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`).run();
        const applicationColumns=await env.DB.prepare("PRAGMA table_info(partner_applications)").all();
        const columnNames=new Set((applicationColumns.results||[]).map(column=>column.name));
        if(!columnNames.has("stand_count")) await env.DB.prepare("ALTER TABLE partner_applications ADD COLUMN stand_count INTEGER NOT NULL DEFAULT 1").run();
        if(!columnNames.has("shipping_address")) await env.DB.prepare("ALTER TABLE partner_applications ADD COLUMN shipping_address TEXT").run();
        if(request.method==="GET") {
          const rows=await env.DB.prepare(`SELECT a.id,a.name,a.email,a.company,a.partner_type,a.message,a.stand_count,a.shipping_address,a.status,a.created_at,
            c.contract_version AS affiliate_contract_version,c.contract_language AS affiliate_contract_language,c.accepted_at AS affiliate_contract_accepted_at
            FROM partner_applications a
            LEFT JOIN affiliate_contract_acceptances c ON c.application_id=a.id
            ORDER BY a.created_at DESC,a.id DESC LIMIT 200`).all();
          return json({applications:rows.results||[]},200,corsHeaders);
        }
        if(request.method==="PATCH") {
          const body=await request.json(), id=Number(body.id), status=String(body.status||"").trim();
          if(!Number.isInteger(id)||id<=0||!["new","contacted","approved","rejected"].includes(status)) return json({error:"Ungültige Anfrage oder Status."},400,corsHeaders);
          const result=await env.DB.prepare("UPDATE partner_applications SET status=? WHERE id=?").bind(status,id).run();
          if(!Number(result.meta?.changes||0)) return json({error:"Anfrage nicht gefunden."},404,corsHeaders);
          return json({success:true},200,corsHeaders);
        }
        return json({error:"Method Not Allowed"},405,corsHeaders);
      } catch(error) { return json({error:error?.message||"Anfragen konnten nicht geladen werden."},500,corsHeaders); }
    }

    if (url.pathname === "/api/partner-visit") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      if(!env.DB)return json({error:"D1 database not configured"},500,corsHeaders);
      try{
        const body=await request.json();
        const partnerRef=String(body.ref||"").trim().toUpperCase();
        const visitorId=String(body.visitorId||"").trim();
        if(!partnerRef||!visitorId||visitorId.length>128)return json({error:"Invalid partner visit"},400,corsHeaders);
        await ensurePartnerTrackingTable(env);
        const partner=await env.DB.prepare("SELECT partner_ref,active FROM partners WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
        if(!partner||Number(partner.active)!==1)return json({error:"Unknown partner"},404,corsHeaders);
        await env.DB.prepare("INSERT INTO partner_scan_events (partner_ref) VALUES (?)").bind(partnerRef).run();
        await env.DB.prepare("INSERT OR IGNORE INTO partner_visitors (partner_ref,visitor_id,first_seen_at,last_seen_at) VALUES (?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").bind(partnerRef,visitorId).run();
        await env.DB.prepare("UPDATE partner_visitors SET last_seen_at=CURRENT_TIMESTAMP WHERE partner_ref=? AND visitor_id=?").bind(partnerRef,visitorId).run();
        return json({success:true},200,corsHeaders);
      }catch(error){return json({error:error?.message||"Partner tracking failed"},500,corsHeaders)}
    }

    if (url.pathname === "/api/stripe/webhook") {
      return handleStripeWebhook(request, env);
    }
    if (url.pathname === "/api/stripe/connect-v2-webhook") {
      return handleStripeConnectV2Webhook(request, env);
    }

    if (url.pathname === "/api/create-payment-intent") {
      return json(
        { error: "Legacy payment endpoint disabled. Use the marketplace checkout." },
        410,
        corsHeaders
      );
    }

    if (url.pathname === "/api/admin/translate-offers") {
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405, corsHeaders);
  const expected = String(env.ADMIN_PAYOUT_KEY || "").trim();
  const provided = String(request.headers.get("Authorization") || "").trim();
  if (!expected || provided !== "Bearer " + expected) return json({ error: "Unauthorized" }, 401, corsHeaders);
  try {
    await ensureOffersTable(env);
    const rows = await env.DB.prepare("SELECT id,title,description,meeting_point_name,meeting_instructions,title_en,title_ro,description_en,description_ro,meeting_point_name_en,meeting_point_name_ro,meeting_instructions_en,meeting_instructions_ro FROM offers").all();
    let updated = 0;
    for (const row of (rows.results || [])) {
      const before = {
        title: String(row.title || "").trim(),
        description: String(row.description || "").trim(),
        meetingPointName: String(row.meeting_point_name || "").trim(),
        meetingInstructions: String(row.meeting_instructions || "").trim()
      };
      const normalized = { ...row, ...before };
      await normalizeOfferSourceFields(normalized);
      const translated = await translateOfferFields(normalized, { refreshStale: true });
      const needsRepair = translationFieldsNeedRefresh(row) ||
        normalized.title !== before.title ||
        normalized.description !== before.description ||
        normalized.meetingPointName !== before.meetingPointName ||
        normalized.meetingInstructions !== before.meetingInstructions;
      if (!needsRepair) continue;
      await env.DB.prepare("UPDATE offers SET title=?,title_en=?,title_ro=?,description=?,description_en=?,description_ro=?,meeting_point_name=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_instructions=?,meeting_instructions_en=?,meeting_instructions_ro=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(normalized.title, translated.titleEn, translated.titleRo, normalized.description, translated.descriptionEn, translated.descriptionRo, normalized.meetingPointName, translated.meetingPointNameEn, translated.meetingPointNameRo, normalized.meetingInstructions, translated.meetingInstructionsEn, translated.meetingInstructionsRo, row.id).run();
      updated++;
    }
    return json({ ok: true, updated }, 200, corsHeaders);
  } catch (error) {
    return json({ error: error?.message || "Übersetzung fehlgeschlagen." }, 500, corsHeaders);
  }
}

if (url.pathname === "/api/offer-translation-status") {
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405, corsHeaders);
  if (!env.DB) return json({ ready: false }, 200, corsHeaders);
  try {
    await ensureOffersTable(env);
    const id = Number(new URL(request.url).searchParams.get("id") || 0);
    if (!id) return json({ error: "id is required" }, 400, corsHeaders);
    const row = await env.DB.prepare("SELECT id,title,title_en,title_ro,description,description_en,description_ro,meeting_point_name,meeting_point_name_en,meeting_point_name_ro,meeting_instructions,meeting_instructions_en,meeting_instructions_ro FROM offers WHERE id=? LIMIT 1").bind(id).first();
    if (!row) return json({ error: "Offer not found" }, 404, corsHeaders);
    return json({
      ready: Boolean(String(row.title_en||"").trim() && String(row.title_ro||"").trim() &&
        String(row.description_en||"").trim() && String(row.description_ro||"").trim() &&
        String(row.meeting_point_name_en||"").trim() && String(row.meeting_point_name_ro||"").trim() &&
        String(row.meeting_instructions_en||"").trim() && String(row.meeting_instructions_ro||"").trim()),
      offer: row
    }, 200, corsHeaders);
  } catch (error) {
    return json({ error: error?.message || "Status failed" }, 500, corsHeaders);
  }
}

if (url.pathname === "/api/offers") {
      if(request.method!=="GET")return json({error:"Method Not Allowed"},405,corsHeaders);
      if(!env.DB)return json({offers:[]},200,corsHeaders);
      try{
        await ensureOffersTable(env);
        const result=await env.DB.prepare("SELECT o.id,o.provider_ref,p.name AS provider_name,o.title,o.title_en,o.title_ro,o.description,o.description_en,o.description_ro,o.price_cents,o.currency,o.capacity,o.available_times,o.meeting_point_name,o.meeting_point_name_en,o.meeting_point_name_ro,o.meeting_address,o.meeting_city,o.meeting_country,o.meeting_instructions,o.meeting_instructions_en,o.meeting_instructions_ro,o.arrival_minutes_before,o.duration,o.guide_language,o.category,o.image_url,o.gallery_urls,o.active FROM offers o LEFT JOIN providers p ON p.provider_ref=o.provider_ref AND p.active=1 WHERE o.active=1 ORDER BY o.category ASC, o.title ASC, o.id ASC").all();
        const offers=result.results||[];
        for(const offer of offers){
          const missing=!String(offer.title_en||"").trim()||!String(offer.title_ro||"").trim()||
            !String(offer.description_en||"").trim()||!String(offer.description_ro||"").trim()||
            !String(offer.meeting_point_name_en||"").trim()||!String(offer.meeting_point_name_ro||"").trim()||
            !String(offer.meeting_instructions_en||"").trim()||!String(offer.meeting_instructions_ro||"").trim();
          const stale =
            String(offer.title_en||"").trim()===String(offer.title||"").trim() ||
            String(offer.title_ro||"").trim()===String(offer.title||"").trim() ||
            String(offer.description_en||"").trim()===String(offer.description||"").trim() ||
            String(offer.description_ro||"").trim()===String(offer.description||"").trim() ||
            String(offer.meeting_point_name_en||"").trim()===String(offer.meeting_point_name||"").trim() ||
            String(offer.meeting_point_name_ro||"").trim()===String(offer.meeting_point_name||"").trim() ||
            String(offer.meeting_instructions_en||"").trim()===String(offer.meeting_instructions||"").trim() ||
            String(offer.meeting_instructions_ro||"").trim()===String(offer.meeting_instructions||"").trim() ||
            looksWrongForTarget(offer.title, offer.title_en, "en") ||
            looksWrongForTarget(offer.title, offer.title_ro, "ro") ||
            looksWrongForTarget(offer.description, offer.description_en, "en") ||
            looksWrongForTarget(offer.description, offer.description_ro, "ro") ||
            looksWrongForTarget(offer.meeting_instructions, offer.meeting_instructions_en, "en") ||
            looksWrongForTarget(offer.meeting_instructions, offer.meeting_instructions_ro, "ro");
          if(!missing && !stale) continue;
          try{
            const translated=await translateOfferFields(offer, { refreshStale: true });
            await env.DB.prepare("UPDATE offers SET title_en=?,title_ro=?,description_en=?,description_ro=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_instructions_en=?,meeting_instructions_ro=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
              .bind(translated.titleEn,translated.titleRo,translated.descriptionEn,translated.descriptionRo,translated.meetingPointNameEn,translated.meetingPointNameRo,translated.meetingInstructionsEn,translated.meetingInstructionsRo,offer.id).run();
            Object.assign(offer,{
              title_en:translated.titleEn,title_ro:translated.titleRo,
              description_en:translated.descriptionEn,description_ro:translated.descriptionRo,
              meeting_point_name_en:translated.meetingPointNameEn,meeting_point_name_ro:translated.meetingPointNameRo,
              meeting_instructions_en:translated.meetingInstructionsEn,meeting_instructions_ro:translated.meetingInstructionsRo
            });
          }catch(_){}
        }
        return json({offers},200,corsHeaders);
      }catch(error){
        return json({offers:[]},200,corsHeaders);
      }
    }

    if (url.pathname === "/api/admin/offers") {
      if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key not configured"},500,corsHeaders);
      if(!isAdmin(request,env))return json({error:"Unauthorized"},401,corsHeaders);
      if(!env.DB)return json({error:"D1 database not configured"},500,corsHeaders);
      try{
        await ensureOffersTable(env);
        if(request.method==="GET"){
          const providerRef=url.searchParams.get("provider_ref")?.trim()||"";
          const result=providerRef
            ? await env.DB.prepare("SELECT * FROM offers WHERE provider_ref=? ORDER BY active DESC, title ASC, id ASC").bind(providerRef).all()
            : await env.DB.prepare("SELECT * FROM offers ORDER BY provider_ref ASC, active DESC, title ASC, id ASC").all();
          return json({offers:result.results||[]},200,corsHeaders);
        }
        const body=await request.json();
        if(request.method==="POST"){
          const providerRef=String(body.providerRef||"").trim();
          const title=String(body.title||"").trim();
          const priceCents=Number(body.priceCents);
          const capacity=body.capacity===null||body.capacity===undefined||String(body.capacity).trim()===""?null:Number(body.capacity);
          if(capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>1000))return json({error:"Kapazität muss zwischen 1 und 1000 Plätzen liegen."},400,corsHeaders);
          if(!providerRef||!title)return json({error:"Veranstalter und Titel sind erforderlich."},400,corsHeaders);
          if(!Number.isInteger(priceCents)||priceCents<50)return json({error:"Ungültiger Preis."},400,corsHeaders);
          await normalizeOfferSourceFields(body);
          const translated = await translateOfferFields(body, { refreshStale: true, forceRefresh: true });
          Object.assign(body, translated);
          const provider=await env.DB.prepare("SELECT provider_ref FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(providerRef).first();
          if(!provider)return json({error:"Aktiver Veranstalter nicht gefunden."},404,corsHeaders);
          const result=await env.DB.prepare("INSERT INTO offers (provider_ref,title,title_en,title_ro,description,description_en,description_ro,price_cents,currency,capacity,available_times,meeting_point_name,meeting_point_name_en,meeting_point_name_ro,meeting_address,meeting_city,meeting_country,meeting_instructions,meeting_instructions_en,meeting_instructions_ro,arrival_minutes_before,duration,guide_language,category,image_url,gallery_urls,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)").bind(providerRef,title,String(body.titleEn||"").trim()||null,String(body.titleRo||"").trim()||null,String(body.description||"").trim()||null,String(body.descriptionEn||"").trim()||null,String(body.descriptionRo||"").trim()||null,priceCents,String(body.currency||"eur").toLowerCase(),capacity,String(body.availableTimes||"").trim()||null,String(body.meetingPointName||"").trim()||null,String(body.meetingPointNameEn||"").trim()||null,String(body.meetingPointNameRo||"").trim()||null,String(body.meetingAddress||"").trim()||null,String(body.meetingCity||"").trim()||null,String(body.meetingCountry||"").trim()||null,String(body.meetingInstructions||"").trim()||null,String(body.meetingInstructionsEn||"").trim()||null,String(body.meetingInstructionsRo||"").trim()||null,Number.isInteger(Number(body.arrivalMinutesBefore))?Number(body.arrivalMinutesBefore):null,normalizeOfferText(body.duration ?? body.duration_de ?? body.durationDe) || null,normalizeOfferText(body.guideLanguage ?? body.guide_language ?? body.guideLanguageDe ?? body.guide_language_de) || null,String(body.category||"explore").trim().toLowerCase()||"explore",String(body.imageUrl||"").trim()||null,String(body.galleryUrls||"").trim()||null).run();
          const offer=await env.DB.prepare("SELECT * FROM offers WHERE id=? LIMIT 1").bind(result.meta?.last_row_id).first();
          return json({success:true,offer},201,corsHeaders);
        }
        if(request.method==="DELETE"){
          const id=Number(body.id);
          if(!Number.isInteger(id)||id<=0)return json({error:"Ungültige Angebots-ID."},400,corsHeaders);
          const current=await env.DB.prepare("SELECT id,title,provider_ref,active FROM offers WHERE id=? LIMIT 1").bind(id).first();
          if(!current)return json({error:"Angebot nicht gefunden."},404,corsHeaders);
          const provider=await env.DB.prepare("SELECT name FROM providers WHERE provider_ref=? LIMIT 1")
            .bind(String(current.provider_ref||"")).first();
          const booking=await env.DB.prepare(
            "SELECT booking_id FROM bookings WHERE experience_name=? AND provider_name=? LIMIT 1"
          ).bind(String(current.title||""),String(provider?.name||"")).first();
          if(booking){
            await env.DB.prepare(
              "UPDATE offers SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?"
            ).bind(id).run();
            return json({
              success:true,
              deleted:false,
              deactivated:true,
              message:"Dieses Inserat ist mit einer bestehenden Buchung verknüpft und wurde deshalb nur deaktiviert."
            },200,corsHeaders);
          }
          await env.DB.prepare("DELETE FROM offers WHERE id=?").bind(id).run();
          return json({success:true,deleted:true,deactivated:false,offer_id:id},200,corsHeaders);
        }
        if(request.method==="PATCH"){
          const id=Number(body.id); if(!Number.isInteger(id)||id<=0)return json({error:"Ungültige Angebots-ID."},400,corsHeaders);
          const current=await env.DB.prepare("SELECT * FROM offers WHERE id=? LIMIT 1").bind(id).first(); if(!current)return json({error:"Angebot nicht gefunden."},404,corsHeaders);
          const providerRef=String(body.providerRef || current.provider_ref || "").trim();
          const title=String(body.title || current.title || "").trim();
          const rawPriceCents=body.priceCents;
          const parsedPriceCents=Number(rawPriceCents);
          const priceCents=Number.isFinite(parsedPriceCents) ? Math.round(parsedPriceCents) : Number(current.price_cents);
          const rawCapacity=body.capacity===undefined?current.capacity:body.capacity;
          const capacity=rawCapacity===null||String(rawCapacity).trim()===""?null:Number(rawCapacity);
          const active=body.active===undefined?Number(current.active)!==0:(body.active===true||body.active===1||body.active==="1");
          if(capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>1000))return json({error:"Kapazität muss zwischen 1 und 1000 Plätzen liegen."},400,corsHeaders);
          if(!providerRef)return json({error:"Veranstalter fehlt."},400,corsHeaders); if(!title)return json({error:"Titel fehlt."},400,corsHeaders); if(!Number.isInteger(priceCents)||priceCents<50)return json({error:"Ungültiger Preis: "+String(body.priceCents)},400,corsHeaders);
          await normalizeOfferSourceFields(body);
          const translated = await translateOfferFields(body, { refreshStale: true, forceRefresh: true });
          Object.assign(body, translated);
          await env.DB.prepare("UPDATE offers SET provider_ref=?,title=?,title_en=?,title_ro=?,description=?,description_en=?,description_ro=?,price_cents=?,currency=?,capacity=?,available_times=?,meeting_point_name=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_address=?,meeting_city=?,meeting_country=?,meeting_instructions=?,meeting_instructions_en=?,meeting_instructions_ro=?,arrival_minutes_before=?,duration=?,guide_language=?,category=?,image_url=?,gallery_urls=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(providerRef,title,String(body.titleEn ?? current.title_en ?? "").trim()||null,String(body.titleRo ?? current.title_ro ?? "").trim()||null,String(body.description ?? current.description ?? "").trim()||null,String(body.descriptionEn ?? current.description_en ?? "").trim()||null,String(body.descriptionRo ?? current.description_ro ?? "").trim()||null,priceCents,String(body.currency ?? current.currency ?? "eur").toLowerCase(),capacity,String(body.availableTimes ?? current.available_times ?? "").trim()||null,String(body.meetingPointName ?? current.meeting_point_name ?? "").trim()||null,String(body.meetingPointNameEn ?? current.meeting_point_name_en ?? "").trim()||null,String(body.meetingPointNameRo ?? current.meeting_point_name_ro ?? "").trim()||null,String(body.meetingAddress ?? current.meeting_address ?? "").trim()||null,String(body.meetingCity ?? current.meeting_city ?? "").trim()||null,String(body.meetingCountry ?? current.meeting_country ?? "").trim()||null,String(body.meetingInstructions ?? current.meeting_instructions ?? "").trim()||null,String(body.meetingInstructionsEn ?? current.meeting_instructions_en ?? "").trim()||null,String(body.meetingInstructionsRo ?? current.meeting_instructions_ro ?? "").trim()||null,Number.isInteger(Number(body.arrivalMinutesBefore ?? current.arrival_minutes_before))?Number(body.arrivalMinutesBefore ?? current.arrival_minutes_before):null,normalizeOfferText(body.duration ?? body.duration_de ?? body.durationDe ?? current.duration) || null,normalizeOfferText(body.guideLanguage ?? body.guide_language ?? body.guideLanguageDe ?? body.guide_language_de ?? current.guide_language) || null,String(body.category ?? current.category ?? "explore").trim().toLowerCase()||"explore",String(body.imageUrl ?? current.image_url ?? "").trim()||null,String(body.galleryUrls ?? current.gallery_urls ?? "").trim()||null,active?1:0,id).run();
          const offer=await env.DB.prepare("SELECT * FROM offers WHERE id=? LIMIT 1").bind(id).first();
          return json({success:true,offer},200,corsHeaders);
        }
        return json({error:"Method Not Allowed"},405,corsHeaders);
      }catch(error){return json({error:error?.message||"Server error"},500,corsHeaders)}
    }

    if (url.pathname === "/api/partner-login") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      try{
        if(!env.DB)return json({error:"D1 database not configured"},500,corsHeaders);
        await ensurePartnersTable(env); await ensurePartnerAccountsTable(env); await ensurePartnerSessionsTable(env);
        const body=await request.json();
        const email=String(body.email||"").trim().toLowerCase();
        const password=String(body.password||"");
        if(!email||!password)return json({error:"E-Mail und Passwort sind erforderlich."},400,corsHeaders);
        const account=await env.DB.prepare("SELECT a.partner_ref,a.password_salt,a.password_hash,p.active FROM partner_accounts a JOIN partners p ON p.partner_ref=a.partner_ref WHERE lower(a.email)=? LIMIT 1").bind(email).first();
        if(!account||Number(account.active)!==1)return json({error:"E-Mail oder Passwort ist falsch."},401,corsHeaders);
        const candidate=await hashPassword(password,account.password_salt);
        if(candidate!==String(account.password_hash||""))return json({error:"E-Mail oder Passwort ist falsch."},401,corsHeaders);
        const session=await createPartnerSession(env,String(account.partner_ref));
        return new Response(JSON.stringify({success:true,partnerRef:String(account.partner_ref)}),{status:200,headers:{"Content-Type":"application/json",...corsHeaders,"Set-Cookie":partnerSessionCookie(session.raw)}});
      }catch(error){return json({error:error?.message||"Login fehlgeschlagen."},500,corsHeaders)}
    }

    if (url.pathname === "/api/partner-logout") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      try{
        if(env.DB){
          await ensurePartnerSessionsTable(env);
          const cookie=String(request.headers.get("Cookie")||"");
          const match=cookie.match(/(?:^|;\s*)__Host-fiiviu_partner_session=([^;]+)/);
          if(match)await env.DB.prepare("DELETE FROM partner_sessions WHERE session_hash=?").bind(await hashText(decodeURIComponent(match[1]))).run();
        }
      }catch(_){}
      return new Response(JSON.stringify({success:true}),{status:200,headers:{"Content-Type":"application/json",...corsHeaders,"Set-Cookie":partnerSessionCookie("",0)}});
    }

    if (url.pathname === "/api/partner/connect-onboarding") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503,corsHeaders);
      if(!isStripeModeConsistent(env))return json({error:"Connect onboarding Stripe mode does not match STRIPE_MODE."},503,corsHeaders);
      try{
        const partnerRef=await authenticatePartner(request,env);
        if(!partnerRef)return json({error:"Unauthorized"},401,corsHeaders);
        const body=await request.json().catch(()=>({}));
        const businessType=String(body.businessType||"").trim().toLowerCase();
        if(!["individual","company"].includes(businessType))return json({error:"Alege dacă parteneriatul este pe persoană fizică sau pe firmă."},400,corsHeaders);
        await ensurePartnersTable(env);
        const partner=await env.DB.prepare("SELECT partner_ref,name,contact_email,active FROM partners WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
        if(!partner||Number(partner.active)!==1)return json({error:"Partner not found."},404,corsHeaders);
        const recipient=await env.DB.prepare("SELECT stripe_account_id,business_type,stripe_api_version FROM connect_recipients WHERE recipient_kind='partner' AND recipient_ref=? LIMIT 1").bind(partnerRef).first();
        let accountId=String(recipient?.stripe_account_id||"").trim();
        if(accountId&&String(recipient?.business_type||"")!==businessType)return json({error:"Pentru schimbarea tipului juridic este necesară verificarea manuală FiiViu."},409,corsHeaders);
        let apiVersion=accountId?String(recipient?.stripe_api_version||"v1"):"v2";
        if(!/^acct_[A-Za-z0-9]+$/.test(accountId)){
          const account=await createMarketplaceRecipientAccount(env,{
            recipientRef:partnerRef,recipientKind:"partner",displayName:partner.name,
            email:partner.contact_email,businessType
          });
          accountId=String(account.id||"");
          if(!/^acct_[A-Za-z0-9]+$/.test(accountId))throw new Error("Stripe did not return a valid Accounts v2 recipient ID.");
          apiVersion="v2";
        }
        await env.DB.prepare(`INSERT INTO connect_recipients(recipient_kind,recipient_ref,stripe_account_id,business_type,onboarding_status,stripe_api_version)
          VALUES('partner',?,?,?,'pending',?)
          ON CONFLICT(recipient_kind,recipient_ref) DO UPDATE SET
          stripe_account_id=CASE WHEN connect_recipients.stripe_account_id IS NULL OR connect_recipients.stripe_account_id='' THEN excluded.stripe_account_id ELSE connect_recipients.stripe_account_id END,
          stripe_api_version=CASE WHEN connect_recipients.stripe_account_id=excluded.stripe_account_id THEN excluded.stripe_api_version ELSE connect_recipients.stripe_api_version END,
          business_type=excluded.business_type,updated_at=CURRENT_TIMESTAMP`).bind(partnerRef,accountId,businessType,apiVersion).run();
        const base=String(env.PUBLIC_APP_URL||"https://fiiviu.ro").replace(/\/$/,"");
        let link;
        if(apiVersion==="v2"){
          link=await createMarketplaceRecipientAccountLink(env,accountId,base+"/partner.html?connect=refresh",base+"/partner.html?connect=return");
        }else{
          const params=new URLSearchParams();
          params.set("account",accountId);
          params.set("refresh_url",base+"/partner.html?connect=refresh");
          params.set("return_url",base+"/partner.html?connect=return");
          params.set("type","account_onboarding");
          const response=await fetch("https://api.stripe.com/v1/account_links",{method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Content-Type":"application/x-www-form-urlencoded"},body:params});
          link=await response.json();
          if(!response.ok)throw new Error(link?.error?.message||"Stripe onboarding link could not be created.");
        }
        return json({success:true,url:link.url,expires_at:link.expires_at,account_id:accountId},200,corsHeaders);
      }catch(error){
        const status=error?.code==="account_creation_liability_unacknowledged"||error?.code==="account_creation_identity_verification_incomplete"?409:(error?.status===400?400:500);
        return json({error:error?.message||"Connect onboarding failed.",stripe_error_code:error?.code||undefined},status,corsHeaders);
      }
    }

    if (url.pathname === "/api/partner/connect-status") {
      if(request.method!=="GET")return json({error:"Method Not Allowed"},405,corsHeaders);
      if(!env.DB||!env.STRIPE_SECRET_KEY)return json({error:"Stripe Connect is not configured."},503,corsHeaders);
      if(!isStripeModeConsistent(env))return json({error:"Connect status Stripe mode does not match STRIPE_MODE."},503,corsHeaders);
      try{
        const partnerRef=await authenticatePartner(request,env);
        if(!partnerRef)return json({error:"Unauthorized"},401,corsHeaders);
        const recipient=await env.DB.prepare("SELECT stripe_account_id,business_type,stripe_api_version FROM connect_recipients WHERE recipient_kind='partner' AND recipient_ref=? LIMIT 1").bind(partnerRef).first();
        const accountId=String(recipient?.stripe_account_id||"").trim();
        if(!/^acct_[A-Za-z0-9]+$/.test(accountId))return json({connected:false,onboarding_status:"not_started"},200,corsHeaders);
        const apiVersion=String(recipient?.stripe_api_version||"v1");
        let account,transfersActive,payoutsActive,status,requirements,detailsSubmitted;
        if(apiVersion==="v2"){
          account=await retrieveMarketplaceRecipientAccount(env,accountId);
          const state=marketplaceRecipientStatus(account);
          transfersActive=state.transfersActive;payoutsActive=state.payoutsActive;
          status=state.status;requirements=state.requirements;detailsSubmitted=status==="verified";
        }else{
          const response=await fetch("https://api.stripe.com/v1/accounts/"+encodeURIComponent(accountId),{headers:{Authorization:"Bearer "+env.STRIPE_SECRET_KEY}});
          account=await response.json();
          if(!response.ok)throw new Error(account?.error?.message||"Stripe connected account lookup failed.");
          transfersActive=String(account.capabilities?.transfers||"")==="active";
          payoutsActive=Boolean(account.payouts_enabled);
          status=payoutsActive&&transfersActive?"verified":(account.details_submitted?"pending":"restricted");
          requirements=account.requirements||{};detailsSubmitted=Boolean(account.details_submitted);
        }
        await env.DB.prepare(`UPDATE connect_recipients SET onboarding_status=?,charges_enabled=?,payouts_enabled=?,
          details_submitted=?,requirements_json=?,stripe_api_version=?,last_synced_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE recipient_kind='partner' AND recipient_ref=?`).bind(status,0,payoutsActive?1:0,detailsSubmitted?1:0,
          JSON.stringify(requirements||{}),apiVersion,partnerRef).run();
        return json({connected:true,business_type:recipient.business_type,account_id:accountId,onboarding_status:status,
          charges_enabled:false,payouts_enabled:payoutsActive,transfers_enabled:transfersActive,
          details_submitted:detailsSubmitted,requirements:requirements||{},stripe_api_version:apiVersion},200,corsHeaders);
      }catch(error){return json({error:error?.message||"Connect status lookup failed."},500,corsHeaders)}
    }

    if (url.pathname === "/api/partner-stats") {
      if(request.method!=="GET")return json({error:"Method Not Allowed"},405,corsHeaders);
      try{
        const requestedRef=url.searchParams.get("ref")?.trim()||"";
        if(isAdmin(request,env)){
          if(!requestedRef)return json({error:"Partner-Code fehlt"},400,corsHeaders);
          return json(await getPartnerStats(env,requestedRef),200,corsHeaders);
        }
        const authenticatedRef=await authenticatePartner(request,env);
        if(!authenticatedRef)return json({error:"Unauthorized"},401,corsHeaders);
        if(requestedRef&&authenticatedRef!==requestedRef)return json({error:"Unauthorized"},401,corsHeaders);
        return json(await getPartnerStats(env,authenticatedRef),200,corsHeaders);
      }catch(error){return json({error:error?.message||"Server error"},500,corsHeaders)}
    }

    if (url.pathname === "/api/preview/qa-partner-bootstrap") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      const expected=String(env.PREVIEW_QA_BOOTSTRAP_KEY||"");
      const provided=String(request.headers.get("X-Preview-QA-Key")||"");
      if(url.hostname!=="getlocalis-preview.nasti8311.workers.dev"||env.STRIPE_MODE!=="test"||
         !/^sk_test_/.test(String(env.STRIPE_SECRET_KEY||""))||!expected||!provided||
         await hashText(expected)!==await hashText(provided)){
        return json({error:"Not found"},404,corsHeaders);
      }
      if(!env.DB||!env.EMAIL)return json({error:"Preview QA bootstrap is not configured."},503,corsHeaders);
      try{
        const partnerRef="PREVIEW-QA-PARTNER-20261228";
        const email="nasti8311@gmail.com";
        await ensurePartnersTable(env); await ensurePartnerAccountsTable(env);
        const partner=await env.DB.prepare("SELECT partner_ref,contact_email,active FROM partners WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
        if(!partner||Number(partner.active)!==1||String(partner.contact_email||"").trim().toLowerCase()!==email){
          return json({error:"The fixed preview QA partner is missing or does not match the approved contact."},409,corsHeaders);
        }
        const existing=await env.DB.prepare("SELECT partner_ref FROM partner_accounts WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
        if(existing)return json({error:"The preview QA login already exists; bootstrap will not rotate its password."},409,corsHeaders);
        const password=generateTemporaryPassword();
        const salt=randomHex(16), passwordHash=await hashPassword(password,salt);
        const conflict=await env.DB.prepare("SELECT partner_ref FROM partner_accounts WHERE lower(email)=? LIMIT 1").bind(email).first();
        if(conflict)return json({error:"The approved QA email is already assigned to another partner."},409,corsHeaders);
        await env.DB.prepare("INSERT INTO partner_accounts (partner_ref,email,password_salt,password_hash,updated_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)").bind(partnerRef,email,salt,passwordHash).run();
        const loginUrl=url.origin+"/partner.html";
        try{
          await sendPartnerLoginEmail(env,{email,partnerRef,password,loginUrl});
        }catch(mailError){
          await env.DB.prepare("DELETE FROM partner_accounts WHERE partner_ref=?").bind(partnerRef).run();
          throw mailError;
        }
        return json({success:true,email,loginUrl},200,corsHeaders);
      }catch(error){return json({error:error?.message||"Preview QA login could not be created."},500,corsHeaders)}
    }

    if (url.pathname === "/api/admin/partner-password") {
      if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
      if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key not configured"},500,corsHeaders);
      if(!isAdmin(request,env))return json({error:"Unauthorized"},401,corsHeaders);
      try{
        await ensurePartnersTable(env); await ensurePartnerAccountsTable(env);
        const body=await request.json();
        const partnerRef=String(body.partnerRef||"").trim().toUpperCase();
        if(!partnerRef)return json({error:"Partner-Code fehlt"},400,corsHeaders);
        const partner=await env.DB.prepare("SELECT partner_ref,contact_email,active FROM partners WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
        if(!partner)return json({error:"Partner nicht gefunden"},404,corsHeaders);
        if(Number(partner.active)!==1)return json({error:"Dieser Partner ist deaktiviert."},400,corsHeaders);
        const submittedEmail=String(body.email||body.contactEmail||"").trim().toLowerCase();
        const storedEmail=String(partner.contact_email||"").trim().toLowerCase();
        const email=submittedEmail||storedEmail;
        if(submittedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submittedEmail))return json({error:"Bitte eine gültige E-Mail-Adresse eingeben."},400,corsHeaders);
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Für diesen Partner muss zuerst eine gültige E-Mail-Adresse hinterlegt werden."},400,corsHeaders);
        if(submittedEmail && submittedEmail!==storedEmail){
          await env.DB.prepare("UPDATE partners SET contact_email=? WHERE partner_ref=?").bind(submittedEmail,partnerRef).run();
        }
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Für diesen Partner muss zuerst eine gültige E-Mail-Adresse hinterlegt werden."},400,corsHeaders);
        const password=generateTemporaryPassword();
        const salt=randomHex(16), passwordHash=await hashPassword(password,salt);
        const existing=await env.DB.prepare("SELECT partner_ref FROM partner_accounts WHERE lower(email)=? AND partner_ref!=? LIMIT 1").bind(email,partnerRef).first();
        if(existing)return json({error:"Diese E-Mail-Adresse ist bereits einem anderen Partner zugeordnet."},409,corsHeaders);
        await env.DB.prepare("INSERT INTO partner_accounts (partner_ref,email,password_salt,password_hash,updated_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(partner_ref) DO UPDATE SET email=excluded.email,password_salt=excluded.password_salt,password_hash=excluded.password_hash,updated_at=CURRENT_TIMESTAMP").bind(partnerRef,email,salt,passwordHash).run();
        if(!env.EMAIL)return json({error:"E-Mail-Versand ist noch nicht konfiguriert.",partnerRef,email},500,corsHeaders);
        await sendPartnerLoginEmail(env,{email,partnerRef,password,loginUrl:"https://fiiviu.ro/partner.html"});
        return json({success:true,partnerRef,email,emailSent:true,temporaryPassword:password,loginUrl:"/partner.html"},200,corsHeaders);
      }catch(error){return json({error:error?.message||"Login-Zugang konnte nicht erzeugt werden."},500,corsHeaders)}
    }

    if (url.pathname === "/api/admin/partner-token") {
      return json({error:"Legacy partner token endpoint disabled. Use cookie-based partner login."},410,corsHeaders);
    }

    if (url.pathname === "/api/admin/partners") {
      if(!env.ADMIN_PAYOUT_KEY)return json({error:"Admin key not configured"},500,corsHeaders);
      if(!isAdmin(request,env))return json({error:"Unauthorized"},401,corsHeaders);
      if(!env.DB)return json({error:"D1 database not configured"},500,corsHeaders);
      try{
        await ensurePartnersTable(env);
        if(request.method==="GET"){
          const result=await env.DB.prepare("SELECT id,name,type,partner_ref,contact_name,contact_email,active,created_at FROM partners ORDER BY created_at DESC, id DESC").all();
          return json({partners:result.results||[]},200,corsHeaders);
        }
        if(request.method==="POST"){
          const body=await request.json(); const name=String(body.name||"").trim(); const type=String(body.type||"Hotel").trim(); const contactName=String(body.contactName||"").trim(); const contactEmail=String(body.contactEmail||"").trim();
          let partnerRef=String(body.partnerRef||"").trim().toUpperCase(); if(!name)return json({error:"Partner-Name fehlt"},400,corsHeaders); if(!partnerRef)partnerRef=await generatePartnerRef(env,name);
          if(!/^[A-Z0-9_-]{3,32}$/.test(partnerRef))return json({error:"Ungültiger Partner-Code"},400,corsHeaders);
          const existing=await env.DB.prepare("SELECT id FROM partners WHERE partner_ref = ? LIMIT 1").bind(partnerRef).first(); if(existing)return json({error:"Dieser Partner-Code existiert bereits."},409,corsHeaders);
          const result=await env.DB.prepare("INSERT INTO partners (name,type,partner_ref,contact_name,contact_email,active) VALUES (?,?,?,?,?,1)").bind(name,type||"Hotel",partnerRef,contactName||null,contactEmail||null).run();
          return json({success:true,partner:{id:result.meta?.last_row_id||null,name,type:type||"Hotel",partnerRef,contactName,contactEmail,active:1,link:buildPartnerLink(partnerRef),qrUrl:buildQrUrl(partnerRef)}},201,corsHeaders);
        }
        if(request.method==="PATCH"){
          const body=await request.json(); const id=Number(body.id); if(!Number.isInteger(id)||id<=0)return json({error:"Ungültige Partner-ID"},400,corsHeaders);
          const current=await env.DB.prepare("SELECT * FROM partners WHERE id = ? LIMIT 1").bind(id).first(); if(!current)return json({error:"Partner nicht gefunden"},404,corsHeaders);
          const name=String(body.name ?? current.name).trim(); const type=String(body.type ?? current.type).trim(); const contactName=String(body.contactName ?? current.contact_name ?? "").trim(); const contactEmail=String(body.contactEmail ?? current.contact_email ?? "").trim();
          if(!name)return json({error:"Partner-Name fehlt"},400,corsHeaders);
          const active=body.active===undefined?Number(current.active)!==0:(body.active===true||body.active===1||body.active==="1");
          await env.DB.prepare("UPDATE partners SET name=?,type=?,contact_name=?,contact_email=?,active=? WHERE id=?").bind(name,type||"Hotel",contactName||null,contactEmail||null,active?1:0,id).run();
          const updated=await env.DB.prepare("SELECT id,name,type,partner_ref,contact_name,contact_email,active,created_at FROM partners WHERE id = ? LIMIT 1").bind(id).first();
          return json({success:true,partner:updated},200,corsHeaders);
        }
        return json({error:"Method Not Allowed"},405,corsHeaders);
      }catch(error){return json({error:error?.message||"Server error"},500,corsHeaders)}
    }

    if (url.pathname === "/api/admin/partner-payout") {
      if(!env.ADMIN_PAYOUT_KEY)return json({error:"Payout admin key not configured"},500,corsHeaders);
      if(!isAdmin(request,env))return json({error:"Unauthorized"},401,corsHeaders);
      if(!env.DB)return json({error:"D1 database not configured"},500,corsHeaders);
      try{
        await ensurePayoutsTable(env);
        const partnerRef=url.searchParams.get("ref")?.trim()||"";
        if(request.method==="GET"){
          if(!partnerRef)return json({error:"Partner-Code fehlt"},400,corsHeaders);
          const partner=await env.DB.prepare("SELECT id,name,type,partner_ref,active FROM partners WHERE partner_ref = ? LIMIT 1").bind(partnerRef).first();
          if(!partner)return json({error:"Partner nicht gefunden"},404,corsHeaders);
          const result=await env.DB.prepare("SELECT id,partner_ref,amount_cents,payout_date,status,reference,created_at FROM partner_payouts WHERE partner_ref = ? ORDER BY payout_date DESC, id DESC").bind(partnerRef).all();
          return json({partner,payouts:(result.results||[]).map(p=>({...p,amount:Number(p.amount_cents)/100}))},200,corsHeaders);
        }
        if(request.method!=="POST")return json({error:"Method Not Allowed"},405,corsHeaders);
        const body=await request.json(); const bodyPartnerRef=String(body.partnerRef||"").trim(); const amountCents=Number(body.amountCents); const payoutDate=String(body.payoutDate||"").trim(); const reference=String(body.reference||"").trim();
        if(!bodyPartnerRef)return json({error:"Partner-Code fehlt"},400,corsHeaders); if(!Number.isInteger(amountCents)||amountCents<=0)return json({error:"Invalid payout amount"},400,corsHeaders); if(!/^\d{4}-\d{2}-\d{2}$/.test(payoutDate))return json({error:"Invalid payout date"},400,corsHeaders);
        const partner=await env.DB.prepare("SELECT id,name,active FROM partners WHERE partner_ref = ? LIMIT 1").bind(bodyPartnerRef).first();
        if(!partner)return json({error:"Partner nicht gefunden"},404,corsHeaders);
        if(Number(partner.active)!==1)return json({error:"Dieser Partner ist deaktiviert."},400,corsHeaders);
        const stats=await getPartnerStats(env,bodyPartnerRef); const openCommissionCents=Math.round(stats.openCommission*100);
        if(openCommissionCents<0)return json({error:"Für diesen Partner besteht aktuell ein negativer Provisionssaldo durch Rückerstattungen nach früheren Auszahlungen.",openCommission:stats.openCommission,paidCommission:stats.paidCommission,pendingCommission:stats.pendingCommission},400,corsHeaders);
        if(amountCents>openCommissionCents)return json({error:"Auszahlung ist höher als die aktuell auszahlbare Provision.",openCommission:stats.openCommission,pendingCommission:stats.pendingCommission,requestedAmount:amountCents/100},400,corsHeaders);
        if(reference){const existing=await env.DB.prepare("SELECT id FROM partner_payouts WHERE partner_ref = ? AND reference = ? LIMIT 1").bind(bodyPartnerRef,reference).first();if(existing)return json({error:"Diese Auszahlungsreferenz existiert bereits."},409,corsHeaders)}
        const result=await env.DB.prepare("INSERT INTO partner_payouts (partner_ref,amount_cents,payout_date,status,reference) VALUES (?,?,?,'paid',?)").bind(bodyPartnerRef,amountCents,payoutDate,reference||null).run(); const updatedStats=await getPartnerStats(env,bodyPartnerRef);
        return json({success:true,payoutId:result.meta?.last_row_id||null,partnerRef:bodyPartnerRef,amount:amountCents/100,payoutDate,reference:reference||null,openCommission:updatedStats.openCommission,pendingCommission:updatedStats.pendingCommission,paidCommission:updatedStats.paidCommission},201,corsHeaders);
      }catch(error){return json({error:error?.message||"Server error"},500,corsHeaders)}
    }
    return env.ASSETS.fetch(request);
  }
};

async function translateOfferText(text, target, signal) {
  const source = String(text || "").trim();
  if (!source) return "";
  const common = {
    "ro": {
      "Vor dem Haus": "În fața casei",
      "Vor dem Cafe": "În fața cafenelei",
      "Bitte an wetterfeste Kleidung denken": "Vă rugăm să purtați îmbrăcăminte adecvată vremii",
      "Bitte einfach nur gute Laune mitbringen!": "Vă rugăm să aduceți doar voie bună!",
      "Das ist ein Test und hat keine Bedeutung.": "Acesta este un test și nu are nicio semnificație.",
      "Test erlebnis bukarest": "Experiență de test în București",
      "spannende Stadtführung": "tur de oraș captivant",
      "Lasst euch überraschen!": "Lăsați-vă surprinși!",
      "Eingang McDonalds": "Intrarea McDonald",
      "Bitte pünktlich": "Vă rugăm să fiți punctuali",
      "Fahrräder stellen wir zur Verfügung": "Punem la dispoziție biciclete",
      "Erkunde bei unserer Tour die schönsten Sehenswürdigkeiten und Orte, die die Stadt zu bieten hat. Dauer: ca. 3 Stunden": "Descoperă în turul nostru cele mai frumoase obiective și locuri pe care le oferă orașul. Durată: aproximativ 3 ore",
      "Traditionell – „Geschmack, der Geschichten erzählt“": "Tradițional – „Gust care spune povești“",
      "Entdecke die echte Seele der rumänischen Küche...": "Descoperă adevărata esență a bucătăriei românești...",
      "Bitte Spaß Und gute Laune mitbringen...": "Vă rugăm să aduceți voie bună și să vă distrați...",
      "ca. 2 Stunden": "aproximativ 2 ore"
    },
    "en": {
      "Vor dem Haus": "In front of the house",
      "Vor dem Cafe": "In front of the cafe",
      "Bitte an wetterfeste Kleidung denken": "Please remember to wear weather-appropriate clothing",
      "Bitte einfach nur gute Laune mitbringen!": "Please just bring a good mood!",
      "Das ist ein Test und hat keine Bedeutung.": "This is a test and has no meaning.",
      "Test erlebnis bukarest": "Test experience in Bucharest",
      "spannende Stadtführung": "exciting city tour",
      "Lasst euch überraschen!": "Let yourself be surprised!",
      "Eingang McDonalds": "McDonald entrance",
      "Bitte pünktlich": "Please be punctual",
      "Fahrräder stellen wir zur Verfügung": "We provide bicycles",
      "Erkunde bei unserer Tour die schönsten Sehenswürdigkeiten und Orte, die die Stadt zu bieten hat. Dauer: ca. 3 Stunden": "Explore the most beautiful sights and places the city has to offer on our tour. Duration: approx. 3 hours",
      "Traditionell – „Geschmack, der Geschichten erzählt“": "Traditional – “A taste that tells stories”",
      "Entdecke die echte Seele der rumänischen Küche...": "Discover the true soul of Romanian cuisine...",
      "Bitte Spaß Und gute Laune mitbringen...": "Please bring a good mood and have fun...",
      "ca. 2 Stunden": "approx. 2 hours"
    }
  };
  if (common[target]?.[source]) return common[target][source];

  // Known catalog phrases are kept explicit so an external provider cannot
  // return a stale/wrong language for these offers.
  const exact = {
    "Bitte teile uns in den Mitteilungen bei der Buchung mit, wann zwischen 16 - 21 Uhr du gerne dein Secret Menü hattest.": {
      en: "Please let us know in the booking notes what time between 4 PM and 9 PM you would like your Secret Menu.",
      ro: "Vă rugăm să ne spuneți în notele rezervării la ce oră, între 16:00 și 21:00, doriți să aveți meniul Secret Menu."
    },
    "Please let us know in the booking notes what time between 4 PM and 9 PM you would like your Secret Menu. A changing surprise menu served straight from the kitchen. The exact location will be provided after booking.": {
      de: "Bitte teile uns in den Buchungsmitteilungen mit, wann du zwischen 16 und 21 Uhr dein Secret Menü möchtest. Ein wechselndes Überraschungsmenü wird direkt aus der Küche serviert. Der genaue Ort wird nach der Buchung mitgeteilt.",
      ro: "Vă rugăm să ne spuneți în notele rezervării la ce oră, între 16:00 și 21:00, doriți să aveți meniul Secret Menu. Un meniu surpriză schimbător este servit direct din bucătărie. Locația exactă va fi comunicată după rezervare."
    },

    "Fusion & Street Food – „Vertraute Aromen. Unerwartete Kombinationen.“": {
      en: "Fusion & Street Food – “Familiar flavors. Unexpected combinations.”",
      ro: "Fusion & Street Food – „Arome familiare. Combinații neașteptate.”"
    },
    "Was passiert, wenn rumänische Klassiker auf internationale Street-Food-Küche treffen? Genau hier beginnt das Secret Menu. Freche Kombinationen, kleine Überraschungen und Gerichte, die du wahrscheinlich noch nie so probiert hast. Locker, kreativ und perfekt zum Teilen.": {
      en: "What happens when Romanian classics meet international street food? That’s exactly where the Secret Menu begins. Bold combinations, little surprises, and dishes you probably haven’t tried like this before. Casual, creative, and perfect for sharing.",
      ro: "Ce se întâmplă când preparatele clasice românești întâlnesc bucătăria internațională de street food? Aici începe Secret Menu. Combinații îndrăznețe, mici surprize și preparate pe care probabil nu le-ai încercat niciodată în această formă. Relaxat, creativ și perfect de împărțit."
    }
  };
  if (exact[source]?.[target]) return exact[source][target];

  const encoded = encodeURIComponent(source);

  // Google Translate is the primary provider because it is reliable for the
  // short DE/EN/RO catalog fields used by FiiViu. Keep the public mirrors as
  // fallbacks so a temporary provider outage does not block saving an offer.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const googleUrl = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=" + encodeURIComponent(target) + "&dt=t&dt=rm&q=" + encoded;
      const response = await fetch(googleUrl, { signal, headers: { "Accept": "application/json" }, cf: { cacheTtl: 0, cacheEverything: false } });
      if (response.ok) {
        const data = await response.json();
        const translated = Array.isArray(data?.[0])
          ? data[0].map(part => Array.isArray(part) ? String(part[0] || "") : "").join("").trim()
          : "";
        if (translated && translated !== source) return translated;
      }
    } catch (_) {}
  }

  try {
    const url = "https://api.mymemory.translated.net/get?q=" + encoded + "&langpair=auto|" + encodeURIComponent(target);
    const response = await fetch(url, { signal, headers: { "Accept": "application/json" }, cf: { cacheTtl: 0, cacheEverything: false } });
    if (response.ok) {
      const data = await response.json();
      const translated = String(data?.responseData?.translatedText || "").trim();
      if (translated && translated !== source && !/^MYMEMORY/i.test(translated)) return translated;
    }
  } catch (_) {}

  const mirrors = [
    "https://translate.argosopentech.com/translate",
    "https://libretranslate.de/translate"
  ];
  for (const endpoint of mirrors) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ q: source, source: "auto", target, format: "text" }),
        cf: { cacheTtl: 0, cacheEverything: false }
      });
      if (response.ok) {
        const data = await response.json();
        const translated = String(data?.translatedText || "").trim();
        if (translated && translated !== source) return translated;
      }
    } catch (_) {}
  }

  // Never silently store German as an "EN/RO translation".
  return "";
}
function translationFieldsNeedRefresh(source) {
  const fields = [
    ["title", "title_en", "titleEn"],
    ["title", "title_ro", "titleRo"],
    ["description", "description_en", "descriptionEn"],
    ["description", "description_ro", "descriptionRo"],
    ["meeting_point_name", "meeting_point_name_en", "meetingPointNameEn"],
    ["meeting_point_name", "meeting_point_name_ro", "meetingPointNameRo"],
    ["meeting_instructions", "meeting_instructions_en", "meetingInstructionsEn"],
    ["meeting_instructions", "meeting_instructions_ro", "meetingInstructionsRo"]
  ];
  return fields.some(([sourceKey, translatedKey, camelKey]) => {
    const sourceValue = String(source[sourceKey] ?? source[camelKey] ?? "").trim();
    const translatedValue = String(source[translatedKey] ?? source[camelKey] ?? "").trim();
    return Boolean(sourceValue && (!translatedValue || translatedValue === sourceValue));
  });
}

function normalizeOfferSourceFields(source) {
  // The organizer fields are the canonical source text. Never translate or
  // rewrite them on save: doing so can turn already-English/Romanian content
  // into a second language before the target translations are generated.
  source.title = String(source.title || "").trim();
  source.description = String(source.description || "").trim();
  source.meetingPointName = String(source.meetingPointName || source.meeting_point_name || "").trim();
  source.meetingInstructions = String(source.meetingInstructions || source.meeting_instructions || "").trim();
  return source;
}

function looksWrongForTarget(source, translated, target) {
  const src = String(source || "").toLowerCase();
  const value = String(translated || "").toLowerCase();
  if (!src || !value || src === value) return Boolean(src && value && src === value);
  if (target === "en") {
    const germanMarkers = [" und ", " der ", " die ", " das ", " bitte ", " zwischen ", " uhr", " geschmack", " vertraute ", " aromen", " unerwartete ", " passiert", " rumänische", " küche"];
    return germanMarkers.filter(marker => value.includes(marker)).length >= 2;
  }
  if (target === "ro") {
    const germanMarkers = [" und ", " der ", " die ", " das ", " bitte ", " zwischen ", " uhr", " geschmack", " vertraute ", " aromen", " unerwartete "];
    return germanMarkers.filter(marker => value.includes(marker)).length >= 2;
  }
  return false;
}

async function translateOfferFields(source, options = {}) {
  const refreshStale = options.refreshStale === true;
  const fields = [
    ["title", String(source.title || "").trim(), String(source.titleEn || source.title_en || "").trim()],
    ["description", String(source.description || "").trim(), String(source.descriptionEn || source.description_en || "").trim()],
    ["meetingPointName", String(source.meetingPointName || source.meeting_point_name || "").trim(), String(source.meetingPointNameEn || source.meeting_point_name_en || "").trim()],
    ["meetingInstructions", String(source.meetingInstructions || source.meeting_instructions || "").trim(), String(source.meetingInstructionsEn || source.meeting_instructions_en || "").trim()]
  ];
  const roExisting = [
    String(source.titleRo || source.title_ro || "").trim(),
    String(source.descriptionRo || source.description_ro || "").trim(),
    String(source.meetingPointNameRo || source.meeting_point_name_ro || "").trim(),
    String(source.meetingInstructionsRo || source.meeting_instructions_ro || "").trim()
  ];

  const forceRefresh = options.forceRefresh === true;
  const needs = (sourceValue, translatedValue) =>
    Boolean(sourceValue && (!translatedValue || forceRefresh || (refreshStale && translatedValue === sourceValue)));

  const translateField = async (sourceValue, target, existingValue) => {
    if (!needs(sourceValue, existingValue)) return existingValue;
    const fallback = existingValue === sourceValue ? "" : existingValue;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const translated = await translateOfferText(sourceValue, target, controller.signal);
        const value = String(translated || "").trim();
        return value && value !== sourceValue ? value : fallback;
      } finally {
        clearTimeout(timeout);
      }
    } catch (_) {
      return fallback;
    }
  };

  const [titleEn, descriptionEn, meetingPointNameEn, meetingInstructionsEn] = await Promise.all([
    translateField(fields[0][1], "en", fields[0][2]),
    translateField(fields[1][1], "en", fields[1][2]),
    translateField(fields[2][1], "en", fields[2][2]),
    translateField(fields[3][1], "en", fields[3][2])
  ]);
  const [titleRo, descriptionRo, meetingPointNameRo, meetingInstructionsRo] = await Promise.all([
    translateField(fields[0][1], "ro", roExisting[0]),
    translateField(fields[1][1], "ro", roExisting[1]),
    translateField(fields[2][1], "ro", roExisting[2]),
    translateField(fields[3][1], "ro", roExisting[3])
  ]);

  return {
    titleEn, titleRo,
    descriptionEn, descriptionRo,
    meetingPointNameEn, meetingPointNameRo,
    meetingInstructionsEn, meetingInstructionsRo
  };
}
function normalizeOfferText(value){
  if(value && typeof value==="object" && !Array.isArray(value)){
    return String(value.de ?? value.en ?? value.ro ?? "").trim();
  }
  return String(value ?? "").trim();
}
async function ensureOffersTable(env){
  const rows=await env.DB.prepare("PRAGMA table_info(offers)").all();
  const current=new Set((rows.results||[]).map(row=>String(row.name||"")));
  const required=["provider_ref","title","description","price_cents","currency","available_times","availability_rules","meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions","arrival_minutes_before","title_en","title_ro","description_en","description_ro","meeting_point_name_en","meeting_point_name_ro","meeting_instructions_en","meeting_instructions_ro","image_url","gallery_urls","category","active","duration","guide_language","capacity","pay_on_site_cash","pay_on_site_card"];
  const missing=required.filter(name=>!current.has(name));
  if(missing.length)throw new Error("Offers schema is incomplete: "+missing.join(", "));
}
async function sendPartnerLoginEmail(env,{email,partnerRef,password,loginUrl}){
  const safe=(value)=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const subject="Accesul dumneavoastră de partener FiiViu";
  const text=[
    "Bun venit la FiiViu.",
    "",
    "Accesul dumneavoastră de partener a fost configurat.",
    "Cod partener: "+partnerRef,
    "E-Mail: "+email,
    "Parolă temporară: "+password,
    "",
    "Login: "+loginUrl,
    "",
    "Vă rugăm să păstrați parola temporară într-un loc sigur.",
    "Cu stimă,",
    "FiiViu"
  ].join("\n");
  const html=`<!doctype html><html lang="de"><body style="font-family:Arial,sans-serif;line-height:1.6;color:#222">
    <h2>Ihr FiiViu Partner-Zugang</h2>
    <p>Bun venit la FiiViu. Accesul dumneavoastră de partener a fost configurat.</p>
    <p><strong>Cod partener:</strong> ${safe(partnerRef)}<br>
    <strong>E-Mail:</strong> ${safe(email)}<br>
    <strong>Parolă temporară:</strong> ${safe(password)}</p>
    <p><a href="${safe(loginUrl)}" style="display:inline-block;padding:12px 18px;background:#d95d1f;color:#fff;text-decoration:none;border-radius:6px">Autentificare partener</a></p>
    <p>Link de autentificare: ${safe(loginUrl)}</p>
    <p>Vă rugăm să păstrați parola temporară într-un loc sigur.</p>
    <p>Cu stimă,<br>FiiViu</p>
  </body></html>`;
  await env.EMAIL.send({
    from:"noreply@fiiviu.ro",
    to:email,
    subject,
    text,
    html
  });
}

function normalizeAdminCredential(value){return String(value||"").trim().replace(/^Bearer\s+/i,"").trim()}
function isAdmin(request,env){const expected=normalizeAdminCredential(env.ADMIN_PAYOUT_KEY);const provided=normalizeAdminCredential(request.headers.get("Authorization"));return expected!==""&&provided===expected}
async function requireTables(env, tableNames){
  for (const tableName of tableNames) {
    const row = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=? LIMIT 1").bind(tableName).first();
    if (!row) throw new Error("Required D1 table is missing: " + tableName + ". Apply the repository migrations before enabling this route.");
  }
}
async function ensurePartnerTrackingTable(env){
  await requireTables(env, ["partner_scan_events", "partner_visitors"]);
}
async function ensurePartnersTable(env){
  await requireTables(env, ["partners"]);
}
async function ensurePartnerAccountsTable(env){
  await requireTables(env, ["partner_accounts"]);
}
async function ensurePartnerSessionsTable(env){
  await requireTables(env, ["partner_sessions"]);
}
function randomHex(bytesLength=32){
  const bytes=new Uint8Array(bytesLength); crypto.getRandomValues(bytes);
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
async function hashText(value){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(value||"")));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
async function hashPassword(password,salt){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(String(password||"")),{name:"PBKDF2"},false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(String(salt||"")),iterations:100000,hash:"SHA-256"},key,256);
  return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("");
}
function generateTemporaryPassword(){
  return randomHex(9);
}
async function createPartnerSession(env,partnerRef){
  await ensurePartnerSessionsTable(env);
  const raw=randomHex(32), hash=await hashText(raw);
  const expires=Math.floor(Date.now()/1000)+60*60*24*30;
  await env.DB.prepare("DELETE FROM partner_sessions WHERE partner_ref=? OR expires_at<?").bind(partnerRef,Math.floor(Date.now()/1000)).run();
  await env.DB.prepare("INSERT INTO partner_sessions (partner_ref,session_hash,expires_at) VALUES (?,?,?)").bind(partnerRef,hash,expires).run();
  return {raw,expires};
}
async function authenticatePartner(request,env){
  if(!env.DB)return null;
  await ensurePartnerSessionsTable(env);
  const cookie=String(request.headers.get("Cookie")||"");
  const match=cookie.match(/(?:^|;\s*)__Host-fiiviu_partner_session=([^;]+)/);
  let session="";
  try {
    session=match?decodeURIComponent(match[1]):"";
  } catch (_) {
    return null;
  }
  if(!session)return null;
  const hash=await hashText(session);
  const partner=await env.DB.prepare("SELECT p.partner_ref,p.active FROM partner_sessions s JOIN partners p ON p.partner_ref=s.partner_ref WHERE s.session_hash=? AND s.expires_at>? LIMIT 1").bind(hash,Math.floor(Date.now()/1000)).first();
  if(!partner||Number(partner.active)!==1)return null;
  return String(partner.partner_ref||"");
}
function partnerSessionCookie(value,maxAge=2592000){
  return "__Host-fiiviu_partner_session="+encodeURIComponent(value)+"; Path=/; Max-Age="+maxAge+"; HttpOnly; Secure; SameSite=Lax";
}
async function ensurePayoutsTable(env){
  await requireTables(env, ["partner_payouts"]);
}
async function ensureBookingSettlementsTable(env){
  const rows=await env.DB.prepare("PRAGMA table_info(booking_settlements)").all();
  const required=["booking_id","payment_intent_id","total_amount_cents","provider_amount_cents","fiiviu_amount_cents","partner_amount_cents","partner_ref","settlement_status"];
  const existing=new Set((rows.results||[]).map(row=>String(row.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length)throw new Error("Booking settlement schema is incomplete: "+missing.join(", "));
}
async function generatePartnerRef(env,name){const base=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]+/g,"").slice(0,8)||"PARTNER";for(let i=1;i<1000;i++){const candidate=base.slice(0,12)+String(i).padStart(3,"0");const existing=await env.DB.prepare("SELECT id FROM partners WHERE partner_ref = ? LIMIT 1").bind(candidate).first();if(!existing)return candidate}throw new Error("Kein freier Partner-Code verfügbar.")}
function buildPartnerLink(partnerRef){return "https://fiiviu.ro/?ref="+encodeURIComponent(partnerRef)}
function buildQrUrl(partnerRef){return "https://api.qrserver.com/v1/create-qr-code/?size=500x500&data="+encodeURIComponent(buildPartnerLink(partnerRef))}

function getBookingEventTimestamp(dateValue,timeValue){
  const date=String(dateValue||"").trim();
  const time=String(timeValue||"").trim();
  const match=date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch=time.match(/^(\d{1,2}):(\d{2})/);
  if(!match||!timeMatch)return null;
  const year=Number(match[1]), month=Number(match[2]), day=Number(match[3]);
  const hour=Number(timeMatch[1]), minute=Number(timeMatch[2]);
  if(!Number.isInteger(year)||!Number.isInteger(month)||!Number.isInteger(day)||!Number.isInteger(hour)||!Number.isInteger(minute))return null;

  // Booking dates/times are entered as Bucharest local wall-clock time.
  // Cloudflare Workers run in UTC, so do not let the runtime's timezone
  // interpretation change the meaning of the customer's selected time.
  const localText = String(date)+"T"+String(hour).padStart(2,"0")+":"+String(minute).padStart(2,"0")+":00";
  const probe = Date.UTC(year,month-1,day,hour,minute,0);
  const parts = new Intl.DateTimeFormat("en-US",{
    timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
  }).formatToParts(new Date(probe));
  const values={};
  for(const part of parts) if(part.type!=="literal") values[part.type]=Number(part.value);
  const shownWallUtc=Date.UTC(values.year,values.month-1,values.day,values.hour,values.minute,values.second);
  const offsetMs=shownWallUtc-probe;
  const utc=probe-offsetMs;
  if(!Number.isFinite(utc)) return null;
  return Math.floor(utc/1000);
}
function getPartnerHoldDays(env){const value=Number(env.PARTNER_COMMISSION_HOLD_DAYS??14);return Number.isFinite(value)?Math.max(0,Math.min(Math.floor(value),90)):14}
async function getPartnerStats(env,partnerRef){
  if(!env.STRIPE_SECRET_KEY)throw new Error("Stripe secret not configured");
  if(env.DB)await ensurePartnerTrackingTable(env);
  const payments=await searchPartnerPayments(env,partnerRef);
  const successful=payments.filter(payment=>payment.status==="succeeded"&&String(payment.metadata?.payment_model||"")!=="connect_separate_charges_transfers_v1");
  const holdDays=getPartnerHoldDays(env);
  const cutoff=Math.floor(Date.now()/1000)-(holdDays*86400);
  let revenueCents=0,commissionCents=0,availableCommissionCents=0,pendingCommissionCents=0;
  const bookingDetails=[];
  for(const payment of successful){
    const receivedCents=Number(payment.amount_received||payment.amount||0);
    const refundedDepositCents=Math.min(receivedCents,await getSuccessfulRefundAmount(env,payment.id));
    const grossBookingCents=Math.max(0,Number(payment.metadata?.total_amount_cents)||receivedCents);
    const refundedBookingCents=receivedCents>0?Math.min(grossBookingCents,Math.round(grossBookingCents*refundedDepositCents/receivedCents)):grossBookingCents;
    const netBookingCents=Math.max(grossBookingCents-refundedBookingCents,0);
    const bookingCommissionCents=Math.round(netBookingCents*0.05);
    const bookingDate=String(payment.metadata?.booking_date||"").trim();
    const bookingTime=String(payment.metadata?.booking_time||"").trim();
    const eventTimestamp=getBookingEventTimestamp(bookingDate,bookingTime);
    const commissionAvailable=eventTimestamp!==null&&eventTimestamp<=cutoff;
    revenueCents+=netBookingCents;commissionCents+=bookingCommissionCents;
    if(commissionAvailable)availableCommissionCents+=bookingCommissionCents;else pendingCommissionCents+=bookingCommissionCents;
    bookingDetails.push({paymentIntentId:payment.id,bookingId:payment.metadata?.booking_id||payment.id,
      tourName:payment.metadata?.tour_name||"Buchung",guests:Number(payment.metadata?.guests||1),
      amount:grossBookingCents/100,refunded:refundedBookingCents/100,netAmount:netBookingCents/100,
      commission:bookingCommissionCents/100,commissionStatus:commissionAvailable?"available":"pending",
      commissionAvailableAt:eventTimestamp===null?null:new Date((eventTimestamp+holdDays*86400)*1000).toISOString(),
      bookingDate,bookingTime,currency:String(payment.currency||"eur").toLowerCase(),created:Number(payment.created||0)});
  }
  let connectAllocations=[];
  if(env.DB){
    const result=await env.DB.prepare("SELECT * FROM marketplace_payment_allocations WHERE partner_ref=? ORDER BY created_at DESC,id DESC").bind(partnerRef).all().catch(()=>({results:[]}));
    connectAllocations=result.results||[];
  }
  for(const allocation of connectAllocations){
    const gross=Number(allocation.gross_amount_cents||0);
    const refunded=Math.min(gross,Number(allocation.refund_amount_cents||0));
    const net=Math.max(0,gross-refunded);
    const commission=Math.max(0,Number(allocation.partner_amount_cents||0)-Number(allocation.partner_refund_cents||0));
    const available=String(allocation.completion_status)==="completed"&&["none","won"].includes(String(allocation.dispute_status))&&String(allocation.payout_status)!=="refunded";
    revenueCents+=net;commissionCents+=commission;
    if(available)availableCommissionCents+=commission;else pendingCommissionCents+=commission;
    bookingDetails.push({paymentIntentId:allocation.payment_intent_id,bookingId:allocation.booking_id,
      tourName:allocation.booking_id,guests:1,amount:gross/100,refunded:refunded/100,netAmount:net/100,
      commission:commission/100,commissionStatus:available?"available":"pending",
      commissionAvailableAt:allocation.completed_at||null,bookingDate:allocation.booking_date||"",
      bookingTime:allocation.booking_time||"",currency:String(allocation.currency||"ron").toLowerCase(),
      created:allocation.created_at?Math.floor(Date.parse(allocation.created_at.replace(" ","T")+"Z")/1000):0});
  }
  bookingDetails.sort((a,b)=>b.created-a.created);
  let paidCents=0;
  if(env.DB){
    await ensurePayoutsTable(env);
    const legacyPaid=await env.DB.prepare("SELECT COALESCE(SUM(amount_cents),0) AS paid_cents FROM partner_payouts WHERE partner_ref=? AND status='paid'").bind(partnerRef).first();
    const connectPaid=await env.DB.prepare("SELECT COALESCE(SUM(amount_cents-COALESCE(reversed_amount_cents,0)),0) AS paid_cents FROM marketplace_payout_items WHERE recipient_kind='partner' AND recipient_ref=? AND status IN ('transferred','reversed')").bind(partnerRef).first().catch(()=>null);
    paidCents=Number(legacyPaid?.paid_cents||0)+Number(connectPaid?.paid_cents||0);
  }
  const openCommissionCents=Math.max(0,availableCommissionCents-paidCents);
  let scanCount=0,uniqueVisitors=0;
  if(env.DB){
    const scanResult=await env.DB.prepare("SELECT COUNT(*) AS scan_count FROM partner_scan_events WHERE partner_ref=?").bind(partnerRef).first();
    scanCount=Number(scanResult?.scan_count||0);
    const visitorResult=await env.DB.prepare("SELECT COUNT(*) AS visitor_count FROM partner_visitors WHERE partner_ref=?").bind(partnerRef).first();
    uniqueVisitors=Number(visitorResult?.visitor_count||0);
  }
  const link=buildPartnerLink(partnerRef);
  return{partnerRef,partnerLink:link,qrUrl:buildQrUrl(partnerRef),bookings:successful.length+connectAllocations.length,
    revenue:revenueCents/100,commission:commissionCents/100,openCommission:openCommissionCents/100,
    availableCommission:availableCommissionCents/100,pendingCommission:pendingCommissionCents/100,
    paidCommission:paidCents/100,holdDays,scanCount,uniqueVisitors,currency:"ron",bookingDetails};
}
async function searchPartnerPayments(env,partnerRef){const allPayments=[];let page="";for(let i=0;i<100;i++){const query="metadata['partner_ref']:"+"'"+partnerRef.replace(/'/g,"\\'")+"'";const stripeUrl="https://api.stripe.com/v1/payment_intents/search?query="+encodeURIComponent(query)+"&limit=100"+(page?"&page="+encodeURIComponent(page):"");const stripeResponse=await fetch(stripeUrl,{method:"GET",headers:{"Authorization":"Bearer "+env.STRIPE_SECRET_KEY}});const data=await stripeResponse.json();if(!stripeResponse.ok)throw new Error(data?.error?.message||"Stripe error");allPayments.push(...(data.data||[]));if(!data.next_page)break;page=data.next_page}return allPayments}
async function getSuccessfulRefundAmount(env,paymentIntentId){let refundedCents=0;let startingAfter="";for(let i=0;i<100;i++){let stripeUrl="https://api.stripe.com/v1/refunds?payment_intent="+encodeURIComponent(paymentIntentId)+"&limit=100";if(startingAfter)stripeUrl+="&starting_after="+encodeURIComponent(startingAfter);const stripeResponse=await fetch(stripeUrl,{method:"GET",headers:{"Authorization":"Bearer "+env.STRIPE_SECRET_KEY}});const data=await stripeResponse.json();if(!stripeResponse.ok)throw new Error(data?.error?.message||"Stripe refund lookup error");for(const refund of data.data||[])if(refund.status==="succeeded")refundedCents+=Number(refund.amount||0);if(!data.has_more||!(data.data||[]).length)break;startingAfter=data.data[data.data.length-1].id}return refundedCents}
function json(data,status,corsHeaders){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...corsHeaders}})}

export { translateOfferFields, translationFieldsNeedRefresh, ensureOffersTable };
