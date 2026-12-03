# قفل بيئة أدوات Android وAPK — ALI-QX

**الحالة:** مرجع حماية وتشغيل لبيئة Termux الحالية  
**النطاق:** مشروع ALI-QX فقط  
**آخر توثيق للبيئة:** 2026-12-04  
**الهدف:** منع حذف أدوات بناء Android/APK أو استبدال نسخها المعتمدة بالخطأ، وتوفير خطوات واضحة لفحص البيئة واستعادتها.

> هذا الملف يوثّق الأدوات والإصدارات التي ظهرت فعلياً في فحص Termux. لا يعني أن كل أداة خضعت لاختبار بناء مستقل؛ نتائج الاختبارات الفعلية مذكورة بوضوح أدناه.

## 1. قاعدة الحماية — لا تحذف هذه العناصر عشوائياً

احتفظ بالعناصر التالية ما دام ALI-QX يحتاج بناء Android:

- `$HOME/android-sdk/` — Android SDK المثبّت.
- `$HOME/android-sdk/platforms/` — منصات Android المثبّتة.
- `$HOME/android-sdk/build-tools/` — ملفات Build Tools الخاصة بالـ SDK.
- `$HOME/android-sdk/platform-tools/` — أدوات ADB.
- `$HOME/android-sdk/cmdline-tools/` — SDK Manager وأدوات سطر الأوامر.
- توزيعات Gradle المستخدمة في المشاريع تحت `$HOME/.gradle/wrapper/dists/`.
- ملفات Gradle وNode المثبّتة على Termux.

**ممنوع تنفيذ أوامر تنظيف عامة** مثل حذف `~/.gradle` أو `~/android-sdk` أو حذف مجلدات الأدوات لمجرد توفير مساحة. قبل حذف أي عنصر، افحص المشاريع التي تعتمد عليه وخذ موافقة صريحة.

مجلدات Gradle cache قابلة لإعادة الإنشاء عادةً، لكنها قد تتطلب تنزيلات كبيرة ووقتاً عند البناء التالي؛ لذلك لا تحذفها تلقائياً ولا تخلط بينها وبين توزيعات Gradle أو Android SDK.

## 2. الإصدارات والمسارات المعتمدة في فحص Termux

| المكوّن | القيمة التي ظهرت في الفحص |
|---|---|
| معمارية الجهاز | `aarch64` |
| Java | OpenJDK `21.0.13` |
| Gradle | `9.9.2` |
| Node.js | `v24.22.3` |
| npm | `12.2.2` |
| Android SDK | `$HOME/android-sdk` |
| Android Platforms | `android-35` و`android-36` و`android-37.0` و`android-37.1` |
| Android Build Tools | `36.0.0` و`37.0.0` |
| SDK Manager | `cmdline-tools/latest/bin/sdkmanager` — الإصدار الظاهر `22.0` |
| ADB | Termux: `$PREFIX/bin/adb` |
| AAPT | Termux: `$PREFIX/bin/aapt` |
| AAPT2 | Termux: `$PREFIX/bin/aapt2` |
| apksigner | Termux: `$PREFIX/bin/apksigner`، الإصدار الظاهر `0.9` |
| zipalign | Termux: `$PREFIX/bin/zipalign` |

### ملاحظة توافق مهمة على ARM64

في الفحص السابق، تعذّر تشغيل نسختي `aapt` و`zipalign` الموجودتين داخل مجلدي Android SDK Build Tools على معمارية `aarch64` وظهر `Exec format error`. لذلك ظهرت أدوات Termux المقابلة على PATH بوصفها البديل القابل للتشغيل.

لا تغيّر ترتيب PATH لإجبار النظام على استخدام نسخ SDK غير المتوافقة. ولا تحذف نسخ Termux العاملة.

