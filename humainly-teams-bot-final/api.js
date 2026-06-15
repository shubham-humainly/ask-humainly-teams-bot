const fetch = require('node-fetch');

async function askHumainly(message, accessToken, conversationId) {

  console.log('\n[API] ── Outgoing request ──────────────────────');
  console.log('[API] message:        ', message);
  console.log('[API] conversation_id:', conversationId || null);
  console.log('[API] token (first 20):', accessToken ? accessToken + '...' : 'MISSING');

  const response = await fetch(
    `${process.env.HUMAINLY_API_URL}/api/ask/`,
    {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Accept':        'text/event-stream',
        'Authorization': `Bearer ${accessToken}`,
        'Origin':        process.env.HUMAINLY_APP_URL,
      },
      body: JSON.stringify({
        message,
        conversation_id:  null,
        mode:            'balanced',
      }),
    }
  );

  console.log('[API] Response status:', response.status, response.statusText);
  console.log('[API] Content-Type:   ', response.headers.get('content-type'));

  if (!response.ok) {
    const errorBody = await response.text();
    console.error('[API] Error body:', errorBody);
    const err  = new Error(`Humainly API error: ${response.status}`);
    err.status = response.status;
    throw err;
  }

  return new Promise((resolve, reject) => {
    let fullText   = '';
    let chunkCount = 0;

    response.body.on('data', (chunk) => {
      chunkCount++;
      const raw = chunk.toString();

      // DEBUG: log first 3 raw chunks to see exact format
      if (chunkCount <= 3) {
        console.log(`[API] Raw chunk #${chunkCount}:`, JSON.stringify(raw));
      }

      const lines = raw.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // ── Handle standard SSE format: "data: {...}" ──
        if (trimmed.startsWith('data: ')) {
          const jsonStr = trimmed.slice(6).trim();
          if (jsonStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(jsonStr);
            if (parsed.token !== undefined) {
              fullText += parsed.token;
            } else {
              console.log('[API] Unexpected JSON shape:', JSON.stringify(parsed));
            }
          } catch {
            console.log('[API] Failed to parse data line:', JSON.stringify(jsonStr));
          }
          continue;
        }

        // ── Handle plain JSON lines (no "data: " prefix) ──
        if (trimmed.startsWith('{')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.token !== undefined) fullText += parsed.token;
          } catch {
            // not JSON
          }
          continue;
        }

        // ── Skip event: lines ──
        if (trimmed.startsWith('event:')) continue;
        if (trimmed.startsWith(':')) continue; // SSE comments/heartbeats
      }
    });

    response.body.on('end', () => {
      console.log(`[API] Stream ended. Chunks: ${chunkCount}, Length: ${fullText.length} chars`);
      console.log('[API] Preview:', fullText.slice(0, 100));
      resolve(fullText.trim());
    });

    response.body.on('error', (err) => {
      console.error('[API] Stream error:', err.message);
      reject(err);
    });
  });
}

async function loginWithCredentials(email, password) {
  const response = await fetch(
    `${process.env.HUMAINLY_API_URL}/api/auth/login`,
    {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept':       'application/json',
        'Origin':       process.env.HUMAINLY_APP_URL,
      },
      body: JSON.stringify({ email, password }),
    }
  );

  if (!response.ok) {
    const err    = new Error(`Login failed: ${response.status}`);
    err.status   = response.status;
    throw err;
  }

  const data = await response.json();

  // Your API returns access_token + refresh_token
  return {
    access_token:  data.access_token,
    refresh_token: data.refresh_token,
  };
}

module.exports = { askHumainly, loginWithCredentials };

