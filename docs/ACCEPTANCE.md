# Definition of Done — kabul kriterleri kontrolü

Brief §9'daki kriterler ve brief'in teknik şartları. Her satırda kanıt (test adı, dosya, ekran görüntüsü) var.
Testler: `npm test` → **53 test / 5 dosya**, tamamı geçiyor. Tarayıcı E2E: `npm run browser-e2e` → geçiyor.

## §9 Kabul kriterleri

| # | Kriter | Durum | Kanıt |
|---|---|---|---|
| 1 | İşletme cüzdanla (SIWS) giriş yapıp plan oluşturabiliyor | ✅ | `tests/integration/api.test.ts` (nonce → imza → verify → replay/forged reddi → prepare → confirm), `tests/chain/program.test.ts` (create_plan), `browser-e2e` adım 2–3 (SIWS giriş + "Browser Test Plan" zincirde oluşturuldu) |
| 2 | Public checkout linki açılıyor; cüzdan bağlanıp imza verilebiliyor | ✅ | `browser-e2e` adım 5 (`/pay/pl_…` → Connect → "Subscribe with USDC" → izin ekranı → tek imza), `api.test.ts` checkout prepare/confirm/status |
| 3 | İlk ödeme alınıyor: %99,01 işletmeye, %0,99 platforma | ✅ | `program.test.ts`: zincir bakiyeleri tam olarak `9_901_000` ve `99_000` (10 USDC), iki bacak toplamı = 10 USDC; `checkout.test.ts` + `api.test.ts`: DB `fee=99000`, `merchant_amount=9901000`, gerçek tx ile |
| 4 | Otomatik dönem tahsilatı devnet'te çalışıyor | ⚠️ Kısmen | Tahsilat motoru (vadesi gelenleri seçme, atomik split, dunning, lease, idempotency) `tests/integration/dunning.test.ts` ile zaman yolculuğu yapılarak doğrulandı; gerçek program üzerinde ilk tahsilat + aynı dönemde ikinci tahsilatın program tarafından reddi `program.test.ts`'te doğrulandı. **Ancak:** (a) gerçek devnet'te canlı çalıştırma yapılamadı: public RPC faucet `410 Gone`, `faucet.solana.com` her airdrop için GitHub oturumu istiyor (kullanılan tarayıcı profili GitHub'a girişli değil), resmi PoW faucet ağı (`devnet-pow`, Rust 1.75 + statik OpenSSL ile derlendi) ise boş (faucet bakiyeleri ~0 SOL) → zincir testleri devnet'ten klonlanmış gerçek program binary'leriyle yerel validator'da koştu. **Kalan tek manuel adım:** `faucet.solana.com`'da GitHub ile giriş yapıp relayer adresine 5 SOL istemek. (b) 30 günlük dönemin gerçekten geçmesini beklemek gerektiğinden ikinci dönemin gerçek zincirde tetiklenmesi bu oturumda gözlemlenmedi. Devnet adımları README'de; kod farkı yok, sadece env. |
| 5 | Yetersiz bakiyede `payment.failed` + dunning akışı | ✅ | Gerçek zincir: `program.test.ts` (yetersiz bakiyede tx geri alınır, fon hareket etmez, `insufficient_funds` sınıflandırılır) + `checkout.test.ts` (ödeme `failed`, abone `active`, `dunning_attempts=1`, sonraki deneme +24s, `payment.failed` webhook). Zaman çizelgesi: `dunning.test.ts` (1→24s, 2→72s, 3→`past_due` + webhook + e-posta, sonraki başarıda `active`) |
| 6 | Dashboard: MRR, aktif abone, başarısız ödeme, ödemeler, tx linki (Solscan) | ✅ | `api.test.ts` `/api/overview` (MRR, aktif abone, hacim, ücret), `merchantDashboard`; `browser-e2e` adım 7 + `docs/screenshots/14-dashboard.png`, `13-payments.png` (Solscan tx linki) |
| 7 | Merchant webhook gidiyor (HMAC imzalı, test butonlu) | ✅ | `checkout.test.ts`: gerçek HTTP dinleyicisine `subscription.created`, `payment.succeeded`, `payment.failed`, `subscription.canceled` gitti; her istek `verifyWebhookSignature` ile doğrulandı. `api.test.ts`: webhook ekleme, `webhook.test` butonu, log kaydı, aç/kapat. `dunning.test.ts`: `subscription.past_due` |
| 8 | Abone portalından iptal edilebiliyor | ✅ | `browser-e2e` adım 6: `/portal` → SIWS → "Cancel subscription" → cüzdan `cancel_subscription` imzalar → zincirde `expires_at_ts` dönem sonuna ayarlanır → arayüz "Canceled / No further charges" (`docs/screenshots/10-portal-canceled.png`). `api.test.ts` portal session/list/cancel + imzasız iptalin reddi (409) |
| 9 | Para hiçbir noktada custoded değil (non-custodial) | ✅ | Tasarım gereği: relayer yalnızca planın `pullers` listesinde; program sadece `destinations` allowlist'ine ve dönem başına `amount` kadar çekime izin verir. `program.test.ts` bakiye hareketleri abone → işletme + fee cüzdanı; relayer bakiyesi fon almaz. Cüzdan özel anahtarları hiçbir yerde saklanmaz (SIWS sadece mesaj imzası doğrular) |
| 10 | Landing + fiyat (%0,99) + docs yayında | ✅ | `/` (`docs/screenshots/01-landing.png`), `/docs` (`17-docs.png`), `/terms`, `/privacy`; fiyat kutusu %0,99 ve örnek dağılım |

## Brief teknik şartları

