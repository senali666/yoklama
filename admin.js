// Yönetim paneli
(function () {
  let meetings = [];
  let current = null;        // seçili toplantı (null = yeni)
  let rows = [];             // katılımcılar
  let refreshTimer = null;

  // ---------------- Giriş ----------------
  async function start() {
    if (!window.sb) {
      $("#loginView").classList.remove("hidden");
      $("#loginMsg").textContent = "config.js dosyasına Supabase bilgilerini girmeniz gerekiyor.";
      $("#loginMsg").classList.remove("hidden");
      $("#loginBtn").disabled = true;
      return;
    }
    const { data } = await sb.auth.getSession();
    if (data.session) await enter(data.session.user);
    else $("#loginView").classList.remove("hidden");
  }

  async function enter(user) {
    const { data, error } = await sb.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (error || !data) {
      await sb.auth.signOut();
      $("#loginView").classList.remove("hidden");
      $("#appView").classList.add("hidden");
      const m = $("#loginMsg");
      m.textContent = "Bu hesabın yönetici yetkisi yok. (Supabase'de admins tablosuna eklenmelidir.)";
      m.classList.remove("hidden");
      return;
    }
    $("#loginView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#whoAmI").textContent = user.email;
    await loadMeetings();
  }

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#loginBtn");
    btn.disabled = true;
    $("#loginMsg").classList.add("hidden");
    const { data, error } = await sb.auth.signInWithPassword({
      email: $("#email").value.trim(), password: $("#password").value,
    });
    btn.disabled = false;
    if (error) {
      $("#loginMsg").textContent = "Giriş başarısız: e-posta veya şifre hatalı.";
      $("#loginMsg").classList.remove("hidden");
      return;
    }
    await enter(data.user);
  });

  $("#logoutBtn").addEventListener("click", async () => {
    await sb.auth.signOut();
    location.reload();
  });

  // ---------------- Toplantılar ----------------
  async function loadMeetings(selectId) {
    const { data, error } = await sb.from("meetings").select("*")
      .order("meeting_date", { ascending: false }).order("created_at", { ascending: false });
    if (error) return alert("Toplantılar yüklenemedi: " + error.message);
    meetings = data || [];
    const sel = $("#meetingSelect");
    sel.innerHTML = "";
    meetings.forEach((m) => sel.add(new Option(
      formatDateTR(m.meeting_date) + " – " + m.title + (m.is_active ? "" : " (kapalı)"), m.id)));
    if (!meetings.length) { sel.add(new Option("Henüz toplantı yok", "")); selectMeeting(null); return; }
    const id = selectId || (current && current.id) || meetings[0].id;
    sel.value = id;
    selectMeeting(meetings.find((m) => m.id === id) || meetings[0]);
  }

  function selectMeeting(m) {
    current = m;
    $("#meetingFormTitle").textContent = m ? "Toplantı Ayarları" : "Yeni Toplantı";
    $("#fTitle").value = m ? m.title : "";
    $("#fDate").value = m ? m.meeting_date : "";
    $("#fStart").value = m ? hhmm(m.start_time) : "";
    $("#fEnd").value = m ? hhmm(m.end_time) : "";
    $("#fPlace").value = m ? m.place_name || "" : "";
    $("#fLat").value = m ? m.latitude : "";
    $("#fLng").value = m ? m.longitude : "";
    $("#fRadius").value = m ? m.radius_m : 300;
    $("#fActive").checked = m ? m.is_active : true;
    $("#deleteMeetingBtn").classList.toggle("hidden", !m);
    $("#meetingMsg").classList.add("hidden");
    updateMapLink();
    renderQr();
    rows = [];
    renderRows();
    loadAttendance();
  }

  $("#meetingSelect").addEventListener("change", (e) => {
    selectMeeting(meetings.find((m) => m.id === e.target.value) || null);
  });

  $("#newMeetingBtn").addEventListener("click", () => {
    $("#meetingSelect").value = "";
    selectMeeting(null);
    $("#fTitle").focus();
  });

  function parseCoord(v) {
    return parseFloat(String(v).trim().replace(",", "."));
  }

  // "41.03700, 28.98500" yapıştırılırsa ikiye ayır
  $("#fLat").addEventListener("input", (e) => {
    const m = e.target.value.match(/(-?\d+[.,]\d+)\s*[,;\s]\s*(-?\d+[.,]\d+)/);
    if (m) {
      $("#fLat").value = m[1].replace(",", ".");
      $("#fLng").value = m[2].replace(",", ".");
    }
    updateMapLink();
  });
  $("#fLng").addEventListener("input", updateMapLink);

  function updateMapLink() {
    const lat = parseCoord($("#fLat").value), lng = parseCoord($("#fLng").value);
    const a = $("#mapLink");
    if (isFinite(lat) && isFinite(lng)) {
      a.href = "https://www.google.com/maps?q=" + lat + "," + lng;
      a.classList.remove("hidden");
    } else a.classList.add("hidden");
  }

  $("#myLocBtn").addEventListener("click", () => {
    const btn = $("#myLocBtn");
    if (!navigator.geolocation) return alert("Tarayıcınız konum desteklemiyor.");
    btn.disabled = true;
    btn.textContent = "Konum alınıyor…";
    navigator.geolocation.getCurrentPosition((p) => {
      $("#fLat").value = p.coords.latitude.toFixed(6);
      $("#fLng").value = p.coords.longitude.toFixed(6);
      updateMapLink();
      btn.disabled = false;
      btn.textContent = "📡 Şu anki konumumu kullan";
      showMeetingMsg("Konum alındı (hassasiyet ±" + Math.round(p.coords.accuracy) + " m). Kaydetmeyi unutmayın.", "ok");
    }, (err) => {
      btn.disabled = false;
      btn.textContent = "📡 Şu anki konumumu kullan";
      alert("Konum alınamadı: " + err.message);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });

  function showMeetingMsg(msg, type) {
    const el = $("#meetingMsg");
    el.className = "alert " + (type === "ok" ? "alert-ok" : "alert-err");
    el.textContent = msg;
  }

  $("#meetingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const rec = {
      title: $("#fTitle").value.trim(),
      meeting_date: $("#fDate").value,
      start_time: $("#fStart").value || null,
      end_time: $("#fEnd").value || null,
      place_name: $("#fPlace").value.trim() || null,
      latitude: parseCoord($("#fLat").value),
      longitude: parseCoord($("#fLng").value),
      radius_m: parseInt($("#fRadius").value, 10),
      is_active: $("#fActive").checked,
    };
    if (!rec.title) return showMeetingMsg("Toplantı adını giriniz.");
    if (!rec.meeting_date) return showMeetingMsg("Toplantı tarihini giriniz.");
    if (!isFinite(rec.latitude) || Math.abs(rec.latitude) > 90 ||
        !isFinite(rec.longitude) || Math.abs(rec.longitude) > 180)
      return showMeetingMsg("Geçerli enlem ve boylam giriniz.");
    if (!(rec.radius_m >= 10 && rec.radius_m <= 50000)) return showMeetingMsg("Mesafe 10 ile 50000 metre arasında olmalıdır.");
    if (rec.start_time && rec.end_time && rec.start_time >= rec.end_time)
      return showMeetingMsg("Bitiş saati başlangıç saatinden sonra olmalıdır.");

    $("#saveBtn").disabled = true;
    const q = current
      ? sb.from("meetings").update(rec).eq("id", current.id).select().single()
      : sb.from("meetings").insert(rec).select().single();
    const { data, error } = await q;
    $("#saveBtn").disabled = false;
    if (error) return showMeetingMsg("Kaydedilemedi: " + error.message);
    await loadMeetings(data.id);
    showMeetingMsg("Toplantı kaydedildi.", "ok");
  });

  $("#deleteMeetingBtn").addEventListener("click", async () => {
    if (!current) return;
    if (!confirm("“" + current.title + "” toplantısı ve TÜM yoklama kayıtları silinecek. Emin misiniz?")) return;
    if (prompt("Onaylamak için SİL yazınız:") !== "SİL") return;
    const { error } = await sb.from("meetings").delete().eq("id", current.id);
    if (error) return alert("Silinemedi: " + error.message);
    current = null;
    await loadMeetings();
  });

  // ---------------- QR ----------------
  function attendUrl() {
    return current ? new URL("index.html?m=" + current.id, location.href).href : "";
  }

  function drawQr(canvas, text, scale) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), margin = 4, size = (n + margin * 2) * scale;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#000";
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
    return canvas;
  }

  function renderQr() {
    const has = !!current;
    $("#qrCanvas").classList.toggle("hidden", !has);
    $("#qrEmpty").classList.toggle("hidden", has);
    ["#qrDownloadBtn", "#qrPrintBtn", "#qrCopyBtn", "#qrOpen"].forEach((s) => $(s).classList.toggle("hidden", !has));
    $("#qrUrl").textContent = has ? attendUrl() : "";
    if (!has) return;
    drawQr($("#qrCanvas"), attendUrl(), 10);
    $("#qrOpen").href = attendUrl();
  }

  $("#qrDownloadBtn").addEventListener("click", () => {
    const c = drawQr(document.createElement("canvas"), attendUrl(), 24);
    const a = document.createElement("a");
    a.download = "yoklama-qr-" + current.meeting_date + ".png";
    a.href = c.toDataURL("image/png");
    a.click();
  });

  $("#qrPrintBtn").addEventListener("click", () => {
    $("#pTitle").textContent = current.title;
    $("#pDate").textContent = formatDateTR(current.meeting_date, true) +
      (current.place_name ? " · " + current.place_name : "");
    $("#pQr").src = drawQr(document.createElement("canvas"), attendUrl(), 16).toDataURL("image/png");
    setTimeout(() => window.print(), 300);
  });

  $("#qrCopyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(attendUrl()); $("#qrCopyBtn").textContent = "✓ Kopyalandı"; }
    catch (e) { prompt("Bağlantıyı kopyalayın:", attendUrl()); }
    setTimeout(() => ($("#qrCopyBtn").textContent = "🔗 Bağlantıyı kopyala"), 2000);
  });

  // ---------------- Katılımcılar ----------------
  async function loadAttendance() {
    if (!current) return;
    const id = current.id, page = 1000, all = [];
    for (let from = 0; ; from += page) {
      const { data, error } = await sb.from("attendance")
        .select("id,full_name,phone,district,school,created_at,distance_m,accuracy_m")
        .eq("meeting_id", id).order("created_at", { ascending: true }).range(from, from + page - 1);
      if (error) { console.error(error); return; }
      all.push(...data);
      if (data.length < page) break;
    }
    if (!current || current.id !== id) return; // bu arada başka toplantı seçildiyse
    rows = all;
    renderRows();
  }

  function filteredRows() {
    const q = $("#search").value.trim().toLocaleLowerCase("tr");
    if (!q) return rows;
    const qd = q.replace(/\D/g, "");
    return rows.filter((r) =>
      (r.full_name + " " + (r.district || "") + " " + r.school).toLocaleLowerCase("tr").includes(q) ||
      (qd.length >= 3 && ("0" + r.phone).includes(qd)));
  }

  function renderRows() {
    const list = filteredRows();
    $("#statTotal").textContent = rows.length;
    $("#statSchools").textContent = new Set(rows.map((r) => r.school.toLocaleLowerCase("tr"))).size;
    $("#statLast").textContent = rows.length
      ? new Date(rows[rows.length - 1].created_at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "–";
    $("#listEmpty").classList.toggle("hidden", list.length > 0);
    $("#tbody").innerHTML = list.map((r) =>
      "<tr><td>" + (rows.indexOf(r) + 1) + "</td>" +
      "<td>" + escapeHtml(r.full_name) + "</td>" +
      "<td>" + escapeHtml(formatPhone(r.phone)) + "</td>" +
      "<td>" + escapeHtml(r.district || "") + "</td>" +
      "<td class='wrap'>" + escapeHtml(r.school) + "</td>" +
      "<td>" + new Date(r.created_at).toLocaleTimeString("tr-TR") + "</td>" +
      "<td>" + (r.distance_m != null ? Math.round(r.distance_m) + " m" : "") + "</td>" +
      "<td><button class='btn-danger btn-sm' data-del='" + r.id + "'>Sil</button></td></tr>"
    ).join("");
  }

  $("#search").addEventListener("input", renderRows);
  $("#refreshBtn").addEventListener("click", loadAttendance);

  $("#tbody").addEventListener("click", async (e) => {
    const id = e.target.getAttribute("data-del");
    if (!id) return;
    const r = rows.find((x) => String(x.id) === id);
    if (!confirm((r ? r.full_name : "Bu") + " kaydı silinsin mi? (Kişi tekrar yoklama verebilir.)")) return;
    const { error } = await sb.from("attendance").delete().eq("id", id);
    if (error) return alert("Silinemedi: " + error.message);
    loadAttendance();
  });

  function setAutoRefresh() {
    clearInterval(refreshTimer);
    if ($("#autoRefresh").checked) refreshTimer = setInterval(() => {
      if (!document.hidden) loadAttendance();
    }, 15000);
  }
  $("#autoRefresh").addEventListener("change", setAutoRefresh);
  setAutoRefresh();

  // Excel'in Türkçe karakterleri doğru açması için UTF-8 BOM ve ";" ayırıcı
  $("#exportBtn").addEventListener("click", () => {
    if (!current) return;
    const cell = (v) => {
      let s = String(v == null ? "" : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s; // formül enjeksiyonunu engelle
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const kodBul = (ilce, okul) => {
      const r = ((window.OKULLAR || {})[ilce] || []).find((x) => x[1] === okul);
      return r ? r[0] : "";
    };
    const head = ["Sıra", "Ad Soyad", "Telefon", "İlçe", "Kurum Kodu", "Okul", "Tarih", "Saat", "Mesafe (m)"];
    const lines = [head.map(cell).join(";")].concat(rows.map((r, i) => {
      const d = new Date(r.created_at);
      return [i + 1, r.full_name, formatPhone(r.phone), r.district, kodBul(r.district, r.school), r.school,
        d.toLocaleDateString("tr-TR"), d.toLocaleTimeString("tr-TR"),
        r.distance_m != null ? Math.round(r.distance_m) : ""].map(cell).join(";");
    }));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "yoklama-" + current.meeting_date + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  document.addEventListener("DOMContentLoaded", start);
})();
