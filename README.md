# Sessiz Liman

Tepeden bakışlı, fizik tabanlı, iki kişilik co-op bir nişancı oyunu. Tarayıcıda çalışır, kurulum gerekmez.

Kuzgun ve Atmaca kod adlı iki operatör, gece vakti milislerin tuttuğu bir liman kasabasında kaybolan keşif ekibinin izini sürer. Birinci bölüm "İskele" 15–20 dakika sürer: bottan iniş, konteyner sahasında çatışma, depo kapısını birlikte zorlama ve telsiz kaydı.

## Neyi farklı yapıyor

- **Gerçek fizik (Rapier):** Mermi tahtayı deler, sığ açıyla çarptığı metalden seker, betonda durur. Dolu bir varil 200 kg, boş bir varil 20 kg gelir. Yuvarlanan varil, yuvarlanma direnciyle birkaç saniyede durur.
- **Yıkım:** Su bariyerleri delinince su fışkırtır, sonra parçalanır. Kırmızı variller önce sızdırır, tutuşur, sonra patlar ve yakındaki varilleri zincirleme patlatır. Siperler kalıcı değildir.
- **Bez bebek düşüşü:** Vurulan düşman eklemli bir gövde olarak yere yığılır.
- **Akıllı düşmanlar:** Görür, duyar, siper alır, yandan dolaşır, siperinizin arkasına el bombası atar.
- **Co-op:** Yere düşen arkadaşını kaldırırsın, ona mermi verirsin, bazı kapıları ancak ikiniz birlikte açarsınız.

## Nasıl oynanır

1. Oyunun adresini aç (aşağıdaki "Yayınlama" bölümüne bak) ve **Oda kur**'a bas.
2. Ekranda çıkan 6 karakterlik oda kodunu arkadaşına gönder.
3. Arkadaşın aynı adresi açar, kodu yazar ve **Katıl**'a basar.
4. İkiniz de brifingde **Başla**'ya basınca görev başlar.

Tek başına oynamak için oda kurduktan sonra **Arkadaşını beklemeden başla**'ya bas. Arkadaşın sonradan da katılabilir.

Odayı kuran oyuncunun tarayıcısı fiziği ve düşmanları hesaplar. Odayı kuran oyunu kapatırsa oyun biter.

## Kontroller

| Tuş | Eylem |
| --- | --- |
| W A S D / ok tuşları | Yürü |
| Fare | Nişan al |
| Sol tık | Ateş |
| Sağ tık (basılı) | Nişangâhla nişan al |
| Shift (basılı) | Koş; Shift'e iki kez hızlı bas: taktik koşu |
| Boşluk | Engelden atla |
| C / Ctrl | Çömel; koşarken: kay |
| R | Şarjör değiştir |
| G (basılı tut, bırak) | El bombası; ne kadar uzun tutarsan o kadar uzağa |
| E | Etkileşim: yerdeki arkadaşını kaldır (basılı tut), arkadaşına mermi ver, kapıyı it |
| 1 / 2 | Tüfek / tabanca |
| Tab (basılı) | Harita |

## Geliştirme

Node 20 veya üstü gerekir.

```bash
npm install
```

```bash
npm run dev
```

Testler:

```bash
npx vitest run
```

```bash
npx playwright test --trace off
```

Playwright testleri yerel bir bağlantı sunucusu (`scripts/peer-server.mjs`) açar ve oyunu ona bağlanacak şekilde derler; internete çıkmaz.

## Yayınlama

Oyun tamamen statiktir: `npm run build` komutunun ürettiği `dist/` klasörü her yerde çalışır, çünkü tüm yollar görelidir.

```bash
npm run build
```

**GitHub Pages:** Depo, `main` dalına her gönderimde oyunu kendiliğinden derleyip yayınlar (`.github/workflows/pages.yml`). Bir kez açman yeterli: deponun Settings → Pages bölümünde Source olarak "GitHub Actions"ı seç. Adres `https://<kullanıcı-adı>.github.io/sessiz-liman/` olur. Özel (private) depolarda Pages yalnızca ücretli GitHub planlarında çalışır; ücretsiz hesapta depoyu herkese açık yapman gerekir.

**itch.io:** `dist/` klasörünün içindekileri (klasörün kendisini değil) bir zip dosyası yap. itch.io'da yeni bir proje oluştur, türü "HTML" seç, zip'i yükle ve "This file will be played in the browser" kutusunu işaretle.

## Bağlantı sunucusu

İki oyuncuyu birbirine tanıştırmak için varsayılan olarak PeerJS'in ücretsiz genel sunucusu kullanılır. Oyun verisi bu sunucudan geçmez; oyuncular doğrudan (WebRTC) bağlanır. Kendi sunucunu kullanmak istersen derlerken şu değişkenleri ver:

| Değişken | Anlamı |
| --- | --- |
| `VITE_PEER_HOST` | Sunucunun adresi |
| `VITE_PEER_PORT` | Port (varsayılan 9000) |
| `VITE_PEER_PATH` | Yol (varsayılan `/sl`) |
| `VITE_PEER_SECURE` | `1` ise https/wss kullanılır. Oyun https bir adreste yayınlanıyorsa bu gereklidir. |

## Bilinen sınırlar

- **Bazı ağlarda bağlantı kurulamaz.** Şirket ağları ve bazı mobil operatörler doğrudan bağlantıyı engeller. Bu durumda oyun "Bağlantı kurulamadı" der. Çözümü, oyuncuları ücretli bir aracı (TURN) sunucu üzerinden bağlamaktır; bu sürümde yok.
- **Genel PeerJS sunucusu** ücretsiz bir servistir ve zaman zaman yavaşlayabilir ya da kapanabilir.
- **Yalnızca masaüstü tarayıcı.** Mobil kontrol yok.
- Odayı kuran oyuncu ayrılırsa oyun biter; katılan ayrılırsa oda kurana açık kalır ve yeniden katılabilir.
