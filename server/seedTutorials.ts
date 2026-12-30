import type { SupportedLanguage, TutorialItem } from '../shared/types.ts';

type TutorialTrans = Partial<
  Record<
    SupportedLanguage,
    {
      title: string;
      steps: string[];
      notes: string;
    }
  >
>;

const NATIVE_TRANSLATIONS: Record<string, TutorialTrans> = {
  'tut-intro': {
    Hinglish: {
      title: 'Website Introduction aur Role Access (Admin ADM00001 vs Agent)',
      steps: [
        'Common Login Page kholiye aur apna registered Email aur Password enter kariye.',
        'Agent dashboard mein jaane se pehle apna Registered Mobile Number database se verify karega.',
        'Left sidebar se Work Queue, File Opener, Security aur Settings ke beech switch kariye.',
      ],
      notes: 'Admin aur Agents dono ka layout clean hai, aur har role ke hisab se permissions milti hain.',
    },
    Hindi: {
      title: 'वेबसाइट परिचय और रोल एक्सेस (एडमिन ADM00001 बनाम एजेंट)',
      steps: [
        'कॉमन लॉगिन पेज खोलें और अपना पंजीकृत ईमेल तथा पासवर्ड दर्ज करें।',
        'एजेंट डैशबोर्ड में प्रवेश करने से पहले पंजीकृत मोबाइल नंबर का डेटाबेस सत्यापन पूरा करेंगे।',
        'बाएँ साइडबार से वर्क क्यू, फाइल ओपनर, सुरक्षा और सेटिंग्स के बीच स्विच करें।',
      ],
      notes: 'एडमिन और एजेंट दोनों का लेआउट समान और साफ है, जिसमें रोल के अनुसार अनुमतियाँ मिलती हैं।',
    },
  },
  'tut-file-open': {
    Hinglish: {
      title: 'Files Upload, Search, Rename, Favorite aur Download Kaise Karein',
      steps: [
        'Sidebar mein se File Opener & Manager kholiye.',
        'Upload File par click karke PDF, Word, Excel, PowerPoint, Image, TXT/CSV/JSON ya ZIP add kariye.',
        'Kisi bhi file par Search, Favorites filter, Rename, Duplicate ya Download button use kariye.',
      ],
      notes: 'Saari files portal ke andar hi rehti hain aur in-built viewer mein direct open hoti hain.',
    },
    Hindi: {
      title: 'फाइलें अपलोड, खोजें, नाम बदलें, फेवरेट और डाउनलोड कैसे करें',
      steps: [
        'साइडबार से फाइल ओपनर और मैनेजर खोलें।',
        'PDF, Word, Excel, PowerPoint, Image, TXT/CSV/JSON या ZIP जोड़ने के लिए Upload File पर क्लिक करें।',
        'किसी भी फाइल पर सर्च बॉक्स, फेवरेट फिल्टर, नाम बदलने, डुप्लीकेट या डाउनलोड बटन का उपयोग करें।',
      ],
      notes: 'सभी फाइलें पोर्टल के भीतर सुरक्षित रहती हैं और सीधे इन-बिल्ट व्यूअर में खुलती हैं।',
    },
  },
  'tut-pdf-open': {
    Hinglish: {
      title: 'PDF Open, Zoom, Pages Navigate, Rotate, Print aur Download Kaise Karein',
      steps: [
        'File Manager mein koi bhi PDF select karke Open Viewer par click kariye.',
        'Har page check karne ke liye Zoom In / Zoom Out aur Prev / Next Page buttons use kariye.',
        'Orientation badalne ke liye Rotate 90°, print view ke liye Print, ya save karne ke liye Download dabayein.',
      ],
      notes: 'Standard aur password-protected dono PDF files support hoti hain.',
    },
    Hindi: {
      title: 'PDF खोलें, ज़ूम करें, पेज बदलें, घुमाएँ, प्रिंट और डाउनलोड कैसे करें',
      steps: [
        'फाइल मैनेजर में किसी भी PDF दस्तावेज़ को चुनें और Open Viewer पर क्लिक करें।',
        'प्रत्येक पेज देखने के लिए Zoom In / Zoom Out और Prev / Next Page बटन का उपयोग करें।',
        'दिशा बदलने के लिए Rotate 90°, प्रिंट व्यू के लिए Print या सेव करने के लिए Download पर क्लिक करें।',
      ],
      notes: 'सामान्य और पासवर्ड-सुरक्षित दोनों PDF दस्तावेज़ समर्थित हैं।',
    },
  },
  'tut-pdf-annotate': {
    Hinglish: {
      title: 'PDF mein Highlight, Comments, Draw aur Digital Signature Kaise Lagayein',
      steps: [
        'Built-in PDF Viewer mein koi PDF file open kariye.',
        'Har page par review notes jodne ke liye Highlight, Comment ya Draw select kariye.',
        'Digital Signature par click karke pad par sign draw kariye aur PDF par stamp kariye.',
      ],
      notes: 'Signed PDFs ko aap seedhe File Manager mein save ya download kar sakte hain.',
    },
    Hindi: {
      title: 'PDF में टेक्स्ट हाइलाइट, कमेंट, ड्रॉ और डिजिटल हस्ताक्षर कैसे जोड़ें',
      steps: [
        'बिल्ट-इन PDF व्यूअर में कोई PDF फाइल खोलें।',
        'प्रति पेज समीक्षा नोट्स जोड़ने के लिए Highlight, Comment या Draw चुनें।',
        'Digital Signature पर क्लिक करें, पैड पर अपना हस्ताक्षर बनाएं और PDF पर लगाएं।',
      ],
      notes: 'हस्ताक्षरित PDF को सीधे फाइल मैनेजर में सेव या डाउनलोड किया जा सकता है।',
    },
  },
  'tut-pdf-tools': {
    Hinglish: {
      title: 'PDF Merge, Split, Compress, Pages Extract aur Convert Kaise Karein',
      steps: [
        'File Manager ke andar Advanced PDF Tools tab open kariye.',
        'Merge karne ke liye 2+ PDFs chuniye, ya Split, Compress, Reorder ya Delete pages use kariye.',
        'Ek click mein Image to PDF, Word to PDF, Excel to PDF ya PDF to Image converter chalaiye.',
      ],
      notes: 'Saare PDF tools built-in PDF engine ke saath fast kaam karte hain.',
    },
    Hindi: {
      title: 'PDF मर्ज, स्प्लिट, कम्प्रेस, पेज निकालें और कन्वर्ट कैसे करें',
      steps: [
        'फाइल मैनेजर के भीतर Advanced PDF Tools टैब खोलें।',
        'मर्ज करने के लिए दो या अधिक PDF चुनें, या Split, Compress, Reorder अथवा Delete पेज का उपयोग करें।',
        'एक क्लिक में Image to PDF, Word to PDF, Excel to PDF या PDF to Image कन्वर्टर चलाएं।',
      ],
      notes: 'सभी PDF कार्य इन-बिल्ट PDF इंजन से तेज़ी से चलते हैं।',
    },
  },
  'tut-word': {
    Hinglish: {
      title: 'Word (DOC / DOCX) Documents Open, Edit aur Convert Kaise Karein',
      steps: [
        'File Manager mein kisi bhi DOC ya DOCX file par click kariye.',
        'Word Viewer mein text dekhiye aur Editor Mode mein jaakar sections edit kariye.',
        'Changes save kariye ya Word to PDF button se seedhe PDF export kariye.',
      ],
      notes: 'Modern DOCX aur normal text/word files dono smoothly khulti hain.',
    },
    Hindi: {
      title: 'Word (DOC / DOCX) दस्तावेज़ खोलें, संपादित और कन्वर्ट कैसे करें',
      steps: [
        'फाइल मैनेजर में किसी भी DOC या DOCX फाइल पर क्लिक करें।',
        'Word Viewer में सामग्री देखें और Editor Mode में अनुभाग संपादित करें।',
        'अपडेट सेव करें या Word to PDF से सीधे PDF में निर्यात करें।',
      ],
      notes: 'आधुनिक DOCX और सामान्य टेक्स्ट/वर्ड फाइलें दोनों आसानी से खुलती हैं।',
    },
  },
  'tut-excel': {
    Hinglish: {
      title: 'Excel (XLS / XLSX) Sheets, Rows, Columns Edit aur PDF Export Kaise Karein',
      steps: [
        'File Manager mein koi bhi XLS ya XLSX workbook open kariye.',
        'Worksheet tabs badliye aur cells ki values inline edit kariye.',
        'Export karne ke liye Save Workbook (.xlsx) ya Excel to PDF par click kariye.',
      ],
      notes: 'Numbers waale columns bilkul aligned aur saaf dikhte hain.',
    },
    Hindi: {
      title: 'Excel (XLS / XLSX) शीट, रो, कॉलम संपादित और PDF निर्यात कैसे करें',
      steps: [
        'फाइल मैनेजर में कोई भी XLS या XLSX वर्कबुक खोलें।',
        'वर्कशीट टैब बदलें और सेल के मान सीधे संपादित करें।',
        'निर्यात करने के लिए Save Workbook (.xlsx) या Excel to PDF पर क्लिक करें।',
      ],
      notes: 'संख्यात्मक कॉलम का संरेखण (alignment) पूरी तरह सटीक रहता है।',
    },
  },
  'tut-ppt': {
    Hinglish: {
      title: 'PowerPoint (PPT / PPTX) Slides aur Fullscreen Mode Kaise Chalayein',
      steps: [
        'Built-in PowerPoint Viewer mein koi PPT ya PPTX presentation open kariye.',
        'Previous / Next Slide buttons ya kisi bhi slide thumbnail par click kariye.',
        'Saaf presentation dekhne ke liye Fullscreen par click kariye.',
      ],
      notes: 'PPTX slides ka content automatically extract ho jata hai.',
    },
    Hindi: {
      title: 'PowerPoint (PPT / PPTX) स्लाइड और फुलस्क्रीन मोड कैसे चलाएं',
      steps: [
        'बिल्ट-इन PowerPoint व्यूअर में PPT या PPTX प्रेजेंटेशन खोलें।',
        'Previous / Next Slide बटन या किसी स्लाइड थंबनेल पर क्लिक करें।',
        'साफ प्रेजेंटेशन देखने के लिए Fullscreen बटन दबाएं।',
      ],
      notes: 'PPTX डेक से वास्तविक स्लाइड सामग्री अपने आप निकल आती है।',
    },
  },
  'tut-image': {
    Hinglish: {
      title: 'Images Zoom, Rotate, Download aur PDF mein Convert Kaise Karein',
      steps: [
        'Image Viewer mein JPG, JPEG, PNG, WEBP ya GIF file open kariye.',
        'Zoom percentage set kariye, Rotate 90° kariye ya Fullscreen dekhiye.',
        'Image se text nikalne ke liye OCR chalaiye ya seedhe PDF banaiye.',
      ],
      notes: 'Upload ki gayi photos par instant OCR text extraction kaam karta hai.',
    },
    Hindi: {
      title: 'इमेज ज़ूम, रोटेट, डाउनलोड और PDF में कन्वर्ट कैसे करें',
      steps: [
        'इमेज व्यूअर में JPG, JPEG, PNG, WEBP या GIF फाइल खोलें।',
        'ज़ूम प्रतिशत सेट करें, Rotate 90° घुमाएँ या फुलस्क्रीन में देखें।',
        'OCR से टेक्स्ट निकालें या सीधे PDF में बदलें।',
      ],
      notes: 'अपलोड की गई साक्ष्य तस्वीरों पर तुरंत OCR टेक्स्ट पहचान काम करती है।',
    },
  },
  'tut-zip': {
    Hinglish: {
      title: 'ZIP Files Inspect aur Andar ki Files Portal mein Open Kaise Karein',
      steps: [
        'File Manager mein koi .ZIP file open kariye.',
        'Andar maujood saare folders, file names aur unka compressed size dekhiye.',
        'Kisi bhi TXT, JSON, CSV, Image, PDF, Word ya Excel entry par Open click kariye.',
      ],
      notes: 'Kisi bahari unzip software ki zaroorat nahi hai.',
    },
    Hindi: {
      title: 'ZIP आर्काइव देखें और भीतर की फाइलें पोर्टल में कैसे खोलें',
      steps: [
        'फाइल मैनेजर में कोई .ZIP फाइल खोलें।',
        'सभी संग्रहीत फोल्डर, फाइल नाम और संकुचित आकार देखें।',
        'किसी भी समर्थित TXT, JSON, CSV, Image, PDF, Word या Excel फाइल पर Open दबाएं।',
      ],
      notes: 'किसी बाहरी अनज़िप सॉफ्टवेयर की आवश्यकता नहीं है।',
    },
  },
  'tut-ai-file': {
    Hinglish: {
      title: 'AI File Assistant se Summary, Q&A, Search aur Translate Kaise Karein',
      steps: [
        'File Viewer mein koi bhi document open karke AI File Assistant panel kholiye.',
        'Summarize, Highlight Key Info, Detect Missing Fields ya Extract Information par click kariye.',
        'Name / Date / ID search type kariye ya translate karne ke liye apni language chuniye.',
      ],
      notes: 'Server-side AI analysis aapki role permissions ke hisab se chalta hai.',
    },
    Hindi: {
      title: 'AI फाइल असिस्टेंट से सारांश, प्रश्नोत्तर, खोज और अनुवाद कैसे करें',
      steps: [
        'फाइल व्यूअर में कोई दस्तावेज़ खोलकर AI File Assistant पैनल खोलें।',
        'Summarize, Highlight Key Info, Detect Missing Fields या Extract Information पर क्लिक करें।',
        'नाम / तिथि / ID खोज लिखें या अनुवाद करने के लिए भाषा चुनें।',
      ],
      notes: 'सर्वर-साइड विश्लेषण आपकी रोल अनुमतियों के अनुसार चलता है।',
    },
  },
  'tut-settings': {
    Hinglish: {
      title: 'Personal Settings, Export Backup aur Restore Defaults Kaise Karein',
      steps: [
        'Sidebar mein se Settings & Personalization Center kholiye.',
        'Language, Privacy, File Preferences, Accessibility aur Account Security adjust kariye.',
        'Export Backup se apni JSON settings save kariye ya kabhi bhi Restore Defaults use kariye.',
      ],
      notes: 'Admin aur har Agent account ki settings alag-alag save hoti hain.',
    },
    Hindi: {
      title: 'व्यक्तिगत सेटिंग्स, बैकअप एक्सपोर्ट और डिफ़ॉल्ट रीस्टोर कैसे करें',
      steps: [
        'साइडबार से Settings & Personalization Center खोलें।',
        'भाषा, गोपनीयता, फाइल प्राथमिकताएं, एक्सेसिबिलिटी और अकाउंट सुरक्षा समायोजित करें।',
        'Export Backup से प्राथमिकताएं सेव करें या कभी भी Restore Defaults करें।',
      ],
      notes: 'एडमिन और प्रत्येक एजेंट के लिए सेटिंग्स अलग-अलग सुरक्षित होती हैं।',
    },
  },
  'tut-appearance': {
    Hinglish: {
      title: 'Light, Dark, Auto Mode, Font Style aur Layout Density Kaise Badlein',
      steps: [
        'Settings ke andar Appearance tab open kariye.',
        'Light Mode default hai; aap Dark Mode ya Auto Mode select kar sakte hain.',
        'Font Style, Font Size, Button Shape aur Compact / Comfortable layout chuniye.',
      ],
      notes: 'Light Mode clean aur bina flashy effects ke rehta hai.',
    },
    Hindi: {
      title: 'लाइट, डार्क, ऑटो मोड, फ़ॉन्ट स्टाइल और लेआउट डेंसिटी कैसे बदलें',
      steps: [
        'Settings -> Appearance खोलें।',
        'Light Mode डिफ़ॉल्ट है; आप मैन्युअल रूप से Dark या Auto Mode चुन सकते हैं।',
        'फ़ॉन्ट स्टाइल, फ़ॉन्ट साइज, बटन आकार और लेआउट डेंसिटी बदलें।',
      ],
      notes: 'Light Mode शांत और बिना चकाचौंध के रहता है।',
    },
  },
  'tut-experience': {
    Hinglish: {
      title: 'Lite, Standard, Animation ya Heavy Experience Mode Kaise Chunein',
      steps: [
        'Settings ke andar App Experience Mode section open kariye.',
        'Lite (fast aur minimal motion), Standard (balanced), Animation (smooth) ya Heavy chuniye.',
        'Battery aur speed bachane ke liye Always Use Selected Mode ya Reduce Animation on kariye.',
      ],
      notes: 'Badlaav turant saare transitions aur buttons par apply ho jaate hain.',
    },
    Hindi: {
      title: 'Lite, Standard, Animation या Heavy अनुभव मोड कैसे चुनें',
      steps: [
        'Settings -> App Experience Mode खोलें।',
        'Lite (कम एनीमेशन), Standard (संतुलित), Animation (स्मूथ) या Heavy/Ultra चुनें।',
        'बेहतर प्रदर्शन के लिए Always Use Selected Mode या Reduce Animation चालू करें।',
      ],
      notes: 'बदलाव तुरंत सभी ट्रांज़िशन और इंटरैक्टिव नियंत्रणों पर लागू होते हैं।',
    },
  },
  'tut-notifications': {
    Hinglish: {
      title: 'Smart Notifications, Category Toggles aur Quiet Hours Kaise Set Karein',
      steps: [
        'Settings mein Notifications tab par jaaiye.',
        'Web Slide-Down / Fade, Android ya iPhone style aur Sound/Vibration toggles select kariye.',
        'New Work, Calls, Alarms, Security toggles aur Quiet Hours configure kariye.',
      ],
      notes: 'Zaroori Security alerts hamesha active rehte hain.',
    },
    Hindi: {
      title: 'स्मार्ट नोटिफिकेशन, श्रेणी टॉगल और शांत समय (Quiet Hours) कैसे सेट करें',
      steps: [
        'Settings -> Notifications खोलें।',
        'वेब स्लाइड-डाउन / फेड, Android या iPhone शैली और ध्वनि/कंपन चुनें।',
        'नया कार्य, कॉल, अलार्म, सुरक्षा टॉगल और शांत समय सेट करें।',
      ],
      notes: 'अनिवार्य सुरक्षा नीति अलर्ट हमेशा सक्रिय रहते हैं।',
    },
  },
  'tut-applock': {
    Hinglish: {
      title: 'App PIN, Biometric Unlock aur Auto Lock Timer Kaise Lagayein',
      steps: [
        'Settings mein App Lock & Biometric Authentication kholiye.',
        'App Lock enable karke 4–6 digit App PIN set kariye aur Fingerprint / Face Unlock jodiye.',
        'Auto Lock Timer chuniye (Immediately, 30s, 1m, 5m, 15m ya App Close par).',
      ],
      notes: 'Agar device biometric na ho toh App PIN turant fallback ke roop mein kaam karta hai.',
    },
    Hindi: {
      title: 'ऐप पिन, बायोमेट्रिक अनलॉक और ऑटो लॉक टाइमर कैसे सेट करें',
      steps: [
        'Settings -> App Lock & Biometric Authentication खोलें।',
        'ऐप लॉक चालू करें, 4–6 अंकों का App PIN सेट करें और Fingerprint / Face Unlock जोड़ें।',
        'ऑटो लॉक टाइमर चुनें (तुरंत, 30 सेकंड, 1 मिनट, 5 मिनट, 15 मिनट आदि)।',
      ],
      notes: 'यदि बायोमेट्रिक उपलब्ध न हो तो App PIN आसानी से काम करता है।',
    },
  },
  'tut-maintenance': {
    Hinglish: {
      title: 'Admin Website Maintenance (IST) Start, Schedule, Extend aur Stop Kaise Karein',
      steps: [
        'Admin sidebar mein se Maintenance & IST Scheduler kholega.',
        'Immediate, Scheduled (IST Date & Time), Timer-Based ya Manual Maintenance chuniye.',
        'Scope (Full Website, File Opener Only ya Selected Sections), Reason aur Message set kariye.',
        'Pause/Resume, Extend ya Stop use kariye; band karne par DHARMA INFOTECH availability alert jaata hai.',
      ],
      notes: 'Browser band hone par bhi IST Timer server par lagatar chalta rehta hai.',
    },
    Hindi: {
      title: 'एडमिन वेबसाइट मेंटेनेंस (IST) शुरू, शेड्यूल, बढ़ाना और बंद कैसे करें',
      steps: [
        'एडमिन साइडबार में Maintenance & IST Scheduler खोलें।',
        'Immediate, Scheduled (IST दिनांक व समय), Timer-Based या Manual विकल्प चुनें।',
        'दायरा (Full Website, File Opener Only या Selected Sections), कारण और संदेश सेट करें।',
        'Pause / Resume, Extend या Stop दबाएं; रुकने पर उपलब्धता सूचना भेज दी जाती है।',
      ],
      notes: 'ब्राउज़र बंद होने पर भी IST टाइमर सर्वर पर लगातार चलता रहता है।',
    },
  },
  'tut-agent-redbar': {
    Hinglish: {
      title: 'Agent Login par Maintenance Red Bar aur Live IST Countdown Samjhein',
      steps: [
        'Jab Website Maintenance chalu hoti hai, Login Page par Agents ko Login Card ke niche Red Maintenance Bar dikhti hai.',
        'Red Bar par Maintenance message, Live HH:MM:SS Countdown aur IST End Time dikhta hai.',
        'Admin ke extend ya stop karte hi Red Bar apne aap update ya hat jaati hai.',
      ],
      notes: 'Full Website Maintenance mein Agents login nahi kar sakte, jabki Admin access chalu rehta hai.',
    },
    Hindi: {
      title: 'एजेंट लॉगिन पर मेंटेनेंस रेड बार और लाइव IST काउंटडाउन समझें',
      steps: [
        'जब वेबसाइट मेंटेनेंस सक्रिय हो, तो लॉगिन पेज पर एजेंट को लॉगिन कार्ड के नीचे लाल मेंटेनेंस बार दिखता है।',
        'लाल बार में मेंटेनेंस संदेश, लाइव HH:MM:SS काउंटडाउन और IST समाप्ति समय दिखता है।',
        'एडमिन द्वारा समय बढ़ाने या रोकने पर लाल बार अपने आप अपडेट या हट जाता है।',
      ],
      notes: 'पूर्ण मेंटेनेंस के दौरान एजेंट लॉगिन रुक जाता है जबकि एडमिन प्रवेश बना रहता है।',
    },
  },
  'tut-security': {
    Hinglish: {
      title: 'IP Login History, Suspicious IPs Block aur Windows / iPhone / Android / Other IP Config Kaise Karein',
      steps: [
        'Sidebar mein IP & Device Security Center open kariye.',
        'Login IP addresses, Device (Windows, iPhone, Android, Other), OS/Browser aur alerts dekhiye.',
        'Suspicious IP block kariye ya Windows, iPhone, Android aur Other devices ke liye IPs configure kariye.',
      ],
      notes: 'Blocked IPs na login kar sakti hain aur na hi account recovery use kar sakti hain.',
    },
    Hindi: {
      title: 'IP लॉगिन इतिहास, संदिग्ध IP ब्लॉक और Windows / iPhone / Android / Other IP सेटअप कैसे करें',
      steps: [
        'साइडबार में IP & Device Security Center खोलें।',
        'लॉगिन IP पते, डिवाइस प्रकार (Windows, iPhone, Android, Other), OS/ब्राउज़र और अलर्ट जांचें।',
        'अनाधिकृत IP को ब्लॉक करें या Windows, iPhone, Android व Other डिवाइस के लिए IP कॉन्फ़िगर करें।',
      ],
      notes: 'ब्लॉक किए गए IP न तो लॉगिन कर सकते हैं और न ही अकाउंट रिकवरी का उपयोग कर सकते हैं।',
    },
  },
};