- `aapt version` و`aapt2 version` أعادا معلومات الإصدار.
- `apksigner version` أعاد `0.9`.
- `zipalign -h` لم يكن خياراً مدعوماً، لكن الأداة عرضت رسالة الاستخدام؛ لم يُسجّل ذلك كاختبار محاذاة APK فعلي.
- وجود `avdmanager` ضمن SDK لم يكن اختباراً لتشغيل محاكي Android.

## 3. تثبيت متغيرات Android في جلسات Termux

نفّذ مرة واحدة في Termux لإضافتها إلى إعداد Bash:

```bash
grep -qF 'export ANDROID_HOME="$HOME/android-sdk"' "$HOME/.bashrc" || printf '\n# ALI-QX Android SDK\nexport ANDROID_HOME="$HOME/android-sdk"\nexport ANDROID_SDK_ROOT="$HOME/android-sdk"\n' >> "$HOME/.bashrc"
source "$HOME/.bashrc"
```

تحقق:

```bash
printf 'ANDROID_HOME=%s\n' "$ANDROID_HOME"
printf 'ANDROID_SDK_ROOT=%s\n' "$ANDROID_SDK_ROOT"
```

المسارات المطلوبة لأدوات SDK:

```bash
test -x "$ANDROID_HOME/platform-tools/adb" && echo "SDK ADB: موجود"
test -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" && echo "SDK Manager: موجود"
```

لا تضف مجلدات SDK Build Tools إلى PATH قبل التحقق من توافق ملفاتها التنفيذية مع ARM64؛ اترك أدوات Termux على PATH عند الحاجة إلى AAPT/AAPT2/apksigner/zipalign.

## 4. فحص بيئة البناء قبل أي عملية APK

شغّل هذا الفحص من Termux:

```bash
echo "===== ALI-QX ANDROID TOOLCHAIN ====="
uname -m
java -version
gradle --version
node --version
npm --version
echo "ANDROID_HOME=$ANDROID_HOME"
echo "ANDROID_SDK_ROOT=$ANDROID_SDK_ROOT"
for tool in adb aapt aapt2 apksigner zipalign; do
  printf '%-12s' "$tool"
  command -v "$tool" || true
done
bash "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --version
```

هذا فحص وجود وإصدارات، وليس بديلاً عن بناء APK واختباره.

## 5. أوامر التحقق من ملف APK بعد بنائه

من مجلد المشروع الذي يحتوي على Gradle Wrapper:

```bash
./gradlew assembleDebug
```

بعد تحديد مسار APK الناتج، يمكن التحقق منه:

```bash
APK="app/build/outputs/apk/debug/app-debug.apk"
test -f "$APK" && echo "APK موجود"
aapt dump badging "$APK"
apksigner verify --verbose --print-certs "$APK"
zipalign -c -v 4 "$APK"
sha256sum "$APK"
```

نفّذ أوامر التحقق على APK موجود فعلاً، وسجّل النتيجة لكل أمر على حدة. لا تعتبر فشل أداة واحدة نجاحاً إجمالياً، ولا تعتبر مجرد وجود APK دليلاً على صحة التوقيع أو المحاذاة.

## 6. سجل نجاح سابق خاص بـ ALI-QX

يوجد سجل بناء سابق موثق لمشروع ALI-QX:

- Gradle: `9.9.2`.
- Android Gradle Plugin: `9.5.1`.
- Compile SDK: `37.1`.
- Min SDK: `24`.
- Target SDK: `37`.
- نتيجة `assembleDebug`: `BUILD SUCCESSFUL`.
- تم التحقق من أرشيف APK وملفات الأصول وتوقيع V2 في ذلك التشغيل.
- SHA-256 للـ APK الناتج في ذلك التشغيل:  
  `b6fb8a493fa682450a09de3236ed3cc7448457be22a94697038623c97f514593`.

كان هذا بناءً تجريبياً معزولاً، وقد حُذف مجلد البناء المؤقت لاحقاً لتوفير المساحة. هذه النتيجة دليل نجاح سابق، وليست ادعاءً بإعادة البناء بعد تنظيف الهاتف.

