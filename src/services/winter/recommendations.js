/**
 * Smart Winter Recommendations tailored to location, weather, fog, and
 * household vulnerability/lifestyle.
 */

/**
 * Build personalized winter recommendations and indoor alternatives.
 *
 * @param {object} params
 * @param {import('../../types').CityRecord} params.city
 * @param {import('../../types').LiveTelemetrySnapshot|null} [params.liveTelemetry]
 * @param {import('../../types').FogVisibilityReport} params.fogReport
 * @param {import('../../types').WinterSafetyScore} params.safetyScore
 * @param {string} [params.focusGroup]
 * @param {import('../../types').Language} [params.lang]
 * @returns {import('../../types').WinterRecommendationReport}
 */
export function buildSmartWinterRecommendations({
  city,
  liveTelemetry = null,
  fogReport,
  safetyScore,
  focusGroup = 'family',
  lang = 'en'
}) {
  const isLive = liveTelemetry?.source === 'live' && liveTelemetry.aqi !== null;
  const effectiveAqi = isLive ? Number(liveTelemetry.aqi) : city.aqi;
  const outdoorFavorable = safetyScore.score >= 65 && effectiveAqi <= 120;

  const headline = outdoorFavorable
    ? lang === 'hi'
      ? `${city.name} में सावधानी के साथ हल्की बाहरी गतिविधियाँ संभव हैं`
      : `Conditions in ${city.name} allow cautious outdoor activity`
    : lang === 'hi'
      ? `${city.name} में बाहरी परिस्थितियाँ प्रतिकूल हैं — इनडोर सुरक्षा को प्राथमिकता दें`
      : `Outdoor conditions in ${city.name} are unfavorable — prioritise indoor protection`;

  const indoorAlternatives = outdoorFavorable
    ? [
        lang === 'hi'
          ? 'दोपहर की साफ़ हवा वाली खिड़की में कमरे में 10 मिनट क्रॉस-वेंटिलेशन करें।'
          : 'Cross-ventilate living spaces for 10 minutes during the afternoon dispersion window.',
        lang === 'hi'
          ? 'शाम को खाना बनाते समय एग्जॉस्ट हुड या खिड़की का वेंट चलाएँ।'
          : 'Run kitchen exhaust or cracked-window venting during evening cooking.'
      ]
    : [
        lang === 'hi'
          ? 'बाहर दौड़ने के बजाय घर के अंदर योग, रस्सी कूद या स्पॉट-मार्चिंग करें।'
          : 'Replace outdoor cardio with indoor mobility drills, yoga, or stair intervals.',
        lang === 'hi'
          ? 'दरवाज़ों और खिड़कियों के गैप सील करें और कॉर्सी-रोज़ेंथल / HEPA प्यूरीफायर चलाएँ।'
          : 'Seal perimeter window/door drafts and run a HEPA or Corsi-Rosenthal filter continuously.',
        lang === 'hi'
          ? 'बच्चों और बुजुर्गों के लिए इनडोर पज़ल, रीडिंग या हल्का स्ट्रेचिंग सेशन रखें।'
          : 'Keep children and seniors engaged with low-exertion indoor games or gentle stretching.'
      ];

  const protectionTips = [
    lang === 'hi'
      ? `सुबह (${city.peakSmogHours}) धुंध-कोहरे के समय अनावश्यक यात्रा टालें।`
      : `Avoid non-essential transit during peak inversion hours (${city.peakSmogHours}).`,
    lang === 'hi'
      ? 'बाहर से लौटने के बाद हाथ-मुँह धोएँ और नाक की साफ़-सफ़ाई के लिए सेलाइन रिंस अपनाएँ।'
      : 'Wash hands/face and use gentle saline nasal rinsing after commuting through smog.',
    lang === 'hi'
      ? 'घर के अंदर अगरबत्ती, धूम्रपान या खुली लकड़ी/कोयले का हीटर न जलाएँ।'
      : 'Eliminate indoor smoke sources (incense, open biomass, or unvented gas space heaters).'
  ];

  if (fogReport.fogRiskLevel === 'Dense Fog' || fogReport.fogRiskLevel === 'Moderate Fog') {
    protectionTips.push(
      lang === 'hi'
        ? 'कोहरे में नमी और धुएँ के मिलने से स्मॉग अधिक चिपचिपा हो जाता है — ट्रांज़िट में N95/FFP2 मास्क अनिवार्य रखें।'
        : 'Fog droplets trap acidic particulates near breathing height — wear a sealed N95/FFP2 outdoors.'
    );
  }

  const personalizedActions = [];
  if (focusGroup === 'children') {
    personalizedActions.push(
      lang === 'hi'
        ? 'बच्चों की स्कूल बस/वैन की खिड़कियाँ बंद रखें और छोटा फ़िटेड मास्क दें।'
        : 'Keep school-run vehicle windows closed on recirculation and use child-sized respirators.'
    );
  } else if (focusGroup === 'seniors') {
    personalizedActions.push(
      lang === 'hi'
        ? 'सुबह 9:30 से पहले ठंडे कोहरे में टहलने से बचें; घर में गर्म पानी और प्यूरीफायर चालू रखें।'
        : 'Delay senior walks until after 10:00 AM; keep indoor air warmed and filtered.'
    );
  } else if (focusGroup === 'commuter') {
    personalizedActions.push(
      lang === 'hi'
        ? 'टू-व्हीलर की जगह बंद मेट्रो या AC बस चुनें और कार में HEPA केबिन फ़िल्टर जाँचें।'
        : 'Prefer closed metro/bus over two-wheelers and keep car HVAC on recirculation mode.'
    );
  } else {
    personalizedActions.push(
      lang === 'hi'
        ? `परिवार की सुरक्षा के लिए ${city.safeWindow} की विंडो में जरूरी बाहर के काम निपटाएँ।`
        : `Batch essential family errands into the ${city.safeWindow} dispersion window.`
    );
  }

  return {
    headline,
    outdoorFavorable,
    indoorAlternatives,
    protectionTips,
    personalizedActions,
    source: isLive ? 'live-informed' : 'reference-informed'
  };
}
