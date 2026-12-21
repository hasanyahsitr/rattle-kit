# Rattle Kit kurulumu

Komutları `rattle-kit` dizininde Bash ile çalıştırın. Windows’ta Git Bash, Linux’ta Bash ve GNU coreutils kullanın. Google Cloud Shell de uygundur. Cloud Shell oturumu kapanırsa yerel izleme kesilebilir. İmajı gönderen makineyi derleme bitene kadar açık tutun.

## Rust projesi tarama

Node.js 20.19 veya üstüyle Rust projenizin kökünde çalıştırın. Tarama için Google Cloud, Docker veya API anahtarı gerekmez.

```bash
npx rust2rattle@0.2.0 analyze .
npx rust2rattle@0.2.0 analyze . --summary --out rapor.json
```

İlk komut fonksiyonları dosya ve satır bilgisiyle listeler. İkinci komut ekrana özet yazar ve ayrıntıları yeni bir JSON dosyasına kaydeder. Var olan raporun üzerine yazmaz. Otomasyonda `--json`, İngilizce raporda `--lang en` kullanabilirsiniz.

Tarayıcı alt klasörleri, testleri ve örnekleri okur. Sembolik bağlantıları, `target`, `node_modules`, `.git`, `.hg` ve `.svn` klasörlerini atlar. Makroları genişletmez, Cargo çalıştırmaz ve özellik bayraklarını değerlendirmez. Koşullu tanımlar da sayılır. Bir fonksiyonda birden fazla engel olabilir.

Gerçek doğrulama için yalnızca güvendiğiniz kodla, Docker kurulu bir ortamda çalıştırın.

```bash
docker pull ghcr.io/hasanyahsitr/rattle-box:latest
npx rust2rattle@0.2.0 analyze . --verify
```

Her aday tek başına çevrilir, derlenir ve AnTT ile denetlenir. Çıktıdaki ön koşulları inceleyin. İspat, üretilen Rattle kontratını kapsar. Rust ile eşdeğerliği garanti etmez. Destek dışı fonksiyonlar tek başına hata sayılmaz. Eksik tarama, kaynak bulunamaması, derleme veya ispat reddi ve çalışma ortamı hataları sıfırdan farklı çıkış kodu üretir.

## 1. Ön hazırlık

Node.js 20.19 veya üstü, npm, Git ve Google Cloud CLI gerekir. Kodu aşağıdaki komutla kontrol edin.

```bash
npm ci && npm run check
```

Hesabınızı ve projeyi seçin. Faturalandırmayı, Compute Engine kredilerini ve bölge kotasını Google Cloud konsolundan kontrol edin. Spot VM, kalıcı disk, imaj depolama, ağ ve Cloud Build ücrete tabi olabilir.

```bash
gcloud auth login
export PROJECT_ID=hasanyahsi-1 ZONE=us-central1-a REGION=us-central1
gcloud config set project "$PROJECT_ID"
gcloud services enable compute.googleapis.com artifactregistry.googleapis.com iam.googleapis.com
```