## 7. سياسة الاستعادة عند فقدان أداة

1. لا تحذف بقية SDK أو Gradle أثناء معالجة أداة مفقودة.
2. حدّد الأداة المفقودة ومسارها وإصدارها من هذا الملف.
3. افحص أولاً ما إذا كانت نسخة Termux المقابلة موجودة عبر `command -v`.
4. بالنسبة إلى SDK Manager استخدم المسار الكامل:
   `$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager`.
5. أعد تثبيت المكوّن المحدد فقط من مصدره الرسمي، مع مطابقة الإصدار ومعمارية الجهاز.
6. أعد فحص الأداة التي تغيرت فقط، ثم نفّذ اختبار البناء المناسب عند تغير بيئة البناء.
7. وثّق أي تغيير في الإصدارات أو المسارات هنا قبل اعتماد البيئة مجدداً.

## 8. سياسة التغيير

- لا ترقية Java أو Gradle أو Node أو Android SDK لمجرد توفر إصدار أحدث.
- لا تستبدل أدوات Termux العاملة بنسخ SDK غير المتوافقة مع ARM64.
- لا تحذف SDK أو توزيعات Gradle أو أدوات APK ضمن عمليات تنظيف المساحة.
- أي تغيير في الإصدارات المعتمدة يجب أن يكون مقصوداً، موثقاً، ومصحوباً بنتيجة اختبار فعلية.
- هذا الملف مرجع حماية للبيئة؛ لا يغيّر معمارية ALI-QX أو خطة المشروع أو عقود اللغة.


## 9. تحديث بيئة Android على Termux — 2026-12-04

هذا ملحق توثيقي لما تم التحقق من وجوده على الجهاز في 2026-12-04. لا يعني تسجيل الأداة أنها اختُبرت في بناء APK؛ حالة كل أداة موضحة أدناه.

### 9.1 أدوات موجودة قبل هذه الخطوة

| المكوّن | الإصدار / المسار المؤكد |
|---|---|
| الجهاز | Samsung SM-G988B، Android 13، معمارية `aarch64` |
| Java | OpenJDK `21.0.13` |
| Gradle | `9.9.2` |
| Node.js | `v24.22.3` |
| npm | `12.2.2` |
| Android SDK | `$HOME/android-sdk` |
| Android Platforms | `android-35` و`android-36` و`android-37.0` و`android-37.1` |
| Android Build Tools | `36.0.0` و`37.0.0` |
| Platform Tools / ADB | حزمة SDK مثبتة؛ كما أن أمر `adb` متاح من Termux على `$PREFIX/bin/adb` |
| SDK Manager | `$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager`، الإصدار `22.0` |
| أدوات تنزيل وفك الأرشيف والتحقق | `curl` و`unzip` و`sha256sum` و`tar` موجودة في Termux |

### 9.2 الأدوات التي ثُبّتت في 2026-12-04

تم تنفيذ تثبيت الحزمتين المحددتين فقط بواسطة SDK Manager، ثم التحقق من وجود مجلديهما:

| المكوّن | الإصدار | المسار | حالة التحقق |
|---|---|---|---|
| CMake | `3.22.1` | `$ANDROID_HOME/cmake/3.22.1` | المجلد موجود بعد التثبيت |
| Android NDK | `27.2.12479018` (R27c) | `$ANDROID_HOME/ndk/27.2.12479018` | المجلد موجود بعد التثبيت |

أمر التثبيت الذي نُفّذ:

```bash
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "cmake;3.22.1" "ndk;27.2.12479018"
```

ظهر تحذير بأن واجهة `sdkmanager` مهملة ويوصى باستخدام Android CLI؛ لم يمنع ذلك اكتمال التثبيت، إذ ظهر فك الضغط حتى 100% ثم تأكد وجود مجلدي CMake وNDK. لم يُسجّل بعد اختبار بناء باستخدامهما.

