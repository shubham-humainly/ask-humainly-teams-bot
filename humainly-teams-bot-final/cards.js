const { CardFactory } = require('botbuilder');

const BASE_URL = process.env.HUMAINLY_APP_URL || 'https://app.staging.humainlyprm.com';

// Main entry — builds one or more Adaptive Cards from markdown text
function buildCards(question, markdownText) {

  const chartData = tryParseChart(markdownText);
  if (chartData) {
    console.log('[Cards] Detected bar chart data, building chart card');
    return [makeCard([
      { type: 'TextBlock', text: 'Ask Humainly', size: 'Small', weight: 'Bolder', color: 'Accent', spacing: 'None' },
      { type: 'TextBlock', text: question, size: 'Medium', weight: 'Bolder', wrap: true, spacing: 'Small' },
      { type: 'TextBlock', text: '─────────────────', isSubtle: true, size: 'Small', spacing: 'Small' },
      ...buildBarChartBlocks(chartData),
    ], true)];
  }

  const blocks   = parseMarkdown(markdownText);
  const sections = splitIntoSections(blocks);
  const cards    = [];

  // First card includes the question header
  const firstBody = [
    {
      type:    'TextBlock',
      text:    'Ask Humainly',
      size:    'Small',
      weight:  'Bolder',
      color:   'Accent',
      spacing: 'None',
    },
    {
      type:    'TextBlock',
      text:    question,
      size:    'Medium',
      weight:  'Bolder',
      wrap:    true,
      spacing: 'Small',
    },
    { type: 'TextBlock', text: '─────────────────', isSubtle: true, size: 'Small', spacing: 'Small' },
    ...sections[0],
  ];
  cards.push(makeCard(firstBody, true));

  for (let i = 1; i < sections.length; i++) {
    cards.push(makeCard(sections[i], false));
  }

  return cards;
}

function makeCard(body, withActions) {
  const card = {
    type:    'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body,
  };

  if (withActions) {
    card.actions = [
      { type: 'Action.Submit', title: '+ New Chat',  data: { action: 'new_chat' } },
      { type: 'Action.Submit', title: '📋 History',  data: { action: 'show_history' } },
      { type: 'Action.OpenUrl', title: '↗ Open app', url: BASE_URL },
    ];
  }

  return CardFactory.adaptiveCard(card);
}

// Sign-in card shown on first use
function buildSignInCard(userId) {
  return CardFactory.adaptiveCard({
    type:    'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    body: [
      {
        type: 'ColumnSet',
        columns: [
          {
            type: 'Column', width: 'auto',
            items: [{ type: 'TextBlock', text: '🔒', size: 'Large' }],
          },
          {
            type: 'Column', width: 'stretch',
            items: [
              { type: 'TextBlock', text: 'Sign in to Ask Humainly', weight: 'Bolder', size: 'Medium' },
              { type: 'TextBlock', text: 'Enter your Humainly credentials', isSubtle: true, size: 'Small', spacing: 'None' },
            ],
          },
        ],
      },
      {
        type:        'Input.Text',
        id:          'email',
        placeholder: 'Email address',
        style:       'Email',
        spacing:     'Medium',
      },
      {
        type:        'Input.Text',
        id:          'password',
        placeholder: 'Password',
        style:       'Password',   // ← masks the password
        spacing:     'Small',
      },
    ],
    actions: [
      {
        type:  'Action.Submit',
        title: 'Sign in',
        data:  { action: 'login', teams_user_id: userId },
      },
    ],
  });
}

// History card
function buildHistoryCard(active, history) {
  const body = [
    { type: 'TextBlock', text: 'Your conversations', weight: 'Bolder', size: 'Medium' },
  ];

  if (active) {
    body.push({ type: 'TextBlock', text: 'Active now', weight: 'Bolder', size: 'Small', color: 'Accent', spacing: 'Medium' });
    body.push(convRow(active, true));
  }

  if (history.length > 0) {
    body.push({ type: 'TextBlock', text: 'Earlier', weight: 'Bolder', size: 'Small', spacing: 'Medium', isSubtle: true });
    history.slice(0, 8).forEach(c => body.push(convRow(c, false)));
  }

  return CardFactory.adaptiveCard({
    type: 'AdaptiveCard', version: '1.4',
    body,
    actions: [{ type: 'Action.Submit', title: '+ Start new conversation', data: { action: 'new_chat' } }],
  });
}