Betik varsayılan VPC’yi kullanır. Sistemde `n2-standard-8` için 8 vCPU, 32 GB RAM, 120 GB önyükleme diski ve çıkış bağlantısı gerekir. [Resmî derleme rehberi](https://github.com/anthropics/rattle/blob/main/rattle/README.md) 12 çekirdekte 4–6 saat öngörüyor. Sekiz çekirdekte beş saat garantisi yoktur.

## 2. Özel Artifact Registry ile gece derlemesi

`hasanyahsi-1` projesinin `us-central1` bölgesinde `rattle-kit` deposu ve `rattle-box-builder` hesabı hazırsa bu kurulum bloğunu atlayın. Yeni projede bir kez çalıştırın.

```bash
gcloud artifacts repositories create rattle-kit --repository-format=docker --location="$REGION"
gcloud iam service-accounts create rattle-box-builder
gcloud artifacts repositories add-iam-policy-binding rattle-kit --location="$REGION" \
  --member="serviceAccount:rattle-box-builder@$PROJECT_ID.iam.gserviceaccount.com" \
  --role=roles/artifactregistry.writer
```

VM’i oluşturan hesap bu hizmet hesabını kullanabilmeli. Aynı derlemeyi iki defa başlatmayın. Önce mevcut makineleri kontrol edin.

```bash
gcloud compute instances list --filter='labels.task=rattle-kit'
```

**Yeni derlemeyi başlatan tek komut**

```bash
PROJECT_ID=hasanyahsi-1 REGISTRY=gar bash scripts/build-on-gcp.sh
```

Betik, Ubuntu 24.04 Spot VM açar, AVX2 ve Docker’ı sınar, sabitlenmiş Rattle kaynağını klonlar ve `rattle/bootstrap.sh` çalıştırır. AnTT ve Rattle derlendikten sonra Bazel bağımlılıklarını paketler. Örnek derleme ve ispat başarılı olursa imajı gönderir. Bir saat boyunca yeni kayıt çıkmaması normal olabilir.

Denetleyici başarıda, hatada veya kesme sinyalinde VM’i ve önyükleme diskini silmeyi dener. Bağlantı tümüyle koparsa Google Cloud tarafında [10 saatlik süre ve silme kuralı](https://docs.cloud.google.com/compute/docs/instances/limit-vm-runtime) bulunur. Spot kapasitesi geri alınırsa derleme kesilebilir. Kalıcı ara kayıt yoktur.

```bash
VM=$(gcloud compute instances list --filter='labels.task=rattle-kit' --format='value(name)' --limit=1)
gcloud compute instances get-serial-port-output "$VM" --zone="$ZONE" | tail -50
gcloud artifacts docker images list "$REGION-docker.pkg.dev/$PROJECT_ID/rattle-kit" --include-tags
```

Birden fazla VM varsa adı elle seçin. `RK_BOOTSTRAP` derlemenin başladığını, `RK_BOX_OK` kutunun testleri geçtiğini, `RK_PUBLISHED` imajın gönderildiğini gösterir. `RK_FAILED` hata demektir. Denetleyici kapandıysa çalışan makineye `REGISTRY=gar bash scripts/build-on-gcp.sh --watch "$VM"` ile yeniden bağlanabilirsiniz. Bu komut da çıkışta ilgili VM’i siler.

## 3. İmajı çekme ve GHCR’ye gönderme

İmaj oluştuktan sonra Docker çalışan x86-64 Linux makinesinde aşağıdaki komutları kullanın.

```bash
export RATTLE_IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/rattle-kit/rattle-box:latest"
gcloud auth configure-docker "$REGION-docker.pkg.dev"
docker pull "$RATTLE_IMAGE"
docker run --rm --network=none --read-only "$RATTLE_IMAGE" rattle --help
npx --offline rust2rattle examples/add.rs --dry-run --verify --out checked-add
npm run test:real
```

`npm run test:real` seçili Docker imajıyla CLI, MCP ve Playground’u sınar. Geçerli ve geçersiz ispatları gerçek araçlara gönderir. Boş ispat modülünde standart otomatik yöntem devreye girer. Kendi ispat dosyanızı yazarken otomatik yöntemi de kullanmak için `pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic` satırını ekleyin.

GitHub’da `write:packages` izinli [klasik kişisel erişim belirteci](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) oluşturun. Belirteci dosyaya veya komut geçmişine yazmayın. Hazır imajı yeniden derlemeden kopyalayın.

```bash
read -rsp 'GHCR belirteci: ' GHCR_TOKEN; echo
printf '%s\n' "$GHCR_TOKEN" | docker login ghcr.io -u hasanyahsitr --password-stdin
unset GHCR_TOKEN
docker tag "$RATTLE_IMAGE" ghcr.io/hasanyahsitr/rattle-box:latest
docker push ghcr.io/hasanyahsitr/rattle-box:latest
docker logout ghcr.io
```

GitHub Packages görünürlüğünü ve kaynak lisanslarını kontrol edin. Özel paketler anonim indirilemez. İlk derlemeyi doğrudan GHCR’ye göndermek isterseniz önceki özel derleme komutu yerine aşağıdakini çalıştırın. Bu yol VM’e SSH erişimi gerektirir. Belirteç SSH üzerinden standart girişe aktarılır.

```bash
read -rsp 'GHCR belirteci: ' GHCR_TOKEN; echo
GHCR_TOKEN="$GHCR_TOKEN" bash scripts/build-on-gcp.sh
unset GHCR_TOKEN
```

## 4. Yerel kullanım ve özel doğrulama sunucusu

Yerel deneme için `npm run dev` çalıştırıp http://127.0.0.1:3000 adresini açın. Rust dönüşümü anahtarsız çalışır. Doğrulama için Docker imajı gerekir.

[Cloud Run ayrıcalıklı konteyner desteklemiyor](https://docs.cloud.google.com/run/docs/container-contract). Özel kurulumda Cloud Run yalnızca web arayüzünü ve API geçidini barındırır. Doğrulama ayrı, güvendiğiniz bir Linux makinesinde çalışır. Derlemeyi yapan geçici VM silineceği için bu amaçla kullanmayın. Cloud Run sıfıra ölçeklenir. Ayrı çalışan Linux makinesinin ücreti sürebilir.

Cloud Run projesinde tek seferlik kurulum yapın. Cloud Build hesabına hedef depoya yazma izni verin. Yeni gizli değeri yalnızca doğrulama makinesine ve Cloud Run hizmet hesabına açın.

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com
gcloud iam service-accounts create rattle-web
export RUN_SERVICE_ACCOUNT="rattle-web@$PROJECT_ID.iam.gserviceaccount.com"
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create rattle-worker-token --data-file=-
gcloud secrets add-iam-policy-binding rattle-worker-token \
  --member="serviceAccount:$RUN_SERVICE_ACCOUNT" --role=roles/secretmanager.secretAccessor
```

Linux makinesinde depoyu açın. Docker erişimi olan ayrı bir kullanıcıyla çalışın. `RATTLE_IMAGE` için üçüncü adımdaki imajı önceden çekin. Bu makineye yalnızca ilgili gizli değeri okuma yetkisi verin.

```bash
npm run setup
export RATTLE_IMAGE=us-central1-docker.pkg.dev/hasanyahsi-1/rattle-kit/rattle-box:latest
export RATTLE_WORKER_TOKEN="$(gcloud secrets versions access latest --secret=rattle-worker-token --project=hasanyahsi-1)"
test -n "$RATTLE_WORKER_TOKEN" && HOST=127.0.0.1 PORT=3000 node apps/playground/dist/server.js
```

Bu süreci bir hizmet yöneticisiyle açık tutun. TLS destekli bir ters vekille yalnızca `/api/verify` yolunu `127.0.0.1:3000` adresine iletin. `Authorization` başlığını koruyun. Erişimi güvenilir ağ ve istemcilerle sınırlayın. Örnek Caddy yapılandırmasında alan adını doğrulama makinenizin DNS adına göre değiştirin.

```text
verify.aeonavis.io {
    handle /api/verify {
        reverse_proxy 127.0.0.1:3000
    }
    handle {
        respond 404
    }
}
```

## 5. Özel Cloud Run hizmeti ve rattle.aeonavis.io

Dağıtım makinesinde aşağıdaki komutları çalıştırın. İmaj Cloud Build ile üretilir. Hizmet Google kimlik doğrulaması ister.

```bash
export PROJECT_ID=hasanyahsi-1 REGION=us-central1
export RUN_SERVICE_ACCOUNT="rattle-web@$PROJECT_ID.iam.gserviceaccount.com"
export RATTLE_WORKER_URL=https://verify.aeonavis.io
bash apps/playground/deploy-cloudrun.sh
gcloud run services proxy rattle-playground-private --region="$REGION" --port=8080
```

Yetkili oturumla http://localhost:8080 üzerinden sınayın. Ardından `aeonavis.io` alan adını doğrulayın ve [Cloud Run alan adı rehberine](https://docs.cloud.google.com/run/docs/mapping-custom-domains) göre eşleyin.

```bash
gcloud domains verify aeonavis.io
gcloud beta run domain-mappings create --service=rattle-playground-private --domain=rattle.aeonavis.io --region="$REGION"
gcloud beta run domain-mappings describe --domain=rattle.aeonavis.io --region="$REGION" --format='yaml(status.resourceRecords)'
```

Çıktıdaki DNS kayıtlarını sağlayıcınızda ekleyin ve TLS sertifikasını bekleyin. Alan adı eşlemesi önizlemededir ve Google kimlik doğrulamasını kaldırmaz. Tarayıcı üzerinden ekip erişimi için HTTPS yük dengeleyici ve Identity-Aware Proxy tercih edilebilir. Anonim doğrulama açmayın. [Anthropic güvenilmeyen kodu doğrulamama konusunda uyarıyor](https://github.com/anthropics/rattle).

## 6. Herkese açık demo ve rattle.hasanyahsi.com

[Canlı demoda](https://rattle.hasanyahsi.com/?lang=tr) **Rust kodunuz** sekmesine örneğin `fn artir(x: u8) -> u8 { x + 1 }` yapıştırın. 254 için sonuç 255 olur. 255 için toplama taşar. **Kontratı AnTT ile doğrula** düğmesi, üretilen Rattle fonksiyonunun önkoşulu sağlayan bütün girdilerde doğru sonucu verdiğini denetler. Bu işlem Rust derlemesini veya çevirinin eşdeğerliğini kanıtlamaz.

Tarayıcı bir veya iki parametreli, tek işlemli (`+`, `-`, `*`) fonksiyonları destekler. Parametrelerin tümü kullanılmalı ve sonuçla aynı tipte olmalıdır (`u8`, `u16` veya `u32`). İşlem, tip genişliği ve sabitler dahil işlenenler sunucuya gider. Fonksiyon ve değişken adları tarayıcıda kalır. Sunucu verileri denetleyip sabit şablondan Rattle kodunu üretir. Ham kaynak için yalnızca depodaki üç örneğin birebir kopyaları kabul edilir. Özel kodlar için yerel kurulumu kullanın.

Artifact Registry deposunda sabitlenen Rattle imajı bulunmalıdır. Cloud Build ve Cloud Run API'lerini etkinleştirin. İlk kurulumda projede ek rol vermeden `gcloud iam service-accounts create rattle-web --project=hasanyahsi-1` ile çalışma hesabını oluşturun. Hesap zaten varsa bu adımı atlayın. Dağıtımı yapan kimlik bu hesabı kullanabilmelidir.

Depo kökünde son commit'i dağıtın. Betik yalnızca Git'e kaydedilen dosyaları yükler.

```bash
PROJECT_ID=hasanyahsi-1 REGION=us-central1 bash apps/playground/deploy-public.sh
```

Cloud Run ikinci nesil ortamı kullanır. En az sıfır, en fazla üç örnek çalışır. Her örnek tek istek işler. Konteyner açılırken `start-public.sh` derleyiciyi ve kitaplıkları bellekteki dosya sistemine kopyalar ve yazma izinlerini kaldırır. Bu dosyalar 4 GiB belleğin yaklaşık 1,2 GiB’ını kullanır. İlk açılış biraz zaman alabilir. İstekler arasında kaynak dosyaları, ispat önbelleği veya sonuçlar paylaşılmaz.

Canlı demo, kontratı ve ispatı Rattle komutunun `theorem --spec` kipinde birlikte denetler. Ardından üretilen teoremi `typing` ile kontrol eder. Her iki işlemin de başarılı olması ve çıktı dosyası üretmesi gerekir. Sayısal örnekler yalnızca `core` kullanır. Vektör örneğinde `std` bağımlılıkları da yüklenir. Her istek için yeni bir çalışma dizini açılır. Önceki ispat sonuçları kullanılmaz.

Her ispat denemesinin süre sınırı 10 saniyedir. Herkese açık demo, ilk deneme zaman aşımına uğrarsa bağlantı açık olduğu sürece yeni bir çalışma dizininde bir kez daha dener. İki denemenin de zaman aşımına uğraması hâlinde ispat sonuçsuz kalır. Reddedilen ispatlar tekrar çalıştırılmaz. Derleme, depolama, ağ ve çalışan istekler ücret oluşturabilir.

Cloudflare'da alan adına ve Workers'a erişiminizle `npx wrangler login` çalıştırın. Aşağıdaki komut özel alan adını Cloud Run'a yönlendiren Worker'ı yayınlar.

```bash
origin=$(gcloud run services describe rattle-playground --project=hasanyahsi-1 --region=us-central1 --format='value(status.url)')
npx wrangler deploy --config apps/playground/edge/wrangler.jsonc --var "RUN_ORIGIN:$origin"
curl -fsS https://rattle.hasanyahsi.com/
```
