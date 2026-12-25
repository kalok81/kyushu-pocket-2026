  // ---- Kit: the site's shared UI building blocks. Every helper returns an HTML string, so the trip pages
  // (app.js) and the together pages (together.js) render buttons, chips, menus and sheets the same way. ----
  const $ = (s) => document.querySelector(s);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  // Message for a failed Cloud Function call: distinguish expired sign-in, blocked reCAPTCHA script, App Check throttle,
  // and the function's own (Chinese) message; fall back when the server could not be reached.
  const fnError = (e, fallback) => {
    const msg = String(e?.message || "");
    const ac = String(e?.appCheckReason || e?.code || msg);
    if (e?.code === "functions/unauthenticated" && msg && !/^[a-z -]+$/i.test(msg)) {
      return `${msg.replace(/\s*\[\d+\]$/, "")}（請重新登入後再試）`;
    }
    if (e?.appCheckReason === "script-blocked") {
      return "未能載入安全驗證元件（可能被廣告攔截器、VPN 或私密轉送阻擋），請關閉後重新整理，或用另一個瀏覽器。";
    }
    if (/throttled/i.test(ac)) {
      return "這部手機的安全驗證暫時冷卻中，請清除本網站資料後重試，或用另一個瀏覽器。";
    }
    if (e?.code === "functions/unauthenticated" || /appCheck/i.test(ac)) {
      return "這部手機未能通過安全驗證，地圖及 AI 功能暫時不能使用；請關閉 VPN／私密轉送／廣告攔截器後再試，或用另一個瀏覽器。";
    }
    // the function's own (Chinese) message; a bare SDK code such as "internal" means the server could not be reached
    return String(e?.code || "").startsWith("functions/") && msg && !/^[a-z-]+$/.test(msg)
      ? msg.replace(/\s*\[\d+\]$/, "")
      : `${fallback}（伺服器未能處理請求）`;
  };
  // A Google Maps link (share links and google.*/maps pages) as an https address, or "". Browsers may copy it without
  // https:// (google.com/maps?q=…).
  const mapsLink = (t) => {
    const url = String(t ?? "").trim().replace(/^(https?:\/\/)?/i, "https://");
    return /^https:\/\/(share\.google\/|maps\.app\.goo\.gl\/|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)\S*$/i.test(url) ? url : "";
  };
  const isMapsLink = (t) => !!mapsLink(t);
  // {"data-x": 1, hidden: true, title: null} → ' data-x="1" hidden' (null, undefined and false are left out).
  const attrs = (o = {}) =>
    Object.entries(o)
      .filter(([, v]) => v != null && v !== false)
      .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
      .join("");