function convRow(conv, isActive) {
  return {
    type:          'ColumnSet',
    separator:     !isActive,
    selectAction:  {
      type: 'Action.Submit',
      data: { action: 'resume_conversation', conversationId: conv.id, conversationTitle: conv.title },
    },
    columns: [
      {
        type: 'Column', width: 'stretch',
        items: [{ type: 'TextBlock', text: conv.title || 'Conversation', wrap: true, size: 'Small' }],
      },
      {
        type: 'Column', width: 'auto',
        items: [{ type: 'TextBlock', text: timeAgo(conv.lastActiveAt), isSubtle: true, size: 'Small' }],
      },
      {
        type: 'Column', width: 'auto',
        items: [{ type: 'TextBlock', text: '›', color: 'Accent', weight: 'Bolder' }],
      },
    ],
  };
}

function buildNewChatCard() {
  return CardFactory.adaptiveCard({
    type: 'AdaptiveCard', version: '1.4',
    body: [
      { type: 'TextBlock', text: '✓ New conversation started', weight: 'Bolder', color: 'Good' },
      { type: 'TextBlock', text: 'Ask your next question.', isSubtle: true, size: 'Small' },
    ],
  });
}

function buildResumeCard(title, success) {
  return CardFactory.adaptiveCard({
    type: 'AdaptiveCard', version: '1.4',
    body: [
      {
        type:    'TextBlock',
        text:    success ? `↩ Resumed: "${title}"` : 'Could not resume that conversation.',
        weight:  'Bolder',
        color:   success ? 'Accent' : 'Attention',
        wrap:    true,
      },
      {
        type:     'TextBlock',
        text:     success ? 'Ask a follow-up or continue where you left off.' : 'Starting a fresh conversation.',
        isSubtle: true,
        size:     'Small',
        wrap:     true,
      },
    ],
  });
}

function buildErrorCard(message) {
  return CardFactory.adaptiveCard({
    type: 'AdaptiveCard', version: '1.4',
    body: [
      { type: 'TextBlock', text: '⚠ Something went wrong', weight: 'Bolder', color: 'Attention' },
      { type: 'TextBlock', text: message || 'Please try again.', wrap: true, size: 'Small', isSubtle: true },
    ],
    actions: [{ type: 'Action.Submit', title: '↩ Try again', data: { action: 'retry' } }],
  });
}

// ── Markdown parser ──────────────────────────────────────────────────────────

function parseMarkdown(text) {
  const lines  = text.split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Detect markdown table
    if (line.startsWith('|') && i + 1 < lines.length && /^\|[-\s|]+\|$/.test(lines[i + 1])) {
      const tableLines = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      buildTableBlocks(tableLines).forEach(b => blocks.push(b));
      continue;
    }

    const block = lineToBlock(line);
    if (block) blocks.push(block);
    i++;
  }

  return blocks;
}



function lineToBlock(line) {
  if (line.startsWith('## '))  return { _newSection: true, type: 'TextBlock', text: strip(line.replace('## ', '')), weight: 'Bolder', size: 'Large', wrap: true, color: 'Accent', spacing: 'Medium' };
  if (line.startsWith('### ')) return { type: 'TextBlock', text: strip(line.replace('### ', '')), weight: 'Bolder', size: 'Medium', wrap: true, spacing: 'Small' };
  if (line.trim() === '---')   return { type: 'TextBlock', text: '─────────────────', isSubtle: true, size: 'Small', spacing: 'Small' };
  if (line.startsWith('> '))   return { type: 'TextBlock', text: strip(line.replace('> ', '')), wrap: true, isSubtle: true, size: 'Small', spacing: 'Small' };
  if (!line.trim()) return null;

  // ── KEY CHANGE: pass ** markers as-is to TextBlock ──
  // Teams renders **text** as bold natively — no RichTextBlock needed
  return {
    type:    'TextBlock',
    text:    line
               .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),  // only strip links
    wrap:    true,
    spacing: 'Small',
  };
}

// Split blocks into card sections — new section at each ## heading
function splitIntoSections(blocks) {
  const sections = [[]];
  for (const block of blocks) {
    if (block._newSection && sections[sections.length - 1].length > 0) {
      sections.push([]);
    }
    const clean = { ...block };
    delete clean._newSection;
    sections[sections.length - 1].push(clean);
  }
  return sections.filter(s => s.length > 0);
}

