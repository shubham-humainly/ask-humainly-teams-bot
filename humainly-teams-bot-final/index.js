require('dotenv').config();
const express = require('express');
const fetch   = require('node-fetch');
const {
  CloudAdapter,
  ConfigurationServiceClientCredentialFactory,
  createBotFrameworkAuthenticationFromConfiguration,
} = require('botbuilder');
const { HumainlyBot, getConversationRef } = require('./bot');
const tokenStore = require('./tokenStore');

const app = express();
app.use(express.json());

// ── CloudAdapter — SingleTenant ───────────────────────────────────────────────
const credentialsFactory = new ConfigurationServiceClientCredentialFactory({
  MicrosoftAppId:       process.env.MICROSOFT_APP_ID,
  MicrosoftAppPassword: process.env.MICROSOFT_APP_PASSWORD,
  MicrosoftAppType:     process.env.MicrosoftAppType || 'SingleTenant',
  MicrosoftAppTenantId: process.env.MicrosoftAppTenantId || process.env.MICROSOFT_APP_TENANT_ID,
});

const botFrameworkAuthentication = createBotFrameworkAuthenticationFromConfiguration(
  null,
  credentialsFactory
);

const adapter = new CloudAdapter(botFrameworkAuthentication);

adapter.onTurnError = async (ctx, error) => {
  console.error('[Adapter] Error:', error.message);
  try {
    await ctx.sendActivity('An error occurred. Please try again.');
  } catch (e) {
    console.error('[Adapter] Could not send error:', e.message);
  }
};

const bot = new HumainlyBot();

// ── Teams message endpoint ────────────────────────────────────────────────────
app.post('/api/messages', async (req, res) => {
  await adapter.process(req, res, async (ctx) => {
    await bot.run(ctx);
  });
});

// ── Auth callback — Microsoft redirects here after user signs in ──────────────
// 1. Receives auth code from Microsoft
// 2. Exchanges code for access token (contains oid, tid, email)
// 3. Stores token for the Teams user
// 4. Sends proactive "Signed in" message to Teams
app.get('/auth/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const teamsUserId = state; // we passed userId as state param

  console.log(`[Auth] Callback received for Teams user: ${teamsUserId}`);

  if (error) {
    console.error(`[Auth] Error from Microsoft:`, error, req.query.error_description);
    return res.send(errorPage('Sign-in was cancelled or failed. Close this window and try again in Teams.'));
  }

  if (!code || !teamsUserId) {
    console.error(`[Auth] Missing code or state`);
    return res.status(400).send(errorPage('Missing parameters. Close this window and try again.'));
  }

  try {
    // Exchange auth code for tokens
    const botUrl     = process.env.BOT_URL || 'http://localhost:3978';
    const ssoAppId   = process.env.SSO_APP_ID;
    const ssoSecret  = process.env.SSO_APP_SECRET;
    const tenantId   = process.env.MicrosoftAppTenantId || process.env.MICROSOFT_APP_TENANT_ID || 'common';

    console.log(`[Auth] Exchanging auth code for token...`);

    const tokenResponse = await fetch(
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id:     ssoAppId,
          client_secret: ssoSecret,
          code:          code,
          redirect_uri:  `${botUrl}/auth/callback`,
          grant_type:    'authorization_code',
          scope:         'openid profile email User.Read',
        }).toString(),
      }
    );

    if (!tokenResponse.ok) {
      const errBody = await tokenResponse.text();
      console.error(`[Auth] Token exchange failed ${tokenResponse.status}:`, errBody);
      return res.send(errorPage('Sign-in failed. Close this window and try again in Teams.'));
    }

    const tokens = await tokenResponse.json();
    console.log(`[Auth] Token received ✓ for Teams user ${teamsUserId}`);

    // Store the access token for this Teams user
    const expiresIn = tokens.expires_in || 3600;
    tokenStore.set(teamsUserId, tokens.access_token, null, expiresIn);

    // Send proactive message to Teams saying "Signed in"
    await sendProactiveSignedIn(teamsUserId);

    // Show success page and auto-close
    res.send(successPage());

  } catch (err) {
    console.error(`[Auth] Callback error:`, err.message);
    res.send(errorPage('Something went wrong. Close this window and try again.'));
  }
});

// ── Send proactive "Signed in" message to Teams ──────────────────────────────
async function sendProactiveSignedIn(teamsUserId) {
  const convData = getConversationRef(teamsUserId);
  if (!convData) {
    console.log(`[Auth] No conversation reference for ${teamsUserId} — can't send proactive message`);
    return;
  }

  try {
    const { ref } = convData;
    await adapter.continueConversationAsync(
      process.env.MICROSOFT_APP_ID,
      ref,
      async (ctx) => {
        const { CardFactory } = require('botbuilder');
        await ctx.sendActivity({
          attachments: [CardFactory.adaptiveCard({
            type: 'AdaptiveCard', version: '1.4',
            body: [
              { type: 'TextBlock', text: '✓ Signed in successfully', weight: 'Bolder', color: 'Good', size: 'Medium' },
              { type: 'TextBlock', text: 'Ask me anything about your pipeline.', isSubtle: true, size: 'Small' },
            ],
          })],
        });
      }
    );
    console.log(`[Auth] Proactive "Signed in" message sent to ${teamsUserId}`);
  } catch (err) {
    console.error(`[Auth] Proactive message failed:`, err.message);
  }
}

// ── HTML pages ────────────────────────────────────────────────────────────────
function successPage() {
  return `
    <html><head><title>Signed in</title></head>
    <body style="font-family:-apple-system,sans-serif;text-align:center;padding:60px 20px;color:#1A1A1A">
      <div style="font-size:48px;margin-bottom:16px">✓</div>
      <h2 style="margin:0 0 8px;font-weight:500">You're signed in!</h2>
      <p style="color:#666;margin:0">Go back to Teams. This window will close automatically.</p>
      <script>setTimeout(() => window.close(), 2000);</script>
    </body></html>
  `;
}

function errorPage(message) {
  return `
    <html><head><title>Sign-in failed</title></head>
    <body style="font-family:-apple-system,sans-serif;text-align:center;padding:60px 20px;color:#1A1A1A">
      <div style="font-size:48px;margin-bottom:16px">✗</div>
      <h2 style="margin:0 0 8px;font-weight:500;color:#A32D2D">Sign-in failed</h2>
      <p style="color:#666;margin:0">${message}</p>
    </body></html>
  `;
}

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (_, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

// ── Start server ──────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3978;
app.listen(PORT, () => {
  console.log(`\n🤖 Ask Humainly Bot running on port ${PORT}`);
  console.log(`   Health:   http://localhost:${PORT}/health`);
  console.log(`   Messages: http://localhost:${PORT}/api/messages`);
  console.log(`   Auth:     http://localhost:${PORT}/auth/callback\n`);
});