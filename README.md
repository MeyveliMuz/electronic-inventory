# Elektronik Envanter

Komponentlerin, ölçüm cihazlarının ve aletlerin kişisel arşivi. Uygulama Windows masaüstünde çalışır, sunucu ya da internet gerektirmez.

- **Arama:** Parça numarası, kılıf, marka, konum ve etiketlerde arar. Türkçe harfe ve büyük/küçük harfe duyarlı değildir.
- **Projeler:** Stoktan bir projeye malzeme ayırırsın; malzeme "Kullanımda · MP3 çalar" olarak görünür. İş bitince ya stoğa iade edersin ya da harcandı sayarsın.
- **Konumlar:** İç içe tanımlanır, örneğin Oda dolabı › Raf 1 › Mavi kutu › Göz A1. Bir kutuya tıklayınca içindeki her şey listelenir.
- **Diğerleri:** az stok uyarısı, hareket geçmişi, her kayda fotoğraf ve datasheet ekleme.
- **Claude ile otomatik ekleme:** Kutu fotoğrafı, sipariş listesi ya da "10 adet BC547" gibi bir yazı gönderirsin, Claude komut satırı aracıyla ekler.

## Çalıştırma

| Ne | Komut |
|---|---|
| Uygulamayı aç | `npm start` |
| Tek klasörlük .exe üret | `npm run paket` → `dist\win-unpacked\Elektronik Envanter.exe` |
| Kurulum dosyası üret | `npm run kurulum` → `dist\Elektronik Envanter Setup 0.1.0.exe` |
| Komut satırı yardımı | `npm run cli -- yardim` |

İlk kurulumda bir kez `npm install` çalıştırman gerekir.

## Kısayollar

- `Ctrl K`: arama
- `Ctrl N`: yeni kayıt
- `↑ ↓`: listede gezinme
- `Esc`: seçimi kaldırır
- `Ctrl 1…5`: ekranlar arası geçiş
- `F12`: geliştirici araçları

## Veriler nerede?

Varsayılan yer `Belgeler\ElektronikEnvanter\` klasörü:

- `envanter.db`: tüm envanter tek dosyada
- `ekler\`: fotoğraf ve belgeler
- `yedekler\`: Ayarlar › "Şimdi yedekle" ile alınan yedekler

Klasörü Ayarlar'dan değiştirebilirsin. Örneğin bir OneDrive klasörü seçersen bulut yedeği kendiliğinden olur.

## Komut satırı örnekleri

```powershell
npm run cli -- listele --ara "bc547" --kisa
npm run cli -- listele --durum az --kisa
npm run cli -- ekle --veri '{"name":"NE555P","package":"DIP-8","quantity":10,"category":"Entegreler/Lojik Entegreler","location":"Oda dolabı/Raf 1"}'
npm run cli -- ayir 12 --proje "MP3 çalar" --adet 2
npm run cli -- yedek
```

Toplu eklemenin ayrıntıları ve JSON alanları için `CLAUDE.md` dosyasına bak.
