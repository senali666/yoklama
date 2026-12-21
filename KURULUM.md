# QR Kod ile Online Yoklama – Kurulum ve Yayınlama Rehberi

**İstanbul İl Milli Eğitim Müdürlüğü – Mesleki ve Teknik Eğitim Şubesi**

Tamamen **ücretsiz** çalışır:

| Bileşen | Hizmet | Ücretsiz limit |
|---|---|---|
| Veritabanı + yönetici girişi | **Supabase** (PostgreSQL) | 500 MB veri, sınırsız API isteği → 500+ katılımcı için fazlasıyla yeterli |
| Web yayını (https) | **GitHub Pages** (veya Netlify / Cloudflare Pages) | Ücretsiz, otomatik HTTPS |

> Konum (GPS) özelliği tarayıcılarda yalnızca **https://** adreslerde çalışır. GitHub Pages bunu otomatik sağlar.

---

## Uygulamanın Özellikleri

- **Katılımcı sayfası** (`index.html`): QR kod okutulunca açılır. Ad Soyad, Cep Telefonu, İlçe ve Okul bilgisi alınır.
- **Konum kontrolü**: Katılımcının konumu alınır; toplantı yerine uzaklığı admin'in belirlediği mesafeden fazlaysa kayıt **reddedilir**.
- **Tarih/saat kontrolü**: Yoklama yalnızca admin'in girdiği toplantı gününde (ve isteğe bağlı saat aralığında) alınır.
- **Mükerrer kayıt engeli**: Aynı telefon numarası aynı toplantıya **bir kez** kayıt olabilir (`0532…`, `532…`, `+90 532…` aynı numara sayılır).
- Tüm kontroller **sunucu (veritabanı) tarafında** yapılır; sayfa kodu değiştirilerek atlatılamaz.
- **Yönetim paneli** (`admin.html`): şifreli giriş, toplantı oluşturma (tarih, saat, konum, mesafe), QR kod (PNG indir / logolu afiş yazdır), canlı katılımcı listesi, arama, kayıt silme, **Excel (CSV) indirme**.

---

## 1. ADIM – Supabase (ücretsiz veritabanı)

