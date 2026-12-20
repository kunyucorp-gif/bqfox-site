/**
 * bqfox 網域統一：bqfox.com、http:// 一律 301 到 https://www.bqfox.com（2026-12-20）
 * 其餘請求交給靜態資產（含根目錄 _redirects 的 301）。
 * 只處理 bqfox.com 網域；workers.dev 預覽網址不轉。
 */
const CANONICAL_HOST = 'www.bqfox.com';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isBqfox = url.hostname === 'bqfox.com' || url.hostname === CANONICAL_HOST;
    if (isBqfox && (url.hostname !== CANONICAL_HOST || url.protocol !== 'https:')) {
      url.hostname = CANONICAL_HOST;
      url.protocol = 'https:';
      url.port = '';
      return Response.redirect(url.toString(), 301);
    }
    return env.ASSETS.fetch(request);
  },
};
