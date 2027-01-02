# Ailem AI Cloud 9.1.0 — bir kerelik kurulum

Qwen 3.8 27B açık modelini Cloudflare Workers AI altyapısında çalıştırır. Telefon veya bilgisayarda model dosyası indirilmez. Yalnızca web arayüzü değişir; mesajlaşma Worker'ına ve D1 veritabanına dokunulmaz.

## Cloudflare

1. Cloudflare hesabında **Workers & Pages** → **Create application** → **Create Worker** seç. Adı `ailem-ai-cloud` olsun. Var olan mesajlaşma veya Gemini Worker'ını silme/değiştirme.
2. Worker'ın **Edit code** ekranında yeni Worker'ın başlangıç kodu yerine bu klasördeki [worker-ai-cloud.mjs](worker-ai-cloud.mjs) dosyasının tamamını yapıştır ve Deploy et.
3. Worker **Settings → Bindings → Add binding** altında **Workers AI** seç. Variable name: `AI`. Kaydet/Deploy et.
4. **Ailem → Ailem AI → Ailem AI Cloud · Qwen (indirmesiz)** modelini seç ve bulut bağlantısı kutusunu aç. **Yeni bağlantı anahtarı oluştur** düğmesine bas, oluşturulan anahtarı kopyala.
5. Cloudflare Worker'ın **Settings → Variables and Secrets → Add variable** bölümünde **Secret** türünde `AILEM_ACCESS_TOKEN` oluştur. Aynı değeri yapıştır ve Deploy et. Anahtarı GitHub'a, sohbete veya düz metin dosyasına koyma.
6. Worker'ın Workers.dev adresini Ailem'deki bulut Worker adresi alanına gir. Anahtar aynı olmalı. **Bulut bağlantısını sına ve kaydet** düğmesine bas. Bağlantı doğrulaması model üretimi yapmaz; ardından bir normal soru sorarak gerçek modeli test et. Diğer aile cihazlarında da bağlantıyı aynı şekilde bir kez tanımla.

### Ücret ve kötüye kullanım
Cloudflare hesabını **Workers Free** planında tut. Workers AI'nin günlük 10.000 ücretsiz neuron kotası vardır; Free planında limit aşılırsa istekler hata verir. Paid planında limit üzeri ücretlenebilir, bu nedenle bu kurulum için ücretli plana geçme. Cloudflare hesabındaki planı ve güncel limitleri kontrol et: https://developers.cloudflare.com/workers-ai/platform/pricing/

Ek koruma için Cloudflare native rate limit binding desteği vardır: `CLOUD_RATE_LIMIT`, 10 istek / 60 saniye (paylaşılan aile anahtarı bazında, Cloudflare lokasyonu başına). Wrangler ile dağıtım kullanılıyorsa:
```toml
name = "ailem-ai-cloud"
main = "worker-ai-cloud.mjs"
compatibility_date = "2026-12-01"
[ai]
binding = "AI"
[[ratelimits]]
name = "CLOUD_RATE_LIMIT"
namespace_id = "910"
simple = { limit = 10, period = 60 }
```
Cloudflare belgeleri: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

### Sınırlar ve gizlilik
- Cloud Worker, `https://ceydavatansever-sudo.github.io` kökenini ve gizli bağlantı anahtarını doğrular. CORS tek başına kimlik doğrulama değildir.
- İstek metni, önceki en fazla üç bulut sohbeti, kişiselleştirme stil kodu ile gider. Kasa, aile üyelerinin isimleri, mesaj geçmişi ve aile kayıtları otomatik gönderilmez. Hassas bilgileri sohbet metnine de yazma; yerel filtre bütün özel bilgileri tespit edemez.
- Model sadece metin döndürür, uygulamada işlem yapmaz; kayıtlara dair komutlar yerel onay mekanizmasından geçer. Gerçek zamanlı web araması yoktur.
- Model büyük bir açık ağırlıklı Qwen modelidir; Ailem tarafından sıfırdan eğitilmemiştir. Sonuç kalitesi ve hız Cloudflare hizmetine bağlıdır.
- İnternet yoksa hızlı yerel Ailem AI kullanılabilir, ayrıca önceki indirilebilir model ve Gemini seçenekleri devam eder.
- AI Worker'a bağlantı şifresi ayrı oluşturulur; aile ortak giriş şifresini burada kullanma. Yapılandırma yerel şifreli kasada tutulur.
