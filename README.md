# مداد العالمي | Midad Global 1.0

محرر حر ومجاني للإملاء وتفريغ الكلام من الميكروفون والصوت والفيديو والروابط المباشرة — **برمجة تشات جي بي تي**.

نسخة عالمية مستقلة مبنية على مداد العربي 1.4. لا تستبدل [مداد العربي](https://ensanbinadam.github.io/Midad/) ولا تشارك معه مساحة حفظ المستندات. هذا الإصدار للتجربة الميدانية مع الأصدقاء.

## المزايا

- 37 مجموعة نماذج TinyASR مثبتة على مراجعة واحدة، و94 خيارًا للتعرف تشمل لغات ولهجات وأنماط كتابة (ليست 94 لغة مستقلة). اللغة العربية متاحة محليًا؛ الإنجليزية والفرنسية والأردية والتركية والفارسية وغيرها من الخيارات متاحة عند الطلب.
- واجهة عربية وإنجليزية، واتجاه تلقائي للنص بحسب محتواه، مع حواشٍ ومراجع وتصدير Word وTXT وHTML وMarkdown وJSON والطباعة.
- ثلاثة مصادر: الإملاء بالميكروفون، ملف صوت أو فيديو، ورابط HTTPS مباشر إلى وسائط.
- لا سقف مبرمج لطول الملفات أو حجمها؛ قراءة تدريجية عند دعم الترميز، وحفظ النص أثناء الإنجاز. تبقى حدود ذاكرة الجهاز والمتصفح والاتصال قائمة.
- وضع سريع ودقيق، الحفظ التلقائي المحلي، تعدد المستندات، سلة المحذوفات والاسترداد، ونسخة احتياطية JSON يمكن استيرادها دون استبدال المستندات الموجودة.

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
node --test tests/*.test.cjs
node tests/engine-smoke.cjs
```

توجد اختبارات إضافية للفيديو والروابط والنماذج والمتصفح في `tests/`. راجع [خطة التجربة](TEST-PLAN.md). اختبار النماذج الاصطناعي يثبت تشغيل المحرك والخيارات لا دقة التفريغ اللغوية. لعمل اختبار نموذج معين بعد تنزيل ملفه المضغوط من المراجعة المثبتة: `node tests/global-engine-smoke.cjs fr-de.tzf /path/to/models`.

## التواصل والمساهمة

للتواصل للملاحظات أو الاقتراحات وسؤال الدعم :  
يرجى مراسلتي عبر الرابط التالي:  
[https://t.me/come_to_help?direct](https://t.me/come_to_help?direct)  
شكرا لمبرمجي المحترف تشات جي بي تي

المشروع مجاني الاستخدام ومفتوح المصدر للتطوير. [دليل المساهمة](CONTRIBUTING.md). شفرة مداد مرخصة GPL-3.0-only، مع إبقاء تراخيص المكونات المستقلة: TinyASR (Apache-2.0)، Mediabunny (MPL-2.0)، Silero VAD (MIT). راجع [LICENSE](LICENSE) و[إشعارات المكونات](vendor/NOTICE.txt) لتفاصيل المصدر والتراخيص.

---

## English

**Midad Global 1.0** is a free, open-source browser-based speech transcription and writing editor, independently derived from [Midad Arabic 1.4](https://ensanbinadam.github.io/Midad/). Created with ChatGPT.

It offers Arabic and English UI, 94 recognition choices (languages, dialects and orthographic variants) across 37 pinned TinyASR model groups, on-demand model loading, microphone, local audio/video and direct HTTPS media URLs, automatic local document saving, footnotes, backups and Word/TXT/HTML/Markdown/JSON exports. There is no application-imposed file-size or duration cap; device and browser limits still apply.

Deploy the ZIP contents at the root of a **new** GitHub Pages repository. The Arabic model and engine are included. Other models are downloaded from an immutable upstream revision, verified by size and SHA-256, and cached when storage permits. Audio and text are processed locally, not uploaded to a transcription service. Direct media URLs require compatible codecs and CORS; they are not webpage downloads or protected streams. Select the primary spoken language manually; automatic code-switching is not implemented. Recognition of real multilingual speech needs field testing.

For feedback, suggestions or support, [contact the maintainer on Telegram](https://t.me/come_to_help?direct). Thanks to my professional programmer, ChatGPT.

Source code: GPL-3.0-only. Third-party components retain their original licenses; see [vendor notices](vendor/NOTICE.txt). Contributions are welcome.
