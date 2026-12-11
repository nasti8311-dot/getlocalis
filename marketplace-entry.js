import baseWorker from "./worker-entry.js";
import partnerWorker, { translateOfferFields, translationFieldsNeedRefresh, ensureOffersTable } from "./worker.js";
import { authenticateProviderSession } from "./provider-auth.js";

const CORS={"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization","Cache-Control":"no-store","Vary":"Origin"};

export default {async fetch(request,env,ctx){const url=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(url.pathname==="/api/partner-stats"||url.pathname==="/api/partner-visit"||url.pathname==="/api/partner-login"||url.pathname==="/api/partner-logout"||url.pathname.startsWith("/api/admin/partner-"))return partnerWorker.fetch(request,env,ctx);if(request.method==="GET"&&url.pathname==="/api/offers")return handlePublicOffers(request,env);
if(request.method==="GET"&&url.pathname==="/api/offer-availability")return handleOfferAvailability(request,env);
if(request.method==="POST"&&url.pathname==="/api/create-payment-intent")return createMarketplacePaymentIntent(request,env,ctx);if(request.method==="POST"&&url.pathname==="/api/stripe/webhook")return handleMarketplaceWebhook(request,env,ctx);if(request.method==="GET"&&url.pathname==="/"&&url.searchParams.get("ref"))ctx.waitUntil(recordPartnerScan(env,url.searchParams.get("ref")));const response=await baseWorker.fetch(request,env,ctx);if(request.method==="GET"&&isHtml(response,url))return injectMarketplaceCheckoutBridge(response,url);return response;}};

