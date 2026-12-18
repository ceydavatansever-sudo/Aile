# Ailem 8.0 — sunucu geçişi için hazırlık (canlı değil)

Bu dal, mevcut 7.0.1 istemcisini değiştirmeden geliştirilen Cloudflare Workers + D1 şifreli mesaj aktarım sunucusunun ilk prototipini içerir. Ana dalın çalışan P2P sistemi korunur.

## Kurulum sırası

1. Cloudflare hesabında **Storage & Databases → D1** bölümünden ayrı bir veritabanı oluştur: `ailem-mesajlar`. Mevcut arama Worker'ına veya anahtarlarına dokunma.
2. D1 veritabanının Console/SQL alanında `schema.sql` içeriğini çalıştır.
3. Workers & Pages bölümünden ayrı bir Worker oluştur: `ailem-mesaj-sunucusu`.
4. Worker'ın kodunu `worker.mjs` ile değiştir, D1 veritabanını `DB` adıyla bağla.
5. Yalnızca Worker Settings > Variables and Secrets bölümünde **Secret** türünde `ENROLLMENT_KEY` oluştur. En az 32 karakterli rastgele bir değer kullan. Bu değer GitHub'a, sohbete ya da açık istemci kaynak koduna yazılmamalıdır.
6. Worker'ı deploy et; `/health` sayfası `service: ailem-relay` ve `ready: true` döndürmelidir.
7. İstemci adaptörü tamamlanıp HTTPS adresi bağlandıktan sonra tek aile kaydı yapılır. Mevcut kasadaki halka açık ECDSA anahtarları kullanılır. Üyelerin aile şifresi, özel imza anahtarı veya ortak şifreleme sırrı sunucuya verilmez.
8. Farklı gerçek cihazlarda çevrim dışı mesaj, yeniden bağlanma, özel mesaj erişim izolasyonu, ses/video, okundu bilgisi, silme ve hesap değişimi testleri yapılmadan canlı sürüme geçilmez.

## Protokol

- `POST /register`: aileye ait rastgele kimlik ve 5 adet P-256 açık imza anahtarını tek sefer kaydeder. Kayıt anahtarı gerektirir. Var olan aile kaydını değiştiremez.
- `POST /push`: imzalanmış çağrıyla şifreli paketi parçalara ayırarak alıcı kutusuna koyar. Tüm parçalar gelmeden görünmez. Aynı parçalar yeniden gönderilebilir.
- `POST /list`: yalnızca İmza sahibi hesabın tamamlanmış paketlerini sıra numarasıyla listeler.
- `POST /part`: yalnızca İmza sahibi hesabın kutusundaki şifreli paketin belirtilen parçasını döndürür.
- `GET /health`: bağlantı testi; kullanıcı veya mesaj içeriği göstermez.

Sunucu, istemcide gerçekleştirilecek şifrelemeye dayanır; şu an istemci adaptörü ve gerçek cihaz doğrulaması tamamlanmamıştır. Güvenlik incelemesi, kota/rate-limit, kayıt saklama ve silme politikası (şifreli mesajları sunucudan gerçek anlamda silme dahil), indeks ve medya yük testi canlıya geçmeden önce yapılmalıdır. Tarayıcı kapalıyken sistem bildirimleri ayrı Web Push / Service Worker geliştirmesi gerektirir. Bu aşamada vaat edilmez.

## Yerel test

Node.js 24 ile `node server/test.mjs` komutu; yerel SQLite üzerinden D1 davranışını taklit ederek kayıt doğrulama, imza, diğer hesaba ait mesaj kutusu izolasyonu, tekrar gönderim ve sıra testlerini çalıştırır. Cloudflare ortamı henüz test edilmemiştir.
