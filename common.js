// Ortak yardımcılar
(function () {
  const cfg = window.APP_CONFIG || {};

  window.isConfigured = function () {
    return cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("PROJE-KODUNUZ") &&
           cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("BURAYA");
  };

  window.sb = window.isConfigured()
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  window.$ = (sel, root) => (root || document).querySelector(sel);

  window.escapeHtml = function (s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };

  // "5321234567" -> "0532 123 45 67"
  window.formatPhone = function (p) {
    const d = String(p || "").replace(/\D/g, "");
    if (d.length !== 10) return p || "";
    return "0" + d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6, 8) + " " + d.slice(8);
  };

  // "2026-12-21" -> "21 Aralık 2026 Pazartesi"
  window.formatDateTR = function (iso, withDay) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("tr-TR", {
      day: "numeric", month: "long", year: "numeric", weekday: withDay ? "long" : undefined,
    });
  };

  window.hhmm = (t) => (t ? String(t).slice(0, 5) : "");

  // Başlık (logo + kurum adı) doldurma
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-kurum-ust]").forEach((e) => (e.textContent = cfg.KURUM_UST || ""));
    document.querySelectorAll("[data-kurum-alt]").forEach((e) => (e.textContent = cfg.KURUM_ALT || ""));
    // Logo dosyası yoksa yer tutucuyu gizle
    document.querySelectorAll("img.logo").forEach((img) => {
      img.addEventListener("error", () => img.classList.add("logo-missing"));
    });
  });

  window.ISTANBUL_ILCELERI = [
    "Adalar", "Arnavutköy", "Ataşehir", "Avcılar", "Bağcılar", "Bahçelievler", "Bakırköy",
    "Başakşehir", "Bayrampaşa", "Beşiktaş", "Beykoz", "Beylikdüzü", "Beyoğlu", "Büyükçekmece",
    "Çatalca", "Çekmeköy", "Esenler", "Esenyurt", "Eyüpsultan", "Fatih", "Gaziosmanpaşa",
    "Güngören", "Kadıköy", "Kağıthane", "Kartal", "Küçükçekmece", "Maltepe", "Pendik",
    "Sancaktepe", "Sarıyer", "Silivri", "Sultanbeyli", "Sultangazi", "Şile", "Şişli", "Tuzla",
    "Ümraniye", "Üsküdar", "Zeytinburnu",
  ];
})();
