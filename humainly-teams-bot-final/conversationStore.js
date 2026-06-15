// Manages conversation IDs and history per user
// Shape: { active: {...}, history: [...] }
const store = new Map();

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes idle = new conversation

const conversationStore = {

  // Called before every API request — returns conversation_id to send
  getOrCreate: (userId, userMessage) => {
    const data = store.get(userId) || { active: null, history: [] };
    const now  = Date.now();

    // If active conversation has gone idle, archive it
    if (data.active) {
      const idle = now - data.active.lastActiveAt;
      if (idle > IDLE_TIMEOUT_MS) {
        data.history.unshift(data.active);
        data.active = null;
        console.log(`[ConvStore] Idle timeout — archived conversation for ${userId}`);
      }
    }

    // Start new conversation if none active
    if (!data.active) {
      data.active = {
        id:           generateId(),
        title:        truncate(userMessage, 40),
        startedAt:    now,
        lastActiveAt: now,
        messageCount: 0,
      };
      console.log(`[ConvStore] New conversation ${data.active.id} for ${userId}`);
    }

    // Update activity
    data.active.lastActiveAt = now;
    data.active.messageCount++;

    // Keep only last 10 in history
    data.history = data.history.slice(0, 10);
    store.set(userId, data);

    return data.active.id;
  },

  // User clicked "New Chat"
  startNew: (userId) => {
    const data = store.get(userId) || { active: null, history: [] };
    if (data.active) data.history.unshift(data.active);
    data.active = null;
    data.history = data.history.slice(0, 10);
    store.set(userId, data);
    console.log(`[ConvStore] New chat started for ${userId}`);
  },

  // User clicked a history item
  resume: (userId, conversationId) => {
    const data = store.get(userId);
    if (!data) return false;
    const target = data.history.find(c => c.id === conversationId);
    if (!target) return false;
    if (data.active) data.history.unshift(data.active);
    data.history    = data.history.filter(c => c.id !== conversationId);
    data.active     = { ...target, lastActiveAt: Date.now() };
    store.set(userId, data);
    console.log(`[ConvStore] Resumed conversation ${conversationId} for ${userId}`);
    return true;
  },

  getHistory: (userId) => {
    return store.get(userId) || { active: null, history: [] };
  },
};

function generateId() {
  return `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function truncate(str, n) {
  return str && str.length > n ? str.slice(0, n) + '...' : str;
}

module.exports = conversationStore;