async function handleProviderRoute(request,env,ctx){
  const url=new URL(request.url);
  const account=await resolveProviderAccount(request,env);
  if(!account)return json({error:"Unauthorized provider credentials"},401);
  if(url.pathname!=="/api/provider/experiences")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({error:"D1 database not configured"},500);
  try{
    await ensureExperiencesTable(env);
    if(request.method==="GET"){
      const rows=await env.DB.prepare("SELECT * FROM experiences WHERE provider_connect_account_id=? ORDER BY updated_at DESC,id DESC").bind(account).all();
      const provider=await env.DB.prepare("SELECT id,name,type,provider_ref,contact_name,contact_email,connect_account_id,active FROM providers WHERE connect_account_id=? AND active=1 ORDER BY id ASC LIMIT 1").bind(account).first();
      return json({experiences:rows.results||[],provider:provider||null,provider_connect_account_id:account});
    }
    if(request.method!=="POST")return json({error:"Method Not Allowed"},405);
    const body=await request.json();
    const experienceId=String(body.experienceId||"").trim().toLowerCase();
    const title=String(body.title||"").trim();
    const priceCents=Number(body.priceCents);
    const currency=String(body.currency||"eur").trim().toLowerCase();
    const meetingPointName=String(body.meetingPointName||"").trim();
    const meetingAddress=String(body.meetingAddress||"").trim();
    const meetingCity=String(body.meetingCity||"").trim();
    const meetingCountry=String(body.meetingCountry||"").trim();
    const meetingInstructions=String(body.meetingInstructions||"").trim();
    const category=String(body.category||"action-adventure").trim().toLowerCase();
    const description=String(body.description||"").trim();
    const imageUrl=String(body.imageUrl||"").trim();
    const galleryUrls=String(body.galleryUrls||"").trim();
    const availableTimes=String(body.availableTimes||"").trim();
    const arrival=Number(body.arrivalMinutesBefore);
    const arrivalMinutesBefore=Number.isInteger(arrival)&&arrival>=0&&arrival<=180?arrival:null;
    const latitude=String(body.meetingLatitude||"").trim();
    const longitude=String(body.meetingLongitude||"").trim();
    const publish=body.publish===true;
    if(!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(experienceId))return json({error:"Ungültige Experience-ID."},400);
    if(!title)return json({error:"Titel fehlt."},400);
    if(!Number.isInteger(priceCents)||priceCents<50)return json({error:"Preis muss mindestens 0,50 betragen."},400);
    if(!["eur","ron","usd","gbp"].includes(currency))return json({error:"Nicht unterstützte Währung."},400);
    if(!["wellness-beauty","nightlife","action-adventure","secret-menus","vip","kids"].includes(category))return json({error:"Ungültige Kategorie."},400);
    if(publish){
      if(!meetingPointName||!meetingAddress||!meetingCity||!meetingCountry)return json({error:"Veröffentlichung blockiert: Treffpunkt, Adresse, Stadt und Land sind erforderlich."},400);
    }
    const status=publish?"published":"draft";
    let providerName=String(body.providerName||"").trim();
    if(!providerName){
      const provider=await env.DB.prepare("SELECT name FROM providers WHERE connect_account_id=? AND active=1 LIMIT 1").bind(account).first();
      providerName=String(provider?.name||"").trim();
    }
    await env.DB.prepare(`INSERT INTO experiences (
      experience_id,provider_connect_account_id,provider_name,title,description,category,image_url,gallery_urls,available_times,
      price_cents,currency,meeting_point_name,meeting_address,meeting_city,meeting_country,meeting_instructions,
      arrival_minutes_before,meeting_latitude,meeting_longitude,status,created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT(experience_id) DO UPDATE SET
      provider_connect_account_id=excluded.provider_connect_account_id,
      provider_name=excluded.provider_name,title=excluded.title,description=excluded.description,category=excluded.category,
      image_url=excluded.image_url,gallery_urls=excluded.gallery_urls,available_times=excluded.available_times,
      price_cents=excluded.price_cents,currency=excluded.currency,meeting_point_name=excluded.meeting_point_name,
      meeting_address=excluded.meeting_address,meeting_city=excluded.meeting_city,meeting_country=excluded.meeting_country,
      meeting_instructions=excluded.meeting_instructions,arrival_minutes_before=excluded.arrival_minutes_before,
      meeting_latitude=excluded.meeting_latitude,meeting_longitude=excluded.meeting_longitude,status=excluded.status,
      updated_at=CURRENT_TIMESTAMP
    `).bind(experienceId,account,providerName||null,title,description||null,category,imageUrl||null,galleryUrls||null,availableTimes||null,priceCents,currency,meetingPointName||null,meetingAddress||null,meetingCity||null,meetingCountry||null,meetingInstructions||null,arrivalMinutesBefore,latitude||null,longitude||null,status).run();
    let experience=await env.DB.prepare("SELECT * FROM experiences WHERE experience_id=? LIMIT 1").bind(experienceId).first();
    if (experience) {
      try {
        const translated=await translateOfferFields(experience,{refreshStale:true});
        await env.DB.prepare("UPDATE experiences SET title_en=?,title_ro=?,description_en=?,description_ro=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_instructions_en=?,meeting_instructions_ro=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .bind(translated.titleEn,translated.titleRo,translated.descriptionEn,translated.descriptionRo,translated.meetingPointNameEn,translated.meetingPointNameRo,translated.meetingInstructionsEn,translated.meetingInstructionsRo,experience.id).run();
        experience=await env.DB.prepare("SELECT * FROM experiences WHERE id=? LIMIT 1").bind(experience.id).first();
      } catch (translationError) {
        console.error("FiiViu experience save translation failed",translationError);
      }
    }
    return json({success:true,experience});
  }catch(error){return json({error:error?.message||"Server error"},500)}
}
async function resolveProviderAccount(request,env){
  const sessionProviderRef=await authenticateProviderSession(request,env).catch(()=>null);
  if(!sessionProviderRef||!env.DB)return "";
  const sessionProvider=await env.DB.prepare("SELECT connect_account_id FROM providers WHERE provider_ref=? AND active=1 LIMIT 1").bind(sessionProviderRef).first();
  const sessionAccount=String(sessionProvider?.connect_account_id||"").trim();
  return /^acct_[A-Za-z0-9]+$/.test(sessionAccount)?sessionAccount:"";
}

async function handlePublicOffers(request,env){
  if(request.method!=="GET")return json({error:"Method Not Allowed"},405);
  if(!env.DB)return json({offers:[]});
  try{
    await ensureExperiencesTable(env);
    await ensureOffersTable(env);
    const legacy=await env.DB.prepare("SELECT o.id,o.provider_ref,p.name AS provider_name,p.company_name,p.cui,p.contact_email,p.business_phone AS phone,p.registered_address,p.registered_postal_code,p.registered_city,p.registered_country,p.business_phone,p.trade_register_number,p.vat_number,p.trader_self_certified,p.verification_status,o.title,o.title_en,o.title_ro,o.description,o.description_en,o.description_ro,o.price_cents,o.currency,o.capacity,o.available_times,o.meeting_point_name,o.meeting_point_name_en,o.meeting_point_name_ro,o.meeting_address,o.meeting_city,o.meeting_country,o.meeting_instructions,o.meeting_instructions_en,o.meeting_instructions_ro,o.arrival_minutes_before,o.category,o.image_url,o.gallery_urls,o.duration,o.guide_language,o.pay_on_site_card,o.pay_on_site_cash,o.active FROM offers o INNER JOIN providers p ON p.provider_ref=o.provider_ref AND p.active=1 AND p.verification_status='verified' AND p.trader_self_certified=1 AND trim(COALESCE(p.contact_email,''))<>'' WHERE o.active=1 ORDER BY o.id DESC").all();
    const experiences=await env.DB.prepare("SELECT e.id,e.experience_id,e.provider_connect_account_id,e.provider_name,p.company_name,p.cui,p.contact_email,p.business_phone AS phone,p.registered_address,p.registered_postal_code,p.registered_city,p.registered_country,p.business_phone,p.trade_register_number,p.vat_number,p.trader_self_certified,p.verification_status,e.title,e.title_en,e.title_ro,e.description,e.description_en,e.description_ro,e.price_cents,e.currency,e.available_times,e.meeting_point_name,e.meeting_point_name_en,e.meeting_point_name_ro,e.meeting_address,e.meeting_city,e.meeting_country,e.meeting_instructions,e.meeting_instructions_en,e.meeting_instructions_ro,e.arrival_minutes_before,e.category,e.image_url,e.gallery_urls,e.status FROM experiences e INNER JOIN providers p ON p.active=1 AND p.verification_status='verified' AND p.trader_self_certified=1 AND trim(COALESCE(p.contact_email,''))<>'' AND ((e.provider_connect_account_id IS NOT NULL AND e.provider_connect_account_id<>'' AND p.connect_account_id=e.provider_connect_account_id) OR ((e.provider_connect_account_id IS NULL OR e.provider_connect_account_id='') AND lower(p.name)=lower(e.provider_name))) WHERE e.status='published' ORDER BY e.id DESC").all();
    const blockedTourTitle = title => /old[ -]?town story walk|turul cu povești al centrului vechi|bucharest bike story/i.test(String(title||""));
    const legacyOffers=(legacy.results||[]).filter(x=>!blockedTourTitle(x.title)).map(x=>({...x,source:"offer"}));
    for (const offer of legacyOffers) {
      if (!translationFieldsNeedRefresh(offer)) continue;
      try {
        const translated = await translateOfferFields(offer, { refreshStale: true });
        await env.DB.prepare("UPDATE offers SET title_en=?,title_ro=?,description_en=?,description_ro=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_instructions_en=?,meeting_instructions_ro=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .bind(translated.titleEn,translated.titleRo,translated.descriptionEn,translated.descriptionRo,translated.meetingPointNameEn,translated.meetingPointNameRo,translated.meetingInstructionsEn,translated.meetingInstructionsRo,offer.id).run();
        Object.assign(offer, {
          title_en: translated.titleEn,
          title_ro: translated.titleRo,
          description_en: translated.descriptionEn,
          description_ro: translated.descriptionRo,
          meeting_point_name_en: translated.meetingPointNameEn,
          meeting_point_name_ro: translated.meetingPointNameRo,
          meeting_instructions_en: translated.meetingInstructionsEn,
          meeting_instructions_ro: translated.meetingInstructionsRo
        });
      } catch (error) {
        console.error("FiiViu public offer translation failed", error);
      }
    }
    const providerExperiences=[];
    for (const x of (experiences.results||[])) {
      if (["old-town-walk","bike-bucharest"].includes(String(x.experience_id||"").toLowerCase()) || blockedTourTitle(x.title)) continue;
      const offerLike={
        title:x.title,title_en:x.title_en,title_ro:x.title_ro,
        description:x.description||"",description_en:x.description_en,description_ro:x.description_ro,
        meeting_point_name:x.meeting_point_name||"",meeting_point_name_en:x.meeting_point_name_en,meeting_point_name_ro:x.meeting_point_name_ro,
        meeting_instructions:x.meeting_instructions||"",meeting_instructions_en:x.meeting_instructions_en,meeting_instructions_ro:x.meeting_instructions_ro
      };
      if (translationFieldsNeedRefresh(offerLike)) {
        try {
          const translated=await translateOfferFields(offerLike,{refreshStale:true});
          await env.DB.prepare("UPDATE experiences SET title_en=?,title_ro=?,description_en=?,description_ro=?,meeting_point_name_en=?,meeting_point_name_ro=?,meeting_instructions_en=?,meeting_instructions_ro=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
            .bind(translated.titleEn,translated.titleRo,translated.descriptionEn,translated.descriptionRo,translated.meetingPointNameEn,translated.meetingPointNameRo,translated.meetingInstructionsEn,translated.meetingInstructionsRo,x.id).run();
          Object.assign(x,{
            title_en:translated.titleEn,title_ro:translated.titleRo,
            description_en:translated.descriptionEn,description_ro:translated.descriptionRo,
            meeting_point_name_en:translated.meetingPointNameEn,meeting_point_name_ro:translated.meetingPointNameRo,
            meeting_instructions_en:translated.meetingInstructionsEn,meeting_instructions_ro:translated.meetingInstructionsRo
          });
        } catch (error) {
          console.error("FiiViu public experience translation failed", error);
        }
      }
      providerExperiences.push({
        id:x.id,experience_id:x.experience_id,provider_ref:"",provider_name:x.provider_name||"",company_name:x.company_name||x.provider_name||"",cui:x.cui||"",contact_email:x.contact_email||"",phone:x.phone||"",registered_address:x.registered_address||"",registered_postal_code:x.registered_postal_code||"",registered_city:x.registered_city||"",registered_country:x.registered_country||"",business_phone:x.business_phone||"",trade_register_number:x.trade_register_number||"",vat_number:x.vat_number||"",trader_self_certified:Number(x.trader_self_certified||0),verification_status:x.verification_status||"legacy_unverified",
        title:x.title,title_en:x.title_en||"",title_ro:x.title_ro||"",
        description:x.description||"",description_en:x.description_en||"",description_ro:x.description_ro||"",
        price_cents:x.price_cents,currency:x.currency||"eur",available_times:x.available_times||"",
        meeting_point_name:x.meeting_point_name||"",meeting_point_name_en:x.meeting_point_name_en||"",meeting_point_name_ro:x.meeting_point_name_ro||"",
        meeting_address:x.meeting_address||"",meeting_city:x.meeting_city||"",meeting_country:x.meeting_country||"",
        meeting_instructions:x.meeting_instructions||"",meeting_instructions_en:x.meeting_instructions_en||"",meeting_instructions_ro:x.meeting_instructions_ro||"",
        arrival_minutes_before:x.arrival_minutes_before,category:x.category||"explore",image_url:x.image_url||"",
        gallery_urls:x.gallery_urls||"",pay_on_site_card:0,pay_on_site_cash:0,active:1,source:"experience"
      });
    }
    return json({offers:[...legacyOffers,...providerExperiences]});
  }catch(error){return json({offers:[],error:error?.message||"Catalog failed"});}
}

async function createMarketplacePaymentIntent(request,env,ctx){
  let body;
  try{ body=await request.json(); }catch(_){ return json({error:"Invalid JSON payload"},400); }
  if(!env.DB)return json({error:"D1 database not configured"},500);
  let capacityReservationBookingId="";

  let experienceId=String(body.experienceId||body.tourKey||body.experienceKey||body.experience_id||"").trim().toLowerCase();
  const offerIdRaw=String(body.offerId||"").trim();
  let experience=null;

  try{
    await ensureExperiencesTable(env);
    await ensureOffersTable(env);

    // Current public catalog uses the legacy D1 "offers" table. Accept its
    // offer id here so checkout cannot fail with "Missing experienceId".
    const numericOfferId=offerIdRaw.replace(/^offer-/i,"").trim();
    if(numericOfferId && /^\d+$/.test(numericOfferId)){
      const offer=await env.DB.prepare(`
        SELECT id,provider_ref,title,price_cents,currency,capacity,meeting_point_name,
               meeting_address,meeting_city,meeting_country,meeting_instructions,
               arrival_minutes_before,available_times,availability_rules,active
        FROM offers WHERE id=? LIMIT 1
      `).bind(Number(numericOfferId)).first();

      if(offer){
        const provider=await env.DB.prepare(
          "SELECT provider_ref,name,connect_account_id,active FROM providers WHERE provider_ref=? AND active=1 LIMIT 1"
        ).bind(String(offer.provider_ref||"")).first();

        experienceId="offer-"+String(offer.id);
        experience={
          experience_id:experienceId,
          title:String(offer.title||""),
          provider_connect_account_id:String(provider?.connect_account_id||""),
          provider_name:String(provider?.name||""),
          price_cents:Number(offer.price_cents||0),
          currency:String(offer.currency||"eur").toLowerCase(),
          capacity:Number.isInteger(Number(offer.capacity))&&Number(offer.capacity)>0?Number(offer.capacity):null,
          offer_id:Number(offer.id),
          meeting_point_name:String(offer.meeting_point_name||""),
          meeting_address:String(offer.meeting_address||""),
          meeting_city:String(offer.meeting_city||""),
          meeting_country:String(offer.meeting_country||""),
          meeting_instructions:String(offer.meeting_instructions||""),
          arrival_minutes_before:offer.arrival_minutes_before,
          available_times:String(offer.available_times||""),
          availability_rules:String(offer.availability_rules||""),
          meeting_latitude:"",
          meeting_longitude:"",
          status:Number(offer.active)!==0 ? "published" : "draft"
        };
      }
    }

    if(!experience && !experienceId){
      const legacyTitle=String(body.tourName||body.experienceName||"").split(" · ")[0].trim();
      if(legacyTitle){
        const legacyExperienceIds={
          "Bukarest Old Town Story Walk":"old-town-walk",
          "Bucharest Old Town Story Walk":"old-town-walk",
          "Turul cu povești al Centrului Vechi":"old-town-walk",
          "Bucharest Bike Story":"bike-bucharest",
          "Therme București – Relax Day":"therme-vip",
          "Therme Bucharest – Relax Day":"therme-vip",
          "Therme București – Zi de Relaxare":"therme-vip",
          "Bucharest Night Out":"night-out",
          "Bucharest Kart Grand Prix":"kart-grand-prix"
        };
        experienceId=String(legacyExperienceIds[legacyTitle]||"").trim().toLowerCase();
      }
      if(!experienceId && legacyTitle){
        const matches=await env.DB.prepare(
          "SELECT experience_id FROM experiences WHERE status='published' AND lower(title)=lower(?) LIMIT 2"
        ).bind(legacyTitle).all();
        if((matches.results||[]).length===1)experienceId=String(matches.results[0].experience_id||"").trim().toLowerCase();
      }
    }

    if(!experience && !experienceId)return json({error:"Missing experienceId"},400);

    if(!experience){
      experience=await env.DB.prepare(
        "SELECT experience_id,title,provider_connect_account_id,provider_name,price_cents,currency,meeting_point_name,meeting_address,meeting_city,meeting_country,meeting_instructions,arrival_minutes_before,available_times,meeting_latitude,meeting_longitude,status FROM experiences WHERE experience_id=? LIMIT 1"
      ).bind(experienceId).first();
    }

    if(!experience)return json({error:"Experience is not configured for marketplace checkout"},409);
    if(["old-town-walk","bike-bucharest"].includes(String(experience.experience_id||experienceId||"").toLowerCase()) || /old[ -]?town story walk|turul cu povești al centrului vechi|bucharest bike story/i.test(String(experience.title||""))) return json({error:"This city-tour activity is no longer offered on FiiViu."},410);
    if(String(experience.status)!=="published")return json({error:"Experience is not currently bookable"},409);

    const providerAccount=String(experience.provider_connect_account_id||"").trim();

    // The 20/80 checkout collects only FiiViu's fee. The provider receives the
    // remaining amount directly from the customer, so a Stripe Connect account
    // is not a prerequisite for taking a booking.
    let activeProvider=null;
    if(/^acct_[A-Za-z0-9]+$/.test(providerAccount)){
      activeProvider=await env.DB.prepare(
        "SELECT provider_ref,name,connect_account_id,active,verification_status,trader_self_certified,company_name,cui,contact_email,registered_address,registered_postal_code,registered_city,registered_country,business_phone,trade_register_number FROM providers WHERE connect_account_id=? AND active=1 LIMIT 1"
      ).bind(providerAccount).first();
      if(!activeProvider){
        return json({error:"Experience provider is not currently active"},409);
      }
    }else{
      activeProvider=await env.DB.prepare(
        "SELECT provider_ref,name,connect_account_id,active,verification_status,trader_self_certified,company_name,cui,contact_email,registered_address,registered_postal_code,registered_city,registered_country,business_phone,trade_register_number FROM providers WHERE name=? AND active=1 LIMIT 1"
      ).bind(String(experience.provider_name||"").trim()).first();
      if(!activeProvider){
        return json({error:"Experience provider is not currently active"},409);
      }
    }

    const requiredProviderFields = ["company_name","cui","contact_email","registered_address","registered_postal_code","registered_city","registered_country","business_phone","trade_register_number"];
    const providerIdentityComplete = requiredProviderFields.every(key => String(activeProvider[key] || "").trim());
    if(String(activeProvider.verification_status||"legacy_unverified")!=="verified" ||
       Number(activeProvider.trader_self_certified)!==1 || !providerIdentityComplete){
      return json({error:"Die Anbieterfirma muss als professioneller Anbieter vollständig verifiziert sein, bevor eine Buchung möglich ist."},409);
    }
    const validProviderAccount=String(activeProvider.connect_account_id||"").trim();
    const bodyProviderName=String(activeProvider.name||experience.provider_name||"").trim();

    // Partner attribution is client-supplied for first-touch tracking, but the
    // server must verify it against the active partner table before it can affect
    // financial settlement. Never persist an arbitrary ref from the browser.
    const submittedPartnerRef=String(body.partnerRef||"").trim().toUpperCase();
    let partnerRef="";
    if(submittedPartnerRef){
      const partner=await env.DB.prepare(
        "SELECT partner_ref FROM partners WHERE partner_ref=? AND active=1 LIMIT 1"
      ).bind(submittedPartnerRef).first();
      if(!partner)return json({error:"Unknown partner referral"},400);
      partnerRef=String(partner.partner_ref||"").trim().toUpperCase();
    }
    body.partnerRef=partnerRef;

    const guests=Number(body.guests||1);
    if(!Number.isInteger(guests)||guests<1||guests>50)return json({error:"Invalid guest count"},400);

    // Prefer canonical fields, but fall back to equivalent aliases when an
    // older cached checkout sends an empty primary field.
    const dateCandidates = [body.bookingDate, body.selectedDate, body.date, body.selected_date];
    const bookingDate = dateCandidates
      .map(value => normalizeMarketplaceBookingDate(value, body.customerLanguage))
      .find(value => /^\d{4}-\d{2}-\d{2}$/.test(value)) || "";
    const timeCandidates = [body.bookingTime, body.selectedTime, body.time];
    const bookingTime = timeCandidates.map(normalizeMarketplaceBookingTime).find(Boolean) || "";
    if(!bookingDate||!bookingTime){
      return json({error:"Ein gültiges Buchungsdatum und eine gültige Uhrzeit sind erforderlich."},400);
    }
    const bookingStart=toBucharestDate(bookingDate,bookingTime);
    if(!bookingStart||bookingStart.getTime()<=Date.now())return json({error:"Das Erlebnisdatum muss in der Zukunft liegen."},409);
    if(experience.offer_id&&!offerDateAllowed(experience.availability_rules,bookingDate))return json({error:"Dieses Erlebnis ist an dem gewählten Tag nicht verfügbar."},409);

    const configuredTimes=normalizeAvailableTimes(experience.available_times);
    if(configuredTimes.length && !configuredTimes.includes(bookingTime)){
      return json({error:"Die gewählte Uhrzeit ist für dieses Erlebnis nicht verfügbar."},409);
    }

    const capacity=capacityForOfferDate(experience,bookingDate);
    if(Number.isInteger(capacity)&&capacity>0&&experience.offer_id){
      const booked=await countPaidOfferGuests(env,Number(experience.offer_id),bookingDate,bookingTime);
      const held=await countActiveOfferReservationGuests(env,Number(experience.offer_id),bookingDate,bookingTime);
      const remaining=Math.max(capacity-booked-held,0);
      if(remaining<guests)return json({error:remaining<=0?"Dieser Termin ist ausgebucht.":"Für diesen Termin sind nur noch "+remaining+" Plätze verfügbar."},409);
    }
    const unitPrice=Number(experience.price_cents);
    if(!Number.isInteger(unitPrice)||unitPrice<50)return json({error:"Experience has no valid server-side price"},409);

    const totalAmount=unitPrice*guests;
    if(!Number.isSafeInteger(totalAmount)||totalAmount<250)return json({error:"Der Gesamtpreis muss mindestens 2,50 betragen, damit die 20-%-Onlinegebühr über Stripe bezahlt werden kann."},409);
    const fiiviuFeeAmount=Math.round(totalAmount*0.20);
    const providerDueAmount=totalAmount-fiiviuFeeAmount;
    if(!Number.isSafeInteger(fiiviuFeeAmount)||fiiviuFeeAmount<50||!Number.isSafeInteger(providerDueAmount)||providerDueAmount<0)return json({error:"Invalid calculated payment split"},409);

    // Never trust a client-supplied booking ID: it is persisted as a unique
    // booking identifier after payment succeeds. Generate it server-side so a
    // forged ID cannot collide with or interfere with an existing booking.
    body.bookingId = "FV-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
    body.experienceId=experienceId;
    body.offerId=Number.isInteger(Number(experience.offer_id))&&Number(experience.offer_id)>0 ? String(Number(experience.offer_id)) : (offerIdRaw || (experienceId.startsWith("offer-") ? experienceId.slice(6) : ""));
    body.providerConnectAccountId=validProviderAccount;
    body.providerRef=String(activeProvider.provider_ref||"");
    body.providerName=String(bodyProviderName||experience.provider_name||"");
    body.experienceName=experience.title||body.tourName||"";
    // Collect only FiiViu's 20% fee online; the remaining 80% is paid directly to the provider.
    body.amount=fiiviuFeeAmount;
    body.totalAmountCents=totalAmount;
    body.fiiviuFeeCents=fiiviuFeeAmount;
    body.providerDueCents=providerDueAmount;
    body.paymentModel="fiiviu_fee_20_direct_80";
    body.currency=String(experience.currency||"eur").toLowerCase();
    body.guests=guests;
    body.meetingPointName=String(experience.meeting_point_name||"");
    body.meetingAddress=String(experience.meeting_address||"");
    body.meetingCity=String(experience.meeting_city||"");
    body.meetingCountry=String(experience.meeting_country||"");
    body.meetingInstructions=String(experience.meeting_instructions||"");
    body.arrivalMinutesBefore=experience.arrival_minutes_before==null?"":String(experience.arrival_minutes_before);
    body.meetingLatitude=String(experience.meeting_latitude||"");
    body.meetingLongitude=String(experience.meeting_longitude||"");

    if(Number.isInteger(capacity)&&capacity>0&&experience.offer_id){
      const reserved=await reserveOfferCapacity(env,{
        bookingId:body.bookingId,offerId:Number(experience.offer_id),date:bookingDate,time:bookingTime,
        guests,capacity
      });
      if(!reserved)return json({error:"Die letzten Plätze wurden gerade vergeben. Bitte aktualisiere die Verfügbarkeit und versuche es erneut."},409);
      capacityReservationBookingId=body.bookingId;
      body.capacityHoldRequired=true;
    }else{
      body.capacityHoldRequired=false;
    }

    const response=await baseWorker.fetch(new Request(request,{method:"POST",headers:request.headers,body:JSON.stringify(body)}),env,ctx);
    if(!response.ok){
      if(capacityReservationBookingId)await releaseOfferCapacityReservation(env,capacityReservationBookingId);
      capacityReservationBookingId="";
      return response;
    }
    const paymentResult=await response.clone().json().catch(()=>null);
    if(!paymentResult?.paymentIntentId){
      if(capacityReservationBookingId)await releaseOfferCapacityReservation(env,capacityReservationBookingId);
      capacityReservationBookingId="";
      return response;
    }
    if(capacityReservationBookingId){
      await env.DB.prepare("UPDATE offer_capacity_reservations SET payment_intent_id=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='pending'")
        .bind(String(paymentResult.paymentIntentId),capacityReservationBookingId).run();
      capacityReservationBookingId="";
    }
    return response;
  }catch(error){
    if(capacityReservationBookingId){
      try{await releaseOfferCapacityReservation(env,capacityReservationBookingId);}catch(releaseError){console.error("FiiViu capacity reservation release failed",releaseError);}
    }
    console.error("FiiViu marketplace payment routing failed",error);
    return json({error:error?.message||"Marketplace payment routing failed"},500);
  }
}
function normalizeMarketplaceBookingTime(value){
  const raw=String(value||"").trim();
  const exact=raw.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if(exact)return String(Number(exact[1])).padStart(2,"0")+":"+exact[2];
  // Older cached clients may send a localized slot label or a time range.
  const embedded=raw.match(/(?:^|\b)([01]?\d|2[0-3]):([0-5]\d)(?=\b|$)/);
  if(embedded)return String(Number(embedded[1])).padStart(2,"0")+":"+embedded[2];
  return "";
}
function normalizeMarketplaceBookingDate(value, language){
  const raw=String(value||"").trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;

  const match=raw.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  if(!match)return raw;

  const first=Number(match[1]), second=Number(match[2]), year=Number(match[3]);
  let month, day;
  const lang=String(language||"").slice(0,2).toLowerCase();

  if(lang==="de"||lang==="ro"){
    day=first; month=second;
  }else if(lang==="en"){
    month=first; day=second;
  }else if(first>12){
    day=first; month=second;
  }else if(second>12){
    month=first; day=second;
  }else{
    day=first; month=second;
  }

  const candidate=year+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
  const parsed=new Date(candidate+"T00:00:00Z");
  if(parsed.getUTCFullYear()!==year||parsed.getUTCMonth()+1!==month||parsed.getUTCDate()!==day)return raw;
  return candidate;
}

function normalizeAvailabilityName(value){
  return String(value||"").trim().toLowerCase().replace(/\s+/g," ");
}
function normalizeAvailabilityDate(value,language){
  const raw=String(value||"").trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;
  const iso=raw.match(/(\d{4}-\d{2}-\d{2})[T\s]/);
  if(iso)return iso[1];
  const match=raw.match(/^(\d{1,2})([.\/-])(\d{1,2})\2(\d{4})$/);
  if(!match)return raw;
  const first=Number(match[1]), second=Number(match[3]), year=Number(match[4]);
  let day=first, month=second;
  if(match[2]==="/" && String(language||"").slice(0,2).toLowerCase()==="en"){month=first;day=second;}
  else if(first<=12 && second>12){month=first;day=second;}
  return String(year).padStart(4,"0")+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
}
function availabilityDateMatches(value,target,language){
  const raw=String(value||"").trim();
  const normalized=normalizeAvailabilityDate(raw,language);
  if(normalized===target)return true;
  const match=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(!match)return false;
  const first=Number(match[1]),second=Number(match[2]),year=Number(match[3]);
  const alternate=String(year).padStart(4,"0")+"-"+String(first).padStart(2,"0")+"-"+String(second).padStart(2,"0");
  return alternate===target;
}
function normalizeAvailabilityTime(value){
  const raw=String(value||"").trim().replace(/\s*(?:uhr|h)\s*$/i,"");
  const match=raw.match(/(?:^|\b)(\d{1,2})[:.](\d{2})(?::\d{2}(?:\.\d+)?)?(?:\s*(?:uhr|h))?(?:\b|$)/i);
  return match ? String(Number(match[1])).padStart(2,"0")+":"+match[2] : raw;
}
function capacityForOfferDate(experience,date){
  let capacity=Number(experience?.capacity);
  try{
    const rules=JSON.parse(String(experience?.availability_rules||"{}"));
    const override=rules?.capacityOverrides?.[date];
    if(Number.isInteger(Number(override))&&Number(override)>0)capacity=Number(override);
  }catch(_){}
  return capacity;
}
async function countActiveOfferReservationGuests(env,offerId,date,time,excludeBookingId=""){
  const row=await env.DB.prepare("SELECT COALESCE(SUM(guests),0) AS guests FROM offer_capacity_reservations WHERE offer_id=? AND booking_date=? AND booking_time=? AND status IN ('pending','manual_review','consumed') AND expires_at>CURRENT_TIMESTAMP AND booking_id<>?")
    .bind(offerId,date,normalizeAvailabilityTime(time),String(excludeBookingId||"")).first();
  return Math.max(0,Number(row?.guests||0));
}
async function reserveOfferCapacity(env,{bookingId,offerId,date,time,guests,capacity}){
  const booked=await countPaidOfferGuests(env,offerId,date,time);
  const result=await env.DB.prepare(`
    INSERT INTO offer_capacity_reservations
      (booking_id,offer_id,booking_date,booking_time,guests,status,expires_at,created_at,updated_at)
    SELECT ?,?,?,?,?, 'pending',datetime('now','+15 minutes'),CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    WHERE (? - ? - COALESCE((
      SELECT SUM(guests) FROM offer_capacity_reservations
      WHERE offer_id=? AND booking_date=? AND booking_time=?
        AND status IN ('pending','manual_review','consumed') AND expires_at>CURRENT_TIMESTAMP
    ),0)) >= ?
  `).bind(bookingId,offerId,date,normalizeAvailabilityTime(time),guests,capacity,booked,offerId,date,normalizeAvailabilityTime(time),guests).run();
  return Number(result?.meta?.changes||0)===1;
}
async function releaseOfferCapacityReservation(env,bookingId){
  await env.DB.prepare("UPDATE offer_capacity_reservations SET status='released',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='pending'").bind(String(bookingId||"")).run();
}
async function countPaidOfferGuests(env,offerId,date,time){
  const offer=await env.DB.prepare(
    "SELECT title,title_en,title_ro FROM offers WHERE id=? LIMIT 1"
  ).bind(offerId).first();

  const titles=[offer?.title,offer?.title_en,offer?.title_ro]
    .map(value=>normalizeAvailabilityName(value))
    .filter(Boolean);
  const uniqueTitles=[...new Set(titles)];
  const rows=await env.DB.prepare(
    "SELECT b.guests,b.booking_date,b.booking_time,b.offer_id,b.experience_name,b.customer_language,b.status,b.payment_status FROM bookings b WHERE (b.payment_status='paid' OR b.status='confirmed') AND b.payment_status<>'refunded' AND b.status NOT IN ('cancelled','canceled','refunded') AND NOT EXISTS (SELECT 1 FROM offer_capacity_reservations r WHERE r.payment_intent_id=b.payment_intent_id AND r.status='consumed')"
  ).all();

  const targetDate=normalizeAvailabilityDate(date);
  const targetTime=normalizeAvailabilityTime(time);

  return Math.max(0,(rows.results||[]).reduce((sum,booking)=>{
    const bookingDate=normalizeAvailabilityDate(booking?.booking_date,booking?.customer_language);
    const bookingTime=normalizeAvailabilityTime(booking?.booking_time);
    if(!availabilityDateMatches(booking?.booking_date,targetDate,booking?.customer_language)||bookingTime!==targetTime)return sum;

    const bookingOfferId=Number(booking?.offer_id||0);
    const bookingName=normalizeAvailabilityName(booking?.experience_name);
    const sameOfferById=Number.isInteger(bookingOfferId)&&bookingOfferId>0&&bookingOfferId===Number(offerId);
    const sameOfferByName=uniqueTitles.some(title=>{
      if(!bookingName)return false;
      return bookingName===title || bookingName.startsWith(title+" ·") || bookingName.startsWith(title+" -") || bookingName.includes(title);
    });
    const sameOffer=sameOfferById||sameOfferByName;

    if(!sameOffer)return sum;
    return sum+Math.max(0,Number(booking?.guests||0));
  },0));
}
async function handleOfferAvailability(request,env){
  if(!env.DB)return json({error:"D1 database not configured"},500);
  await ensureOffersTable(env);
  await ensureExperiencesTable(env);
  const params=new URL(request.url).searchParams;
  const offerId=Number(params.get("offerId")||0);
  const experienceId=String(params.get("experienceId")||"").trim().toLowerCase();
  const linkedOfferId=offerId>0?offerId:(/^offer-\d+$/.test(experienceId)?Number(experienceId.slice(6)):0);
  const date=String(params.get("date")||"").trim();
  const time=String(params.get("time")||"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:"Ungültiges Datum."},400);
  if((!Number.isInteger(offerId)||offerId<1)&&!experienceId)return json({error:"Ungültige Angebots-ID."},400);

  let times=[];
  let capacity=null;
  let capacityOfferId=0;
  let responseIdentity={};
  if(Number.isInteger(linkedOfferId)&&linkedOfferId>0){
    const offer=await env.DB.prepare("SELECT id,capacity,available_times,availability_rules,active FROM offers WHERE id=? LIMIT 1").bind(linkedOfferId).first();
    if(!offer||Number(offer.active)!==1)return json({error:"Inserat nicht gefunden."},404);
    if(!offerDateAllowed(offer.availability_rules,date))return json({offerId:linkedOfferId,experienceId,date,available:false,slots:{}});
    times=normalizeAvailableTimes(offer.available_times);
    capacity=Number(offer.capacity);
    try{const rules=JSON.parse(String(offer.availability_rules||'{}'));const override=rules?.capacityOverrides?.[date];if(Number.isInteger(Number(override))&&Number(override)>0)capacity=Number(override);}catch(_){}
    capacityOfferId=linkedOfferId;
    responseIdentity=offerId>0?{offerId}:{experienceId,offerId:linkedOfferId};
  }else{
    const experience=await env.DB.prepare("SELECT e.id,e.experience_id,e.available_times,e.status FROM experiences e INNER JOIN providers p ON p.active=1 AND p.verification_status='verified' AND p.trader_self_certified=1 AND ((e.provider_connect_account_id IS NOT NULL AND e.provider_connect_account_id<>'' AND p.connect_account_id=e.provider_connect_account_id) OR ((e.provider_connect_account_id IS NULL OR e.provider_connect_account_id='') AND lower(p.name)=lower(e.provider_name))) WHERE e.experience_id=? AND e.status='published' LIMIT 1").bind(experienceId).first();
    if(!experience)return json({error:"Erlebnis nicht gefunden."},404);
    times=normalizeAvailableTimes(experience.available_times);
    responseIdentity={experienceId};
  }

  const normalizedRequestedTime=normalizeAvailabilityTime(time);
  if(time&&!times.some(value=>normalizeAvailabilityTime(value)===normalizedRequestedTime))return json({error:"Diese Uhrzeit ist für das Inserat nicht verfügbar."},409);
  const selectedTimes=time?times.filter(value=>normalizeAvailabilityTime(value)===normalizedRequestedTime):times;
  const slots={};
  for(const slotTime of selectedTimes){
    const normalized=String(slotTime).trim();
    if(!Number.isInteger(capacity)||capacity<1){
      slots[normalized]={capacity:null,booked:0,remaining:null,soldOut:false};
      continue;
    }
    const effectiveOfferId=capacityOfferId||offerId;
    const paid=await countPaidOfferGuests(env,effectiveOfferId,date,normalized);
    const held=await countActiveOfferReservationGuests(env,effectiveOfferId,date,normalized);
    const booked=paid+held;
    const remaining=Math.max(capacity-booked,0);
    slots[normalized]={capacity,booked,remaining,soldOut:remaining<=0};
  }
  return json({...responseIdentity,date,available:true,slots});
}
function offerDateAllowed(rulesValue,date){
  const raw=String(rulesValue||"").trim();if(!raw)return true;
  let rules;try{rules=JSON.parse(raw);}catch(_){return false;}
  if(!rules||typeof rules!=="object"||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  if(rules.startDate&&date<String(rules.startDate))return false;
  if(rules.endDate&&date>String(rules.endDate))return false;
  const blocked=Array.isArray(rules.blockedDates)?rules.blockedDates.map(String):[];
  if(blocked.includes(date))return false;
  const extras=Array.isArray(rules.extraDates)?rules.extraDates.map(String):[];
  if(extras.includes(date))return true;
  const weekdays=Array.isArray(rules.weekdays)?rules.weekdays.map(Number):[];
  return weekdays.includes(new Date(date+"T12:00:00Z").getUTCDay());
}
function normalizeAvailableTimes(value){
  if(Array.isArray(value))return value.map(String).map(v=>v.trim()).filter(Boolean);
  const raw=String(value||"").trim();
  if(!raw)return [];
  try{
    const parsed=JSON.parse(raw);
    if(Array.isArray(parsed))return parsed.map(String).map(v=>v.trim()).filter(Boolean);
  }catch(_){ }
  return raw.split(",").map(v=>v.trim()).filter(Boolean);
}
function toBucharestDate(dateValue,timeValue){
  const date=String(dateValue||"").trim(), time=String(timeValue||"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
  const [y,m,d]=date.split("-").map(Number),[hh,mm]=time.split(":").map(Number);
  const guess=Date.UTC(y,m-1,d,hh,mm);
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess));
  const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  const offset=Date.UTC(Number(v.year),Number(v.month)-1,Number(v.day),Number(v.hour),Number(v.minute),Number(v.second))-guess;
  return new Date(guess-offset);
}
async function handleMarketplaceWebhook(request,env,ctx){
  let body,event;
  try{
    body=await request.text();
    event=JSON.parse(body);
  }catch(_){
    return json({error:"Invalid webhook payload"},400);
  }

  if(event?.type==="payment_intent.succeeded"){
    const paymentIntent=event?.data?.object||{};
    const metadata=paymentIntent.metadata||{};
    const directPaymentModel=String(metadata.payment_model||"")==="fiiviu_fee_20_direct_80";
    const provider=String(metadata.provider_connect_account_id||"").trim();
    const validProviderConnectAccount=/^acct_[A-Za-z0-9]+$/.test(provider);
    const validFiiViuCheckout=String(metadata.fiiviu_checkout||"")==="1" &&
      String(metadata.booking_id||"").startsWith("FV-") &&
      (directPaymentModel||validProviderConnectAccount);
    if(!validFiiViuCheckout){
      return json({error:"Payment succeeded without a valid FiiViu marketplace checkout"},400);
    }
  }

  const response=await baseWorker.fetch(
    new Request(request,{method:"POST",headers:request.headers,body}),
    env,
    ctx
  );
  if(response.ok && event?.type==="payment_intent.succeeded"){
    const provider=String(event?.data?.object?.metadata?.provider_connect_account_id||"").trim();
    if(/^acct_[A-Za-z0-9]+$/.test(provider)){
      ctx.waitUntil(persistMarketplaceBookingProvider(env,event));
    }
  }
  return response;
}
async function persistMarketplaceBookingProvider(env,event){if(!env.DB)return;const paymentIntentId=String(event?.data?.object?.id||"").trim(),provider=String(event?.data?.object?.metadata?.provider_connect_account_id||"").trim();if(!paymentIntentId||!/^acct_[A-Za-z0-9]+$/.test(provider))return;try{for(let attempt=0;attempt<12;attempt++){try{const result=await env.DB.prepare("UPDATE bookings SET provider_connect_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE payment_intent_id=?").bind(provider,paymentIntentId).run();if(Number(result?.meta?.changes||0)>0)return}catch(error){if(attempt===11)throw error}await new Promise(resolve=>setTimeout(resolve,250))}}catch(error){console.error("FiiViu marketplace provider booking sync failed",error)}}
async function injectMarketplaceCheckoutBridge(response,url){
  const html=await response.text();
  const bridge=`<script>(function(){var previousFetch=window.fetch.bind(window);window.fetch=function(input,init){try{var target=typeof input==='string'?input:(input&&input.url)||'';if(target.indexOf('/api/create-payment-intent')!==-1&&init&&typeof init.body==='string'){var data=JSON.parse(init.body);var key=(typeof currentTourKey!=='undefined'?String(currentTourKey||'').trim():'');if(key)data.experienceId=key.toLowerCase();init.body=JSON.stringify(data)}}catch(_){}return previousFetch(input,init)}})();</script>`;
  const marker="</body>";
  const output=html.includes(marker)?html.replace(marker,bridge+marker):html+bridge;
  const headers=new Headers(response.headers);
  headers.delete("content-length");
  headers.set("cache-control","no-cache");
  return new Response(output,{status:response.status,statusText:response.statusText,headers});
}

async function recordPartnerScan(env,ref){
  if(!env.DB)return;
  const partnerRef=String(ref||"").trim().toUpperCase();
  if(!partnerRef)return;
  try{
    const partner=await env.DB.prepare("SELECT partner_ref,active FROM partners WHERE partner_ref=? LIMIT 1").bind(partnerRef).first();
    if(!partner||Number(partner.active)!==1)return;
    await env.DB.prepare("INSERT INTO partner_scan_events (partner_ref) VALUES (?)").bind(partnerRef).run();
  }catch(error){console.error("FiiViu partner scan tracking failed",error)}
}
function isHtml(response,url){if(url.pathname.startsWith("/api/"))return false;return(response.headers.get("content-type")||"").includes("text/html")}
async function ensureExperiencesTable(env){
  const columns=await env.DB.prepare("PRAGMA table_info(experiences)").all();
  const required=["experience_id","provider_connect_account_id","provider_name","title","description","category","image_url","gallery_urls","available_times","price_cents","currency","meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions","arrival_minutes_before","meeting_latitude","meeting_longitude","status","title_en","title_ro","description_en","description_ro","meeting_point_name_en","meeting_point_name_ro","meeting_instructions_en","meeting_instructions_ro","updated_at"];
  const existing=new Set((columns.results||[]).map(row=>String(row.name||"")));
  const missing=required.filter(name=>!existing.has(name));
  if(missing.length) throw new Error("Experiences schema is incomplete. Apply the required D1 migrations before enabling marketplace routes: "+missing.join(", "));
}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json","Cache-Control":"no-store"}})}
