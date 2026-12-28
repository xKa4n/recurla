# Mainnet Yayın Planı

Hedef: aynı kod tabanını Solana **mainnet-beta**'da gerçek USDC/USDT ile güvenli, düşük maliyetli ve geri alınabilir şekilde yayına almak. Program deploy edilmez; ana ağdaki yerel Subscriptions programı (`De1egAFMkMWZSN5rYXRj9CAdheBamobVNubTsi9avR44`) kullanılır.

Ön koşul: README'deki "Running on real devnet" adımları devnet'te uçtan uca bir kez geçilmiş olmalı (en az: SIWS → plan → checkout → ilk tahsilat → webhook → portal iptal). Devnet SOL'u için <https://faucet.solana.com>.

---

## 1. Mainnet'ten önce tamamlanacak kararlar

| Konu | Karar / öneri | Neden |
|---|---|---|
| **Platform fee cüzdanı** | Ayrı, soğuk bir cüzdan (tercihen Squads multisig vault adresi). `NEXT_PUBLIC_FEE_WALLET` bu adres olur; özel anahtarı sunucuda **bulunmaz** | Fee cüzdanı yalnızca alıcı; program dışına para çıkarılamaz. Multisig yönetici riskini azaltır. Vault adresi USDC ATA sahibi olabilir |
| **Relayer (puller)** | Ayrı sıcak cüzdan, üzerinde sadece tx ücreti + eksik ATA rent'i için ~1–3 SOL. Bakiye 0.3 SOL altına düşünce uyarı | Relayer fonları kontrol edemez (program `destinations` allowlist'i); yine de minimum tutulur |
| **RPC** | Server: Helius/QuickNode/Triton (dedicated, rate limit yüksek). Browser: ayrı, domain kısıtlı/public RPC anahtarı | Public RPC mainnet'te agresif rate limit uygular; checkout + dashboard aynı RPC'yi yer |
| **Mint'ler** | USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, USDT `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` (kod varsayılanları) | Resmi Circle/Tether mints |
| **Cluster / explorer** | `NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta` → SIWS chain id mainnet genesis, Solscan linkleri `?cluster`'sız | Env ile otomatik |
| **DB** | Yönetilen Postgres (Supabase/Neon/RDS), günlük yedek + PITR, TLS (`sslmode=require`), ayrı `DATABASE_URL` | Şema migration'ı `migrations/001_init.sql` (veya `SCHEMA_SQL`) |
| **Hosting** | Web/API: Vercel Pro (veya Node sunucu). Worker: küçük VPS (Hetzner ~€5) systemd altında **veya** Vercel Cron → `POST /api/charges/run` (1 dk'da bir, `CRON_SECRET`) | Worker 30 sn'de bir vadesi gelenleri tarar; iki worker aynı anda çalışsa da lease + zincir limiti güvenli |
| **Indexer** | Helius webhook: program `De1eg…avR44`, tüm tx'ler → `https://recurla.com/api/webhooks/helius?secret=<HELIUS_WEBHOOK_SECRET>` | Worker'ın kaçırdığı/geciktirdiği onayları uzlaştırır |
| **E-posta** | Resend hesabı, doğrulanmış `recurla.com` domaini, `RESEND_API_KEY` + `EMAIL_FROM` | Past-due bildirimleri |
| **Domain / SSL** | `recurla.com` Vercel'e, `www` → apex redirect; HSTS başlığı kodda açık | `NEXT_PUBLIC_APP_URL=https://recurla.com` build sırasında set edilmeli (checkout linkleri, QR, SIWS URI) |

---

## 2. Mainnet yayın adımları (sırayla)

1. **Anahtar üretimi (çevrimdışı):**
   - Fee cüzdanı: Squads multisig (2/3) → vault adresi `FEE_WALLET`.
   - Relayer: `solana-keygen new -o relayer-mainnet.json` → `RELAYER_SECRET_KEY` (base58 veya JSON) sadece sunucu env'inde; dosya izinleri `600`, yedek şifreli kasada.
   - Mainnet SOL temini: relayer'a 2 SOL, ilk işletme cüzdanına plan rent'i için ~0.05 SOL.
2. **Altyapı:** Postgres aç → migration'ı uygula (`psql "$DATABASE_URL" -f apps/web/migrations/001_init.sql`) → Vercel projesi (repo kökü, `apps/web`) ortam değişkenlerini gir → deploy.
3. **Worker:** VPS'e Node 20 kur, repoyu çek, `npm ci`, `.env` (yalnız worker'ın ihtiyacı: `DATABASE_URL`, `SOLANA_RPC_URL`, `RELAYER_SECRET_KEY`, `NEXT_PUBLIC_*` sunucu tarafı) → systemd unit:
   ```ini
   [Service]
   WorkingDirectory=/opt/recurla/apps/web
   ExecStart=/usr/bin/npx tsx scripts/worker.ts
   Restart=always
   EnvironmentFile=/opt/recurla/apps/web/.env
   ```
   Alternatif: Vercel Cron `POST https://recurla.com/api/charges/run` (header `Authorization: Bearer $CRON_SECRET`).
