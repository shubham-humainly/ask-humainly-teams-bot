# Ask Humainly — Microsoft Teams Bot

Ask Humainly answers sales questions directly inside Microsoft Teams using Adaptive Cards.

## Project structure

```
humainly-teams-bot/
├── index.js              → Express server + auth callback route
├── bot.js                → Bot message handler + button actions
├── api.js                → Calls Ask Humainly REST API (SSE streaming)
├── tokenStore.js         → Per-user auth token storage + silent refresh
├── conversationStore.js  → Conversation history + idle timeout
├── cards.js              → Adaptive Card builders (answers, sign-in, history)
├── package.json
└── .env                  → Your credentials (never commit this)
```

## Setup

### 1. Install
```bash
npm install
```

### 2. Configure
```bash
cp .env.example .env
# Fill in your values in .env
```

Required values in `.env`:
```
MICROSOFT_APP_ID        — from Azure App registration
MICROSOFT_APP_PASSWORD  — Client Secret from Azure App registration
HUMAINLY_API_URL        — https://api.staging.humainlyprm.com
HUMAINLY_APP_URL        — https://app.staging.humainlyprm.com
BOT_URL                 — your deployed URL (or ngrok URL for local testing)
```

### 3. Run locally
```bash
# Terminal 1 — start bot
npm start

# Terminal 2 — expose via ngrok
ngrok http 3978
```

Paste the ngrok URL into Azure Bot → Configuration → Messaging endpoint:
```
https://abc123.ngrok-free.app/api/messages
```

### 4. Deploy to Azure
```bash
az webapp up \
  --name humainly-teams-bot \
  --resource-group humainly-teams-rg \
  --runtime "NODE:18-lts" \
  --sku F1
```

## Auth flow

1. User sends first message → bot shows sign-in card
2. User clicks "Sign in" → Humainly login page opens
3. User enters username + password → logs in
4. Backend redirects to `/auth/callback?access_token=...&refresh_token=...&teams_user_id=...`
5. Bot stores tokens → popup closes
6. All future messages use stored token silently
7. When access token expires → bot silently calls `/api/auth/token/refresh/` with refresh token
8. Only if refresh token also expires → sign-in card shown again

## Backend team requirement

Add ~10 lines to the existing login success handler:

```python
teams_user_id = request.query_params.get('teams_user_id')
redirect_uri  = request.query_params.get('redirect_uri')

if teams_user_id and redirect_uri:
    return RedirectResponse(
        url=f"{redirect_uri}?access_token={token}&refresh_token={refresh}&expires_in=3600&teams_user_id={teams_user_id}"
    )
```

## Teams app package

Create `teams-package/` folder with:
- `manifest.json` (replace YOUR-APP-ID with your Azure App ID)
- `color.png` (192x192)
- `outline.png` (32x32)

Then zip and upload to Teams:
```bash
cd teams-package
zip humainly-app.zip manifest.json color.png outline.png
```

Teams → Apps → Manage your apps → Upload a custom app → select zip
