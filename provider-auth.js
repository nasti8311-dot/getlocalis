export async function hashProviderPassword(password,salt){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(String(password||"")),{name:"PBKDF2"},false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(String(salt||"")),iterations:100000,hash:"SHA-256"},key,256);
  return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function hashProviderSession(token){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(token||"")));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
export function providerRandomHex(bytes=32){
  const value=new Uint8Array(bytes); crypto.getRandomValues(value);
  return Array.from(value,b=>b.toString(16).padStart(2,"0")).join("");
}
export async function ensureProviderAuthTables(env){
  if(!env.DB)throw new Error("D1 database is required for provider authentication.");
  const rows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('provider_accounts','provider_sessions','provider_login_rate_limits') ORDER BY name").all();
  const names=new Set((rows.results||[]).map(row=>String(row.name||"")));
  if(!names.has("provider_accounts")||!names.has("provider_sessions")||!names.has("provider_login_rate_limits")){
    throw new Error("Provider authentication schema is missing. Apply the provider-auth and login rate-limit migrations before enabling provider login.");
  }
}
export function providerSessionCookie(value,maxAge=2592000){
  return "__Host-fiiviu_provider_session="+encodeURIComponent(String(value||""))+"; Path=/; Max-Age="+maxAge+"; HttpOnly; Secure; SameSite=Lax";
}
export function providerSessionFromRequest(request){
  const cookie=String(request.headers.get("Cookie")||"");
  const match=cookie.match(/(?:^|;\s*)__Host-fiiviu_provider_session=([^;]+)/);
  if(!match)return "";
  try{return decodeURIComponent(match[1]);}catch{return "";}

}
export async function createProviderSession(env,providerRef){
  await ensureProviderAuthTables(env);
  const raw=providerRandomHex(32), hash=await hashProviderSession(raw), expires=Math.floor(Date.now()/1000)+2592000;
  await env.DB.prepare("DELETE FROM provider_sessions WHERE provider_ref=? OR expires_at<?").bind(providerRef,Math.floor(Date.now()/1000)).run();
  await env.DB.prepare("INSERT INTO provider_sessions (provider_ref,session_hash,expires_at) VALUES (?,?,?)").bind(providerRef,hash,expires).run();
  return {raw,expires};
}
export async function authenticateProviderSession(request,env){
  if(!env.DB)return null;
  const raw=providerSessionFromRequest(request); if(!raw)return null;
  await ensureProviderAuthTables(env);
  const row=await env.DB.prepare("SELECT s.provider_ref,p.active FROM provider_sessions s JOIN providers p ON p.provider_ref=s.provider_ref WHERE s.session_hash=? AND s.expires_at>? LIMIT 1").bind(await hashProviderSession(raw),Math.floor(Date.now()/1000)).first();
  if(!row||Number(row.active)!==1)return null;
  return String(row.provider_ref||"");
}


export async function providerLoginRateLimitKeys(request,email){
  const ip=String(request?.headers?.get("CF-Connecting-IP")||"unknown").trim().toLowerCase();
  const normalizedEmail=String(email||"").trim().toLowerCase();
  return [
    {key:"ip:"+await hashProviderSession(ip),maxAttempts:25},
    {key:"email:"+await hashProviderSession(normalizedEmail),maxAttempts:8}
  ];
}

export async function checkProviderLoginRateLimit(env,keys){
  if(!env.DB)throw new Error("D1 database is required for provider login rate limiting.");
  const rows=await env.DB.prepare(
    "SELECT rate_key,blocked_until,MAX(0,CAST(unixepoch(blocked_until)-unixepoch('now') AS INTEGER)) AS retry_after FROM provider_login_rate_limits WHERE rate_key IN (?,?) AND blocked_until>CURRENT_TIMESTAMP"
  ).bind(keys[0].key,keys[1].key).all();
  const active=rows.results||[];
  if(!active.length)return {limited:false,retryAfter:0};
  return {limited:true,retryAfter:Math.max(1,...active.map(row=>Number(row.retry_after)||1))};
}

export async function recordProviderLoginFailure(env,keys){
  const statement=env.DB.prepare(`
    INSERT INTO provider_login_rate_limits
      (rate_key,attempts,max_attempts,window_started_at,blocked_until,updated_at)
    VALUES (?,1,?,CURRENT_TIMESTAMP,NULL,CURRENT_TIMESTAMP)
    ON CONFLICT(rate_key) DO UPDATE SET
      attempts=CASE
        WHEN datetime(provider_login_rate_limits.window_started_at)<=datetime('now','-15 minutes') THEN 1
        ELSE provider_login_rate_limits.attempts+1
      END,
      max_attempts=excluded.max_attempts,
      window_started_at=CASE
        WHEN datetime(provider_login_rate_limits.window_started_at)<=datetime('now','-15 minutes') THEN CURRENT_TIMESTAMP
        ELSE provider_login_rate_limits.window_started_at
      END,
      blocked_until=CASE
        WHEN (CASE
          WHEN datetime(provider_login_rate_limits.window_started_at)<=datetime('now','-15 minutes') THEN 1
          ELSE provider_login_rate_limits.attempts+1
        END)>=excluded.max_attempts THEN datetime('now','+15 minutes')
        ELSE provider_login_rate_limits.blocked_until
      END,
      updated_at=CURRENT_TIMESTAMP
  `);
  await env.DB.batch(keys.map(item=>statement.bind(item.key,item.maxAttempts)));
  await env.DB.prepare(
    "DELETE FROM provider_login_rate_limits WHERE updated_at<=datetime('now','-30 days')"
  ).run();
}

export async function clearProviderLoginRateLimit(env,keys){
  await env.DB.batch(keys.map(item=>env.DB.prepare(
    "DELETE FROM provider_login_rate_limits WHERE rate_key=?"
  ).bind(item.key)));
}
