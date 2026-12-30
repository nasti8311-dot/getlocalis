const STRIPE_V2_API_VERSION = "2026-12-16.endive";
const STRIPE_API_BASE = "https://api.stripe.com";

function stripeHeaders(secret, json = false) {
  return {
    Authorization: "Bearer " + secret,
    "Stripe-Version": STRIPE_V2_API_VERSION,
    ...(json ? { "Content-Type": "application/json" } : {})
  };
}

async function stripeV2Request(secret, path, { method = "GET", body, idempotencyKey } = {}) {
  const headers = stripeHeaders(secret, body !== undefined);
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const response = await fetch(STRIPE_API_BASE + path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "Stripe Accounts v2 request failed.");
    error.code = String(payload?.error?.code || "");
    error.status = response.status;
    throw error;
  }
  return payload;
}


/**
 * Direct-charge provider accounts must be Merchant accounts in Accounts v2.
 * Recipient-only accounts can receive platform transfers but cannot create
 * PaymentIntents as the merchant. Keep affiliate recipients on the recipient
 * configuration; providers use this separate account-creation path.
 */
export async function createMarketplaceMerchantAccount(env, {
  providerRef, displayName, email, businessType
}) {
  const cleanEmail = String(email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const error = new Error("A valid provider contact email is required before Stripe onboarding.");
    error.code = "contact_email_required";
    error.status = 400;
    throw error;
  }
  if (!["individual", "company"].includes(String(businessType))) {
    const error = new Error("Unsupported provider business type.");
    error.code = "invalid_business_type";
    error.status = 400;
    throw error;
  }
  const ref = String(providerRef || "").trim();
  if (!ref) throw new Error("A provider reference is required.");

  return stripeV2Request(env.STRIPE_SECRET_KEY, "/v2/core/accounts", {
    method: "POST",
    idempotencyKey: "fiiviu-connect-v2-provider-held-sct-v2-" + ref,
    body: {
      contact_email: cleanEmail,
      display_name: String(displayName || "").trim().slice(0, 100) || "FiiViu provider",
      identity: { country: "RO", entity_type: businessType },
      configuration: {
        merchant: {
          capabilities: {
            card_payments: { requested: true }
          }
        },
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { requested: true }
            }
          }
        }
      },
      // FiiViu provides the provider dashboard. `none` is required here
      // to retain Stripe-managed negative-balance liability while the
      // platform collects processing fees; Express requires both liabilities
      // to be assigned to the platform.
      dashboard: "none",
      defaults: {
        responsibilities: {
          // FiiViu pays processing fees; Stripe retains responsibility for
          // unrecoverable negative balances on provider Merchant accounts.
          fees_collector: "application",
          losses_collector: "stripe"
        }
      },
      metadata: {
        fiiviu_provider_ref: ref,
        fiiviu_account_role: "sct_settlement_merchant_recipient_v2",
        fiiviu_platform: "fiiviu"
      },
      include: ["configuration.merchant", "configuration.recipient", "identity", "requirements", "defaults"]
    }
  });
}

export function marketplaceMerchantStatus(account) {
  const cardPayments = account?.configuration?.merchant?.capabilities?.card_payments || {};
  const recipientBalance = account?.configuration?.recipient?.capabilities?.stripe_balance || {};
  const transfers = recipientBalance.stripe_transfers || {};
  const payouts = recipientBalance.payouts || {};
  const cardPaymentsActive = String(cardPayments.status || "") === "active";
  const transfersActive = String(transfers.status || "") === "active";
  const payoutsActive = String(payouts.status || "") === "active";
  const statuses = [cardPayments.status, transfers.status, payouts.status].map(value => String(value || ""));
  const details = [
    ...(Array.isArray(cardPayments.status_details) ? cardPayments.status_details : []),
    ...(Array.isArray(transfers.status_details) ? transfers.status_details : []),
    ...(Array.isArray(payouts.status_details) ? payouts.status_details : [])
  ];
  const restricted = statuses.some(status => ["restricted", "rejected", "unsupported"].includes(status)) ||
    details.some(item => /disabled|rejected|past_due|unsupported/i.test(String(item?.code || "")));
  return {
    cardPaymentsActive, transfersActive, payoutsActive,
    status: cardPaymentsActive && transfersActive && payoutsActive ? "verified" : restricted ? "restricted" : "pending",
    requirements: account?.requirements || {}
  };
}