1. <https://supabase.com> → **Start your project** → GitHub hesabı veya e-posta ile üye olun.
2. **New project**:
   - *Name*: `meb-yoklama`
   - *Database Password*: güçlü bir şifre (bir yere not edin)
   - *Region*: **Central EU (Frankfurt)** (Türkiye'ye en yakın)
   - Free plan → **Create new project** (1-2 dk sürer)
3. Sol menü **SQL Editor** → **New query** → bu projedeki `supabase/schema.sql` dosyasının **tamamını** yapıştırın → **Run**. "Success" görmelisiniz.
4. **Yönetici kullanıcısını oluşturun**:
   - Sol menü **Authentication → Users → Add user → Create new user**
   - E-posta ve şifre girin, **Auto Confirm User** işaretli olsun → Create.
   - Tekrar **SQL Editor**'de şunu çalıştırın (e-postayı kendinizinkiyle değiştirin):
     ```sql
     insert into public.admins (user_id, email)
       select id, email from auth.users where email = 'sizin@epostaniz.com'
       on conflict do nothing;
     ```
   - Birden fazla yönetici için aynı işlemi tekrarlayın.
5. **Dışarıdan üye olmayı kapatın** (güvenlik): **Authentication → Sign In / Providers** (veya *Settings*) → **Allow new users to sign up** seçeneğini **kapatın** → Save.
   *(Kapatılmasa bile `admins` tablosunda olmayan kişi verileri göremez; yine de kapatılması önerilir.)*
6. **API bilgilerini alın**: **Project Settings → API** (veya üstteki **Connect** butonu):
   - **Project URL** (ör. `https://abcdxyz.supabase.co`)
   - **anon / public** anahtarı (uzun bir metin, `eyJ…` ile başlar) — ya da yeni panelde **Publishable key** (`sb_publishable_…`)

> ⚠️ **service_role / secret** anahtarını hiçbir yere yazmayın.

## 2. ADIM – Ayar dosyasını doldurun

`js/config.js` dosyasını açın ve iki satırı doldurun:

```js
SUPABASE_URL: "https://abcdxyz.supabase.co",
SUPABASE_ANON_KEY: "eyJhbGciOi...",
```

## 3. ADIM – Logoları ekleyin

`assets/` klasörüne `logo-sol.png` ve `logo-sag.png` adıyla iki logo koyun (bkz. `assets/README.txt`). Kurumun resmi logo dosyalarını kullanın.

## 4. ADIM – Ücretsiz web yayını (GitHub Pages)

1. <https://github.com> → üye olun → sağ üstte **+ → New repository**
   - Ad: `yoklama` · **Public** · Create repository
2. Açılan sayfada **uploading an existing file** bağlantısına tıklayın → `yoklama` klasörünün **içindeki** tüm dosya ve klasörleri (index.html, admin.html, css, js, vendor, assets, supabase) sürükleyip bırakın → **Commit changes**.
3. Repository'de **Settings → Pages** → *Source*: **Deploy from a branch** → Branch: **main**, klasör **/(root)** → Save.
4. 1-2 dakika sonra adresiniz hazır olur:
   - Katılımcı sayfası: `https://KULLANICIADINIZ.github.io/yoklama/`
   - **Yönetim paneli**: `https://KULLANICIADINIZ.github.io/yoklama/admin.html`

**Alternatif (daha da kolay):** <https://app.netlify.com/drop> adresine `yoklama` klasörünü sürükleyip bırakmanız yeterlidir; size anında bir `https://…netlify.app` adresi verilir.

## 5. ADIM – Toplantıyı hazırlama

1. `admin.html` adresine girip yönetici e-posta/şifresiyle giriş yapın.
2. **Toplantı Adı**, **Toplantı Tarihi** ve isteğe bağlı **yoklama başlangıç/bitiş saatini** girin.
3. **Konum**: Google Haritalar'da toplantı salonuna sağ tıklayın → en üstteki koordinata tıklayın (kopyalanır) → **Enlem** kutusuna yapıştırın (enlem ve boylam otomatik ayrılır). Toplantı yerindeyseniz **"Şu anki konumumu kullan"** butonunu da kullanabilirsiniz. **"Haritada göster"** ile doğruluğunu kontrol edin.
4. **İzin verilen mesafe**: Kapalı salonlarda telefon GPS'i 50-150 m sapabilir. **300 m** önerilir (büyük kampüslerde 500 m).
5. **Kaydet** → sağda QR kod oluşur:
   - **Afiş yazdır**: logolu, büyük QR kodlu A4 afiş (salon girişine/masalara asmak için)
   - **PNG indir**: sunum ekranında (projeksiyon) göstermek için
6. Toplantı sırasında katılımcı listesi **15 saniyede bir otomatik yenilenir**. Bitince **Excel (CSV) indir** ile listeyi alın.
7. Yoklamayı erken kapatmak için **"Yoklama açık"** işaretini kaldırıp kaydedin.

## Toplantı öncesi kontrol listesi ✅

- [ ] **Supabase ücretsiz projeleri 7 gün hiç kullanılmazsa "duraklatılır" (paused).** Toplantıdan 1-2 gün önce Supabase paneline girin; proje *Paused* ise **Restore** deyin. Toplantı günü sabahı admin paneline bir kez girmeniz de yeterlidir.
- [ ] Toplantı tarihinin doğru girildiğini kontrol edin (yoklama yalnızca o gün açıktır).
- [ ] Toplantı yerinde kendi telefonunuzla QR'ı okutup **deneme kaydı** yapın; ardından panelden **Sil** ile silin.
- [ ] Salonda mobil internet zayıfsa misafir Wi-Fi bilgisini QR afişinin yanına yazın.

## Sık karşılaşılan durumlar

| Durum | Çözüm |
|---|---|
| "Konum izni verilmedi" | Telefonda konum (GPS) açık olmalı; tarayıcıda siteye konum izni verilmeli. Sayfada adım adım açıklama gösterilir. |
| "Toplantı alanının dışındasınız" ama kişi salonda | GPS sapması. Birkaç saniye bekleyip tekrar denesin ya da admin mesafeyi artırsın (örn. 300 → 500 m). |
| Kişi yanlış bilgiyle kayıt oldu | Panelden kaydı **Sil**; kişi aynı numarayla tekrar kayıt olabilir. |
| "Bu telefon numarası ile daha önce kayıt yapılmıştır" | Mükerrer giriş engeli; numara zaten listede. |
| CSV Excel'de tek sütunda açılıyor | Excel → Veri → Metinden/CSV'den → ayırıcı: **noktalı virgül**. |

## Kişisel verilerin korunması (KVKK)

- Katılımcılar formda açık onay kutusunu işaretlemeden kayıt yapamaz.
- Veriler yalnızca `admins` tablosundaki yöneticiler tarafından görülebilir (Row Level Security).
- Toplantı tamamlanıp liste alındıktan sonra, panelden **Toplantıyı Sil** ile tüm kişisel veriler kalıcı olarak silinebilir.

## Dosya yapısı

```
index.html          Katılımcı yoklama sayfası (QR bu sayfayı açar)
admin.html          Yönetim paneli
css/style.css       Tasarım
js/config.js        ← Supabase bilgileri ve başlık metni
js/common.js        Ortak fonksiyonlar, İstanbul ilçeleri
js/katilim.js       Katılımcı sayfası işlemleri
js/admin.js         Yönetim paneli işlemleri
vendor/             Supabase ve QR kod kütüphaneleri (internetten ek dosya çekilmez)
assets/             ← Logolar (logo-sol.png, logo-sag.png)
supabase/schema.sql ← Veritabanı kurulum betiği (1 kez çalıştırılır)
```
