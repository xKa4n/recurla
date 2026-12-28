# En ucuz ve en sade kurulum — tek VPS (mainnet)

Tek küçük sunucuda her şey: Next.js uygulaması + billing worker + PostgreSQL + Caddy (otomatik HTTPS).
Kod tarafındaki tek komut `deploy/setup.sh`; gerisi bu sayfadaki adımlar.

**Aylık maliyet:** sunucu ~€4–5 (Hetzner CX22) + domain (~$10–12/yıl). Başka zorunlu gider yok.
**Tek seferlik:** relayer cüzdanına ~0,30 SOL (işlem ücretleri için; SOL fiyatına göre ≈ $18–25).

## 0. Önceden hazırla (5 dakika)

1. **Domain:** `recurla.com`'u al (Cloudflare Registrar / Porkbun). DNS panelinde:
   - `A` kaydı `@` → VPS IP adresi
   - `A` kaydı `www` → VPS IP adresi
   - Cloudflare kullanıyorsan kayıtları başta **DNS only** (gri bulut) yap; sertifika alındıktan sonra istersen proxy'yi açarsın (SSL modu **Full (strict)**).
2. **İki Phantom cüzdanı (mainnet):**
   - **Fee cüzdanı (soğuk):** yeni cüzdan aç, sadece **adresini** not al. Özel anahtarını kimseye verme.
   - **Relayer cüzdanı:** ayrı bir cüzdan aç. Phantom → "Show private key" → base58 anahtarı kopyala (bu, sunucudaki `RELAYER_SECRET_KEY` olacak). İçine sadece **0,30 SOL** koy; fonları bu cüzdanda tutma.
3. **VPS:** Hetzner Cloud → CX22 (2 vCPU / 4 GB, ~€4,5/ay) → Ubuntu 24.04 → SSH anahtarı ekle → oluştur → IP adresini not al.

## 1. Sunucuya bağlan ve kodu al

```bash
ssh root@SUNUCU_IP

apt-get update && apt-get install -y git
git clone --depth 1 https://github.com/xKa4n/recurla.git /opt/recurla/app
cd /opt/recurla/app

cp deploy/env.production.example apps/web/.env.local
nano apps/web/.env.local
```

`.env.local` içinde doldurman gerekenler:
- `NEXT_PUBLIC_APP_URL=https://recurla.com`
- `NEXT_PUBLIC_FEE_WALLET=<fee cüzdanı adresi>`
- `RELAYER_SECRET_KEY=<relayer base58 özel anahtarı>`
- `CRON_SECRET=<openssl rand -hex 24 çıktısı>`
- `HELIUS_WEBHOOK_SECRET=<openssl rand -hex 24 çıktısı>` (Helius kullanmasan da doldur)
- `NEXT_PUBLIC_SOLANA_RPC_URL` / `SOLANA_RPC_URL`: ücretsiz Helius hesabı açıp (1M kredi/ay) kendi RPC URL'ini koyman önerilir; yoksa public RPC de çalışır (yavaş, 429'da otomatik tekrar dener).
- `DATABASE_URL` satırına dokunma; script dolduracak.

## 2. Kurulumu çalıştır

```bash
DOMAIN=recurla.com bash deploy/setup.sh
```

Script sırayla: Node 20 + PostgreSQL + Caddy kurar, `recurla` kullanıcısını ve veritabanını oluşturur, bağımlılıkları yükleyip build alır, `recurla-web` ve `recurla-worker` systemd servislerini başlatır, Caddy'yi ayarlar (https sertifikası otomatik). 2–4 dakika sürer.

İlk çalıştırmada `.env.local` yoksa script onu örnek dosyadan oluşturup durur: dosyayı doldurup aynı komutu tekrar çalıştır.

Kontrol:
```bash
journalctl -u recurla-web -n 20 --no-pager     # uygulama logu
journalctl -u recurla-worker -n 20 --no-pager  # tahsilat worker logu
curl -I https://recurla.com                    # 200/307 dönmeli
```

## 3. Yayın sonrası ilk test (canary)

1. `https://recurla.com` → cüzdanla kayıt ol → işletme adı + payout cüzdanı.
2. **Plans → New plan**: örneğin `Test`, **0.01 USDC**, monthly. Cüzdanınla imzala.
3. Başka bir cüzdanla (biraz USDC olan) checkout linkini aç → abone ol → ilk ödeme kendi payout cüzdanına, 0.000099 USDC fee cüzdanına düşmeli. Solscan'de tx'i gör.
4. Portal → abone olarak iptal et → durum `Canceled` olmalı.
5. Webhook istersen: Integration → endpoint ekle → Test butonu yeşil olmalı.

## 4. Günlük işler

```bash
# güncelleme
cd /opt/recurla/app && git pull && npm ci && npm run build && systemctl restart recurla-web recurla-worker

# günlük yedek (crontab -e)
0 4 * * * pg_dump -U recurla recurla | gzip > /var/backups/recurla-$(date +\%F).sql.gz
```

- **Relayer SOL'u:** `journalctl`/cüzdanından ara sıra bak; 0.05 SOL altına düşerse cüzdana SOL gönder.
- **Helius webhook (opsiyonel):** worker bekleyen ödemeleri zaten zincirden uzlaştırıyor. İstersen Helius'ta program `De1egAFMkMWZSN5rYXRj9CAdheBamobVNubTsi9avR44` için webhook ekle → `https://recurla.com/api/webhooks/helius?secret=<HELIUS_WEBHOOK_SECRET>`.
- **E-posta (opsiyonel):** Resend'de ücretsiz hesap aç, domainini doğrula, `RESEND_API_KEY` + `EMAIL_FROM` ekle, servisleri yeniden başlat.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| `https://` açılmıyor | DNS `A` kaydı VPS IP'sine bakıyor mu? Cloudflare'de gri bulut mu? `journalctl -u caddy -n 30` |
| Sayfa 502 | `journalctl -u recurla-web -n 50` — genelde `.env.local` eksik alan |
| Tahsilat olmuyor | `journalctl -u recurla-worker -f`; relayer SOL'u var mı; `NEXT_PUBLIC_FEE_WALLET` işletmenin payout cüzdanından farklı mı |
| Public RPC yavaş/429 | Helius ücretsiz RPC URL'ini `SOLANA_RPC_URL` ve `NEXT_PUBLIC_SOLANA_RPC_URL`'e koy |
| Build hatası | `apps/web/.env.local` içindeki `NEXT_PUBLIC_*` değerleri build sırasında gömülür; değiştirince yeniden build al |

> Not: `deploy/setup.sh` bu depodakiyle ilk kez gerçek bir VPS'te çalıştırılacak. Bir adımda takılırsan çıktıyı bana ver, düzeltip devam ederiz (log: `/tmp/recurla-build.log`, `journalctl`).
