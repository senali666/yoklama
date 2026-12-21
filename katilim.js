// Katılımcı yoklama sayfası
(function () {
  const params = new URLSearchParams(location.search);
  const meetingIdParam = params.get("m");
  let meeting = null;

  function showFatal(msg) {
    $("#loading").classList.add("hidden");
    $("#form").classList.add("hidden");
    $("#fatal").classList.remove("hidden");
    $("#fatalMsg").textContent = msg;
  }

  function showFormMsg(msg, type) {
    const el = $("#formMsg");
    el.className = "alert " + (type === "ok" ? "alert-ok" : type === "warn" ? "alert-warn" : "alert-err");
    el.textContent = msg;
    el.classList.remove("hidden");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function showSuccess(rec) {
    $("#form").classList.add("hidden");
    $("#success").classList.remove("hidden");
    $("#sWho").textContent = rec.name;
    $("#sSchool").textContent = rec.school;
    $("#sWhen").textContent = new Date(rec.at).toLocaleString("tr-TR");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const storeKey = () => "yoklama_" + meeting.id;

  // Cihaz kodu: bu tarayıcıya özel rastgele kod. Hem localStorage'da hem
  // çerezde saklanır; sunucu aynı kodla ikinci kaydı reddeder.
  function getDeviceId() {
    const KEY = "yoklama_cihaz";
    let id = null;
    try { id = localStorage.getItem(KEY); } catch (e) { /* yok say */ }
    if (!id) {
      const m = document.cookie.match(/(?:^|;\s*)yoklama_cihaz=([A-Za-z0-9-]{16,64})/);
      if (m) id = m[1];
    }
    if (!id) {
      if (window.crypto && crypto.randomUUID) id = crypto.randomUUID();
      else {
        const a = new Uint8Array(16);
        (window.crypto || window.msCrypto).getRandomValues(a);
        id = Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
      }
    }
    try { localStorage.setItem(KEY, id); } catch (e) { /* yok say */ }
    document.cookie = "yoklama_cihaz=" + id + ";max-age=" + 60 * 60 * 24 * 400 + ";path=/;SameSite=Lax" +
      (location.protocol === "https:" ? ";Secure" : "");
    return id;
  }

  // Telefonu yazarken biçimlendir: 05XX XXX XX XX
  function formatPhoneInput(v) {
    let d = v.replace(/\D/g, "");
    if (d.startsWith("90")) d = d.slice(2);
    if (d && d[0] !== "0") d = "0" + d;
    d = d.slice(0, 11);
    const parts = [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean);
    return parts.join(" ");
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!("geolocation" in navigator)) {
        reject({ code: -1 });
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, (err) => {
        if (err.code === err.TIMEOUT) {
          // Yüksek hassasiyet zaman aşımına uğrarsa normal hassasiyetle tekrar dene
          navigator.geolocation.getCurrentPosition(resolve, reject,
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
        } else reject(err);
      }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }

  function locationErrorText(err) {
    if (!window.isSecureContext) return "Konum yalnızca güvenli (https://) bağlantıda alınabilir.";
    switch (err && err.code) {
      case 1:
        return "Konum izni verilmedi. Yoklama için konum izni zorunludur.\n\n" +
          "• Telefonunuzun konum (GPS) özelliğinin açık olduğundan emin olun.\n" +
          "• Tarayıcının adres çubuğundaki kilit/ayar simgesinden bu site için konuma izin verin ve sayfayı yenileyin.\n" +
          "• iPhone: Ayarlar > Gizlilik > Konum Servisleri > Safari Web Siteleri > “Uygulamayı Kullanırken”.";
      case 2:
        return "Konumunuz belirlenemedi. Lütfen telefonunuzun konum (GPS) özelliğini açıp tekrar deneyin.";
      case 3:
        return "Konum alınırken zaman aşımı oluştu. Açık alana yakın bir yerde tekrar deneyin.";
      default:
        return "Bu cihaz/tarayıcı konum bilgisini desteklemiyor. Lütfen başka bir tarayıcı ile deneyin.";
    }
  }

  async function init() {
    getDeviceId(); // kodu sayfa açılır açılmaz oluştur
    const sel = $("#district");
    ISTANBUL_ILCELERI.forEach((i) => sel.add(new Option(i, i)));
    sel.addEventListener("change", fillSchools);

    if (!window.sb) {
      showFatal("Uygulama henüz yapılandırılmamış (config.js dosyasına Supabase bilgileri girilmeli).");
      return;
    }

    const { data, error } = await sb.rpc("get_meeting_public", { p_id: meetingIdParam || null });
    if (error) {
      showFatal(meetingIdParam && /uuid/i.test(error.message)
        ? "QR kod bağlantısı geçersiz."
        : "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edip sayfayı yenileyin.");
      return;
    }
    meeting = data && data[0];
    if (!meeting) {
      showFatal("Aktif bir toplantı bulunamadı. Lütfen toplantıdaki QR kodu tekrar okutunuz.");
      return;
    }

    $("#loading").classList.add("hidden");
    $("#meetingBox").classList.remove("hidden");
    $("#mTitle").textContent = meeting.title;
    $("#mDate").textContent = "📅 " + formatDateTR(meeting.meeting_date, true);
    if (meeting.start_time || meeting.end_time) {
      $("#mTime").textContent = "🕘 Yoklama saatleri: " +
        (hhmm(meeting.start_time) || "…") + " – " + (hhmm(meeting.end_time) || "…");
    }
    if (meeting.place_name) $("#mPlace").textContent = "📍 " + meeting.place_name;

    // Daha önce bu cihazdan kayıt yapıldıysa göster
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey()) || "null");
      if (saved) { showSuccess(saved); return; }
    } catch (e) { /* yok say */ }

    let notice = "";
    if (!meeting.is_active) notice = "Bu toplantı için yoklama şu anda kapalıdır.";
    else if (meeting.meeting_date !== meeting.today)
      notice = "Yoklama yalnızca toplantı gününde (" + formatDateTR(meeting.meeting_date) + ") alınabilir.";
    if (notice) {
      $("#mNotice").textContent = notice;
      $("#mNotice").classList.remove("hidden");
      return; // formu gösterme
    }

    $("#form").classList.remove("hidden");
  }

  // İlçe seçilince okul menüsünü o ilçenin okullarıyla doldur
  const DIGER = "__diger__";
  function fillSchools() {
    const ilce = $("#district").value;
    const sch = $("#school");
    sch.innerHTML = "";
    $("#schoolOther").classList.add("hidden");
    $("#schoolOther").value = "";
    if (!ilce) {
      sch.add(new Option("Önce ilçe seçiniz…", ""));
      sch.disabled = true;
      return;
    }
    sch.add(new Option("Okul seçiniz…", ""));
    ((window.OKULLAR || {})[ilce] || []).forEach(([kod, ad]) => sch.add(new Option(ad, ad)));
    sch.add(new Option("— Listede yok (elle yazacağım) —", DIGER));
    sch.disabled = false;
  }
  $("#school").addEventListener("change", (e) => {
    const other = e.target.value === DIGER;
    $("#schoolOther").classList.toggle("hidden", !other);
    if (other) $("#schoolOther").focus();
  });

  $("#phone").addEventListener("input", (e) => {
    e.target.value = formatPhoneInput(e.target.value);
  });

  $("#form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#formMsg").classList.add("hidden");

    const name = $("#fullName").value.trim().replace(/\s+/g, " ");
    const phoneDigits = $("#phone").value.replace(/\D/g, "");
    const district = $("#district").value;
    const school = ($("#school").value === DIGER ? $("#schoolOther").value : $("#school").value).trim();

    if (name.length < 5 || !name.includes(" ")) return showFormMsg("Lütfen adınızı ve soyadınızı eksiksiz yazınız.");
    if (!/^05\d{9}$/.test(phoneDigits)) return showFormMsg("Lütfen geçerli bir cep telefonu numarası giriniz (05XX XXX XX XX).");
    if (!district) return showFormMsg("Lütfen okulunuzun bulunduğu ilçeyi seçiniz.");
    if (!$("#school").value) return showFormMsg("Lütfen görev yaptığınız okulu seçiniz.");
    if (school.length < 3) return showFormMsg("Lütfen görev yaptığınız okulun adını yazınız.");
    if (!$("#kvkk").checked) return showFormMsg("Devam etmek için kişisel veri onay kutusunu işaretleyiniz.");

    const btn = $("#submitBtn");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Konum alınıyor…';

    try {
      let pos;
      try {
        pos = await getPosition();
      } catch (err) {
        showFormMsg(locationErrorText(err));
        return;
      }

      btn.innerHTML = '<span class="spinner"></span> Kaydediliyor…';
      const { data, error } = await sb.rpc("submit_attendance", {
        p_meeting_id: meeting.id,
        p_full_name: name,
        p_phone: phoneDigits,
        p_district: district,
        p_school: school,
        p_lat: pos.coords.latitude,
        p_lng: pos.coords.longitude,
        p_accuracy: pos.coords.accuracy,
        p_user_agent: navigator.userAgent,
        p_device_id: getDeviceId(),
      });

      if (error) {
        showFormMsg("Sunucu hatası oluştu, lütfen tekrar deneyin. (" + error.message + ")");
        return;
      }
      if (!data || !data.ok) {
        let msg = (data && data.message) || "Kayıt yapılamadı.";
        if (data && data.code === "too_far" && pos.coords.accuracy > 100) {
          msg += "\n\nTelefonunuzun konum hassasiyeti düşük görünüyor (±" + Math.round(pos.coords.accuracy) +
            " m). GPS'i açıp birkaç saniye bekledikten sonra tekrar deneyin.";
        }
        showFormMsg(msg, data && (data.code === "duplicate" || data.code === "device_used") ? "warn" : "err");
        return;
      }

      const rec = { name, school, at: new Date().toISOString() };
      try { localStorage.setItem(storeKey(), JSON.stringify(rec)); } catch (e2) { /* yok say */ }
      showSuccess(rec);
    } finally {
      btn.disabled = false;
      btn.textContent = "Yoklamaya Katıl";
    }
  });

  document.addEventListener("DOMContentLoaded", init);
})();
