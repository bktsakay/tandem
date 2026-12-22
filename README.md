# Tandem

[Claude Code](https://claude.com/claude-code)'u **birden çok Claude hesabıyla**, aynı bilgisayarda, yan yana kullanmak için masaüstü arayüzü (Windows).
Terminal görünümü yoktur: solda oturumlar ve hesaplar, ortada sohbet, sağda ortam paneli bulunur.

*A Windows desktop UI for running Claude Code with several Claude accounts side by side. [English summary below.](#english)*

![Tandem ekran görüntüsü](docs/ekran.png)

*Görseldeki sohbet örnek verilerle oluşturulmuştur.*

> **Resmi bir Anthropic ürünü değildir.** Tandem bağımsız, gayriresmi bir araçtır; Anthropic ile bir bağlantısı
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
| Eklediğin her hesap | `~/.claude-hesap3`, `~/.claude-hesap4`, … |

## Kurulum

Gerekenler: **Windows 10/11**, [Node.js](https://nodejs.org) ve [Claude Code](https://claude.com/claude-code) (`claude` komutu).
Pencere, Windows'la gelen WebView2 bileşeniyle açılır; o yoksa Microsoft Edge ya da Chrome kullanılır.

1. Depoyu indir (yeşil **Code** düğmesi › **Download ZIP**) ve bir klasöre aç, ya da `git clone` ile al.
2. Klasördeki **`kur.cmd`** dosyasına çift tıkla. Bağımlılıkları yükler, pencere bileşenini (WebView2 SDK, Microsoft imzalı,
   nuget.org'dan) indirir ve masaüstüne **Tandem** kısayolunu koyar.
3. Kısayola çift tıkla.

Elle kurmak istersen: `npm install`, `npm run pencere`, sonra `npm run kisayol`. Klasörü taşırsan `npm run kisayol`'u yeniden çalıştır.

## İlk kullanım

1. Sol alttaki hesap satırına tıkla, **Giriş yap**'ı seç. Tarayıcıda Claude'un giriş sayfası açılır;
   orada **Google ile devam et**'i seç. Sayfa bir kod verirse giriş penceresindeki kutuya yapıştırıp Enter'a bas.
   Bunu her hesap için bir kez yaparsın.
2. **Yeni oturum**'a bas, hesabı ve proje klasörünü seç.
3. Alttaki kutuya yaz. `Enter` gönderir, `Shift+Enter` yeni satır açar, `Esc` Claude'u durdurur.

## Neler var

- **Oturumlar (sol):** her oturum bir hesap + bir klasördür. Liste alttaki seçicide seçili hesabın oturumlarını
  gösterir, en son kullanılan en üstte; hesap değişince liste de değişir ve o hesabın son oturumu açılır.
  Başka bir hesapta yanıt bekleyen oturum varsa seçicide küçük bir nokta çıkar. Kapatıp açınca geri gelirler.
- **Oturum menüsü (`⋯`):** başlıkta ve satırda aynı menü açılır: şununla aç (Dosya Gezgini, VS Code, Terminal),
  sabitle `P`, okunmamış işaretle `U`, yeniden adlandır `R`, başka hesaba taşı, dallandır `F`, izin modu, arşivle `A`,
  sil `Backspace`. Harfler menü açıkken çalışan kısayollardır. **Dallandır** aynı sohbetten devam eden ikinci bir
  oturum açar; **Taşı** oturumu başka hesaba alır (sohbet o hesapta sıfırdan başlar); arşivlenenler listenin altındaki
  **Arşiv** bölümünde durur. `Ctrl+1…9` ile geçilir. Satırdaki `⋯` menüsü: yeni sohbet, sohbetler, klasörü değiştir, kapat.
- **Otomatik ad:** oturum, sohbetin ilk iletisine göre adlandırılır; elle ad verirsen o geçerli olur.
- **Ad ve sabitleme:** `⋯` menüsünden oturuma ad verilir ya da oturum en üstteki **Sabitlenmiş** bölümüne alınır.
  Aynı menüden sohbet Markdown dosyası olarak dışa aktarılır.
- **Arama:** sol üstteki kutu (`Ctrl+K`) oturumları ad ve klasöre göre, tüm hesaplarda arar.
- **Eski sohbetler:** `⋯` › **Sohbetler**, Claude Code'un o klasör için tuttuğu sohbetleri listeler; birine
  tıklayınca kaldığı yerden sürer.
- **Hesap seçici (sol alt):** tek satır, seçili hesabı ve **kullanım halkasını** (en dolu sınırın yüzdesi) gösterir.
  Tıklayınca hesaplar arasında geçilir; giriş, çıkış, yeniden adlandırma ve hesap ekleme (en çok 8) aynı menüdedir.
  **Yeni oturum** seçili hesapla açılır.
- **Kullanım ve sınırlar:** sol alttaki kullanım halkasından ya da hesap menüsünden. Son okunan değerler hemen gösterilir, yenisi arkada okunur. Bir hesap %80 ve %95'i geçince bir kez uyarı gelir. 5 saatlik ve haftalık sınırın ne kadarının dolduğunu, ne kadar
  kaldığını ve ne zaman sıfırlanacağını gösterir (Claude Code'un kendi verisi).
- **Sınır dolunca:** sohbette sınırın dolduğunu ve ne zaman sıfırlanacağını söyleyen bir kart çıkar.
- **Sohbet (orta):** yanıtlar akarak gelir. Art arda gelen araç çağrıları tek satırda toplanır
  ("2 dosya düzenlendi, 3 komut çalıştı"), tıklayınca açılır. İzin soruları "İzin ver / Hep izin ver / Reddet"
  kartı, Claude'un soruları seçenekli kart olarak görünür.
  Tur bitince o turda değişen dosyalar satır sayılarıyla özetlenir (tıklayınca farkı açılır); yanıtların üzerine
  gelince **Kopyala** düğmesi çıkar; çalışan alt ajanlar kutunun üstünde gösterilir.
- **Yazı kutusu:** `/` yazınca Claude Code'un komutları, `@` yazınca klasördeki dosyalar önerilir.
  Model, efor ve izin kipi kutunun altından seçilir. Alt satırdaki klasör düğmesi (Gezgin'de göster, depoyu GitHub'da aç,
  yolu kopyala, klasörü değiştir, terminalde aç), **Yerel** düğmesi (aynı klasörde yeni oturum, başka hesapla yeni oturum)
  ve dal düğmesi (dal değiştir, dal adını kopyala) birer menü açar.
- **İletiyi düzenle:** kendi iletinin üzerine gelince **Düzenle**, metni yazı kutusuna geri koyar; **Kopyala** da oradadır.
- **Geri al:** tur sonu dosya özetindeki düğme, o turun dosya değişikliklerini Claude Code'un denetim noktasından eski
  haline döndürür (sohbet silinmez).
- **Terminal bölmesi:** başlıktaki düğme ya da `Ctrl+J`; oturumun klasöründe, o hesabın ayarlarıyla bir PowerShell açar.
- **Görsel gönderme:** kutuya `Ctrl+V` ile yapıştır, sürükle-bırak ya da `+` düğmesi. Görsel geçici klasöre
  (`%TEMP%\claude-ikili`) PNG olarak kaydedilir, önizlemesi çıkar ve iletinin içine gömülür.
- **Çalışma göstergesi:** Claude çalışırken dönen bir kıvılcım, o an ne yaptığını söyleyen yazı ("Komut çalıştırılıyor",
  "Dosya düzenleniyor · app.ts") ve geçen süre.
- **Dosya görünümü:** bir çıktıya ya da değişen dosyaya tıklayınca sağ panel genişler; satır numaralı, renklendirilmiş kod ve
  son kayda göre eklenen / silinen satırlar gösterilir.
- **Sağ tık menüsü:** tarayıcının menüsü yerine tıklanan yere göre uygulamanın kendi menüsü (oturum seçenekleri, kes / kopyala /
  yapıştır, iletiyi ya da kodu kopyala, terminalde kopyala / yapıştır).
- **Claude Code sohbetleri:** hesabın bu bilgisayardaki eski Claude Code sohbetleri sol çubukta, proje gruplarının altında
  Claude Code'daki adlarıyla listelenir (Ayarlar › Genel'den kapatılabilir). Bir sohbete tıklayınca kendi klasöründe bir oturum
  açılır ve sohbet kaldığı yerden sürer. Sol çubuktaki "Claude Code sohbetleri" düğmesi hepsini aranabilir bir pencerede gösterir.
  Aynı ayar klasörünü başka bir hesap da kullandıysa (örneğin Claude masaüstü uygulaması başka hesapla açıkken) yalnız yuvaya
  girişli hesabın sohbetleri listelenir; diğerleri pencerede bir onay kutusuyla gösterilebilir.
  İsteğe bağlı olarak (Ayarlar › Genel) Claude masaüstü uygulamasının oturum listesi salt okunur kullanılır: hesap ayrımı
  kesinleşir, orada sabitlenen sohbetler "Sabitlenmiş" bölümünde görünür, arşivlenenler gizlenir. Bu, uygulamanın belgelenmemiş
  iç dosyalarına dayanır ve bir güncellemede çalışmayabilir; varsayılan olarak kapalıdır.
- **Proje grupları:** sol çubukta oturumlar klasör adının altında toplanır; başlıktaki `+` aynı klasörde yeni oturum açar.
  Klasör başlığını sürükleyerek sırayı değiştirir, "⋯" ya da sağ tık ile klasörü listeden kaldırırsın (Ayarlar › Genel'den geri getirilir).
  Çalışan oturumda kıvılcım, yanıt bekleyende sarı rozet görünür. Oturumu "Sabitlenmiş" bölümüne sürükleyerek sabitler ve sıralarsın.
- **Yan yana görünüm (Ctrl+\\):** iki oturum aynı anda görünür; tıkladığın bölme etkin olur.
- **Komut paleti (Ctrl+K):** oturumları ve tüm eylemleri tek yerden arar. Kısayol listesi: Ctrl+/.
- **Yapılacaklar:** Claude'un iş planı yazı kutusunun üstünde ve sağ panelde canlı görünür.
- **Sohbette gezinme:** sohbet içinde arama (Ctrl+F), "en alta in" düğmesi, iletilerde saat, görsele tıklayınca büyük önizleme.
  Yarım kalan ileti oturum değişse de uygulama kapansa da korunur.
- **İzin kartı:** ne istendiğini düz bir cümleyle söyler; yazı kutusu boşken Enter izin verir, Esc reddeder.
- **Bağlam dökümü:** sağ paneldeki "Bağlam" satırına tıklayınca bağlamın neyle dolduğu (sistem istemi, araçlar, bellek
  dosyaları, beceriler, iletiler) görünür.
- **Tema ve genişlik:** koyu, açık ya da sistemle aynı tema; sohbet sütununun genişliği ayarlanabilir.
- **Boşta kalan oturumlar:** kullanılmayan oturumun Claude süreci bir süre sonra kapatılır (varsayılan 15 dakika, Ayarlar › Genel);
  oturumu açınca ya da ileti gönderince kaldığı yerden sürer. Etkin, çalışan ya da izin bekleyen oturuma dokunulmaz.
- **Sohbetlerin içinde arama:** "Claude Code sohbetleri" penceresinde Enter, yalnız adlarda değil sohbetlerin içinde arar ve eşleşen
  bölümü gösterir.
- **Arka planda çalışma:** Ayarlar › Genel'den açılırsa pencereyi kapatmak Tandem'i sistem tepsisine küçültür; Claude çalışmaya,
  bildirimler gelmeye devam eder. Kısayolu yeniden açmak pencereyi geri getirir; çıkış tepsi menüsünden yapılır.
- **Klasör varsayılanları:** klasör menüsünden bir oturumun model, efor ve izin kipi o klasörün varsayılanı yapılır.
- **Kayıtlı istemler:** yazı kutusundaki yer imi düğmesi sık yazdığın iletileri saklar ve tek tıkla ekler.
- **PR durumu:** GitHub CLI (`gh`) kuruluysa dalın açık PR'ı ve denetimleri sağ panelde görünür; değilse "PR aç" bağlantısı çıkar.
- **Kullanım geçmişi:** kullanım penceresinde son 7 günün 5 saatlik ve haftalık doluluk grafiği (okundukça birikir).
- **İleti kuyruğu:** Claude çalışırken yazdığın iletiler yazı kutusunun üstünde sıraya girer; düzenler, siler ya da beklemeden gönderirsin.
- **Sınır sıfırlanınca:** sınır kartındaki düğmelerle sıfırlanma anında haber alırsın ya da son iletin kendiliğinden yeniden gönderilir
  (uygulamanın açık kalması gerekir).
- **Değişiklikleri gözden geçirme:** dosya görünümünde satır numarasına tıklayıp not düşer, notları toplu halde Claude'a gönderirsin.
  "Dosyayı geri al" tek dosyayı son kayda döndürür.
- **Git çalışma ağaçları:** klasör menüsündeki "Yeni oturum, ayrı çalışma ağacında" oturumu kendi dalında ve klasöründe
  (`<depo>.worktrees/<ad>`) açar; aynı projedeki oturumlar birbirinin dosyasına dokunmaz.
- **Başka yerde açık uyarısı:** aynı sohbet kaydına başka bir uygulama da yazıyorsa (örneğin Claude masaüstü uygulaması) yazı
  kutusunun üstünde uyarı çıkar.
- **Uzun sohbetler:** geçmişin son bölümü gösterilir; "Daha eski iletileri göster" ile parça parça açılır.
- **Claude sohbeti:** sol üstteki Sohbet / Kod geçişinde sohbet düğmesi, claude.ai sohbetini seçili hesaba özel ayrı bir
  pencerede açar (Kod penceresinden bağımsız). Açılan, claude.ai'ın kendisidir; giriş orada, hesap başına bir kez yapılır ve
  her hesabın kendi tarayıcı profili vardır. Tandem bu pencerenin içeriğine dokunmaz. Pencere açıksa öne getirilir; hesap menüsündeki
  "Sohbeti kendi tarayıcımda aç" ile sohbet o hesap için kendi tarayıcında (zaten girişliysen giriş sorulmadan) açılır.
- **claude.ai penceresi:** hesap menüsündeki "claude.ai'da aç" kullanım, faturalandırma ve hesap ayarlarını o hesaba özel bir
  tarayıcı penceresinde açar.
- **Güncelleme:** açılışta günde bir kez GitHub'daki depoya bakılır (Ayarlar › Genel'den kapatılır); git ile indirildiyse tek
  tıkla güncellenir. İstekte kişisel bilgi gönderilmez.
- **Ayarlanabilir çubuklar:** sol oturum çubuğu ile sağ panel kenarından sürüklenerek genişletilir; çift tıklama varsayılana döndürür.
- **Ortam paneli (sağ):** klasör, git dalı, hesap, talimatlar (`CLAUDE.md`), bellek, bağlam doluluğu, bu sohbetin
  kullanımı (Claude'un çalışma süresi, yazılan satırlar, belirteçler),
  **Remote Control** anahtarı, bağlı bağdaştırıcılar (MCP), bu sohbette
  yazılan dosyalar (tıklayınca **farkı** açılır), git değişiklik sayısı (tıklayınca değişen tüm dosyalar listelenir) ve arka plan görevleri (tıklayınca
  alt ajanın yazışması açılır).
- **Ayarlar (⚙):** dört bölümlü bir pencere.
  - **Genel:** dil (Türkçe / English), yazı boyutu, gönderme tuşu (Enter ya da Ctrl+Enter), bildirimler,
    Claude çalışırken kapatmadan önce sorma ve hesap listesi.
  - **Claude Code:** hesabın `settings.json` dosyasındaki varsayılan model, efor, izin kipi, güncelleme kanalı ve
    sohbet kayıtlarının saklanma süresi. Yalnız bu anahtarlar değiştirilir, dosyanın geri kalanına dokunulmaz ve ilk
    değişiklikten önce `settings.json.tandem-yedek` adıyla yedek alınır.
  - **İzin kuralları:** hesap ve proje kapsamındaki izin ver / reddet / sor kurallarını listeler, arar, ekler, kaldırır
    ("Hep izin ver" dediklerin burada görünür).
  - **Bağdaştırıcılar:** bağlı MCP sunucularını gösterir; `claude mcp add` / `remove` ile ekler ve kaldırır.
- **Bildirimler:** pencere arkadayken iş bitince ya da izin beklenince Windows bildirimi gelir.

## Bilinmesi gerekenler

- **Neden Electron değil:** Windows Akıllı Uygulama Denetimi açık olan bilgisayarlarda imzasız
  `electron.exe` engelleniyor (resmi Electron sürümleri imzasız). Bu yüzden uygulama, kurulu Node.js
  ile çalışan küçük bir yerel sunucu ve Windows'un WebView2 bileşeniyle açılan bir pencereden oluşur;
  pencereyi PowerShell başlatır (`scripts/pencere.ps1`), hepsi imzalı bileşenlerdir.
  Aynı nedenle tek dosyalık kurulum `.exe`'si yoktur.
- **Pencere:** başlık çubuğu yoktur; küçült/büyüt/kapat düğmeleri uygulamanın üst satırındadır ve pencere
  üst satırlardan sürüklenir. Pencere üst kenarından yeniden boyutlandırılamaz (diğer kenarlardan olur).
  WebView2 dosyaları yoksa uygulama Edge'in uygulama penceresiyle, başlık çubuklu açılır.
- **Efor** yalnız Claude Code açılırken verilebildiği için, değiştirdiğinde Claude arka planda aynı sohbete
  devam ederek yeniden açılır.
- **Güvenlik:** sunucu yalnız `127.0.0.1`'i dinler; her açılışta üretilen belirteç olmadan gelen
  istekleri reddeder. Pencere kapanınca sunucu ve çalışan Claude süreçleri de kapanır.
- **Veriler:** hesap listesi, oturumlar ve sohbet geçmişi `~/.claude-ikili` klasöründedir. Pencerenin kendi tarayıcı
  verisi de oradadır (`~/.claude-ikili/webview2`); kendi Edge profiline dokunulmaz.

## Geliştirme

```powershell
npm start
```

| Dosya | İş |
|---|---|
| `src/server.js` | Yerel sunucu: sayfa, API, WebSocket, hesaplar, pencereyi açma, giriş penceresinin PTY'si |
| `src/claude.js` | `claude`'u sohbet kipinde (stream-json) çalıştırma, izin ve denetim iletileri |
| `src/project.js` | Git özeti ve farkı, dosya arama, Claude Code'un eski sohbet kayıtlarını okuma |
| `src/renderer/core.js` | Ortak durum, yardımcılar, simgeler, menü, dil |
| `src/renderer/sessions.js` | Oturum yaşam döngüsü, sınır kartı |
| `src/renderer/composer.js` | Yazı kutusu, ekler, `/` ve `@` önerileri, model/efor/izin menüleri |
| `src/renderer/side.js` | Sol çubuk, hesaplar, kullanım halkaları, ayarlar |
| `src/renderer/ctx.js` | Sağ panel, görev ve fark ayrıntısı |
| `src/renderer/dialogs.js` | Giriş, klasör, kullanım ve sohbetler pencereleri |
| `src/usage.js` | Kullanım ve sınırların okunması: önbellek, hafif yardımcı süreç |
| `src/shell.js`, `src/extraapi.js` | Kabuk yardımcıları; çalışma ağaçları, dosya geri alma, claude.ai penceresi, güncelleme |
| `src/renderer/queue.js`, `guide.js` | İleti kuyruğu, uyarı şeridi, sınır hatırlatması; ilk açılış rehberi ve güncelleme denetimi |
| `test/` | `npm test`: sunucu penceresiz ve sahte `claude` ile açılır; birim ve uçtan uca testler |
| `src/desktopindex.js` | Claude masaüstü uygulamasının oturum listesi (isteğe bağlı, salt okunur) |
| `src/terminal.js`, `src/renderer/term.js` | Terminal bölmesi |
| `src/renderer/busy.js`, `hl.js`, `fileview.js`, `ctxmenu.js`, `resize.js` | Çalışma göstergesi, kod renklendirme, dosya görünümü, sağ tık menüsü, çubuk genişlikleri |
| `src/renderer/history.js` | Hesabın tüm eski Claude Code sohbetleri |
| `src/renderer/chatnav.js`, `todos.js`, `palette.js`, `split.js`, `ctxusage.js` | Sohbette gezinme ve taslak, yapılacaklar, komut paleti ve kısayollar, yan yana görünüm, bağlam dökümü |
| `src/ccsettings.js`, `src/settingsapi.js`, `src/renderer/settings.js` | Ayarlar: Claude Code ayar dosyaları, izin kuralları, bağdaştırıcılar |
| `src/renderer/chat.js`, `md.js` | Sohbet görünümü ve Markdown çizici |
| `src/renderer/i18n.js` | İngilizce karşılıklar |
| `scripts/` | Pencere (WebView2), masaüstü kısayolu ve Windows klasör penceresi betikleri |

## English

Tandem is an unofficial Windows desktop UI for [Claude Code](https://claude.com/claude-code). It lets you use
several Claude accounts on the same computer, side by side, in a chat-style window instead of a terminal.

It runs the official `claude` CLI underneath and never handles your credentials: sign-in and sign-out go through
Claude Code's own `claude auth login` / `logout`. Accounts are separated only by the `CLAUDE_CONFIG_DIR` given to
each child process (`~/.claude`, `~/.claude-hesap2`, …).

**Not an Anthropic product.** "Claude" and "Claude Code" are trademarks of Anthropic. Your use of Claude Code
through this tool is subject to Anthropic's terms.

### Install

You need Windows 10/11, [Node.js](https://nodejs.org) and Claude Code. Download the repository, double-click
`kur.cmd`, then open the **Tandem** shortcut on your desktop. Switch the interface to English from
Settings (⚙, top left) › General › Language. A short intro tour opens on first launch.

### Features

- **Accounts:** one selector at the bottom left; each account has its own config folder and its own sign-in. A usage
  ring shows the fullest limit; click it for the 5-hour and weekly limits and reset times.
- **Sessions:** grouped by project folder in the sidebar, with live status. Drag to pin and reorder; drag folder
  headers to reorder projects. Open two sessions side by side with Ctrl+\.
- **Earlier conversations:** the account's Claude Code conversations on this computer are listed under their
  projects and continue where they left off. Conversations created by another account that used the same config
  folder are hidden. Optionally (Settings › General) the Claude desktop app's session list is read, read-only, to get
  exact account ownership, pins and archive state; that relies on an undocumented layout and is off by default.
- **Conversation:** streamed replies, grouped tool calls, permission and question cards (Enter allows, Esc denies
  when the message box is empty), to-do list, search (Ctrl+F), message times, image preview.
- **Message box:** `/` commands, `@` files, image paste and drop, drafts kept per session, a queue for messages
  typed while Claude works, model / effort / permission mode pickers.
- **Right panel:** environment, context breakdown, changed files, line-numbered diffs with syntax colors. Click a
  line number to leave a note and send the notes to Claude; revert a single file to the last commit.
- **Claude chat:** the chat button in the Chat / Code switch at the top left opens claude.ai chat in a separate window
  dedicated to the selected account. It is claude.ai itself in its own browser profile; you sign in there once per
  account, and Tandem does not touch the page.
- **Git worktrees:** start a session in its own branch and folder so sessions in the same repo do not clash.
- **Limits:** when a limit is reached you can be notified at reset time or have the last message re-sent.
- **Settings:** theme (dark / light / system), text size, conversation width, send key, Claude Code defaults
  (model, effort, permission mode), permission rules, connectors (MCP).
- **Command palette** (Ctrl+K), shortcut list (Ctrl+/), custom right-click menus, resizable panels, terminal pane
  (Ctrl+J), Remote Control toggle, Windows notifications.
- **More:** idle sessions are put to sleep to free memory; full-text search inside earlier conversations; optional
  system tray mode; per-folder defaults; saved prompts; PR status via the GitHub CLI; a 7-day usage chart.
- **Updates:** checks the GitHub repository once a day (can be turned off); one-click update for git clones. No
  personal information is sent.

### How it works

Unsigned `electron.exe` is blocked on machines with Windows Smart App Control, so the app is a small local Node.js
server plus a frameless WebView2 window started from PowerShell (it falls back to an Edge app window). The server
listens on `127.0.0.1` only and rejects requests without the per-launch token.

Run the tests with `npm test`; they start the server without a window against a fake `claude`.

Some server-side error messages are Turkish only.

## Lisans

[MIT](LICENSE)