// Build clickable deal rows from markdown table
function buildTableBlocks(tableLines) {
  const headers = tableLines[0].split('|').map(h => h.trim()).filter(Boolean);
  const rows    = tableLines.slice(2)
    .map(r => r.split('|').map(c => c.trim()).filter(Boolean))
    .filter(r => r.length > 0);

  if (rows.length === 0) return [];

  const items = rows.map((row, idx) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] || ''; });

    // Extract deal name + URL from first column markdown link
    const firstCol   = obj[headers[0]] || '';
    const linkMatch  = firstCol.match(/\[([^\]]+)\]\(([^)]+)\)/);
    const dealName   = linkMatch ? linkMatch[1] : strip(firstCol);
    const dealPath   = linkMatch ? linkMatch[2] : null;
    const dealUrl    = dealPath
      ? (dealPath.startsWith('http') ? dealPath : `${BASE_URL}${dealPath}`)
      : null;

    const facts = headers.slice(1).map(h => ({ title: h, value: strip(obj[h] || '') }));

    const container = {
      type:      'Container',
      separator: idx > 0,
      items: [{
        type: 'ColumnSet',
        columns: [
          {
            type: 'Column', width: 'stretch',
            items: [
              { type: 'TextBlock', text: dealName, weight: 'Bolder', wrap: true },
              { type: 'FactSet',   facts, spacing: 'Small' },
            ],
          },
          ...(dealUrl ? [{
            type: 'Column', width: 'auto',
            verticalContentAlignment: 'Center',
            items: [{ type: 'TextBlock', text: '›', size: 'ExtraLarge', color: 'Accent', weight: 'Bolder' }],
          }] : []),
        ],
      }],
    };

    if (dealUrl) container.selectAction = { type: 'Action.OpenUrl', url: dealUrl };
    return container;
  });

  return [{ type: 'Container', style: 'emphasis', items }];
}

//chart block code reference: https://adaptivecards.io/explorer/Chart.html
// ── Try to parse the response as a chart JSON object ─────────────────────────
function tryParseChart(text) {
  if (!text) return null;
  const trimmed = text.trim();

  // Case 1 — entire response is a JSON object
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      // Match any JSON that has "type" and "data" array — regardless of other fields
      if (parsed.data && Array.isArray(parsed.data) && parsed.data.length > 0) {
        return parsed; // ← removed the strict type === 'bar' check
      }
    } catch {}
  }

  // Case 2 — JSON embedded inside markdown text
  const jsonMatch = trimmed.match(/\{[\s\S]*?"data"\s*:\s*\[[\s\S]*?\]\s*[\s\S]*?\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.data && Array.isArray(parsed.data) && parsed.data.length > 0) {
        return parsed;
      }
    } catch {}
  }

  return null;
}

// ── Build bar chart using Adaptive Card ColumnSet bars ───────────────────────
function buildBarChartBlocks(chartData) {
  const items    = chartData.data  || [];
  const title    = chartData.title || chartData.label || null;
  const maxValue = Math.max(...items.map(i => Number(i.value) || 0));

  if (items.length === 0) {
    return [{ type: 'TextBlock', text: 'No chart data available.', isSubtle: true }];
  }

  const blocks = [];

  if (title) {
    blocks.push({ type: 'TextBlock', text: title, weight: 'Bolder', size: 'Medium', spacing: 'Small' });
  }

  items.forEach((item, idx) => {
    const name    = item.name  || item.label || `Item ${idx + 1}`;
    const value   = Number(item.value) || 0;
    const pct     = maxValue > 0 ? Math.round((value / maxValue) * 100) : 0;
    const barPct  = Math.max(pct, 3); // minimum 3% so bar always shows
    const display = formatValue(value);

    blocks.push({
      type:      'Container',
      spacing:   idx === 0 ? 'Medium' : 'Small',
      separator: idx > 0,
      items: [
        // Name + value on same row
        {
          type: 'ColumnSet', spacing: 'None',
          columns: [
            { type: 'Column', width: 'stretch', items: [{ type: 'TextBlock', text: strip(name), size: 'Small', wrap: true, spacing: 'None' }] },
            { type: 'Column', width: 'auto',    items: [{ type: 'TextBlock', text: display, size: 'Small', weight: 'Bolder', color: 'Accent', spacing: 'None' }] },
          ],
        },
        // Bar — filled column + empty spacer
        {
          type: 'ColumnSet', spacing: 'None',
          columns: [
            { type: 'Column', width: String(barPct), style: 'accent', bleed: false, items: [{ type: 'TextBlock', text: ' ', spacing: 'None' }] },
            ...(barPct < 100 ? [{ type: 'Column', width: String(100 - barPct), items: [{ type: 'TextBlock', text: ' ', spacing: 'None' }] }] : []),
          ],
        },
      ],
    });
  });

  return blocks;
}

// Format number — $2.7K, $1.2M or plain
function formatValue(value) {
  if (typeof value !== 'number') return String(value);
  if (value >= 1000000) return `$${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000)    return `$${(value / 1000).toFixed(1)}K`;
  return String(value);
}

// strip is now only used for headings and table cells — not body text
function strip(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')           // bold → plain (headings don't need bold)
    .replace(/\*(.*?)\*/g, '$1')               // italic → plain
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // links → label
}

function timeAgo(ts) {
  const diff  = Date.now() - ts;
  const mins  = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (mins  <  1) return 'just now';
  if (mins  < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

module.exports = {
  buildCards,
  buildSignInCard,
  buildHistoryCard,
  buildNewChatCard,
  buildResumeCard,
  buildErrorCard,
};
