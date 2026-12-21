// Bilingual FreshGuard Assistant (English + Telugu)
// Rule-based offline mode by default; optional Claude API if ANTHROPIC_API_KEY is set.

const Batch = require('../models/Batch');
const RiskAssessment = require('../models/RiskAssessment');
const Inspection = require('../models/Inspection');
const TemperatureRecord = require('../models/TemperatureRecord');
const { getDashboardStats, computeEconomics } = require('./batchService');
const { thresholdFor } = require('./riskEngine');
const { regionFilter } = require('./regions');

const CODE_RE = /FG-\d{8}-\d{4}/i;
const TELUGU_RE = /[\u0C00-\u0C7F]/;

const CAT_TE = { Low: 'తక్కువ', Medium: 'మధ్యస్థం', High: 'అధికం', Critical: 'అత్యంత తీవ్రం' };
const DISCLAIMER = {
  en: 'Note: Preliminary operational risk estimate only — not a freshness test or food-safety certificate.',
  te: 'గమనిక: ఇది ప్రాథమిక కార్యాచరణ ప్రమాద అంచనా మాత్రమే — తాజాదనం పరీక్ష లేదా ఆహార భద్రత ధృవీకరణ కాదు.',
};

const INTENTS = [
  ['method', ['how is', 'how do you', 'calculate', 'score work', 'method', 'engine'], ['ఎలా లెక్క', 'పద్ధతి', 'స్కోరు ఎలా']],
  ['high_risk', ['high risk', 'critical', 'risky', 'worst'], ['అధిక ప్రమాద', 'ప్రమాదం', 'తీవ్ర']],
  ['inspection', ['inspect', 'priority', 'queue', 'first', 'check first'], ['తనిఖీ', 'ప్రాధాన్య']],
  ['temperature', ['temperature', 'temp', 'cold chain', 'cold-chain', 'sensor'], ['ఉష్ణోగ్రత', 'చల్ల', 'సెన్సార్']],
  ['economics', ['value', 'money', 'loss', 'price', 'rupee', 'economic', 'saving'], ['విలువ', 'నష్టం', 'ధర', 'డబ్బు']],
  ['summary', ['dashboard', 'summary', 'overview', 'stats', 'how many', 'total'], ['సారాంశం', 'మొత్తం', 'ఎన్ని']],
  ['greeting', ['hello', 'hi', 'hey', 'help'], ['నమస్కారం', 'హలో', 'సహాయం']],
];

function detectLanguage(text, preferred = 'en') {
  if (TELUGU_RE.test(text)) return 'te';
  return preferred === 'te' ? 'te' : 'en';
}

function detectIntent(text) {
  const low = text.toLowerCase();
  for (const [intent, en, te] of INTENTS) {
    if (en.some((k) => low.includes(k)) || te.some((k) => text.includes(k))) return intent;
  }
  return null;
}

const fmtINR = (v) => `₹${Math.round(v).toLocaleString('en-IN')}`;

