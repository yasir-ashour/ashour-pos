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

أضفت سير عمل يدوي باسم **Deploy Firebase security backend**. لتفعيله:

1. من Firebase Console أنشئ Service Account مخصصاً للنشر بصلاحيات Firebase Admin وCloud Functions Admin وFirestore Admin وCloud Build Editor وService Account User وArtifact Registry Administrator وService Usage Consumer.
2. أضف مفتاح JSON كـ GitHub Actions repository secret بالاسم `FIREBASE_SERVICE_ACCOUNT_ASHOUR_POS` من Settings → Secrets and variables → Actions.
3. افتح Actions → Deploy Firebase security backend.
4. اختر الفرع `phase-3-server-side-archive-security`، واكتب `DEPLOY` في خانة التأكيد، ثم شغّل workflow.

لا تضع ملف المفتاح في المستودع أو في المحادثة. يتطلب نشر Cloud Functions تفعيل خطة Blaze. سير العمل ينشر Functions وFirestore Rules فقط، ولا ينشر واجهة GitHub Pages.

## ترتيب النشر الآمن

1. افتح مجلد المشروع بعد سحب هذا الفرع.
2. نفّذ `npm install --prefix functions`.
3. سجّل الدخول عبر `firebase login`.
4. تحقق من المشروع المحدد: `firebase use ashour-pos`.
5. انشر وظائف الخادم أولاً: `firebase deploy --only functions --project ashour-pos`.
6. بعد نجاح الوظائف، انشر قواعد Firestore: `firebase deploy --only firestore:rules --project ashour-pos`.
7. اختبر الوظائف وقواعد Firestore على حساب المتجر قبل نشر واجهة الويب.
8. بعد اجتياز الاختبارات، ادمج تحديث الواجهة إلى `main` ليقوم GitHub Pages بنشره على:
   `https://yasir-ashour.github.io/ashour-pos/`.

لا تنشر الواجهة الجديدة قبل نشر الوظائف والقواعد؛ لأن الأرشفة ستعتمد على وظائف الخادم الجديدة.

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
