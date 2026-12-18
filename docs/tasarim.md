# Sessiz Liman: Tasarım Belgesi

Tarih: 2026-12-18
Durum: Onaylandı (2026-12-18)

## 1. Amaç ve neden

Tarayıcıda oynanan, tepeden bakışlı, fizik ağırlıklı bir taktik nişancı oyunu. İki oyuncu internet üzerinden birlikte (co-op) oynar.

Çıkış noktası, kullanıcının gösterdiği video. O videoda tepeden bakan bir asker var; mermiler varilleri devirip deliyor, plastik bariyerleri parçalıyor, boş kovanlar yerde birikiyor. Ama düşman, görev ya da hikâye yok; bu yalnızca bir fizik denemesi. Bu proje ondan "çok daha iyisini" hedefliyor:

- Gerçek bir oyun: düşmanlar, görev, hikâye.
- Daha derin bir fizik: mermi malzemeye göre davranır, siperler dağılır, patlamalar her şeyi savurur, vurulan düşman bez bebek gibi düşer.
- İnternet üzerinden co-op.

Kullanıcının önceliği açık: asıl dikkat çekecek olan **oynanış, fizik motoru ve co-op**. Hikâye bunları taşıyan bir çerçeve.

## 2. Hedefler

1. **Birinci aşama, tek bölüm:** Baştan sona oynanan bir görev, yaklaşık 15–20 dakika. Ana menü, oda kurma/katılma, görev, bitiş ekranı.
2. Videodaki tüm hareketler ve videodakinden daha zengin bir yıkım.
3. İki oyuncu internet üzerinden oda koduyla aynı dünyada oynar. Fizik nesneleri iki ekranda da aynı yerde durur.
4. Tek başına da oynanabilir: oda kuran tek kişi, arkadaş beklemeden başlayabilir.

## 3. Hedef olmayanlar (bu aşamada yapılmayacaklar)

- İkiden fazla oyuncu. Ağ kodu buna kapı kapatmayacak, ama test edilmeyecek.
- Eşleştirme, hesap, sıralama tablosu, hile koruması.
- Sesli sohbet.
- Mobil ve dokunmatik kontroller. Hedef masaüstü tarayıcı (Chrome, Edge, Firefox).
- Birinci bölümden sonraki bölümler. Hikâyenin devamı yalnızca taslak olarak yazılır.
- Hazır, fotoğraf gerçekliğinde 3D modeller. Modeller kodla üretilecek.
- Her ağda bağlantı garantisi. Aracı sunucu (TURN) kullanılmayacak; bazı sıkı ağlarda iki oyuncu bağlanamayabilir. Bu durum oyunda açıkça söylenecek.

## 4. Başarısızlık sayılacaklar (çalışsa bile)

- Bir varilin ya da parçanın iki oyuncunun ekranında farklı yerde durması.
- Katılan oyuncunun kendi karakterini gecikmeli ya da titrek hissetmesi.
- Fiziğin "uçuşan, ağırlıksız, oyuncak gibi" görünmesi. Nesnelerin gerçek kütlesi, sürtünmesi ve devrilme davranışı olmalı.
- Orta seviye bir dizüstü bilgisayarda saniyede 45 karenin altına düşmesi.

## 5. Kısıtlar

- claude.ai sayfası başka sunuculara bağlanamadığı için oyun ayrı bir statik web adresinde yayınlanır: GitHub Pages ya da itch.io. Sürekli açık duran, ücretli bir oyun sunucusu yok.
- Oyunculardan biri sunucudur (kullanıcının seçimi). Odayı kuran oyuncu çıkarsa oyun biter.
- Oyuncuları birbirine tanıştırmak için ücretsiz bir bağlantı servisi gerekir (bkz. 7.3).
- Telif sorunu olmaması için ses, doku ve model dosyası kullanılmaz ya da yalnızca CC0 lisanslı dosyalar kullanılır. Varsayılan yol: sesler Web Audio ile sentezlenir, dokular kodla üretilir.
- Gerçek silah markaları ve isimleri kullanılmaz.