export function getInitialTutorials(): TutorialItem[] {
  const now = new Date().toISOString();
  const baseImgSecurity = '/src/assets/images/tutorial_login_security_1796929583236.jpg';
  const baseImgWork = '/src/assets/images/tutorial_work_management_1796929584930.jpg';
  const baseImgPhoto = '/src/assets/images/tutorial_ai_photo_match_1796929585101.jpg';
  const baseImgExcel = '/src/assets/images/tutorial_excel_analytics_1796929585422.jpg';

  const make = (
    id: string,
    category: string,
    buttonTarget: string,
    title: string,
    screenshotUrl: string,
    steps: string[],
    notes: string,
    practiceDemoName: string,
    practiceSteps: TutorialItem['practiceSteps'],
    opts?: Partial<TutorialItem>
  ): TutorialItem => ({
    id,
    category,
    buttonTarget,
    title,
    level: 'Beginner',
    durationSeconds: 75,
    important: false,
    required: false,
    published: true,
    isNew: false,
    screenshotUrl,
    steps,
    notes,
    commonErrors: [
      {
        error: 'Button appears disabled or restricted',
        solution: 'Confirm you are signed in with required permissions and the target file is selected.',
      },
    ],
    relatedIds: ['tut-file-open', 'tut-pdf-open'],
    practiceDemoName,
    practiceSteps,
    translations: NATIVE_TRANSLATIONS[id] || {},
    version: 'v1.0',
    versionHistory: [{ version: 'v1.0', notes: 'Initial pre-generated release', updatedAt: now, updatedBy: 'ADM00001' }],
    createdBy: 'ADM00001',
    updatedAt: now,
    ...opts,
  });

  return [
    make(
      'tut-intro',
      'Getting Started',
      'Portal Overview',
      'Website Introduction & Role Access (Admin ADM00001 vs Agent)',
      baseImgSecurity,
      [
        'Open the Common Login Page and enter your registered Email and Password.',
        'Agents complete Registered Mobile Number database verification before dashboard entry.',
        'Use the left sidebar to switch between Work Queue, File Opener, Security, and Settings.',
      ],
      'Admin and Agents share the same clean layout with role-gated actions.',
      'Demo Portal Walkthrough',
      [
        { instruction: 'Inspect sidebar navigation groups', targetButtonLabel: 'Open Dashboard', hint: 'Sidebar on the left' },
        { instruction: 'Open File Manager & File Opener', targetButtonLabel: 'File Opener', hint: 'Under Operations & Tools' },
      ],
      { important: true, required: true, isNew: true }
    ),
    make(
      'tut-file-open',
      'File Manager',
      'Upload / Open File',
      'How to Upload, Search, Rename, Favorite & Download Files',
      baseImgWork,
      [
        'Open File Opener & Manager from the sidebar.',
        'Click Upload File to add PDF, Word, Excel, PowerPoint, Image, TXT/CSV/JSON, or ZIP files.',
        'Use the Search box, Favorites filter, Rename, Duplicate, or Download buttons on any file row.',
      ],
      'Files remain inside the portal and open directly inside built-in viewers.',
      'sample_report.pdf',
      [
        { instruction: 'Click Upload / Open File button', targetButtonLabel: 'Upload File', hint: 'Top right toolbar' },
        { instruction: 'Mark the demo file as Favorite', targetButtonLabel: 'Favorite', hint: 'Star icon on file card' },
        { instruction: 'Click Open in Built-in Viewer', targetButtonLabel: 'Open Viewer', hint: 'Opens viewer workspace' },
      ],
      { important: true }
    ),
    make(
      'tut-pdf-open',
      'PDF Viewer',
      'Open / Zoom / Rotate / Print',
      'How to Open, Zoom, Navigate Pages, Rotate, Print & Download PDF Files',
      baseImgWork,
      [
        'Select any PDF document in File Manager and click Open Viewer.',
        'Use Zoom In / Zoom Out controls and Prev / Next Page buttons to inspect every page.',
        'Click Rotate 90° to adjust orientation, Print to open print view, or Download to save.',
      ],
      'Supports standard and password-protected PDF documents.',
      'demo_inspection.pdf',
      [
        { instruction: 'Click Open Demo PDF', targetButtonLabel: 'Open PDF', hint: 'Viewer canvas button' },
        { instruction: 'Click Zoom In (+)', targetButtonLabel: 'Zoom +', hint: 'Top PDF toolbar' },
        { instruction: 'Click Rotate 90°', targetButtonLabel: 'Rotate 90°', hint: 'Orientation button' },
      ],
      { important: true }
    ),
    make(
      'tut-pdf-annotate',
      'PDF Viewer',
      'Highlight / Comments / Signature',
      'How to Highlight Text, Add Comments, Draw & Apply Digital Signature in PDF',
      baseImgWork,
      [
        'Open a PDF in the built-in PDF Viewer.',
        'Select Highlight, Comment, or Draw to attach review notes per page.',
        'Click Digital Signature, draw your signature on the pad, and stamp it onto the PDF.',
      ],
      'Signed PDFs can be saved directly back to the File Manager or downloaded.',
      'agreement_demo.pdf',
      [
        { instruction: 'Click Add Highlight Note', targetButtonLabel: 'Highlight', hint: 'Document Editing bar' },
        { instruction: 'Click Add Comment', targetButtonLabel: 'Comment', hint: 'Annotation panel' },
        { instruction: 'Open Digital Signature Pad', targetButtonLabel: 'Digital Signature', hint: 'Sign & Save' },
      ]
    ),
    make(
      'tut-pdf-tools',
      'PDF Tools',
      'Merge / Split / Compress / Convert',
      'How to Merge, Split, Compress, Extract Pages & Convert PDF / Image / Word / Excel',
      baseImgExcel,
      [
        'Open the Advanced PDF Tools tab inside File Manager.',
        'Select two or more PDFs to Merge, or choose a PDF to Split, Compress, Reorder, or Delete pages.',
        'Use Image to PDF, Word to PDF, Excel to PDF, or PDF to Image converters in one click.',
      ],
      'All PDF operations run cleanly using the built-in PDF engine.',
      'bundle_merge.pdf',
      [
        { instruction: 'Choose Merge PDFs tool', targetButtonLabel: 'Merge PDFs', hint: 'PDF Tools toolbar' },
        { instruction: 'Test Compress PDF', targetButtonLabel: 'Compress PDF', hint: 'Optimize size' },
        { instruction: 'Test Image to PDF', targetButtonLabel: 'Image to PDF', hint: 'Convert images' },
      ],
      { isNew: true }
    ),
    make(
      'tut-word',
      'Word Viewer',
      'DOC / DOCX Open & Edit',
      'How to Open, Edit & Convert Word (DOC/DOCX) Documents',
      baseImgWork,
      [
        'Click any DOC or DOCX file in File Manager.',
        'Review formatted text inside the Word Viewer and edit sections in Editor Mode.',
        'Save updates or export directly to PDF using Word to PDF.',
      ],
      'Supports modern DOCX and legacy text/word workflows.',
      'field_memo.docx',
      [
        { instruction: 'Open Word Editor tab', targetButtonLabel: 'Edit Content', hint: 'Word toolbar' },
        { instruction: 'Save changes or Export PDF', targetButtonLabel: 'Word to PDF', hint: 'Export action' },
      ]
    ),
    make(
      'tut-excel',
      'Excel Viewer',
      'Sheets / Rows / Columns',
      'How to View & Edit Excel (XLS/XLSX) Sheets, Rows, Columns & Export PDF',
      baseImgExcel,
      [
        'Open any XLS or XLSX workbook in File Manager.',
        'Switch between worksheet tabs and edit cell values inline.',
        'Click Save Workbook (.xlsx) or Excel to PDF to export.',
      ],
      'Numeric columns preserve tabular alignment.',
      'ops_sheet.xlsx',
      [
        { instruction: 'Switch Worksheet Tab', targetButtonLabel: 'Sheet 1', hint: 'Top sheet tabs' },
        { instruction: 'Export Excel to PDF', targetButtonLabel: 'Excel to PDF', hint: 'Export toolbar' },
      ]
    ),
    make(
      'tut-ppt',
      'PowerPoint',
      'Slides & Presentation',
      'How to Present PowerPoint (PPT/PPTX) Slides & Fullscreen Mode',
      baseImgWork,
      [
        'Open a PPT or PPTX deck in the built-in PowerPoint Viewer.',
        'Use Previous / Next Slide buttons or click any slide thumbnail.',
        'Click Fullscreen for clean presentation viewing.',
      ],
      'Extracts real slide content from PPTX decks automatically.',
      'briefing_deck.pptx',
      [
        { instruction: 'Advance to Next Slide', targetButtonLabel: 'Next Slide', hint: 'Slide controls' },
        { instruction: 'Toggle Fullscreen Presentation', targetButtonLabel: 'Fullscreen', hint: 'Right toolbar' },
      ]
    ),
    make(
      'tut-image',
      'Image Viewer',
      'Zoom / Rotate / Fullscreen',
      'How to Zoom, Rotate, Download & Convert Images to PDF',
      baseImgPhoto,
      [
        'Open JPG, JPEG, PNG, WEBP, or GIF files in Image Viewer.',
        'Adjust Zoom percentage, Rotate 90°, or enter Fullscreen.',
        'Extract text via OCR or convert directly to PDF.',
      ],
      'Supports instant OCR extraction on uploaded evidence photos.',
      'evidence_photo.png',
      [
        { instruction: 'Zoom image preview', targetButtonLabel: 'Zoom +', hint: 'Image controls' },
        { instruction: 'Run OCR on image', targetButtonLabel: 'Run OCR', hint: 'AI / OCR action' },
      ]
    ),
    make(
      'tut-zip',
      'ZIP Viewer',
      'ZIP Open & Inspect',
      'How to Inspect ZIP Archives & Open Nested Files Inside Portal',
      baseImgWork,
      [
        'Open a .ZIP file in File Manager.',
        'Browse all archived folders, filenames, and compressed sizes.',
        'Click Open on any supported nested TXT, JSON, CSV, Image, PDF, Word, or Excel file.',
      ],
      'No external unzip software required.',
      'archive_bundle.zip',
      [
        { instruction: 'Expand ZIP entries list', targetButtonLabel: 'Inspect ZIP', hint: 'Archive list' },
        { instruction: 'Open nested document', targetButtonLabel: 'Open Entry', hint: 'Inside ZIP list' },
      ]
    ),
    make(
      'tut-ai-file',
      'AI File Assistant',
      'Summary / Q&A / Search / Translate',
      'How to Summarize Documents, Ask Questions, Detect Missing Fields & Translate',
      baseImgPhoto,
      [
        'Open any document or text file inside File Viewer and open the AI File Assistant panel.',
        'Click Summarize, Highlight Key Info, Detect Missing Fields, or Extract Information.',
        'Type a Name / Date / ID query or choose a language to translate the document.',
      ],
      'Powered by server-side Gemini analysis with your role permissions.',
      'verification_form.txt',
      [
        { instruction: 'Click Summarize Document', targetButtonLabel: 'Summarize', hint: 'AI Assistant panel' },
        { instruction: 'Click Detect Missing Fields', targetButtonLabel: 'Missing Fields', hint: 'AI Assistant panel' },
      ],
      { isNew: true }
    ),
    make(
      'tut-settings',
      'Settings',
      'Preferences & Backup',
      'How to Configure Personal Settings, Export Backup & Restore Defaults',
      baseImgSecurity,
      [
        'Open Settings & Personalization Center from the sidebar.',
        'Adjust Language, Privacy, File Preferences, Accessibility, and Account Security.',
        'Use Export Backup to save your preferences JSON or Restore Defaults anytime.',
      ],
      'Settings are saved separately per Admin and Agent account.',
      'settings_profile.json',
      [
        { instruction: 'Open Settings Center', targetButtonLabel: 'Open Settings', hint: 'Settings sidebar' },
        { instruction: 'Click Save Preferences', targetButtonLabel: 'Save Settings', hint: 'Bottom bar' },
      ]
    ),
    make(
      'tut-appearance',
      'Appearance',
      'Light / Dark / Auto Mode',
      'How to Switch Light, Dark, Auto Mode, Font Style & Layout Density',
      baseImgSecurity,
      [
        'Open Settings -> Appearance.',
        'Light Mode is the clean default; switch manually to Dark Mode or Auto Mode.',
        'Customize Font Style, Font Size, Button Shape, and Compact/Comfortable layout.',
      ],
      'Light Mode remains calm and free of flashy effects.',
      'appearance_theme',
      [
        { instruction: 'Select Appearance Mode', targetButtonLabel: 'Light Mode', hint: 'Appearance tab' },
        { instruction: 'Toggle Layout Density', targetButtonLabel: 'Comfortable', hint: 'Density selector' },
      ]
    ),
    make(
      'tut-experience',
      'Experience Mode',
      'Lite / Standard / Animation / Heavy',
      'How to Choose Lite, Standard, Animation, or Heavy Experience Mode',
      baseImgWork,
      [
        'Open Settings -> App Experience Mode.',
        'Choose Lite (minimal animation), Standard (balanced), Animation (smooth), or Heavy/Ultra.',
        'Enable Always Use Selected Mode or Reduce Animation for battery/performance savings.',
      ],
      'Changes apply immediately across transitions and interactive controls.',
      'experience_mode',
      [
        { instruction: 'Select Standard or Animation Mode', targetButtonLabel: 'Animation Mode', hint: '4-mode selector' },
        { instruction: 'Save Selected Mode', targetButtonLabel: 'Save Mode', hint: 'Persist setting' },
      ]
    ),
    make(
      'tut-notifications',
      'Notifications',
      'Categories / Sound / Quiet Hours',
      'How to Configure Smart Notifications, Category Toggles & Quiet Hours',
      baseImgSecurity,
      [
        'Open Settings -> Notifications.',
        'Pick Web Slide-Down / Fade, Android or iPhone mobile preview, and Sound/Vibration toggles.',
        'Configure individual category toggles (New Work, Calls, Alarms, Security) and Quiet Hours.',
      ],
      'Mandatory Security Policy alerts remain active per compliance rules.',
      'notification_rules',
      [
        { instruction: 'Toggle Sound On/Off', targetButtonLabel: 'Sound', hint: 'Notification controls' },
        { instruction: 'Preview Website Availability Notice', targetButtonLabel: 'Test Banner', hint: 'Smart Notification panel' },
      ]
    ),
    make(
      'tut-applock',
      'App Lock',
      'PIN / Fingerprint / Face Unlock',
      'How to Set Up App PIN, Biometric Unlock & Auto Lock Timer',
      baseImgSecurity,
      [
        'Open Settings -> App Lock & Biometric Authentication.',
        'Enable App Lock, set a 4–6 digit App PIN, and optionally register Fingerprint / Face Unlock.',
        'Pick an Auto Lock Timer (Immediately, 30s, 1m, 5m, 15m, or When App Closes).',
      ],
      'Falls back cleanly to App PIN if device biometrics are unavailable.',
      'applock_demo',
      [
        { instruction: 'Set 4-digit App PIN', targetButtonLabel: 'Save App PIN', hint: 'App Lock section' },
        { instruction: 'Test Lock Screen Now', targetButtonLabel: 'Lock Now', hint: 'Preview lock overlay' },
      ],
      { important: true, isNew: true }
    ),
    make(
      'tut-maintenance',
      'Maintenance',
      'IST Scheduler & Controls',
      'How Admin Starts, Schedules, Extends & Stops Website Maintenance (IST)',
      baseImgSecurity,
      [
        'Admin opens Maintenance & IST Scheduler in the sidebar.',
        'Choose Immediate, Scheduled (IST Date & Time), Timer-Based, or Manual Maintenance.',
        'Set Scope (Full Website, File Opener Only, or Selected Sections), Reason, and Custom Message.',
        'Use Pause / Resume, Extend, or Stop Maintenance; when stopped, DHARMA INFOTECH availability alert fires.',
      ],
      'IST Timer runs continuously on the server even if the Admin browser closes.',
      'maintenance_schedule',
      [
        { instruction: 'Pick Maintenance Scope', targetButtonLabel: 'Full Website', hint: 'Scope selector' },
        { instruction: 'Select Duration (e.g. 15 Minutes)', targetButtonLabel: '15 Minutes', hint: 'Duration chips' },
      ],
      { important: true, isNew: true }
    ),
    make(
      'tut-agent-redbar',
      'Agent Login',
      'Maintenance Red Bar',
      'Understanding the Agent Login Maintenance Red Bar & Live IST Countdown',
      baseImgSecurity,
      [
        'When Website Maintenance is active, Agents visiting the Login Page see a Red Maintenance Bar below the Login Card.',
        'The Red Bar shows the Maintenance message, Live HH:MM:SS Countdown, and Expected End Time in IST.',
        'If Admin extends or stops maintenance, the Red Bar updates or disappears automatically.',
      ],
      'Full Website Maintenance prevents Agent login until restoration while preserving Admin access.',
      'login_red_bar_demo',
      [
        { instruction: 'Inspect Live IST Countdown', targetButtonLabel: 'Inspect Countdown', hint: 'Red Bar preview' },
      ],
      { isNew: true }
    ),
    make(
      'tut-security',
      'Security',
      'IP Block & Device Config',
      'How to Review IP Login History, Block Suspicious IPs & Configure Windows / iPhone / Android / Other IPs',
      baseImgSecurity,
      [
        'Open IP & Device Security Center in the sidebar.',
        'Review login IP addresses, OS/Browser metadata, and cross-account suspicious alerts.',
        'Block unauthorized IPs manually or configure Windows, iPhone, Android, and Other authorized endpoints.',
      ],
      'Blocked IPs cannot log in or use account recovery.',
      'ip_security_review',
      [
        { instruction: 'Open IP Login History', targetButtonLabel: 'IP History', hint: 'Security menu' },
        { instruction: 'Review Device Section', targetButtonLabel: 'Device IP Config', hint: 'Device config' },
      ]
    ),
  ];
}