async function answerRuleBased(question, lang, activeRegion = 'All India') {
  const rf = regionFilter(activeRegion);
  const codeMatch = question.match(CODE_RE);
  if (codeMatch) {
    const code = codeMatch[0].toUpperCase();
    const b = await Batch.findOne({ batchCode: code, ...rf }).lean();
    if (!b) {
      return lang === 'te'
        ? `బ్యాచ్ ${code} డేటాబేస్‌లో కనుగొనబడలేదు.`
        : `Batch ${code} was not found in ${activeRegion}.`;
    }
    const latest = await RiskAssessment.findOne({ batch: b._id }).sort({ createdAt: -1 }).lean();
    const top = latest ? latest.factors.filter((f) => f.points > 0).sort((a, c) => c.points - a.points).slice(0, 3) : [];
    const lastTemp = b.currentTemperature !== null ? `${b.currentTemperature.toFixed(1)}°C` : 'N/A';
    if (lang === 'te') {
      return `${b.batchCode} (${b.productName}, ${b.quantityKg} kg) — ప్రమాద స్కోరు: ${b.riskScore}/100 (${CAT_TE[b.riskCategory] || b.riskCategory}). స్థితి: ${b.status}. తాజా ఉష్ణోగ్రత: ${lastTemp}.\n${DISCLAIMER.te}`;
    }
    const driverText = top.length ? top.map((f) => `${f.label} (+${f.points})`).join(', ') : 'None';
    return `**${b.batchCode}** (${b.productName}, ${b.quantityKg} kg · ${b.region || 'Andhra Pradesh'})\n• Risk score: ${b.riskScore}/100 (${b.riskCategory})\n• Status: ${b.status} | Latest temp: ${lastTemp} (max ${thresholdFor(b.category)}°C)\n• Top factors: ${driverText}\n\n${DISCLAIMER.en}`;
  }

  const intent = detectIntent(question);
  if (intent === 'high_risk' || intent === 'inspection') {
    const batches = await Batch.find({ ...rf, riskCategory: { $in: ['Critical', 'High'] } }).sort({ riskScore: -1 }).limit(5).lean();
    if (!batches.length) {
      return lang === 'te'
        ? `ప్రస్తుతం అధిక లేదా అత్యంత తీవ్ర ప్రమాద బ్యాచ్‌లు లేవు.\n${DISCLAIMER.te}`
        : `There are no High or Critical risk batches in ${activeRegion} right now.\n\n${DISCLAIMER.en}`;
    }
    const lines = batches.map((b) => `• ${b.batchCode} — ${b.productName} (${b.riskScore}/100, ${lang === 'te' ? CAT_TE[b.riskCategory] : b.riskCategory})`);
    const head = lang === 'te' ? 'ముందుగా తనిఖీ చేయాల్సిన బ్యాచ్‌లు:' : `Batches to inspect first (${activeRegion}):`;
    return `${head}\n${lines.join('\n')}\n\n${DISCLAIMER[lang]}`;
  }

  if (intent === 'temperature') {
    const batches = await Batch.find(rf).sort({ riskScore: -1 }).lean();
    const above = batches.filter((b) => b.currentTemperature !== null && b.currentTemperature > thresholdFor(b.category));
    if (!above.length) {
      return lang === 'te'
        ? `అన్ని బ్యాచ్‌ల తాజా ఉష్ణోగ్రతలు పరిమితిలో ఉన్నాయి.\n${DISCLAIMER.te}`
        : `All batches with readings in ${activeRegion} are currently within their reference temperature max.\n\n${DISCLAIMER.en}`;
    }
    const lines = above.slice(0, 6).map((b) => `• ${b.batchCode}: ${b.currentTemperature.toFixed(1)}°C (max ${thresholdFor(b.category)}°C)`);
    return `${lang === 'te' ? 'ఉష్ణోగ్రత పరిమితి దాటిన బ్యాచ్‌లు:' : `Batches currently above reference temperature (${activeRegion}):`}\n${lines.join('\n')}\n\n${DISCLAIMER[lang]}`;
  }

  if (intent === 'economics') {
    const { totals } = await computeEconomics(null, 0.5, activeRegion);
    if (lang === 'te') {
      return `మొత్తం విలువ: ${fmtINR(totals.value)}\nప్రమాదంలో ఉన్న విలువ: ${fmtINR(totals.atRisk)}\nనమోదైన వాస్తవ నష్టం: ${fmtINR(totals.actualLoss)} (${totals.actualLossKg} kg)\n\n${DISCLAIMER.te}`;
    }
    return `**${activeRegion} Economics**\n• Total batch value: ${fmtINR(totals.value)}\n• Value at risk (planning estimate): ${fmtINR(totals.atRisk)}\n• Actual recorded loss (inspections): ${fmtINR(totals.actualLoss)} (${totals.actualLossKg} kg)\n\n${DISCLAIMER.en}`;
  }

  if (intent === 'method') {
    return lang === 'te'
      ? `ప్రమాద స్కోరు (0–100) పారదర్శక నియమాలపై ఆధారపడుతుంది: ఉష్ణోగ్రత స్థాయి, పరిమితి దాటడం, నిల్వ వ్యవధి, నిర్వహణ, నిల్వ రకం, రవాణా, ఆలస్యం మరియు పర్యవేక్షణ డేటా లేకపోవడం.\n${DISCLAIMER.te}`
      : `The score (0–100) sums rule-based points: temperature level (25), excursions (15), storage duration (25), handling (15), storage type (14), transport (10), delay (10), and missing monitoring (10), capped at 100.\nBands: 0–29 Low, 30–54 Medium, 55–74 High, 75+ Critical.\n\n${DISCLAIMER.en}`;
  }

  if (intent === 'summary') {
    const s = await getDashboardStats(activeRegion);
    return lang === 'te'
      ? `మొత్తం బ్యాచ్‌లు: ${s.totalBatches} (${s.totalQuantity} kg)\nఅధిక/తీవ్ర ప్రమాదం: ${s.highRisk} | తెరిచిన తనిఖీలు: ${s.inspectionNeeded} | చదవని అలర్ట్‌లు: ${s.unreadAlerts}\n\n${DISCLAIMER.te}`
      : `**${activeRegion} Summary**\n• Total batches: ${s.totalBatches} (${s.totalQuantity.toLocaleString()} kg)\n• High / Critical risk: ${s.highRisk} (${s.critical} critical)\n• Open inspections: ${s.inspectionNeeded}\n• Unread alerts: ${s.unreadAlerts}\n\n${DISCLAIMER.en}`;
  }

  return lang === 'te'
    ? `నమస్కారం! మీరు "ముందుగా ఏ బ్యాచ్ తనిఖీ చేయాలి?", "ఉష్ణోగ్రత అలర్ట్‌లు ఏవి?", "సారాంశం", లేదా ఏదైనా బ్యాచ్ కోడ్ (ఉదా. FG-...) గురించి అడగవచ్చు.\n\n${DISCLAIMER.te}`
    : `Ask me about ${activeRegion}: "What should I inspect first?", "Which batches are above temperature?", "Summary", "Economic value at risk", "How is the score calculated?", or a specific batch ID (e.g. FG-...).\n\n${DISCLAIMER.en}`;
}

async function askAssistant(question, preferredLang = 'en', activeRegion = 'All India') {
  const lang = detectLanguage(question, preferredLang);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey) {
    try {
      const rf = regionFilter(activeRegion);
      const s = await getDashboardStats(activeRegion);
      const topBatches = await Batch.find(rf).sort({ riskScore: -1 }).limit(8).select('batchCode productName category region riskScore riskCategory currentTemperature status quantityKg').lean();
      const openInsp = s.inspectionNeeded;
      const context = JSON.stringify({ region: activeRegion, stats: s, openInspections: openInsp, topBatches });
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
          max_tokens: 500,
          system: `You are FreshGuard AI assistant scoped to region "${activeRegion}". Answer concisely in ${lang === 'te' ? 'Telugu' : 'English'} using ONLY the supplied database facts. Always note scores are preliminary operational risk estimates, not food-safety certification. Facts: ${context}`,
          messages: [{ role: 'user', content: question }],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data.content?.[0]?.text;
        if (text) return { reply: text, language: lang, mode: 'llm' };
      }
    } catch {
      // Fall back gracefully to offline rule-based answer
    }
  }
  const reply = await answerRuleBased(question, lang, activeRegion);
  return { reply, language: lang, mode: 'rule-based' };
}

module.exports = { askAssistant };