4. **Helius webhook:** dashboard → Webhooks → program hesabı `De1eg…avR44` → URL + secret. Test: kendi tx'ini `curl` ile `/api/webhooks/helius`'a gönder (README'deki gibi) ve `chain_events` tablosuna düştüğünü gör.
5. **Canary (kendi paranla, küçük tutar):**
   - Test işletme hesabı (kendi cüzdanın) → `0.01 USDC / aylık` plan (10 000 base unit) → mainnet'te oluştur (tx Solscan'de görünmeli).
   - Test abone cüzdanı: checkout → izin → ilk ödeme → işletme cüzdanında **0.009901 USDC**, fee cüzdanında **0.000099 USDC**; `payments` satırı `success`, tx imzası Solscan'de.
   - Portal → iptal → `expires_at_ts` dönem sonu; `subscription.canceled` webhook'u.
   - Yetersiz bakiyeli ikinci test abonesi → `payment.failed` + dunning zamanlaması (`next_charge_ts` +24s).
   - Worker loglarında tahsilat; `/api/webhooks/helius` ile aynı tx'i tekrar gönder → `applied: none` (idempotent).
6. **İzleme ve alarm:** aşağıdaki §4. Sorun yoksa landing'deki "View demo checkout" mainnet demo planına yönlendirilebilir (`NEXT_PUBLIC_DEMO_PLAN_ID`).
7. **Kapalı beta:** 5–10 davetli işletme (oyun/DAO/creator). İlk hafta günlük log incelemesi, webhook başarı oranı > %95, başarısız tahsilat oranı < %5.
8. **Herkese açılış:** ürün hunt / topluluk duyuruları, docs ve fiyat sayfası yayında.

**Geri alma (rollback):** Worker'ı durdur (tahsilat anında durur) → gerekirse tüm planları `UPDATE plans SET active = false` (yeni checkout + otomatik çekim durur, mevcut abonelik verisi korunur) → Vercel'de önceki deployment'a dön. Zincirdeki planlar işletmeye ait kalır; işletme kendi cüzdanıyla tahsil edebilir. Veri kaybı riski yalnızca DB migration'larındadır; bu yüzden şema değişiklikleri geriye uyumlu olmalı.

---

## 3. Güvenlik kontrol listesi