## 6. Yaklaşımlar

İnternet üzerinden co-op için iki yol değerlendirildi:

| Yol | Artısı | Eksisi |
|---|---|---|
| **A. Oyunculardan biri sunucu (seçilen)** | Sunucu masrafı yok, ücretsiz statik barındırma. Fiziği tek bir bilgisayar hesapladığı için iki ekran zaten aynı dünyayı görür. | Odayı kuran çıkarsa oyun biter. Katılan oyuncu biraz gecikme yaşayabilir. Sıkı ağlarda bağlantı kurulamayabilir. |
| B. Ayrı oyun sunucusu | İki oyuncu da eşit koşullarda oynar; 4 oyuncuya ve hile korumasına genişlemek kolay. | Aylık 5–10 $ masraf, kurulum ve bakım yükü. |

Kullanıcı A'yı seçti. Gerekçe: 2 kişilik co-op için yeterli, ücretsiz, fizik tutarlılığını kendiliğinden sağlıyor.

Ayrıca elenen bir yol: aynı ekranda co-op. Kullanıcı internet üzerinden oynamak istediği için elendi.

## 7. Nasıl yapılacağı

### 7.1 Teknoloji (kararı Claude verdi, kullanıcı düzeltebilir)

- **Dil ve derleme:** TypeScript + Vite. Çıktı, statik barındırmaya konabilecek bir klasör.
- **Grafik:** Three.js. Gerçekçi (PBR) malzemeler, gölgeler, ortam perdelemesi (SSAO), sis.
- **Fizik:** Rapier (`@dimforge/rapier3d-compat`, WebAssembly). Sabit adım: 60 Hz.
- **Ağ:** WebRTC veri kanalı, PeerJS kütüphanesiyle.
- **Bağlantı servisi:** Varsayılan olarak PeerJS'nin ücretsiz genel servisi, STUN için Google'ın genel sunucuları. Servis adresi ayar dosyasından değiştirilebilir. Testlerde ve yerel geliştirmede kendi bilgisayarında çalışan PeerJS sunucusu (`peer` npm paketi) kullanılır.

### 7.2 Oyun dünyası ve fizik

**Kamera:** Yaklaşık 60° eğik, tepeden bakan kamera. Oyuncuyu izler ve nişan yönüne doğru biraz kayar; nişan alınca daha da uzağı gösterir. Her oyuncunun kendi kamerası vardır. Arkadaş ekran dışındaysa kenarda bir ok onu gösterir.

**Malzemeler:** Her nesnenin bir malzemesi vardır. Mermi ona göre davranır:

| Malzeme | Mermiye tepkisi | Görsel |
|---|---|---|
| Ahşap (çit, sandık, palet) | Deler, mermi hızının bir kısmını kaybeder | Kıymık, delik izi; yeterli hasarda parçalanır |
| Metal (varil, konteyner, araç) | 25°'den sığ açıda seker, dik açıda ince metali deler | Kıvılcım, delik, göçük |
| Beton (bariyer, duvar) | Durdurur | Toz ve küçük parça kopması; ağır hasarda köşeler kırılır |
| Plastik su bariyeri | Deler | Delikten su fışkırır; hasar birikince önceden hesaplanmış parçalara ayrılır |
| Cam | Deler, kırılır | Cam parçaları |
| İnsan | Hasar, itme kuvveti | Kan izi (abartısız), ölünce bez bebek |