| Şart | Durum | Not |
|---|---|---|
| Yerel Subscriptions Delegation Programı (`De1eg…avR44`), deploy yok | ✅ | Tüm zincir işlemleri bu programla; Anchor'a düşülmedi — yerel program yetti |
| Komisyon %0,99, `destinations`/`fee` incelemesi | ✅ | `destinations` bir **alıcı allowlist'i** (split değil); dönem limiti `amount`. Çözüm: aynı dönemde iki `transfer_subscription` (işletme payı + fee) tek atomik tx'te. `fee = floor(amount × 99 / 10000)`, yuvarlama işletme lehine. Kod: `packages/shared/src/index.ts`, `apps/web/src/lib/solana/charge.ts` |
| Tasarım: #0B0D12 koyu tema, #9945FF→#14F195 gradyan, Inter + JetBrains Mono | ✅ | `globals.css` token'ları, `layout.tsx` fontları; gradyan sadece logo/CTA/rozetlerde |
| 11 ekran | ✅ | `/`, `/signup`, `/login`, `/app`, `/app/plans`, `/app/subscribers`, `/app/payments`, `/app/integration`, `/app/settings`, `/pay/[planId]`, `/portal` (+ `/docs`, `/terms`, `/privacy`) |
| Postgres şeması (§6.5) | ✅ | `apps/web/migrations/001_init.sql` + `src/lib/schema.ts` (birebir aynı, testle garanti). `merchants, plans, subscriptions, payments, webhooks, webhook_logs, api_keys` + `sessions, auth_nonces, portal_sessions, email_logs, chain_events` |
| API endpoint'leri (§6.4) | ✅ | Hepsi mevcut (+ `/api/portal/session` brief'teki adıyla). Tam liste README ve `/docs`'ta |
| Helius indexer | ✅ | `POST /api/webhooks/helius` (secret korumalı) → `reconcileSignature`: program event'lerini (SubscriptionCreated/Cancelled/Transfer) tx inner instruction'larından çözer, `chain_events`'e yazar, `pending` ödemeyi `success`'e çevirir. **Helius'a bağımlı olmadan ücretsiz çözüm:** worker ve `/api/charges/run` her turda `reconcilePendingPayments` çağırır (zincirden bekleyen ödemeleri çözer; düşen tx'i `tx_not_found` ile başarısız sayıp yeniden dener). `api.test.ts` gerçek bir tahsilat tx'i üzerinden hem worker yolunu hem Helius rotasını doğruladı (2 transfer event'i); `dunning.test.ts` düşen tx senaryosunu. Helius bulut webhook aboneliği hesap gerektirdiği için canlı kurulamadı (artık zorunlu değil) |
| Wallet-adapter (Phantom, Solflare, Backpack, MetaMask Solana) | ✅ | `@solana/wallet-adapter-react` + Phantom/Solflare/Backpack adaptörleri; MetaMask (Solana) ve diğerleri Wallet Standard ile otomatik |
| SDK (`@recurla/sdk` + `<RecurlaButton>`) | ✅ | `packages/sdk`, `npm run sdk:build` başarılı; `Recurla.checkout.createLink`, `plans/subscriptions/payments`, `verifyWebhookSignature`, `RecurlaButton` |
| SIWS (domain + nonce + expiry) | ✅ | Mesaj sunucuda üretilip saklanır (`auth_nonces`), tek kullanımlık, 10 dk geçerli; ed25519 doğrulama `tweetnacl` ile; replay/forge reddi testli |
| Güvenlik (§6.8) | ✅ | Webhook HMAC (`X-Recurla-Signature`), API key SHA-256 hash + prefix, sabit pencere rate limit, cüzdan özel anahtarı saklanmaz, production'da özel ağ webhook URL'leri engelli, güvenlik başlıkları (`next.config.ts`) |
| Hata yönetimi (§6.9) | ✅ | Yetersiz bakiye, iptal edilen abonede çekim yok, çift charge idempotent (lease + partial unique index + zincir dönem limiti), onay gecikmesi `pending → success` (indexer), timeout'ta 60 sn sonra tekrar, ağ hatasında lease serbest bırakılır ve sonraki turda yeniden denenir |
| Önce devnet, testler geçince mainnet planı | ⚠️/✅ | Kod devnet'e hazır; canlı devnet koşusu için sadece faucet'ten SOL gerekiyor (README "Running on real devnet"). Mainnet planı: `docs/MAINNET_PLAN.md` |

## Bu ortamda doğrulanamayanlar (dürüst not)

1. **Canlı devnet koşusu:** devnet SOL'u alınamadı (public RPC faucet `410 Gone`; web faucet GitHub oturumu istiyor; PoW faucet ağı boş). Aynı program binary'leri yerel validator'a devnet'ten klonlanarak test edildi; işlem formatı, program ID'si ve runtime aynı. Tek eksik: faucet'ten relayer adresine 5 SOL.
2. **Gerçek 30 günlük dönem sonrası ikinci tahsilat:** zincir saati beklemeden ikinci dönem tetiklenemez. Motorun zaman çizelgesi mock'lu testlerle, ilk tahsilatın zincir kodu ise gerçek programla doğrulandı.
3. **Helius bulut webhook'u:** imza doğrulama + event çözümleme gerçek tx ile test edildi; Helius hesabı olmadan canlı abonelik kurulamadı. Zorunlu değil: worker tarafındaki `reconcilePendingPayments` aynı işi Helius olmadan yapıyor (gerçek tx ile test edildi).
4. **Tarayıcıda gerçek Phantom/MetaMask eklentisi:** başlıksız Chromium'da WebCrypto ile Phantom uyumlu mock cüzdan kullanıldı; adaptör arayüzü ve işlem imzalama akışı gerçek kodla çalıştı.
5. **Mainnet:** kasıtlı olarak yapılmadı; plan `docs/MAINNET_PLAN.md`.
