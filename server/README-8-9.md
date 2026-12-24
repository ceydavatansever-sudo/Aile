# Ailem 8.9.0 Worker kurulumu

## Durum
`worker-8-9.mjs` sunucu güncellemesidir; GitHub Pages yayını Worker'ı otomatik değiştirmez. Web arayüzü eski 8.3 Worker ile de çalışır. Bağlantı paneli sunucu güvenlik durumunu `/health` yanıtından doğrular. İmzalı `/quota` isteği yalnızca kendi hesap ve toplam aile kullanımını gösterir; yetkisiz isteklere veri verilmez. 8.3 Worker ve veri şeması dosyaları geri dönüş ve test için saklanmıştır.

## Varsayılan sınırlar
- Gönderen hesap başına 100 MiB, aile toplamı 300 MiB **şifreli base64 paket içeriği**. Bunlar D1'in gerçek dosya boyutu veya disk kullanımı değildir; tablolar, indeksler ve çağrı sinyalleri ek alan kullanır.
- Hesap başına 20.000 paket ve 20.000 parça; aile toplamı her tür için 60.000 kayıt.
- İmzalı yükleme: hesap başına dakikada 600 parça, UTC gününde 5.000 istek (tekrar denemeler de sayılır); kayıt ve giriş için ayrı, ortak sunucu sayaçları (15 kayıt/dakika; 30 giriş/dakika; 120 giriş bilgisi/dakika).
- Arama sinyali başına mevcut sınırlar korunur; hesap başına 90 istek/dakika ve aynı anda en çok 80 kayıt.
- Dakika/gün sayaçları sabit zaman pencereleridir. Sınır geçişlerinde kısa aralıklı patlamalar mümkündür. Ortak, herkese açık giriş sayaçları geçici olarak yeni cihaz girişlerini sınırlayabilir; imzalı mesaj indirmelerini engellemez.
- İsteğe bağlı Cloudflare Rate Limiting binding: `AILEM_EDGE_RATE`, 900 istek / 60 saniye (benzersiz bir namespace seçin). Worker, Cloudflare'ın sağladığı IP'yi istek gövdesinden önce; imzalı hesabı ise doğrulamadan sonra sınırlamada kullanır. İstemci IP'sini kendi D1 tablosuna kaydetmez. Cloudflare edge limitleri konuma göredir ve yaklaşıktır; D1 hassas işlem sayaçları ve yükleme kotaları atomik SQL ile ayrıca korunur.
- Kota aşımında HTTP 507; hız aşımında HTTP 429 ve `retryAfter` döner. 8.9 istemcisi bekleme sırasında diğer eşitleme yönünü çalıştırır.
- Kayıt ve çağrı şemasının mevcut davranışı korunur. Tamamlanmış mesajlar otomatik silinmez. Süresi geçmiş tamamlanmamış paketler mevcut planlı görevle temizlenir.
- Mevcut anahtar dağıtımı, şifre değiştirme ve cihaz yetkileri aynen kalır. Yönetici/cihaz izolasyonu 9.0 için ayrı migrasyon gerektirir. Bu koruma, bilinçli bir saldırının tüm Cloudflare kaynaklarını tüketmesini kesin olarak engellemez.

## Canlıya almadan önce
1. Cloudflare'da doğru Worker ve D1 veritabanını doğrula. Mevcut Worker sürümünü ve D1 geri yükleme noktasını kaydet; verileri veya ENROLLMENT_KEY'i dışa aktarmaya gerek yok. Kullanıcının anahtarlarını ve parolasını paylaşma.
2. D1 depolama kullanımını kontrol et. Mevcut şifreli veri yeni varsayılan kotanın üzerindeyse yeni yüklemeler reddedilir, eski mesajlar korunur. Gerekirse izin verilen plan dahilinde `AILEM_ACTOR_STORAGE_BYTES` ve `AILEM_FAMILY_STORAGE_BYTES` ortam değişkenlerini byte olarak ayarla. Bunlar gizli anahtar değildir. Ücretli plana geçiş veya veri silme yapılmamalıdır.
3. `AILEM_EDGE_RATE` binding'ini (900/60 saniye) ekle; aynı veritabanı binding adı `DB` ve mevcut gizli `ENROLLMENT_KEY` korunmalı. Rate Limiter bulunamıyorsa, D1 hassas işlem koruması çalışabilir ama genel trafik limiti etkin sayılmaz.
4. Worker kodunu `worker-8-9.mjs` ile değiştir. İlk geçerli istek D1'de `ailem_quota_*` ve `ailem_rate` tablolarını ve sayaç trigger'larını tek `DB.batch` ile oluşturup mevcut paketleri sayar. Eski mesajları veya giriş paketini değiştirmez. Migrasyon başarısızsa istekler 503 alır; önceki Worker sürümüne dön.
5. `/health` yanıtında `ready:true`, `securityProtocol:1`, `security.storageQuota:true`, `security.sensitiveRateLimit:true` ve tam koruma için `security.edgeRateLimit:true` gör. Ardından mevcut iki cihaz arasında normal küçük bir mesajla gönderme/alma kontrolü yap. Sağlık yanıtı tek başına gerçek cihaz testinin yerine geçmez.
6. Geri dönüş: Cloudflare Deployments'tan 8.3 Worker'a dön. Otomatik oluşturulan sayaç trigger'ları eski Worker'ın normal ekleme/silme işlemlerini saymaya devam eder; eski Worker yeni kotaları uygulamaz. Sayaçları veya aile verisini elle silme.

## Testler
```sh
node server/security-8-9-test.mjs
node server/integration-test.mjs
node server/integration-test.mjs --worker-89
node ailem-src/security-test.cjs
python3 ailem-src/build.py --check
```
Node 22.13+ `node:sqlite` kullanılır. Tüm sunucu testleri yerel, bellekteki yapay D1 uyarlamasını kullanır. Cloudflare gerçek çalışma ortamının sınırlarını, binding kurulumunu veya üretim verilerini doğrulamaz.
