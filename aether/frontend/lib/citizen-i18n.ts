export type CitizenLang = "en" | "bn" | "hi";

export interface CitizenStrings {
  snapshotTitle: string;
  reportCta: string;
  adviceGood: string;
  adviceModerate: string;
  adviceUnhealthy: string;
  pinnedTitle: string;
  pinnedSubtitle: string;
  tabExposure: string;
  tabReports: string;
  tabAlerts: string;
  tabAdvisory: string;
  alertsTitle: string;
  testDigestBtn: string;
  categories: Record<string, string>;
}

const STRINGS: Record<CitizenLang, CitizenStrings> = {
  en: {
    snapshotTitle: "Ward Health Snapshot",
    reportCta: "Report an issue",
    adviceGood:
      "Air quality is acceptable. Outdoor play for children and morning walks for elderly residents are safe.",
    adviceModerate:
      "Moderate pollution: children, elderly residents, and people with asthma should limit prolonged outdoor exertion.",
    adviceUnhealthy:
      "Unhealthy air: keep children and elderly indoors, wear an N95 mask outdoors, and avoid heavy exercise.",
    pinnedTitle: "Pinned Global Cities",
    pinnedSubtitle: "Live Copernicus CAMS AQI anywhere",
    tabExposure: "Exposure & Routes",
    tabReports: "Report & Feed",
    tabAlerts: "AQI Alerts",
    tabAdvisory: "Advisory AI",
    alertsTitle: "Subscribe to Hyperlocal AQI Alerts",
    testDigestBtn: "Send Test Digest Now",
    categories: {
      Good: "Good",
      Satisfactory: "Satisfactory",
      Moderate: "Moderate",
      Poor: "Poor",
      "Very Poor": "Very Poor",
      Severe: "Severe",
      Unknown: "Unknown",
    },
  },
  bn: {
    snapshotTitle: "ওয়ার্ড স্বাস্থ্য সারসংক্ষেপ",
    reportCta: "সমস্যা জানান",
    adviceGood:
      "বাতাসের মান ভালো আছে। শিশুদের বাইরে খেলা এবং বয়স্কদের সকালের হাঁটা নিরাপদ।",
    adviceModerate:
      "মাঝারি দূষণ: শিশু, বয়স্ক এবং শ্বাসকষ্টে ভোগা ব্যক্তিদের দীর্ঘক্ষণ বাইরে পরিশ্রম কমানো উচিত।",
    adviceUnhealthy:
      "অস্বাস্থ্যকর বাতাস: শিশু ও বয়স্কদের ঘরের ভিতরে রাখুন, বাইরে N95 মাস্ক পরুন এবং ভারী ব্যায়াম এড়িয়ে চলুন।",
    pinnedTitle: "পিন করা বিশ্ব শহর",
    pinnedSubtitle: "যেকোনো শহরের লাইভ কোপারনিকাস CAMS বায়ু মান",
    tabExposure: "এক্সপোজার ও রুট",
    tabReports: "রিপোর্ট ও ফিড",
    tabAlerts: "AQI সতর্কতা",
    tabAdvisory: "পরামর্শ AI",
    alertsTitle: "হাইপারলোকাল AQI সতর্কতা সাবস্ক্রাইব করুন",
    testDigestBtn: "টেস্ট ডাইজেস্ট পাঠান",
    categories: {
      Good: "ভালো",
      Satisfactory: "সন্তোষজনক",
      Moderate: "মাঝারি",
      Poor: "খারাপ",
      "Very Poor": "অত্যন্ত খারাপ",
      Severe: "গুরুতর",
      Unknown: "অজানা",
    },
  },
  hi: {
    snapshotTitle: "वार्ड स्वास्थ्य सारांश",
    reportCta: "समस्या रिपोर्ट करें",
    adviceGood:
      "वायु गुणवत्ता ठीक है। बच्चों के बाहर खेलने और बुजुर्गों के सुबह टहलने के लिए हवा सुरक्षित है।",
    adviceModerate:
      "मध्यम प्रदूषण: बच्चों, बुजुर्गों और अस्थमा के रोगियों को लंबे समय तक बाहर परिश्रम कम करना चाहिए।",
    adviceUnhealthy:
      "अस्वस्थ हवा: बच्चों और बुजुर्गों को घर के अंदर रखें, बाहर N95 मास्क पहनें और भारी व्यायाम से बचें।",
    pinnedTitle: "पिन किए गए वैश्विक शहर",
    pinnedSubtitle: "कहीं भी लाइव कोपरनिकस CAMS वायु गुणवत्ता",
    tabExposure: "एक्सपोजर और रूट",
    tabReports: "रिपोर्ट और फ़ीड",
    tabAlerts: "AQI अलर्ट",
    tabAdvisory: "सलाह AI",
    alertsTitle: "हाइपरलोकल AQI अलर्ट की सदस्यता लें",
    testDigestBtn: "अभी टेस्ट डाइजेस्ट भेजें",
    categories: {
      Good: "अच्छा",
      Satisfactory: "संतोषजनक",
      Moderate: "मध्यम",
      Poor: "खराब",
      "Very Poor": "बहुत खराब",
      Severe: "गंभीर",
      Unknown: "अज्ञात",
    },
  },
};

export function getCitizenStrings(lang: string): CitizenStrings {
  if (lang === "bn" || lang === "hi") return STRINGS[lang];
  return STRINGS.en;
}