- **Kırılma:** Kırılabilir nesneler önceden parçalara bölünmüş olarak üretilir (Voronoi). Hasar eşiği aşılınca bütün parça kaldırılır, yerine gerçek kütleli parçalar konur ve darbe yönünde itilir.
- **Patlamalar:** Kırmızı varil ve el bombası. Yaklaşık 5 m yarıçapta mesafeyle azalan itme ve hasar. Siperleri dağıtır, düşmanları savurur. Kırmızı varil delinince önce sızdırır ve yanar, birkaç saniye sonra patlar.
- **Bez bebek:** Ölen düşman, eklemli fizik gövdesine dönüşür; son merminin yönünde itilir.
- **Gerçek kütle:** Dolu varil yaklaşık 200 kg, boş varil 20 kg. Oyuncu boş varili itip devirebilir, dolu varili zor kıpırdatır.
- **Kozmetik parçacıklar:** Kovanlar, düşen şarjörler, kıvılcım, duman, toz. Fizikle hareket ederler ama ağ üzerinden eşlenmezler; her ekran kendi hesaplar.
- **Bütçe:** Aynı anda en fazla yaklaşık 300 etkin fizik gövdesi. Hareketsiz kalan parçalar uyutulur, en eski kozmetik parçalar silinir.

### 7.3 Ağ kodu

- **Odayı kuran (host):** Tüm fiziği, düşman yapay zekâsını ve mermi isabetlerini hesaplar.
- **Katılan (guest):** Her fizik adımında kendi tuş basışlarını sıra numarasıyla gönderir.
- **Dünyanın son hali:** Host saniyede 30 kez gönderir; yalnızca uyanık ya da değişmiş gövdeler, sıkıştırılmış biçimde. Katılan oyuncu bunları ~100 ms geriden yumuşatarak (interpolasyon) gösterir.
- **Katılanın kendi karakteri:** Kendi ekranında anında hareket eder (tahmin). Host'tan gelen doğru konum farklıysa kendini sessizce düzeltir.
- **Katılanın atışı:** Namlu alevi, iz, ses ve kovan anında gösterilir. İsabeti host belirler. Düşman konumları için gecikme telafisi uygulanır: host, katılanın gecikmesi kadar geriye sarılmış düşman konumlarına göre karar verir.
- **Olaylar:** Kırılma, patlama, ölüm gibi olaylar güvenilir kanaldan gönderilir. Parçaların başlangıç konumunu ve hızını host belirler, böylece iki ekranda aynı parçalar oluşur.
- **Lobi:** Ana menüde "Oda kur" 6 karakterlik bir kod üretir; "Katıl" bu kodu ister. Bağlantı kurulamazsa nedeni ve olası çözümü (başka ağ dene) söylenir.
- **Kopma:** Katılan düşerse host oynamaya devam eder ve kod hâlâ geçerlidir; katılan aynı kodla geri dönebilir. Host düşerse katılana "Oda kapandı" denir.

### 7.4 Oynanış

**Kontroller (videodakilerin tamamı ve fazlası):**

| Tuş | Eylem |
|---|---|
| WASD | Yürü |
| Shift | Koş (dayanıklılık harcar) |
| Shift iki kez | Taktik koşu (en hızlı; ateş edilemez) |
| Space | Alçak siperin üstünden atla |
| Ctrl | Çömel; koşarken bas: kay |
| Sağ tık | Nişan al (daha isabetli, daha yavaş) |
| Sol tık | Ateş et |
| R | Şarjör değiştir. Taktik değişimde yarım şarjör saklanır, boşken daha hızlıdır. Atılan şarjör yere düşer. |
| G | El bombası (basılı tutma süresi atış mesafesini belirler) |
| E | Etkileşim: kapı, arkadaşı kaldır, mermi ver |
| 1 / 2 | Tüfek / tabanca |
| Tab | Görev hedefi ve harita |

**Silahlar:**
- Susturuculu taarruz tüfeği: 20'lik şarjör, sessiz, orta menzil.
- Tabanca.
- El bombası.
- Geri tepme, sekme ve isabet dağılımı gerçekçi ayarlanır.