export async function createMarketplaceRecipientAccount(env, {
  recipientRef, recipientKind, displayName, email, businessType
}) {
  const cleanEmail = String(email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const error = new Error("A valid contact email is required before Stripe onboarding.");
    error.code = "contact_email_required";
    error.status = 400;
    throw error;
  }
  if (!["individual", "company"].includes(String(businessType))) {
    const error = new Error("Unsupported recipient business type.");
    error.code = "invalid_business_type";
    error.status = 400;
    throw error;
  }

  return stripeV2Request(env.STRIPE_SECRET_KEY, "/v2/core/accounts", {
    method: "POST",
    idempotencyKey: "fiiviu-connect-v2-" + recipientKind + "-" + recipientRef,
    body: {
      contact_email: cleanEmail,
      display_name: String(displayName || "").trim().slice(0, 100) || "FiiViu recipient",
      identity: {
        country: "RO",
        entity_type: businessType
      },
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { requested: true }
            }
          }
        }
      },
      dashboard: "express",
      defaults: {
        responsibilities: {
          fees_collector: "application",
          losses_collector: "application"
        }
      },
      metadata: {
        fiiviu_recipient_ref: String(recipientRef),
        fiiviu_recipient_kind: String(recipientKind),
        fiiviu_platform: "fiiviu"
      },
      include: ["configuration.recipient", "identity", "requirements", "defaults"]
    }
  });
}

export async function createMarketplaceRecipientAccountLink(env, accountId, refreshUrl, returnUrl) {
  return stripeV2Request(env.STRIPE_SECRET_KEY, "/v2/core/account_links", {
    method: "POST",
    body: {
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          refresh_url: refreshUrl,
          return_url: returnUrl
        }
      }
    }
  });
}

export async function retrieveMarketplaceRecipientAccount(env, accountId) {
  const query = new URLSearchParams();
  ["configuration.recipient", "requirements", "identity", "defaults"].forEach((value, index) => {
    query.set("include[" + index + "]", value);
  });
  return stripeV2Request(
    env.STRIPE_SECRET_KEY,
    "/v2/core/accounts/" + encodeURIComponent(accountId) + "?" + query.toString()
  );
}

export function marketplaceRecipientStatus(account) {
  const capabilities = account?.configuration?.recipient?.capabilities?.stripe_balance || {};
  const transfers = capabilities.stripe_transfers || {};
  const payouts = capabilities.payouts || {};
  const transfersActive = String(transfers.status || "") === "active";
  const payoutsActive = String(payouts.status || "") === "active";
  const requirements = account?.requirements || {};
  const capabilityStatuses = [String(transfers.status || ""), String(payouts.status || "")];
  const statusDetails = [
    ...(Array.isArray(transfers.status_details) ? transfers.status_details : []),
    ...(Array.isArray(payouts.status_details) ? payouts.status_details : [])
  ];
  const restricted = capabilityStatuses.some(status => ["restricted", "rejected", "unsupported"].includes(status)) ||
    statusDetails.some(item => /disabled|rejected|past_due|unsupported/i.test(String(item?.code || "")));
  return {
    transfersActive,
    payoutsActive,
    status: transfersActive && payoutsActive ? "verified" : restricted ? "restricted" : "pending",
    requirements
  };
}


export function isStripeModeConsistent(env) {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  const mode = String(env?.STRIPE_MODE || "").trim().toLowerCase();
  return (secret.startsWith("sk_test_") && mode === "test") ||
    (secret.startsWith("sk_live_") && mode === "live");
}

export function isConnectPayoutExecutionAllowed(env) {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  if (!isStripeModeConsistent(env)) return false;
  return secret.startsWith("sk_test_") ||
    String(env?.STRIPE_CONNECT_PAYOUTS_ENABLED || "").trim().toLowerCase() === "true";
}


export function isStripeCheckoutExecutionAllowed(env) {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  if (!isStripeModeConsistent(env)) return false;
  if (secret.startsWith("sk_test_")) return true;
  return String(env?.STRIPE_LIVE_CHECKOUT_ENABLED || "").trim().toLowerCase() === "true" &&
    String(env?.STRIPE_CONNECT_PAYOUTS_ENABLED || "").trim().toLowerCase() === "true";
}


/**
 * Creates a short-lived Connect AccountSession for provider-owned Merchant
 * accounts. Stripe-managed negative-balance responsibility requires the
 * platform to expose onboarding, account management and notification banner.
 */
export async function createMarketplaceMerchantAccountSession(env, accountId) {
  const id = String(accountId || "").trim();
  if (!/^acct_[A-Za-z0-9]+$/.test(id)) {
    const error = new Error("A valid provider Merchant account is required.");
    error.code = "invalid_merchant_account";
    error.status = 400;
    throw error;
  }
  const body = new URLSearchParams({
    account: id,
    "components[account_onboarding][enabled]": "true",
    "components[account_management][enabled]": "true",
    "components[notification_banner][enabled]": "true"
  });
  const response = await fetch(STRIPE_API_BASE + "/v1/account_sessions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.STRIPE_SECRET_KEY,
      "Stripe-Version": STRIPE_V2_API_VERSION,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "Stripe AccountSession request failed.");
    error.code = String(payload?.error?.code || "");
    error.status = response.status;
    throw error;
  }
  return payload;
}

export async function retrieveMarketplaceMerchantAccount(env, accountId) {
  const query = new URLSearchParams();
  ["configuration.merchant", "configuration.recipient", "requirements", "identity", "defaults"].forEach((value, index) => {
    query.set("include[" + index + "]", value);
  });
  return stripeV2Request(
    env.STRIPE_SECRET_KEY,
    "/v2/core/accounts/" + encodeURIComponent(accountId) + "?" + query.toString()
  );
}