### 9.3 عناصر لم تُثبّت أو لم تُختبر بعد

- أرشيف Node.js Mobile `24.22.1-0` من مشروع `fogtape/nodejs-mobile` لم يكن قد نُزّل أو تحقق من بصمته عند كتابة هذا الملحق.
- لم يتم بعد استخراج `libnode.so` أو ترويسات Node إلى مشروع الاختبار.
- لم يُبنَ مشروع Android Node.js 24 التجريبي، ولم يُنشأ APK منه، ولم يُختبر على الهاتف.
- Gradle `8.9` مذكور كمتطلب في README الخاص بمشروع الاختبار، لكنه غير مثبت وفق الفحص الحالي؛ Gradle الموجود هو `9.9.2`. لا تفترض توافق AGP `8.7.3` مع Gradle `9.9.2` قبل التحقق.
- لم تُثبت حزم NDK أو CMake إضافية غير الإصدارين المحددين أعلاه.

### 9.4 حماية الأدوات

تبقى Java وGradle وNode.js وAndroid SDK والمنصات وBuild Tools وPlatform Tools وCMake وNDK وأدوات Termux المذكورة أعلاه ضمن أدوات البيئة التي يجب فحصها قبل أي تنظيف. لا تحذف أو تستبدل أيّاً منها لتوفير المساحة دون تحديد الاعتماديات وموافقة المستخدم. عند تغير إصدار أو تثبيت أداة جديدة، حدّث هذا السجل بعد التحقق الفعلي من الإصدار والمسار.


## 10. سجل أدوات Termux ARM64 المثبتة والمتحقق منها — 2026-12-04

هذا القسم هو سجل الحالة الأحدث لأدوات البناء التي ثُبّتت أو فُحصت فعلياً على هاتف المستخدم. يعتمد على مخرجات Termux التي أرسلها المستخدم في 2026-12-04.

### 10.1 أدوات البناء الأصلية على Termux

| الأداة | الإصدار / المعمارية | المسار أو الدليل | حالة التحقق |
|---|---|---|---|
| CMake | `4.5.1`، حزمة Termux `aarch64` | `$PREFIX/bin/cmake` | شُغّل `cmake --version` ونجح |
| Ninja | `1.13.2`، حزمة Termux `aarch64` | `$PREFIX/bin/ninja` | شُغّل `ninja --version` ونجح |
| Clang / Clang++ | `21.1.8`، الهدف `aarch64-unknown-linux-android24` | `$PREFIX/bin/clang` و`$PREFIX/bin/clang++` | شُغّل `clang++ --version` ونجح |
| C++20 وlibc++ headers | اختبار `#include <cstdio>` | بيئة Clang في Termux | اختبار ترجمة وربط برنامج C++ صغير نجح وظهر `C++ TEST OK` |
| NDK Sysroot | حزمة `ndk-sysroot 30`، `aarch64` | ترويسات Android ضمن `$PREFIX/include` | الحزمة مثبتة؛ ظهرت ملفات الترويسات عبر `dpkg -L ndk-sysroot` |

### 10.2 أدوات Android وAPK الموجودة على PATH

تم التأكد من ظهور الأوامر التالية عبر `command -v` في Termux:

| الأداة | المسار |
|---|---|
| AAPT2 | `$PREFIX/bin/aapt2` |
| AAPT | `$PREFIX/bin/aapt` |
| ZIPALIGN | `$PREFIX/bin/zipalign` |
| APK Signer | `$PREFIX/bin/apksigner` |
| D8 | `$PREFIX/bin/d8` |
| ADB | `$PREFIX/bin/adb`، وفق سجل فحص البيئة السابق |

ملاحظة: فحص AAPT2 وAAPT وZIPALIGN وAPK Signer وD8 في هذه الخطوة أكد وجود المسارات، ولم ينفذ بعد اختبار توقيع أو محاذاة APK فعلي. وجود ADB موثق في سجل البيئة السابق؛ لم يُجر اختبار اتصال جهاز عبر ADB ضمن هذه الخطوة.