- [ ] `RELAYER_SECRET_KEY` sadece worker/API sunucusunda; client bundle'da ve repoda yok (`NEXT_PUBLIC_` değil).
- [ ] Fee cüzdanı ayrı ve soğuk; relayer ile aynı adres **değil** (kod eşitliği reddeder).
- [ ] `CRON_SECRET`, `HELIUS_WEBHOOK_SECRET`, DB şifresi güçlü ve farklı; Vercel/VPS env'lerinde.
- [ ] `SESSION_COOKIE` production'da `secure` (kod `NODE_ENV=production`'da otomatik).
- [ ] Rate limit: tek instance'ta bellek içi; birden fazla instance/Vercel serverless'ta Redis/Upstash'e taşı (limitler: auth 40/dk, checkout 60/dk, API key 120/dk).
- [ ] Webhook URL doğrulaması production'da özel IP/localhost'u engeller (`ALLOW_PRIVATE_WEBHOOKS=1` mainnet'te **kapalı** olmalı).
- [ ] Güvenlik başlıkları `next.config.ts`'te (nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, HSTS).
- [ ] API anahtarları SHA-256 hash; sızıntıda Integration'dan anında revoke.
- [ ] DB'ye erişim yalnızca uygulama; yedekler şifreli; `pg_dump` erişimi kısıtlı.
- [ ] Helius/Resend/RPC anahtarları ayrı ve harcama limitli.
- [ ] Bağımlılık taraması: `npm audit` + Dependabot; Solana program güncellemeleri (`@solana/subscriptions`, `@solana/kit`) changelog takibi.
- [ ] Loglarda cüzdan adresi dışında kişisel veri yok; hata logları 30 gün.

---

## 4. İzleme (minimum)

| Sinyal | Nasıl | Alarm eşiği |
|---|---|---|
| Relayer SOL bakiyesi | `getBalance(RELAYER)` — 5 dk'da bir cron/uptime check | < 0.3 SOL → top up |
| Worker canlılığı | Worker her turda `console.log` + harici heartbeat (ör. Better Stack / cron-job.org ping'i); Vercel Cron'da job failure e-postası | 5 dk heartbeat yok |
| Başarısız tahsilat oranı | `payments` tablosu (`status='failed'` / toplam, son 24s) | > %15 → incele |
| `past_due` sayısı | `subscriptions.status='past_due'` | Ani artış |
| Webhook teslim oranı | `webhook_logs.ok=false` oranı | > %10 |
| Ödeme gecikmesi | `payments.status='pending'` > 5 dk | Indexer/Helius kontrolü |
| Uygulama hataları | Sentry (veya Vercel logs) — 5xx, `charge_run_failed`, `confirm_failed` | herhangi biri |
| Uptime | `/` ve `/api/config` 1 dk'da bir | 2 başarısız deneme |

---

## 5. Hukuk / uyum notları (avukat onayı gerekir)

- Recurla yazılım altyapısıdır; fon saklamaz, para transferi hizmeti vermez, fiat/card yok, token/coin çıkarmaz. Terms/Privacy sayfaları bu çerçevede hazırlandı (taslak — hukuk kontrolü şart).
- Site İngilizce ve global; Türkiye pazarı hedeflenmiyor (brief §10). Yine de işletmelerin bulunduğu ülkelere göre kısıtlama listesi (ör. yaptırım ülkeleri) ve şüpheli cüzdan taraması (Helius/Chainalysis oracle) v2'de eklenebilir.
- Komisyon faturalandırması ve vergi: fee cüzdanının bulunduğu şirket/ülkeye göre KDV/fatura akışı belirlenmeli.
- İşletme sözleşmesi: işletmenin sattığı üründen ve iade/iptal politikasından işletme sorumlu; abonelik iptali zincirde anında ve geri alınamaz şekilde çalışır.

---

## 6. Tahmini aylık maliyet (başlangıç, düşük trafik)

| Kalem | Tahmini |
|---|---|
| Vercel Pro | $20 |
| VPS (worker, Hetzner CX22) | ~€5 |
| Postgres (Neon Launch / Supabase Pro) | $0–25 |
| Helius (RPC + webhook, Starter/Growth) | $50–100 |
| Resend | $0 (3k e-posta/ay ücretsiz) |
| Domain + izleme | ~$5–15 |
| **Toplam** | **~$85–165 / ay** |

Başabaş noktası: ~$100/ay maliyetle aylık ~$10.000 işlem hacmi (≈ 20 işletme × $500). Brief §7 örneği: 100 işletme × $500 = $50k hacim → $495/ay komisyon.

---

## 7. Yayın sonrası ilk 30 gün (v2 sırası)

1. Webhook otomatik yeniden deneme kuyruğu (şu an tek deneme + log) ve imza rotasyonu.
2. Rate limit'i Redis'e taşıma; çoklu instance.
3. Aboneye e-posta hatırlatma (abone e-postası toplama opsiyonu + KVKK/GDPR metni).
4. Deneme süresi ve kademeli planlar; plan fiyatı değiştirme akışı (eski planı sunset + yeni plan).
5. Ekip/rol yönetimi, white-label checkout, EVM (Polygon) desteği.
6. SDK'yı npm'e yayınlama (`@recurla/sdk`), GitHub repo public + örnek uygulama.
