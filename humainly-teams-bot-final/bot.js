const { ActivityHandler, CardFactory } = require('botbuilder');
const { askHumainly } = require('./api');
const tokenStore         = require('./tokenStore');
const conversationStore  = require('./conversationStore');
const {
  buildCards,
  buildHistoryCard,
  buildNewChatCard,
  buildResumeCard,
  buildErrorCard,
} = require('./cards');

// Store conversation references for proactive messaging after sign-in
const conversationRefs = new Map();

class HumainlyBot extends ActivityHandler {
  constructor() {
    super();

    this.onMessage(async (ctx, next) => {
      const userId      = ctx.activity.from.id;
      const userMessage = ctx.activity.text?.trim();
      const value       = ctx.activity.value;

      // Save conversation reference for proactive messaging
      conversationRefs.set(userId, {
       ref: JSON.parse(JSON.stringify({
  activityId:   ctx.activity.id,
  user:         ctx.activity.from,
  bot:          ctx.activity.recipient,
  conversation: ctx.activity.conversation,
  channelId:    ctx.activity.channelId,
  serviceUrl:   ctx.activity.serviceUrl,
})),
        adapter: ctx.adapter,
      });

      // ── Button action handlers ────────────────────────────────────────────
      if (value?.action === 'new_chat') {
        conversationStore.startNew(userId);
        await ctx.sendActivity({ attachments: [buildNewChatCard()] });
        return await next();
      }

      if (value?.action === 'show_history') {
        const { active, history } = conversationStore.getHistory(userId);
        await ctx.sendActivity({ attachments: [buildHistoryCard(active, history)] });
        return await next();
      }

      if (value?.action === 'resume_conversation') {
        const resumed = conversationStore.resume(userId, value.conversationId);
        await ctx.sendActivity({ attachments: [buildResumeCard(value.conversationTitle, resumed)] });
        return await next();
      }

      if (value?.action === 'retry') {
        await sendSignInCard(ctx);
        return await next();
      }

      // ── Auth check ────────────────────────────────────────────────────────
      let token = await tokenStore.getValidToken(userId);

      if (!token) {
        await sendSignInCard(ctx);
        return await next();
      }

      // ── Main message flow ─────────────────────────────────────────────────
      if (!userMessage) return await next();

      await ctx.sendActivity({ type: 'typing' });

      const conversationId = conversationStore.getOrCreate(userId, userMessage);

      try {
        const answer = await askHumainly(userMessage, token, conversationId);
        console.log(`[Bot] Response for ${userId}:`, answer?.slice(0, 100));

        if (!answer) {
          await ctx.sendActivity({ attachments: [buildErrorCard('No response received.')] });
          return await next();
        }

        const cards = buildCards(userMessage, answer);
        for (const card of cards) {
          await ctx.sendActivity({ attachments: [card] });
        }

      } catch (err) {
        console.error('[Bot] API error:', err.message);
        if (err.status === 401) {
          tokenStore.delete(userId);
          await sendSignInCard(ctx, 'Your session expired. Please sign in again.');
        } else if (err.status === 429) {
          await ctx.sendActivity({ attachments: [buildErrorCard('Too many requests. Please wait and try again.')] });
        } else {
          await ctx.sendActivity({ attachments: [buildErrorCard('Something went wrong. Please try again.')] });
        }
      }

      await next();
    });

    // Handle signin/tokenExchange — just return OK to prevent "Something went wrong"
    this.onEvent(async (ctx, next) => {
      if (ctx.activity.name === 'signin/verifyState' || ctx.activity.name === 'signin/tokenExchange') {
        console.log(`[Bot] Sign-in event: ${ctx.activity.name} — handled`);
      }
      await next();
    });

    // ── Welcome message ───────────────────────────────────────────────────────
    this.onMembersAdded(async (ctx, next) => {
      for (const member of ctx.activity.membersAdded) {
        if (member.id !== ctx.activity.recipient.id) {
          conversationRefs.set(member.id, {
           ref: JSON.parse(JSON.stringify({
  activityId:   ctx.activity.id,
  user:         ctx.activity.from,
  bot:          ctx.activity.recipient,
  conversation: ctx.activity.conversation,
  channelId:    ctx.activity.channelId,
  serviceUrl:   ctx.activity.serviceUrl,
})),
            adapter: ctx.adapter,
          });
          await sendSignInCard(ctx, 'Welcome to Ask Humainly! Sign in to get started.');
        }
      }
      await next();
    });
  }

  // Suppress "Something went wrong" on OAuthCard
  async onSignInInvoke(ctx) {
    console.log(`[Bot] onSignInInvoke — suppressed`);
  }
}

// ── Send sign-in card ─────────────────────────────────────────────────────────
// Opens Microsoft login directly → redirects to our /auth/callback
async function sendSignInCard(ctx, text = 'Sign in to use Ask Humainly.') {
  const userId = ctx.activity.from.id;
  const botUrl = process.env.BOT_URL || 'http://localhost:3978';
  const ssoAppId = process.env.SSO_APP_ID;
  const tenantId = process.env.MicrosoftAppTenantId || process.env.MICROSOFT_APP_TENANT_ID || 'common';

  // Build Microsoft OAuth URL directly — no Bot Framework token service
  const redirectUri = encodeURIComponent(`${botUrl}/auth/callback`);
  const state       = encodeURIComponent(userId); // pass Teams userId through state
  const scopes      = encodeURIComponent('openid profile email User.Read');

  const signInUrl =
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize` +
    `?client_id=${ssoAppId}` +
    `&response_type=code` +
    `&redirect_uri=${redirectUri}` +
    `&scope=${scopes}` +
    `&state=${state}` +
    `&response_mode=query`;

  console.log(`[Bot] Sign-in URL built for ${userId}`);

  await ctx.sendActivity({
    text,
    attachments: [CardFactory.adaptiveCard({
      type: 'AdaptiveCard', version: '1.4',
      body: [
        { type: 'TextBlock', text: '🔒 Sign in to Ask Humainly', weight: 'Bolder', size: 'Medium' },
        { type: 'TextBlock', text: 'Click below to sign in with your Microsoft account. You only need to do this once.', wrap: true, size: 'Small', isSubtle: true },
      ],
      actions: [
        { type: 'Action.OpenUrl', title: 'Sign in with Microsoft', url: signInUrl },
      ],
    })],
  });
}

// ── Get conversation reference for proactive messaging ────────────────────────
function getConversationRef(userId) {
  return conversationRefs.get(userId) || null;
}

module.exports = { HumainlyBot, getConversationRef };