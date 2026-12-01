// 中継（Cloudflare Workers）の URL。デプロイ後に表示された URL に書き換える
window.APP_CONFIG = {
  API_BASE: ['localhost', '127.0.0.1'].includes(location.hostname)
    ? 'http://localhost:8787'
    : 'https://family-chat-api.chataiteel.workers.dev',
};
