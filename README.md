# مداد العالمي | Midad Global 1.3

محرر حر ومجاني للإملاء وتفريغ الكلام من الميكروفون والصوت والفيديو والروابط المباشرة — **برمجة تشات جي بي تي**.

نسخة عالمية مستقلة مبنية على مداد العربي 1.4. لا تستبدل [مداد العربي](https://ensanbinadam.github.io/Midad/) ولا تشارك معه مساحة حفظ المستندات. هذا الإصدار للتجربة الميدانية مع الأصدقاء.

## المزايا

- 37 مجموعة نماذج TinyASR مثبتة على مراجعة واحدة، و94 خيارًا للتعرف تشمل لغات ولهجات وأنماط كتابة (ليست 94 لغة مستقلة). اللغة العربية متاحة محليًا؛ الإنجليزية والفرنسية والأردية والتركية والفارسية وغيرها من الخيارات متاحة عند الطلب.
- واجهة عربية وإنجليزية، واتجاه تلقائي للنص بحسب محتواه، مع حواشٍ ومراجع وتصدير Word وTXT وHTML وMarkdown وJSON والطباعة.
- ثلاثة مصادر: الإملاء بالميكروفون، ملف صوت أو فيديو، ورابط HTTPS مباشر إلى وسائط.
- لا سقف مبرمج لطول الملفات أو حجمها؛ قراءة تدريجية عند دعم الترميز، وحفظ النص أثناء الإنجاز. تبقى حدود ذاكرة الجهاز والمتصفح والاتصال قائمة.
- وضع سريع ودقيق، الحفظ التلقائي المحلي، تعدد المستندات، سلة المحذوفات والاسترداد، ونسخة احتياطية JSON يمكن استيرادها دون استبدال المستندات الموجودة.
- حفظ تسجيلات الميكروفون محليًا على دفعات، مع تنزيل التسجيلات واستعادة الأجزاء المحفوظة من الجلسات المنقطعة عبر «التسجيلات المحفوظة».
- حفظ النص خلال ثانيتين تقريبًا حتى أثناء التحديث المستمر، وتنبيه واضح عند فشل الحفظ، وأزرار تسجيل ثابتة على شاشة الهاتف.

## تحسينات التخزين والملفات الطويلة

- تُحفظ المستندات في IndexedDB كسجلات منفصلة، مع معاملة واحدة لتحديث المستندات المتغيرة وفهرسها. لا يعاد تسلسل المكتبة كلها في localStorage مع كل تعديل.
- قبل تفعيل الحفظ الجديد، تُحفظ بيانات النسخة القديمة كما هي، مع معرّفات المستندات والنصوص والحواشي والمحذوفات. يمكن تنزيلها من «صيغ أخرى» ← «نسخة المستندات قبل التحديث».
- تبقى نسخ JSON السابقة قابلة للاستيراد. الاستيراد يضيف نسخًا مستقلة، ويُمنع بدء الإملاء أثناء قراءة النسخة والتحقق منها. لا يوجد حد حجم ثابت لملف النسخة الاحتياطية؛ تبقى حدود ذاكرة المتصفح قائمة.
- تبقى نسخة ما قبل التحديث مؤرشفة في المخزن الجديد، ويحاول التطبيق إبقاء نسخة مجمّدة قابلة للقراءة في الحفظ السابق أيضًا. لا تُعتمد تلك النسخة تلقائيًا عند تعذر فتح المخزن الحديث.
- قد يتوقف الحفظ في تبويب يعمل بإصدار قديم بعد ترقية المخزن؛ حدّث التبويب. إذا أعاد إصدار قديم بياناته، يتيح التطبيق حفظ النسختين كنسخ مستقلة بدل استبدال العمل الأحدث.
- عند غياب IndexedDB أو تعذر تفعيل الترحيل، يستمر الحفظ السابق متى كان متاحًا. وإذا تعذر فتح مخزن سبق ترحيله، يُمنع استبداله تلقائيًا بنسخة قديمة أو فارغة.
- تُجمع دفعات نص التفريغ قبل تحديث المحرر، ويُحدّث عدد الكلمات من الجزء المتغير. تتحسن قراءة PCM بتقليل تخصيص المصفوفات، وتستمر الكتابة المرحلية أثناء تفريغ الملف حتى عندما تكون مؤقتات التبويب في الخلفية بطيئة.
- عند فتح الحاشية أثناء تفريغ ملف، تنتظر دفعات الإدخال التالية إغلاق الأداة. يحرر الإلغاء قارئ الصوت ويحفظ النص المدرج والدفعات المنتظرة.

أصبح المحرر يعرض الجزء المرئي فقط، حتى داخل الفقرة الواحدة الطويلة، مع بقاء النص كاملاً للحفظ والبحث والنسخ والتصدير. اجتاز الاختبار مستند عربي فردي من 6,000,012 حرفًا: فتح وحفظ، وتحرير في الوسط والنهاية، وتراجع وإعادة، وحواشٍ، و1,000 دفعة تفريغ، وإعادة فتح وتنزيل JSON وTXT وWord. اختُبرت أيضًا نصوص لاتينية و6 ملايين حرف بلا مسافات و150 ألف فقرة مختلطة. تظل الذاكرة وسعة التخزين والتصدير مرتبطة بالجهاز؛ هذه نتائج محلية اصطناعية وليست ضمانًا لكل حجم أو هاتف.

البيانات محلية في هذا المتصفح. النسخة الشاملة للمستندات لا تشمل الصوت؛ تُنزّل التسجيلات المهمة منفصلة، ويزيل مسح بيانات الموقع المحتوى المحلي.

## سلامة التسجيلات والحفظ

يُرحّل الإصدار 1.2 مكتبة المستندات إلى المخزن الجديد مع الاحتفاظ بالأصل، وتبقى النصوص والحواشي والمحذوفات ومعرّفات المستندات وتنسيق النسخ الاحتياطية محفوظة. تظل مساحة النسخة العالمية مستقلة عن العربية.

تُكتب تسجيلات الميكروفون في قاعدة IndexedDB محلية كأجزاء صوت PCM16، عوض الاحتفاظ بالتسجيل كاملًا كعينات Float32 في الذاكرة. عند خطأ المحرك أو إلغاء الإنهاء يُحفظ الصوت الملتقط المتاح ويصبح قابلًا للتنزيل. وعند إعادة فتح الموقع تعرض «التسجيلات المحفوظة» الأجزاء التي اكتمل حفظها قبل الانقطاع. لا تُحذف التسجيلات تلقائيًا؛ احذف ما لا تحتاجه من القائمة بعد تنزيله.

الحفظ على دفعات ليس ضمانًا ضد كل عطل: قد يضيع الجزء الأخير الذي لم يُكتب بعد عند انهيار المتصفح المفاجئ (عادة أقل من ثانية من العينات، وقد تزيد المدة إن تأخر التخزين). مسح بيانات الموقع أو حذفها بواسطة المتصفح يزيل التسجيلات والمستندات. **النسخة الشاملة JSON تشمل المستندات والمحذوفات، ولا تشمل الصوت؛ نزّل التسجيلات المهمة منفصلة.**

إذا تعذر التخزين الدائم يبقى الصوت مؤقتًا في الجلسة مع تحذير. يتوقف الإملاء لحماية الموارد عند تراكم الصوت أو تعطل الكتابة، مع الاحتفاظ بالأجزاء المتاحة للتنزيل؛ يمكن إعادة تفريغ التسجيل كملف. لا يُرفع الصوت أو النص إلى خادم.

## الاستخدام والنشر

1. فك ضغط الحزمة في مستودع جديد، مثل `Midad-Global`، بحيث يكون `index.html` في الجذر.
2. فعّل GitHub Pages من الفرع الرئيسي والمجلد الجذر. لا ترفعها فوق مستودع مداد العربي.
3. افتح الموقع، اختر لغة الواجهة ثم لغة الكلام ووضع التعرف. اضغط تجهيز المحرك والنموذج أو ابدأ التفريغ.
4. عند اختيار لغة أخرى لأول مرة ينزّل المتصفح النموذج الموافق (عادة نحو 30–38 ميغابايت، بحسب النموذج) ويخزنه محليًا متى سمحت المساحة. لا تُنزّل جميع النماذج تلقائيًا؛ ويعاد استعمال النموذج المشترك بين اللغات حيث ينطبق ذلك.
5. اختر ملفًا محليًا أو رابطًا مباشرًا أو الميكروفون. احفظ نسخة احتياطية من مستنداتك بانتظام.

لا يتطلب الموقع خادمًا خاصًا أو مفتاح API أو تسجيل دخول. يلزم HTTPS (أو localhost للتطوير) للميزات المعتمدة على السياق الآمن. يفضل متصفح حديث مثل Chrome أو Edge. للتطوير المحلي: `python3 -m http.server 8080` ثم افتح `http://localhost:8080`.

## الخصوصية والحدود

- يعمل التعرف داخل المتصفح؛ لا ترسل أصواتك أو نصوصك إلى خادم للتفريغ. عند الطلب يجلب المتصفح نماذج اللغات من [مراجعة TinyASR المثبتة](https://github.com/dkaraush/tinyasr/tree/ded454fb883c967cbb970a866170ada4b7f85fc9)، مع فحص الحجم وSHA-256 وفق ملف `vendor/tinyasr/global-models.json`. المحرك وWASM والنموذج العربي ضمن الحزمة. قد يحتاج أول تحميل لنموذج غير عربي إلى اتصال متاح؛ تخزين المتصفح المؤقت ليس دائمًا مضمونًا.
- الروابط المباشرة تُقرأ من مصدرها وفق CORS، وHTTP Range عند توفره؛ لا يستخدم التطبيق وسيطًا ولا يحفظ الرابط في المستند. موقع الوسائط يرى طلب اتصال المتصفح وعنوان الشبكة. لا يتجاوز التطبيق المصادقة أو الحماية ولا يدعم صفحات YouTube أو قوائم بث HLS/DASH.
- الملف المرئي يُعالج عبر مساره الصوتي، وليس عبر قراءة النص المكتوب في الصورة. يعتمد فك الترميز على المتصفح؛ يمكن تجربة القراءة التقليدية عند تعذر القراءة التدريجية للملفات المحلية (وقد تتطلب ذاكرة أكبر).
- **اختر لغة الكلام الأساسية يدويًا.** بعض اللغات تتشارك نموذجًا واحدًا، وقد يتعرف النموذج على كلمات أجنبية، لكن الكشف التلقائي عن اللغة أو تبديل اللغات خلال التسجيل ليس ميزة مؤكدة في الإصدار الحالي. لم تُقَس جودة التفريغ على تسجيلات حقيقية لكل اللغات.
- يدعم Word حواشي سفلية أصلية واتجاهات الفقرات، لكن يلزم اختبار العرض الفعلي في Word على أجهزة التجربة. لا ينتج هذا الإصدار ملفات ترجمة زمنية SRT/VTT.
- إذا كانت الذاكرة أو المتصفح لا يحتملان تسجيلًا ضخمًا فقد يتعذر إكماله؛ لا يعني إلغاء الحد البرمجي ضمان معالجة كل ملف على كل جهاز.

## الاختبارات

```sh
npm ci
npm test
npm run test:engine
npx playwright install chromium
npm run test:browser
npm run test:editor
```

لا تؤثر اعتماديات npm في تشغيل الموقع؛ هي أدوات للتطوير والاختبار فقط. يتضمن اختبار الاعتمادية ميكروفونًا اصطناعيًا، واستعادة التسجيل بعد إعادة التحميل، وفشل تخزين الصوت والنص، والإلغاء، والحفظ المستمر، وحماية التسجيل النشط من الحذف عبر تبويب آخر. يشغّل GitHub Actions هذه الاختبارات مع اختبار الواجهة العالمية.

لاختبار النماذج العالمية محليًا في PowerShell:

```powershell
$env:MIDAD_TEST_MODEL_DIR = Join-Path $env:TEMP 'midad-test-models'
node tests/download-test-models.cjs
npm run test:global
```

ينزّل ذلك نموذجي الإنجليزية/الروسية/الأوكرانية والفرنسية/الألمانية فقط من المراجعة المثبتة، ويتحقق من الحجم والبصمة قبل استعمالهما. عند توفر Chrome مثبت يمكن تحديد مساره بمتغير `MIDAD_BROWSER_PATH` بدل تنزيل متصفح Playwright.

توجد اختبارات إضافية للفيديو والروابط والنماذج والمتصفح في `tests/`. راجع [خطة التجربة](TEST-PLAN.md). اختبار النماذج الاصطناعي يثبت تشغيل المحرك والخيارات لا دقة التفريغ اللغوية. لعمل اختبار نموذج معين بعد تنزيل ملفه المضغوط من المراجعة المثبتة: `node tests/global-engine-smoke.cjs fr-de.tzf /path/to/models`.

## التواصل والمساهمة

للتواصل للملاحظات أو الاقتراحات وسؤال الدعم :  
يرجى مراسلتي عبر الرابط التالي:  
[https://t.me/K_S_A_SA](https://t.me/K_S_A_SA)
شكرا لمبرمجي المحترف تشات جي بي تي

المشروع مجاني الاستخدام ومفتوح المصدر للتطوير. [دليل المساهمة](CONTRIBUTING.md). شفرة مداد مرخصة GPL-3.0-only، مع إبقاء تراخيص المكونات المستقلة: TinyASR (Apache-2.0)، Mediabunny (MPL-2.0)، Silero VAD (MIT)، CodeMirror ومكوناته (MIT). راجع [LICENSE](LICENSE) و[إشعارات المكونات](vendor/NOTICE.txt) لتفاصيل المصدر والتراخيص.

---

## English

**Midad Global 1.3** is a free, open-source browser-based speech transcription and writing editor, independently derived from [Midad Arabic 1.4](https://ensanbinadam.github.io/Midad/). Created with ChatGPT.

It offers Arabic and English UI, 94 recognition choices (languages, dialects and orthographic variants) across 37 pinned TinyASR model groups, on-demand model loading, microphone, local audio/video and direct HTTPS media URLs, automatic local document saving, footnotes, backups and Word/TXT/HTML/Markdown/JSON exports. There is no application-imposed file-size or duration cap; device and browser limits still apply.

Deploy the ZIP contents at the root of a **new** GitHub Pages repository. The Arabic model and engine are included. Other models are downloaded from an immutable upstream revision, verified by size and SHA-256, and cached when storage permits. Audio and text are processed locally, not uploaded to a transcription service. Direct media URLs require compatible codecs and CORS; they are not webpage downloads or protected streams. Select the primary spoken language manually; automatic code-switching is not implemented. Recognition of real multilingual speech needs field testing.

Version 1.2 adds transactional document storage in IndexedDB with independent document records, a retained pre-upgrade backup, revision checks, and recovery of old-tab changes as copies. Existing JSON backups remain compatible. Transcript updates are batched and word counts are incremental. Version 1.3 adds a self-hosted viewport editor that also omits off-screen sections inside extremely long wrapped paragraphs. A single 6,000,012-character Arabic paragraph passed editing, saving/reloading and full JSON/TXT/Word export tests. Whole documents remain in memory; device limits still apply. The local, incremental microphone recording journal remains available. Saved recordings, including committed parts of interrupted sessions, can be downloaded or explicitly deleted. Important audio must be downloaded separately: JSON document backups do not include recordings. A sudden crash can lose the uncommitted tail, and clearing site data removes local content. If storage or live recognition cannot keep up, dictation stops while retaining available audio. Text autosaving has a two-second maximum scheduling delay during continuous updates and reports storage failures explicitly.

For feedback, suggestions or support, [contact the maintainer on Telegram](https://t.me/K_S_A_SA). Thanks to my professional programmer, ChatGPT.

Source code: GPL-3.0-only. Third-party components retain their original licenses; see [vendor notices](vendor/NOTICE.txt). Contributions are welcome.


للمطورين: `editor.js` يربط واجهة مداد بمحرر CodeMirror ذي العرض الجزئي. لإعادة بناء الحزمة المحلية: `npm ci` ثم `npm run build:editor`. الإصدارات مثبتة في القفل، والتراخيص والبصمات في [vendor/editor](vendor/editor/NOTICE.txt). لا يحتاج تشغيل الموقع npm أو CDN، ولا تتغير أسماء مخازن العربية أو العالمية.