**Can:** 100. Can sıfıra inince oyuncu yere düşer ve 30 saniye içinde arkadaşı onu kaldırmalıdır (E'yi 3 saniye basılı tutarak). İki oyuncu birden düşerse görev son kontrol noktasından yeniden başlar.

**Düşmanlar (milis):**
- Devriye gezer.
- Görür: görüş konisi ve engeller hesaba katılır.
- Duyar: susturucusuz silah, patlama, kırılan cam.
- Siper alır: siper noktalarını puanlar; siperi dağılırsa yenisini arar.
- Baskı ateşi açar, oyuncuların yanından dolaşmaya çalışır, siperin arkasına el bombası atar.
- Birinci bölümde yaklaşık 25 düşman: 3 tür (tüfekli, pompalı, keskin nişancı).

**Co-op'a özel:**
- Arkadaşı kaldırmak, ona mermi vermek.
- Bazı kapılar ikiniz birlikte iterseniz açılır.
- Bir oyuncu koruma ateşi açarken diğeri ilerler. Düşmanlar ateş açan oyuncuya döner, bu da doğal bir taktik yaratır.

### 7.5 Hikâye

**Çerçeve:** Kapatılmış bir liman kasabası olan "Sessiz Liman". Bir keşif ekibiyle bağlantı kesilmiş. İki operatör, kod adları Kuzgun ve Atmaca, onların izini sürmek için gece gönderilir. Kasabayı kaçakçılık yapan bir milis tutuyor.

**Birinci bölüm, "İskele":**
1. Bottan iniş, sessiz yaklaşım.
2. Konteyner sahası: açık çatışma, patlayıcı variller.
3. Depoya giriş: kapıyı iki kişi zorlayarak açar.
4. Deponun içinde, keşif ekibinin bıraktığı telsiz ve kayıt bulunur. Kayıt bir sonraki bölüme ipucu verir: kaybolan ekip kasabanın deniz fenerine götürülmüştür.

**Anlatım:** Kısa telsiz konuşmaları ekranın altında yazıyla akar. Görev öncesinde bir brifing ekranı, sonunda bir sonuç ekranı vardır: süre, isabet oranı, yıkılan nesne sayısı. Sinematik sahne yok.

Sonraki bölümlerin hikâyesi kısa bir taslak olarak yazılır, uygulanmaz.

### 7.6 Görünüm ve ses

- **Görünüm:** Videoya benzer stilize-gerçekçi bir görünüm, ama gece ve dar ışıklı: liman lambaları, el fenerleri, namlu alevi ışığı, sis. Nesneler kodla modellenir; dokular (pas, ahşap damarı, beton) kodla üretilir. Mermi delikleri ve izler kalıcı çıkartma olarak kalır (en fazla ~500, en eskiler silinir).
- **Ses:** Web Audio ile sentezlenen silah, darbe, kırılma ve patlama sesleri. Malzemeye göre farklı darbe sesleri. Mesafeye ve konuma göre ses yönü.

## 8. Yapımcıya bırakılanlar

- Kod düzeni ve modül yapısı.
- Sıkıştırma biçimi, ağ paketlerinin ayrıntısı, interpolasyon tamponunun tam süresi.
- Silah ve düşman değerlerinin ince ayarı. Kurallar: tüfekle bir düşmana 3–4 isabet; oyuncu açıkta kalırsa 2–3 saniyede düşer.
- Haritanın ayrıntılı yerleşimi (7.5'teki sıraya uyarak).
- Grafik kalite ayarları: düşük, orta, yüksek.

## 9. Test ve doğrulama

- Fizik ve ağ eşlemesi için otomatik testler: aynı tuş dizisiyle host ve katılan aynı sonuca varmalı.
- Yerel PeerJS sunucusuyla, iki tarayıcı sekmesinde uçtan uca bağlantı testi (Playwright).
- Yapay gecikme ve paket kaybı (150 ms, %2) altında katılan oyuncunun hareketi akıcı kalmalı.
- Performans: 300 gövde ve 25 düşmanla 60 fps hedefi, 45 fps alt sınır.
- Gerçek iki farklı ev/ağ arasındaki bağlantı ancak kullanıcı ve arkadaşı tarafından denenebilir.

## 10. Yayın

Derlenmiş oyun GitHub Pages'e ya da itch.io'ya konur. Hangisi olacağına yayın aşamasında kullanıcıyla birlikte karar verilir; bu, oyunun yapımını etkilemez.
