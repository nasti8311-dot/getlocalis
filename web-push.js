export const VAPID_PUBLIC_KEY = "BC2HXRkaLJ6_M-PPXvhFQzwvnovSXTSUPRahzhXAO2QdqD9iTT8HAeaygOq8v_5ndCwUHvTbUqARmjTjx1md9dg";

const encoder = new TextEncoder();
const utf8 = value => encoder.encode(String(value));
const concat = (...parts) => {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
};
const base64urlToBytes = value => {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
};
const bytesToBase64url = value => {
  let binary = "";
  for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};
async function hmacSha256(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}
async function hkdfExpand(prk, info, length) {
  const blocks = [];
  let previous = new Uint8Array(0);
  for (let counter = 1, total = 0; total < length; counter++) {
    previous = await hmacSha256(prk, concat(previous, info, new Uint8Array([counter])));
    blocks.push(previous);
    total += previous.length;
  }
  return concat(...blocks).slice(0, length);
}
async function createVapidAuthorization(endpoint, privateKeyValue) {
  const audience = new URL(endpoint).origin;
  const header = bytesToBase64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToBase64url(utf8(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: "mailto:info@fiiviu.ro"
  })));
  const signingInput = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    base64urlToBytes(privateKeyValue),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    utf8(signingInput)
  );
  return "vapid t=" + signingInput + "." + bytesToBase64url(signature) + ", k=" + VAPID_PUBLIC_KEY;
}
async function encryptPayload(subscription, payload) {
  const userPublicKey = base64urlToBytes(subscription.keys.p256dh);
  const authSecret = base64urlToBytes(subscription.keys.auth);
  if (userPublicKey.length !== 65 || authSecret.length !== 16) throw new Error("Invalid Web Push subscription keys.");
  const receiverKey = await crypto.subtle.importKey(
    "raw", userPublicKey, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const senderKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const senderPublicKey = new Uint8Array(await crypto.subtle.exportKey("raw", senderKeys.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: receiverKey }, senderKeys.privateKey, 256
  ));
  const keyInfo = concat(utf8("WebPush: info\0"), userPublicKey, senderPublicKey);
  const authPrk = await hmacSha256(authSecret, sharedSecret);
  const inputKeyMaterial = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, inputKeyMaterial);
  const contentKey = await hkdfExpand(prk, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, utf8("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const cleartext = concat(utf8(JSON.stringify(payload)), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, cleartext));
  const recordSize = new Uint8Array([0, 0, 16, 0]);
  const keyLength = new Uint8Array([senderPublicKey.length]);
  return concat(salt, recordSize, keyLength, senderPublicKey, ciphertext);
}

export async function sendWebPush(env, subscription, payload) {
  if (!env.VAPID_PRIVATE_KEY) throw new Error("VAPID_PRIVATE_KEY is not configured.");
  const endpoint = new URL(String(subscription.endpoint || ""));
  if (endpoint.protocol !== "https:") throw new Error("Push endpoint must use HTTPS.");
  const body = await encryptPayload(subscription, payload);
  const authorization = await createVapidAuthorization(endpoint.href, env.VAPID_PRIVATE_KEY);
  const response = await fetch(endpoint.href, {
    method: "POST",
    headers: {
      Authorization: authorization,
      TTL: "86400",
      Urgency: "high",
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm"
    },
    body
  });
  return { ok: response.ok, status: response.status };
}
