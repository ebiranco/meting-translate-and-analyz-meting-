/**
 * Bilingual copy for the whole interface (English / Persian).
 *
 * Flat keys keep lookup trivial and make missing translations obvious. The
 * provider also owns document direction so the entire layout flips for RTL and
 * the Persian font stack is selected through a `lang` attribute.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Locale = "en" | "fa";

const STORAGE_KEY = "voxlink-locale";

const EN = {
  "app.name": "VoxLink",
  "app.tagline": "Local-first speech translation for meetings",
  "app.cpuLocal": "CPU · local",

  "nav.live": "Live",
  "nav.teleprompter": "Teleprompter",
  "nav.report": "Report",
  "nav.diagnostics": "Diagnostics",
  "nav.workspace": "Workspace views",

  "status.checking": "Checking API",
  "status.offline": "API offline",
  "status.degraded": "Degraded",
  "status.online": "API online",
  "status.int8": "int8",

  "action.close": "Close",
  "action.save": "Save",
  "action.cancel": "Cancel",
  "action.retry": "Retry",
  "action.refresh": "Refresh",
  "action.loading": "Loading…",
  "action.test": "Test connection",
  "action.testAll": "Test all connections",
  "action.testing": "Testing…",
  "action.remove": "Remove",
  "action.apply": "Apply",
  "action.upload": "Upload",
  "action.reset": "Reset",

  "mode.local": "Local",
  "mode.cloud": "Cloud",
  "mode.localHint": "Runs on this machine · offline",
  "mode.cloudHint": "Uses the configured cloud API",

  "a11y.theme": "Toggle colour theme",
  "a11y.language": "Switch interface language",
  "a11y.orchestrator": "Open orchestrator dashboard",
  "a11y.settings": "Focus settings panel",
  "a11y.widget": "Toggle the floating call widget",

  "widget.title": "Live subtitles",
  "widget.open": "Floating widget",
  "widget.enable": "Show floating widget",
  "widget.disable": "Hide floating widget",
  "widget.subtitles": "Translated subtitles",
  "widget.currentSection": "Current section",
  "widget.nextPoint": "Remember to mention",
  "widget.noSpeech": "Waiting for speech…",
  "widget.noPoints": "Key points appear once a presentation is loaded.",
  "widget.drag": "Drag to move · stays above your call",
  "widget.browserFallback": "Floating widget needs the desktop app; opened a preview tab instead.",
  "widget.seconds": "s left",

  "live.title": "Live translation",
  "live.subtitle": "Speech in, translated speech out — processing stays on this machine.",
  "live.recording": "Recording",
  "live.starting": "Starting…",
  "live.ready": "Ready",
  "live.start": "Start session",
  "live.stop": "Stop session",
  "live.speak": "Speak",
  "live.stopVoice": "Stop voice",
  "live.report": "Report",
  "live.clear": "Clear",
  "live.inputDevice": "Input device",
  "live.enumerating": "Enumerating devices…",
  "live.inputsAvailable": "{count} browser input devices available",
  "live.refreshDevices": "Refresh devices",
  "live.placeholder": "Type or paste an utterance to translate and add it to the meeting…",
  "live.translate": "Translate",
  "live.enterHint": "Enter to submit · Shift+Enter for a new line · saved to the current meeting",
  "live.saveFailed": "The line could not be saved. Check the API connection.",
  "live.micLabel": "Utterance to translate",
  "live.speakLabel": "Speak the latest translation",
  "live.stopSpeakLabel": "Stop translated speech",
  "live.clearLabel": "Clear the live transcript",
  "live.startMic": "Start the microphone",
  "live.stopMic": "Stop the microphone",
  "live.pipeline": "Pipeline",

  "lang.speak": "I speak",
  "lang.translateTo": "Translate to",
  "lang.auto": "Auto-detect",
  "lang.swap": "Swap languages",
  "lang.listenIn": "Listen in",
  "lang.streaming": "Streaming transcription · auto-detect available",

  "transcript.title": "Live transcript",
  "transcript.captions": "Captions",
  "transcript.listening": "Listening…",
  "transcript.segmentOne": "{count} segment",
  "transcript.segmentMany": "{count} segments",
  "transcript.empty": "No speech yet. Start a session or type an utterance below.",
  "transcript.you": "You",
  "transcript.speaker": "Speaker",
  "transcript.translating": "Translating…",

  "settings.title": "Control room",
  "settings.subtitle": "Devices, engines and cloud connections",
  "settings.live": "Live",
  "settings.offline": "Offline",
  "settings.saving": "Saving",
  "settings.tab.general": "General",
  "settings.tab.audio": "Audio",
  "settings.tab.api": "API",
  "settings.tab.modes": "Modes",
  "settings.tab.models": "Models",
  "settings.tab.language": "Language & Mix",
  "settings.language.source": "Source Language",
  "settings.language.target": "Target Language",
  "settings.language.sourceHint": "The language you speak; used for transcription.",
  "settings.language.targetHint": "The language the other party hears.",
  "settings.mix.title": "Audio mix",
  "settings.mix.myEars": "My ears (what you hear)",
  "settings.mix.theirEars": "Their ears (what the other party hears)",
  "settings.mix.translatedVoice": "Translated voice volume",
  "settings.mix.originalBackground": "Original background voice",
  "settings.mix.clonedVoice": "My cloned voice volume",
  "settings.mix.theirOriginalBackground": "My original background voice",
  "settings.mix.volume": "Volume",
  "settings.microphone": "Microphone",
  "settings.microphoneHint": "Capture your own voice for translation",
  "settings.systemAudio": "System audio",
  "settings.systemAudioHint": "Loopback capture for calls and meetings",
  "settings.autoSummary": "Auto meeting summary",
  "settings.autoSummaryHint": "Generate notes and action items after a session",
  "settings.sttProfile": "STT profile",
  "settings.compute": "Compute type",
  "settings.computeHint": "CPU only — no CUDA or float16 anywhere",
  "settings.translationEngine": "Translation engine",
  "settings.modelsNote": "Models load from apps/server/models. Nothing downloads automatically.",
  "settings.voice": "Voice output",
  "settings.piperVoice": "Piper voice",
  "settings.cloudClone": "Cloud voice cloning",
  "settings.cloudCloneHint": "Audio only leaves the device in this mode. Piper is the fallback.",
  "settings.adapterLoaded": "adapter loaded",
  "settings.adapterMissing": "not loaded",
  "settings.duck": "Duck system audio",
  "settings.duckHint": "Lower other apps while translated speech plays",
  "settings.inventory": "Adapter inventory",
  "settings.registered": "{count} registered",
  "settings.inventoryNote": "A missing model degrades one capability without stopping the app.",
  "settings.api": "API",
  "settings.lastCheck": "Last check",
  "settings.backend": "Backend",
  "settings.apiPanelTitle": "Cloud connections",
  "settings.apiPanelHint": "Keys are held in this session only. Restart clears them.",
  "settings.provider": "Provider",
  "settings.apiKey": "API key",
  "settings.baseUrl": "Base URL (optional)",
  "settings.model": "Model (optional)",
  "settings.notConfigured": "Not configured",
  "settings.configured": "Configured",
  "settings.connected": "Connected",
  "settings.disconnected": "Disconnected",
  "settings.connectionError": "Error",
  "settings.keyPlaceholder": "Paste the provider key",
  "settings.basePlaceholder": "https://api.example.com/v1",
  "settings.testOk": "Connection verified in {ms} ms",
  "settings.testFail": "Connection failed: {detail}",
  "settings.savedLocally": "Keys are never written to the database.",
  "settings.modeTitle": "Local / cloud switching",
  "settings.modeHint": "Choose where each capability runs. The badge in the header follows these switches.",
  "settings.mode.stt": "Speech-to-text",
  "settings.mode.translation": "Translation",
  "settings.mode.tts": "Voice output",
  "settings.mode.cloning": "Voice cloning",
  "settings.cloudNotReady": "Cloud adapter not installed — the local engine stays active.",
  "settings.testAllTitle": "Health check",
  "settings.testAllHint": "Runs a minimal request against every configured provider.",

  "tele.title": "Teleprompter",
  "tele.subtitle": "Upload your deck or script. VoxLink follows your voice, tracks sections and warns when you drift.",
  "tele.upload": "Upload deck",
  "tele.uploadHint": "PDF, Word (.docx), Markdown or plain text",
  "tele.script": "Script",
  "tele.paste": "Paste or edit your script here. Each sentence becomes a prompt line.",
  "tele.lines": "{count} lines",
  "tele.sections": "{count} sections",
  "tele.budget": "{minutes} min budget",
  "tele.start": "Start",
  "tele.pause": "Pause",
  "tele.reset": "Reset",
  "tele.following": "Following live speech",
  "tele.manual": "Manual mode",
  "tele.elapsed": "Elapsed {time}",
  "tele.matched": "Script matched {percent}%",
  "tele.onTrack": "On track",
  "tele.behind": "Behind by {time}",
  "tele.ahead": "Ahead by {time}",
  "tele.behindWarning": "You are behind the budget — consider skipping ahead.",
  "tele.noScript": "No script yet",
  "tele.noScriptHint": "Paste text or upload a deck to build your prompt lines.",
  "tele.currentSection": "Current section",
  "tele.keyPoints": "Key points",
  "tele.mentioned": "Covered",
  "tele.notMentioned": "Not mentioned yet",
  "tele.reminder": "You haven't mentioned: {point}",
  "tele.sectionBudget": "{used} / {budget}",
  "tele.parsing": "Reading the file…",
  "tele.parseError": "Could not read that file.",
  "tele.unsupported": "Use .pdf, .docx, .md or .txt.",
  "tele.uploaded": "Loaded {name} · {sections} sections · {minutes} min",
  "tele.noKeyPoints": "This section has no explicit key points.",
  "tele.nextSection": "Next up",
  "tele.progressLabel": "Presentation progress",
  "tele.sectionProgress": "Section {current} of {total}",
  "tele.pauseHint": "The timer pauses when you stop.",

  "report.title": "Meeting report",
  "report.subtitle": "Side-by-side original and translated transcript, decisions and action items.",
  "diag.title": "Diagnostics",
  "diag.subtitle": "Verify microphone, speech-to-text and voice output without starting a meeting.",
  "common.unknown": "Unknown",
  "common.none": "None",
} as const;

export type MessageKey = keyof typeof EN;

const FA: Record<MessageKey, string> = {
  "app.name": "وکس‌لینک",
  "app.tagline": "ترجمهٔ گفتار محلی برای جلسات",
  "app.cpuLocal": "پردازنده · محلی",

  "nav.live": "زنده",
  "nav.teleprompter": "تله‌پرامپتر",
  "nav.report": "گزارش",
  "nav.diagnostics": "عیب‌یابی",
  "nav.workspace": "نمایش‌های فضای کار",

  "status.checking": "بررسی API",
  "status.offline": "API قطع است",
  "status.degraded": "کاهش کیفیت",
  "status.online": "API متصل",
  "status.int8": "int8",

  "action.close": "بستن",
  "action.save": "ذخیره",
  "action.cancel": "انصراف",
  "action.retry": "تلاش دوباره",
  "action.refresh": "تازه‌سازی",
  "action.loading": "در حال بارگذاری…",
  "action.test": "آزمایش اتصال",
  "action.testAll": "آزمایش همهٔ اتصال‌ها",
  "action.testing": "در حال آزمایش…",
  "action.remove": "حذف",
  "action.apply": "اعمال",
  "action.upload": "بارگذاری",
  "action.reset": "بازنشانی",

  "mode.local": "محلی",
  "mode.cloud": "ابری",
  "mode.localHint": "روی همین دستگاه · آفلاین",
  "mode.cloudHint": "از API ابری پیکربندی‌شده استفاده می‌کند",

  "a11y.theme": "تغییر پوستهٔ رنگ",
  "a11y.language": "تغییر زبان رابط",
  "a11y.orchestrator": "بازکردن داشبورد هماهنگ‌کننده",
  "a11y.settings": "تمرکز روی پنل تنظیمات",
  "a11y.widget": "نمایش یا پنهان‌کردن ویجت شناور",

  "widget.title": "زیرنویس زنده",
  "widget.open": "ویجت شناور",
  "widget.enable": "نمایش ویجت شناور",
  "widget.disable": "پنهان‌کردن ویجت شناور",
  "widget.subtitles": "زیرنویس ترجمه‌شده",
  "widget.currentSection": "بخش کنونی",
  "widget.nextPoint": "یادت باشد بگویی",
  "widget.noSpeech": "در انتظار گفتار…",
  "widget.noPoints": "پس از بارگذاری ارائه، نکات کلیدی نمایش داده می‌شوند.",
  "widget.drag": "برای جابه‌جایی بکشید · همیشه بالای تماس می‌ماند",
  "widget.browserFallback": "ویجت شناور به نسخهٔ دسکتاپ نیاز دارد؛ پیش‌نمایش در تب باز شد.",
  "widget.seconds": "ثانیه باقی‌مانده",

  "live.title": "ترجمهٔ زنده",
  "live.subtitle": "گفتار ورودی، گفتار ترجمه‌شده خروجی — پردازش روی همین دستگاه می‌ماند.",
  "live.recording": "در حال ضبط",
  "live.starting": "در حال شروع…",
  "live.ready": "آماده",
  "live.start": "شروع جلسه",
  "live.stop": "پایان جلسه",
  "live.speak": "خواندن",
  "live.stopVoice": "توقف صدا",
  "live.report": "گزارش",
  "live.clear": "پاک‌کردن",
  "live.inputDevice": "دستگاه ورودی",
  "live.enumerating": "در حال شناسایی دستگاه‌ها…",
  "live.inputsAvailable": "{count} دستگاه ورودی مرورگر موجود است",
  "live.refreshDevices": "تازه‌سازی دستگاه‌ها",
  "live.placeholder": "یک جمله بنویسید یا بچسبانید تا ترجمه و به جلسه افزوده شود…",
  "live.translate": "ترجمه",
  "live.enterHint": "Enter برای ارسال · Shift+Enter برای خط جدید · در جلسهٔ کنونی ذخیره می‌شود",
  "live.saveFailed": "ذخیرهٔ جمله ممکن نشد. اتصال API را بررسی کنید.",
  "live.micLabel": "جمله برای ترجمه",
  "live.speakLabel": "خواندن آخرین ترجمه",
  "live.stopSpeakLabel": "توقف صدای ترجمه",
  "live.clearLabel": "پاک‌کردن رونوشت زنده",
  "live.startMic": "روشن‌کردن میکروفون",
  "live.stopMic": "خاموش‌کردن میکروفون",
  "live.pipeline": "خط پردازش",

  "lang.speak": "من صحبت می‌کنم",
  "lang.translateTo": "ترجمه به",
  "lang.auto": "تشخیص خودکار",
  "lang.swap": "جابه‌جایی زبان‌ها",
  "lang.listenIn": "شنیدن به",
  "lang.streaming": "رونویسی جریانی · تشخیص خودکار موجود است",

  "transcript.title": "رونوشت زنده",
  "transcript.captions": "زیرنویس",
  "transcript.listening": "در حال شنیدن…",
  "transcript.segmentOne": "{count} بخش",
  "transcript.segmentMany": "{count} بخش",
  "transcript.empty": "هنوز گفتاری نیست. جلسه را شروع کنید یا جمله‌ای بنویسید.",
  "transcript.you": "شما",
  "transcript.speaker": "گوینده",
  "transcript.translating": "در حال ترجمه…",

  "settings.title": "اتاق کنترل",
  "settings.subtitle": "دستگاه‌ها، موتورها و اتصال‌های ابری",
  "settings.live": "فعال",
  "settings.offline": "آفلاین",
  "settings.saving": "در حال ذخیره",
  "settings.tab.general": "عمومی",
  "settings.tab.audio": "صدا",
  "settings.tab.api": "API",
  "settings.tab.modes": "حالت‌ها",
  "settings.tab.models": "مدل‌ها",
  "settings.tab.language": "زبان و مخلوط صدا",
  "settings.language.source": "زبان مبدا",
  "settings.language.target": "زبان مقصد",
  "settings.language.sourceHint": "زدمانی که شما صحبت می‌کنید؛ برای رونویسی استفاده می‌شود.",
  "settings.language.targetHint": "زبانی که طرف دیگر می‌شنود.",
  "settings.mix.title": "مخلوط صدا",
  "settings.mix.myEars": "گوش من (چه چیزی می‌شنوم)",
  "settings.mix.theirEars": "گوش‌هایشان (چه چیزی می‌شنود)",
  "settings.mix.translatedVoice": "حجم صداى ترجمه‌شده",
  "settings.mix.originalBackground": "صدای پس‌زمینه اصلی",
  "settings.mix.clonedVoice": "حجم صدای کلون‌شده من",
  "settings.mix.theirOriginalBackground": "صدای پس‌زمینه اصلی من",
  "settings.mix.volume": "حجم",
  "settings.microphone": "میکروفون",
  "settings.microphoneHint": "ضبط صدای خودتان برای ترجمه",
  "settings.systemAudio": "صدای سیستم",
  "settings.systemAudioHint": "ضبط حلقه‌ای برای تماس‌ها و جلسات",
  "settings.autoSummary": "خلاصهٔ خودکار جلسه",
  "settings.autoSummaryHint": "تولید یادداشت و کارهای بعد از جلسه",
  "settings.sttProfile": "پروفایل گفتار به متن",
  "settings.compute": "نوع پردازش",
  "settings.computeHint": "فقط پردازنده — بدون CUDA یا float16",
  "settings.translationEngine": "موتور ترجمه",
  "settings.modelsNote": "مدل‌ها از apps/server/models بارگذاری می‌شوند و خودکار دانلود نمی‌شوند.",
  "settings.voice": "خروجی صدا",
  "settings.piperVoice": "صدای پایپر",
  "settings.cloudClone": "شبیه‌سازی صدای ابری",
  "settings.cloudCloneHint": "صدا فقط در این حالت از دستگاه خارج می‌شود. پایپر جایگزین است.",
  "settings.adapterLoaded": "آداپتور بارگذاری شد",
  "settings.adapterMissing": "بارگذاری نشده",
  "settings.duck": "کاهش صدای سیستم",
  "settings.duckHint": "صدای برنامه‌های دیگر هنگام پخش ترجمه کم می‌شود",
  "settings.inventory": "فهرست آداپتورها",
  "settings.registered": "{count} ثبت‌شده",
  "settings.inventoryNote": "نبود یک مدل فقط یک قابلیت را کاهش می‌دهد و برنامه را متوقف نمی‌کند.",
  "settings.api": "API",
  "settings.lastCheck": "آخرین بررسی",
  "settings.backend": "بک‌اند",
  "settings.apiPanelTitle": "اتصال‌های ابری",
  "settings.apiPanelHint": "کلیدها فقط در همین نشست نگه داشته می‌شوند و با راه‌اندازی دوباره پاک می‌شوند.",
  "settings.provider": "ارائه‌دهنده",
  "settings.apiKey": "کلید API",
  "settings.baseUrl": "آدرس پایه (اختیاری)",
  "settings.model": "مدل (اختیاری)",
  "settings.notConfigured": "پیکربندی نشده",
  "settings.configured": "پیکربندی‌شده",
  "settings.connected": "متصل",
  "settings.disconnected": "قطع",
  "settings.connectionError": "خطا",
  "settings.keyPlaceholder": "کلید ارائه‌دهنده را بچسبانید",
  "settings.basePlaceholder": "https://api.example.com/v1",
  "settings.testOk": "اتصال در {ms} میلی‌ثانیه تأیید شد",
  "settings.testFail": "اتصال ناموفق بود: {detail}",
  "settings.savedLocally": "کلیدها هرگز در پایگاه‌داده ذخیره نمی‌شوند.",
  "settings.modeTitle": "سوئیچ محلی / ابری",
  "settings.modeHint": "انتخاب کنید هر قابلیت کجا اجرا شود. نشانگر سربرگ این سوئیچ‌ها را دنبال می‌کند.",
  "settings.mode.stt": "گفتار به متن",
  "settings.mode.translation": "ترجمه",
  "settings.mode.tts": "خروجی صدا",
  "settings.mode.cloning": "شبیه‌سازی صدا",
  "settings.cloudNotReady": "آداپتور ابری نصب نیست — موتور محلی فعال می‌ماند.",
  "settings.testAllTitle": "بررسی سلامت",
  "settings.testAllHint": "یک درخواست کوچک به هر ارائه‌دهندهٔ پیکربندی‌شده می‌فرستد.",

  "tele.title": "تله‌پرامپتر",
  "tele.subtitle": "ارائه یا متن خود را بارگذاری کنید. وکس‌لینک صدای شما را دنبال می‌کند، بخش‌ها را می‌سنجد و هشدار می‌دهد.",
  "tele.upload": "بارگذاری ارائه",
  "tele.uploadHint": "PDF، Word (.docx)، Markdown یا متن ساده",
  "tele.script": "متن",
  "tele.paste": "متن خود را اینجا بچسبانید یا ویرایش کنید. هر جمله یک خط راهنما می‌شود.",
  "tele.lines": "{count} خط",
  "tele.sections": "{count} بخش",
  "tele.budget": "بودجهٔ {minutes} دقیقه",
  "tele.start": "شروع",
  "tele.pause": "توقف",
  "tele.reset": "بازنشانی",
  "tele.following": "دنبال‌کردن گفتار زنده",
  "tele.manual": "حالت دستی",
  "tele.elapsed": "سپری‌شده {time}",
  "tele.matched": "تطابق متن {percent}٪",
  "tele.onTrack": "در مسیر",
  "tele.behind": "{time} عقب‌تر",
  "tele.ahead": "{time} جلوتر",
  "tele.behindWarning": "از بودجه عقب افتاده‌اید — بهتر است جلوتر بروید.",
  "tele.noScript": "هنوز متنی نیست",
  "tele.noScriptHint": "متن را بچسبانید یا ارائه را بارگذاری کنید.",
  "tele.currentSection": "بخش کنونی",
  "tele.keyPoints": "نکات کلیدی",
  "tele.mentioned": "گفته شد",
  "tele.notMentioned": "هنوز گفته نشده",
  "tele.reminder": "هنوز نگفته‌اید: {point}",
  "tele.sectionBudget": "{used} / {budget}",
  "tele.parsing": "در حال خواندن فایل…",
  "tele.parseError": "خواندن این فایل ممکن نشد.",
  "tele.unsupported": "از .pdf، .docx، .md یا .txt استفاده کنید.",
  "tele.uploaded": "{name} بارگذاری شد · {sections} بخش · {minutes} دقیقه",
  "tele.noKeyPoints": "این بخش نکتهٔ کلیدی مشخصی ندارد.",
  "tele.nextSection": "بخش بعدی",
  "tele.progressLabel": "پیشرفت ارائه",
  "tele.sectionProgress": "بخش {current} از {total}",
  "tele.pauseHint": "با توقف شما زمان‌سنج متوقف می‌شود.",

  "report.title": "گزارش جلسه",
  "report.subtitle": "رونوشت اصلی و ترجمه‌شده در کنار هم، تصمیم‌ها و کارهای بعدی.",
  "diag.title": "عیب‌یابی",
  "diag.subtitle": "میکروفون، گفتار به متن و خروجی صدا را بدون شروع جلسه بررسی کنید.",
  "common.unknown": "نامشخص",
  "common.none": "هیچ",
};

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = { en: EN, fa: FA };

function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

interface I18nValue {
  locale: Locale;
  dir: "ltr" | "rtl";
  isRtl: boolean;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function readLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "fa" ? "fa" : "en";
  } catch {
    return "en";
  }
}

function applyLocale(locale: Locale) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.lang = locale === "fa" ? "fa" : "en";
  root.dir = locale === "fa" ? "rtl" : "ltr";
  root.dataset.locale = locale;
  root.classList.toggle("locale-fa", locale === "fa");
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* storage can be unavailable in some webviews */
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readLocale);

  useEffect(() => {
    applyLocale(locale);
  }, [locale]);

  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);
  const toggleLocale = useCallback(
    () => setLocaleState((current) => (current === "fa" ? "en" : "fa")),
    [],
  );

  const value = useMemo<I18nValue>(() => {
    const dictionary = DICTIONARIES[locale];
    return {
      locale,
      dir: locale === "fa" ? "rtl" : "ltr",
      isRtl: locale === "fa",
      setLocale,
      toggleLocale,
      t: (key, vars) => format(dictionary[key] ?? EN[key] ?? key, vars),
    };
  }, [locale, setLocale, toggleLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used inside <I18nProvider>");
  }
  return context;
}