### 10.3 حزم Termux التي ثُبّتت في هذه الخطوة

نُفّذ `pkg install cmake ninja`، وأكّد Termux تثبيت ست حزم جديدة:

| الحزمة | الإصدار |
|---|---|
| `cmake` | `4.5.1` |
| `ninja` | `1.13.2` |
| `libarchive` | `3.8.11` |
| `jsoncpp` | `1.9.8` |
| `libuv` | `1.53.0` |
| `rhash` | `1.4.6-1` |

- حجم التنزيل المؤكد: `12.0 MB`.
- المساحة الإضافية المؤكدة بعد التثبيت: `62.5 MB`.
- عدد الحزم التي تمت ترقيتها: صفر.
- عدد الحزم التي تمت إزالتها: صفر.

### 10.4 توضيح مهم بشأن CMake وNDK الموجودين داخل Android SDK

المسارات القديمة التالية ما زالت موجودة، لكنها ليست أدوات قابلة للتشغيل مباشرة على هاتف ARM64 لأنها مبنية لمعمارية `linux-x86_64`:

- `$HOME/android-sdk/cmake/3.22.1/bin/cmake`
- `$HOME/android-sdk/ndk/27.2.12479018/toolchains/llvm/prebuilt/linux-x86_64/bin/clang`

محاولة تشغيلهما على الهاتف أعادت `Exec format error`. لا تعتمد عليهما في بناء محلي على الهاتف، ولا تحذفهما ضمن هذا التوثيق.

البديل المحلي الذي ثبت عمله هو CMake وNinja وClang المثبتة من مستودع Termux بمعمارية `aarch64`، مع NDK Sysroot الخاص بـTermux.

### 10.5 حدود الاعتماد — ما ثبت وما لم يثبت

**ثبت فعلياً:**
- الجهاز يعمل بمعمارية `aarch64`.
- CMake 4.5.1 وNinja 1.13.2 يعملان.
- Clang 21.1.8 يعمل ويستهدف Android ARM64.
- ترجمة وربط اختبار C++20 يتضمن `<cstdio>` نجحت.
- أوامر AAPT2 وAAPT وZIPALIGN وAPK Signer وD8 موجودة على PATH.

**لم يثبت بعد:**
- ربط مكتبة Node.js `libnode.so` مع JNI باستخدام أدوات Termux.
- بناء مشروع Android Node.js التجريبي كاملاً بواسطة Gradle على الهاتف.
- إنشاء APK أو تثبيته من عملية بناء محلية بهذه البيئة.
- نجاح توقيع APK أو محاذاته باستخدام أدوات Termux على ملف APK فعلي.

لذلك تُعتمد هذه الأدوات كبيئة تطوير Android/Native ARM64 مثبتة ومتحقق من تشغيل مكوناتها المذكورة، لكن لا يُسجل نجاح بناء APK بهذه البيئة قبل تنفيذ البناء والتحقق من الناتج.

### 10.6 قاعدة الحماية والاستعمال مستقبلاً

- اعتبر الأدوات والحزم المذكورة في القسم 10 مثبتة على Termux، ولا تطلب إعادة تثبيتها أو البحث عنها من البداية دون سبب محدد.
- قبل أي بناء APK، افحص وجود الأدوات بإيجاز وإصداراتها فقط، ثم استخدم الأدوات المثبتة.
- لا تستبدل CMake/Clang/Ninja العاملة على Termux بنسخ SDK ذات معمارية x86_64.
- لا تحذف أو تحدّث هذه الأدوات أو اعتمادياتها دون موافقة المستخدم.
- هذا السجل يصف بيئة هاتف المستخدم الحالية؛ لا يعني أن الأدوات موجودة تلقائياً على جهاز أو بيئة أخرى.
