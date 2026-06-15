require('dotenv').config();
const fetch = require('node-fetch');

// In-memory store — replace with Redis for production
// Shape: { accessToken, ssoToken, expiresAt }
const store = new Map();

const tokenStore = {

  // Save tokens after SSO exchange
  set: (userId, accessToken, ssoToken, expiresIn) => {
    const expiresAt = Date.now() + ((parseInt(expiresIn) - 300) * 1000);
    store.set(userId, { accessToken, ssoToken, expiresAt });
    console.log(`[TokenStore] Saved tokens for user ${userId}`);
  },

  // Get a valid access token
  // If expired → re-exchange via /api/auth/channel/teams silently
  // ssoTokenGetter: function that returns fresh SSO token from Teams
  getValidToken: async (userId, ssoTokenGetter = null) => {
    console.log(`[TokenStore] Checking token for ${userId}`);
    const entry = store.get(userId);

    // No tokens — needs login
    if (!entry) {
      console.log(`[TokenStore] No tokens for ${userId} — needs login`);
      return null;
    }

    // Token still valid — return directly
    if (Date.now() < entry.expiresAt) {
      return entry.accessToken;
    }

    // ── Token expired ─────────────────────────────────────────────────────
    console.log(`[TokenStore] Token expired for ${userId}, re-exchanging silently...`);

    // Option 1: get fresh SSO token from Teams via ssoTokenGetter
    if (ssoTokenGetter) {
      const freshSSOToken = await ssoTokenGetter();
      console.log(`[TokenStore] freshSSOToken:`, freshSSOToken ? 'received' : 'null');

      if (!freshSSOToken) {
        // No fresh token available — clear entry and force re-login
        console.log(`[TokenStore] No SSO token available, clearing entry`);
        store.delete(userId);
        return null;
      }

      try {
        const tokens    = await callTeamsAuthEndpoint(freshSSOToken);
        const expiresAt = Date.now() + ((parseInt(tokens.expires_in || 3600) - 300) * 1000);
        store.set(userId, { accessToken: tokens.access_token, ssoToken: freshSSOToken, expiresAt });
        console.log(`[TokenStore] Silently re-exchanged SSO token for ${userId}`);
        return tokens.access_token;
      } catch (err) {
        console.log(`[TokenStore] SSO re-exchange failed: ${err.message}`);
        // Fallback — use SSO token directly until backend is ready
        const expiresAt = Date.now() + ((3600 - 300) * 1000);
        store.set(userId, { accessToken: freshSSOToken, ssoToken: freshSSOToken, expiresAt });
        console.log(`[TokenStore] Using SSO token directly as fallback`);
        return freshSSOToken;
      }
    }

    // Option 2: try stored SSO token if no getter provided
    if (entry.ssoToken) {
      console.log(`[TokenStore] Trying stored SSO token...`);
      try {
        const tokens    = await callTeamsAuthEndpoint(entry.ssoToken);
        const expiresAt = Date.now() + ((parseInt(tokens.expires_in || 3600) - 300) * 1000);
        store.set(userId, { accessToken: tokens.access_token, ssoToken: entry.ssoToken, expiresAt });
        console.log(`[TokenStore] Re-exchanged stored SSO token for ${userId}`);
        return tokens.access_token;
      } catch (err) {
        console.log(`[TokenStore] Stored SSO re-exchange failed: ${err.message}`);
      }
    }

    // All failed — clear and force re-login
    console.log(`[TokenStore] All options failed, clearing tokens`);
    store.delete(userId);
    return null;
  },

  // Exchange SSO token for Humainly JWT — called after OAuthCard sign-in
  exchangeSSOToken: async (userId, ssoToken) => {
    console.log(`[TokenStore] Exchanging SSO token for user ${userId}`);
    const tokens    = await callTeamsAuthEndpoint(ssoToken);
    const expiresAt = Date.now() + ((parseInt(tokens.expires_in || 3600) - 300) * 1000);
    store.set(userId, { accessToken: tokens.access_token, ssoToken, expiresAt });
    console.log(`[TokenStore] SSO exchange successful for ${userId}`);
    return tokens.access_token;
  },

  delete: (userId) => {
    store.delete(userId);
    console.log(`[TokenStore] Deleted tokens for ${userId}`);
  },

  has: (userId) => store.has(userId),
};

// ── POST /api/auth/channel/teams ──────────────────────────────────────────────
async function callTeamsAuthEndpoint(ssoToken) {
  console.log(`[TokenStore] Calling POST /api/auth/channel/teams`);
  const response = await fetch(
    `${process.env.HUMAINLY_API_URL}/api/auth/channel/teams`,
    {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept':       'application/json',
        'Origin':       process.env.HUMAINLY_APP_URL,
      },
      body: JSON.stringify({ token: ssoToken }),
    }
  );

  if (!response.ok) {
    const text = await response.text();
    console.error(`[TokenStore] /api/auth/channel/teams ${response.status}:`, text);
    const err  = new Error(`SSO auth failed: ${response.status}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  console.log(`[TokenStore] /api/auth/channel/teams success`);
  return data;
}

module.exports = tokenStore;