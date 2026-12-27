# نشر حماية الأرشفة على Firebase

هذه التغييرات تضيف Cloud Functions من الجيل الثاني وقواعد Firestore تمنع المتصفح من تغيير حالة الأرشفة أو إلغاء الفاتورة مباشرة.

## متطلبات النشر

- مشروع Firebase: `ashour-pos`.
- Node.js 20.
- Firebase CLI حديث.
- صلاحية Owner أو Firebase Admin على المشروع.
- خطة Firebase Blaze مفعّلة؛ نشر Cloud Functions يتطلب ربط حساب فوترة.
- تفعيل Cloud Functions وCloud Build وArtifact Registry عند طلب Firebase ذلك.

## فحص محلي قبل النشر

من جذر المستودع نفّذ:

```bash
npm install --prefix functions
npm run lint --prefix functions
npm run test:rules --prefix functions
```

الاختبار الأخير يشغّل Firestore Emulator ويتأكد من رفض أرشفة الفواتير والدفعات مباشرة من العميل، ومنع تفعيل قفل التصفير من الواجهة، مع الحفاظ على تحديثات طابور الطباعة العادية.

## النشر من GitHub Actions (اختياري)

أضفت سير عمل يدوي باسم **Deploy Firebase security backend**. بعد دمج ملفات إعداد النشر إلى الفرع الافتراضي سيظهر في Actions. لتفعيله:

1. من Firebase Console أنشئ Service Account مخصصاً للنشر بصلاحيات Firebase Admin وCloud Functions Admin وFirestore Admin وCloud Build Editor وCloud Run Admin وEventarc Admin وService Account User وArtifact Registry Administrator وService Usage Consumer.
2. أضف مفتاح JSON كـ GitHub Actions repository secret بالاسم `FIREBASE_SERVICE_ACCOUNT_ASHOUR_POS` من Settings → Secrets and variables → Actions.
3. افتح Actions → Deploy Firebase security backend.
4. اختر الفرع `phase-3-server-side-archive-security`، واختر `functions` أولاً واكتب `DEPLOY` في خانة التأكيد.
5. بعد تحديث الواجهة على الأجهزة الثلاثة، شغّل workflow مرة ثانية واختر `firestore-rules`.

لا تضع ملف المفتاح في المستودع أو في المحادثة. يتطلب نشر Cloud Functions تفعيل خطة Blaze. سير العمل ينشر Functions وFirestore Rules فقط، ولا ينشر واجهة GitHub Pages.

## ترتيب النشر الآمن

**الترتيب مهم حتى لا تتوقف الأرشفة في النسخة القديمة:**

1. من نسخة هذا الفرع، سجّل الدخول عبر `firebase login` وحدد المشروع `firebase use ashour-pos`.
2. نفّذ `npm install --prefix functions`.
3. انشر Cloud Functions فقط أولاً: `firebase deploy --only functions --project ashour-pos`.
4. بعد نجاح الوظائف، ادمج سلسلة تحديثات الواجهة إلى `main` حتى تنشر GitHub Pages الإصدار الجديد على:
   `https://yasir-ashour.github.io/ashour-pos/`.
5. افتح الموقع على الأجهزة الثلاثة وتأكد من تحميل الإصدار الجديد وإتمام إعداد PIN.
6. بعد التأكد من أن الأجهزة تستخدم الواجهة الجديدة، انشر قواعد Firestore أخيراً:
   `firebase deploy --only firestore:rules --project ashour-pos`.

لا تنشر قواعد Firestore قبل تحديث الواجهة على الأجهزة؛ لأن النسخة القديمة كانت تنفذ الأرشفة مباشرة من المتصفح، وستُرفض هذه العمليات فور تفعيل القواعد الجديدة.

## السلوك الأمني

- أول تسجيل دخول بعد النشر يطلب تعيين PIN جديد من أربعة أرقام. لا يوجد PIN افتراضي.
- يُخزَّن PIN في المسار المحمي `users/{uid}/security/archivePin` باستخدام scrypt وملح عشوائي. لا يستطيع تطبيق الويب قراءة هذا المستند.
- خمس محاولات خاطئة تؤدي إلى قفل مؤقت مدته عشر دقائق.
- الأرشفة والإلغاء وتصفير السحابة وأرشفة منتجات الشركة تتطلب تحققاً من الخادم.
- تُرحّل علامات أرشفة منتجات الشركة القديمة إلى قائمة علامات خادمية محمية عند تسجيل الدخول، حتى لا يستطيع المتصفح إنشاء علامة أرشفة بديلة.
- عند انقطاع الإنترنت، يُحفظ طلب الأرشفة محلياً دون تغيير الرصيد. عند عودة الاتصال، يطلب التطبيق PIN ثم يرسل الطلب إلى الخادم.
- تصفير السحابة لا يستطيع تفعيل قفل الحذف من المتصفح؛ الخادم وحده يفعّل `wipeLock` بعد التحقق من PIN.
- لا تُحذف السجلات المالية فعلياً بواسطة مسار الأرشفة؛ تُستخدم علامات الأرشفة.

## فحوص ما قبل النشر

- فحص صياغة ملفات JavaScript.
- التأكد من أن ملفات إعداد Firebase لا تحتوي مفاتيح خدمة أو أسرار خادم.
- اختبار PIN الصحيح والخاطئ، القفل بعد المحاولات، إعادة تعيين PIN، الأرشفة، إلغاء الفاتورة، أرشفة الدفعات، طلبات الأوفلاين، وتصفير السحابة.
- اختبار أن الكتابة المباشرة من العميل إلى `isDeleted=true` أو `status='cancelled'` مرفوضة.
- اختبار أن تحديث حالة طباعة الطابور العادية ما زال مسموحاً.
- اختبار أن حذف المستندات فعلياً مرفوض دون قفل صيانة أنشأه الخادم.

## ملاحظة مهمة

لم يتم نشر هذه الوظائف أو القواعد من خلال GitHub؛ يتطلب ذلك صلاحية نشر فعلية على مشروع Firebase. وجود الملفات في المستودع لا يعني أن الوظائف أصبحت فعالة في المشروع السحابي.
