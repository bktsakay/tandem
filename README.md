# Claude Duo

Claude Code'u **iki ayrı Claude hesabıyla**, aynı bilgisayarda, yan yana kullanmak için masaüstü arayüzü.
Terminal görünümü yoktur: solda oturumlar ve hesaplar, ortada sohbet, sağda ortam paneli bulunur.

> **Resmi bir Anthropic ürünü değildir.** Claude Duo bağımsız, gayriresmi bir araçtır; Anthropic ile bir bağlantısı
> yoktur ve Anthropic tarafından desteklenmez. "Claude" ve "Claude Code" Anthropic'in markalarıdır. Bu araç yalnız
> kendi bilgisayarında kurulu resmi `claude` komutunu çalıştırır; kullanım Anthropic'in koşullarına tabidir.

İçeride resmi `claude` komutu (Claude Code) çalışır. Uygulama Claude'un girişini taklit etmez:
giriş ve çıkış Claude Code'un kendi `claude auth login` / `claude auth logout` akışıyla yapılır,
şifre ve belirteçler uygulamaya hiç girmez. Hesapları ayıran tek şey, her hesabın alt sürecine
verilen ayar klasörüdür:

| Hesap | Ayar klasörü |
|---|---|
| Hesap 1 | `~/.claude` (Claude Code'un varsayılanı; değişken verilmez) |
| Hesap 2 | `~/.claude-hesap2` (`CLAUDE_CONFIG_DIR` yalnız o alt sürece verilir) |

## Nasıl açılır

Masaüstündeki **Claude Duo** kısayoluna çift tıkla. Kısayol yoksa ya da klasörü taşıdıysan:

```powershell
npm run kisayol
```

İlk kurulum (yalnız bir kez, bu klasörde):

```powershell
npm install
```

Gerekenler: Node.js, Claude Code (`claude` komutu) ve Microsoft Edge (ya da Chrome).

## İlk kullanım

1. Sol alttaki hesap satırına tıkla, **Giriş yap**'ı seç. Tarayıcıda Claude'un giriş sayfası açılır;
   orada **Google ile devam et**'i seç. Sayfa bir kod verirse giriş penceresindeki kutuya yapıştırıp Enter'a bas.
   Bunu iki hesap için birer kez yaparsın.
2. **Yeni oturum**'a bas, hesabı ve proje klasörünü seç.
3. Alttaki kutuya yaz. `Enter` gönderir, `Shift+Enter` yeni satır açar, `Esc` Claude'u durdurur.

## Neler var

- **Oturumlar (sol):** her oturum bir hesap + bir klasördür; hesap başına istediğin kadar oturum açılır.
  Oturumlar ve sohbet geçmişi kapatıp açınca geri gelir, sohbet kaldığı yerden sürer.
  `Ctrl+1…9` ile oturumlar arasında geçilir. Satırdaki `⋯` menüsü: yeni sohbet, klasörü değiştir, kapat.
- **Hesaplar (sol alt):** giriş durumu, Giriş yap / Hesap değiştir / Çıkış yap.
- **Sohbet (orta):** yanıtlar akarak gelir; araç çağrıları açılır kartlar, izin soruları
  "İzin ver / Hep izin ver / Reddet" kartı, Claude'un soruları seçenekli kart olarak görünür.
- **Görsel gönderme:** kutuya `Ctrl+V` ile yapıştır, sürükle-bırak ya da `+` düğmesi.
  Görsel geçici klasöre (`%TEMP%\claude-ikili`) PNG olarak kaydedilir, kutunun üstünde önizlemesi ve
  kaldırma düğmesi çıkar, gönderilince iletinin içine gömülür. Görsel olmayan dosyalar yol olarak eklenir.
- **Model, efor ve izin kipi:** yazı kutusunun altından seçilir. Efor yalnız Claude Code açılırken verilebildiği
  için, değiştirdiğinde Claude arka planda aynı sohbete devam ederek yeniden açılır.
- **Kullanım ve sınırlar:** sol alttaki hesap menüsünden. 5 saatlik ve haftalık sınırın ne kadarının dolduğunu,
  ne kadar kaldığını ve ne zaman sıfırlanacağını gösterir (Claude Code'un kendi verisi). Aynı menüde
  claude.ai hesap ayarları sayfasına bağlantı vardır.
- **Klasör seçimi:** Windows'un kendi klasör penceresi açılır (`scripts/klasor-sec.ps1`); açılamazsa
  uygulamanın kendi klasör penceresine düşülür.
- **Ortam paneli (sağ):** klasör, git dalı, hesap, **Remote Control** anahtarı (açılınca bağlantısı görünür),
  bu sohbette yazılan dosyalar (Çıktılar), git değişiklik sayısı ve arka plan görevleri.
  Bir arka plan görevine (alt ajana) tıklayınca yazışması panelde açılır.

## Bilinmesi gerekenler

- **Neden Electron değil:** Windows Akıllı Uygulama Denetimi açık olan bilgisayarlarda imzasız
  `electron.exe` engelleniyor (resmi Electron sürümleri imzasız). Bu yüzden uygulama, kurulu Node.js
  ile çalışan küçük bir yerel sunucu ve Edge'in "uygulama penceresi"nden oluşur; ikisi de imzalıdır.
  Aynı nedenle tek dosyalık kurulum `.exe`'si üretilemez (imzasız olacağı için engellenir).
- **Üstteki pencere çubuğu:** pencereyi Edge çizdiği için küçült/büyüt/kapat düğmeleri ayrı bir şeritte
  durur. İstersen pencerenin `⋯` menüsünden "Uygulamalar › Bu siteyi uygulama olarak yükle" deyip başlık
  çubuğundaki `^` düğmesiyle "pencere denetimleri içerikte" kipini açmayı deneyebilirsin; sayfa buna
  hazırlandı ama bu yol denenmedi.
- **Güvenlik:** sunucu yalnız `127.0.0.1`'i dinler; her açılışta üretilen belirteç olmadan gelen
  istekleri reddeder. Pencere kapanınca sunucu ve çalışan Claude süreçleri de kapanır.
- **Veriler:** oturum listesi ve sohbet geçmişi `~/.claude-ikili` klasöründedir. Pencere için ayrı bir
  Edge profili kullanılır (`~/.claude-ikili/pencere-profili`); kendi Edge profiline dokunulmaz.
- **Ctrl+W** pencereyi kapatır; Claude çalışırken tarayıcı onay sorar.

## Geliştirme

```powershell
npm start
```

| Dosya | İş |
|---|---|
| `src/server.js` | Yerel sunucu: sayfa, API, WebSocket, pencereyi açma, giriş penceresinin PTY'si |
| `src/claude.js` | `claude`'u sohbet kipinde (stream-json) çalıştırma, izin ve denetim iletileri |
| `src/renderer/app.js` | Kabuk: oturumlar, hesaplar, ortam paneli, yazı kutusu |
| `src/renderer/chat.js` | Sohbet görünümü: balonlar, araç kartları, izin ve soru kartları |
| `src/renderer/md.js` | Markdown çizici |
| `scripts/kisayol-olustur.ps1` | Masaüstü kısayolu |
| `scripts/klasor-sec.ps1` | Windows'un klasör seçme penceresi |

## Lisans

[MIT](LICENSE)
