# www-framework

For English: [README.md](README.md)

Web sitelerimizin ortak temeli: bileşenler, araçlar ve üzerine kuruldukları
paketler. Yalnızca bu siteler için yapıldı, genel amaçlı bir framework değildir.

## Dallar

Her ortak parça ayrı bir daldır ve site onu submodule olarak taşır.

| Dal      | İçindekiler                                                            | Sitedeki yeri |
|----------|------------------------------------------------------------------------|---------------|
| `shared` | Bileşenler, metinleri ve stilleri, dil ve tema modülleri               | `src/shared`  |
| `tools`  | Derleme betikleri, prerender, testler                                  | `tools`       |
| `base`   | Ortak paketlerin listesi, Vite ve TypeScript ayarları, giriş dosyaları | `base`        |

Site her dalın bir commit'ini adıyla gösterir ve kendi testleri o üçüyle koşar.
`main` dalında site yoktur. Orada yalnızca `framework.sh`, `.gitmodules` ve bu
metin durur.

## framework.sh

Her sitenin kökünde durur ve üç dalı getirir.

| Komut                   | Yaptığı iş                                                                                                            |
|-------------------------|-----------------------------------------------------------------------------------------------------------------------|
| `./framework.sh`        | Sitenin gösterdiği commit'leri getirir. Klondan sonra boş gelen üç klasörü doldurur.                                  |
| `./framework.sh update` | Her dalın en yeni commit'ini getirir, sitenin ve araçların paketlerini kurar ve kilit dosyasında tek React bırakır.   |

Betik her koştuğunda şunları da yapar:

- Bir klasör sitenin gösterdiği commit'te durmuyorsa bunu yazar. Klasörün dalı
  geri alınmaz: sitenin eski bir commit'ine geçildiğinde klasörler o commit'in
  gösterdiğinden ileride durur. Son satırlar siteyi o günkü haliyle gösteren
  komutu verir.
- Her klasörü kendi dalına oturtur. Orada attığınız commit o dala girer.
- Klonu, `git pull` ortak parçaları da getirecek biçimde ayarlar.
- Gösterdiği ortak commit'ler GitHub'da yokken sitenin itilmesini engeller.

Betik sitede commit atmaz. İtilmemiş commit'leriniz korunur. Commit'lenmemiş bir
değişikliğin üzerine yazacaksa durur.

### Klondan Sonra

```bash
./framework.sh
```

```bash
npm ci
```

Araçların kendi paketleri vardır. Derleme, testler ve `llms` üreticisi onları
kullanır.

```bash
npm --prefix tools/scripts ci
```

```bash
npm --prefix tools/agentic-data-builder ci
```

### Ortak Bir Parçayı Değiştirmek

1. Değişikliği kendi klasöründe yapın, orada commit'leyin ve kendi dalına itin.
2. Her sitede yenisini alın.

   ```bash
   ./framework.sh update
   ```

3. `npm run generate-llms` komutuyla `llms` metinlerini yeniden üretin.
4. `npm run test:structure`, `npm run test:carbon-texts`, `npm run prod`,
   `npm run test:worker` ve `npm run test:browser` komutlarını bu sırayla
   çalıştırın. Playwright'ın sürümü değiştiyse önce test tarayıcılarını kurun.

   ```bash
   (cd tools/scripts && npx playwright install --only-shell chromium firefox webkit)
   ```

5. Sitede değişenleri commit'leyin.

### Yeni Bir Site

1. Üç dalı sitenin kökünde ekleyin.

   ```bash
   git submodule add -b shared https://github.com/ARAS-Workspace/www-framework.git src/shared
   ```

   ```bash
   git submodule add -b tools https://github.com/ARAS-Workspace/www-framework.git tools
   ```

   ```bash
   git submodule add -b base https://github.com/ARAS-Workspace/www-framework.git base
   ```

2. `framework.sh` ve `.gitmodules` dosyalarını bu daldan sitenin köküne
   kopyalayın ve `./framework.sh` komutunu çalıştırın.
3. Sitenin kökündeki dosyaları `base` klasörüne bağlayın.

   | Dosya            | Aldığı                                                                   |
   |------------------|--------------------------------------------------------------------------|
   | `package.json`   | `workspaces` içinde `base`. Yalnızca sitenin kendi paketlerini listeler. |
   | `tsconfig.json`  | `extends` içinde `./base/tsconfig.json`                                  |
   | `vite.config.ts` | `mergeConfig` ile `./base/vite.config.ts`                                |
   | `index.html`     | Betik olarak `./base/entry/main.tsx`                                     |

4. `./framework.sh update` komutunu çalıştırın. Paketleri kurar ve ilk kilit
   dosyasını yazar.

## Deploy

Sitelerin ve worker'larının deploy işleri organizasyonun kendi runner'ında,
`deploy-ec2`'de koşar. Testler ve günlük denetim GitHub'ın runner'larındadır.

- **Elle başlar:** Bir push hiçbir şey yayınlamaz. Deploy iş akışları yalnızca
  elle başlatılır ve önce testleri koşar.
- **Cloudflare token'ı yalnızca orada okunur:** Testler onu görmez. İş, başarısız
  olsa bile token'ı diskten silerek biter.
- **İşler sıraya girer:** Runner tektir ve organizasyonun başka işlerini de koşar.
  Kapalıyken başlatılan bir deploy onu bekler, 24 saat içinde açılmazsa düşer.
- **Dışarıdan gelen kod onaysız koşmaz:** Organizasyon dışından bir pull
  request'in iş akışları onay bekler. Onaylamadan önce `.github` klasöründeki
  değişikliklere bakın: bir iş akışı kendini bu runner'a yazabilir.

## Lisans

AGPL-3.0-or-later. Tam metin [LICENSE](LICENSE) dosyasındadır.
