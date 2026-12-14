// Netlify Function : /.netlify/functions/analyze
// La clé API reste secrète côté serveur (variable d'environnement GEMINI_API_KEY).

const MAX_CHARS = 14000;          // longueur max du texte envoyé à l'IA
const RATE_LIMIT = 12;            // requêtes max par IP...
const RATE_WINDOW_MS = 10 * 60 * 1000; // ...toutes les 10 minutes
const hits = new Map();           // limite simple en mémoire (best effort)

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body)
});

function isRateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_LIMIT) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  return false;
}

const SYSTEM_PROMPT = `Tu es un assistant pédagogique pour étudiants.
Règles :
- Base-toi uniquement sur le contenu scientifique du cours fourni.
- IGNORE complètement : nom de l'établissement, nom de l'enseignant ou de l'auteur, dates, année universitaire, numéros de page, en-têtes, pieds de page, liens.
- Le texte peut contenir des erreurs d'extraction PDF (accents cassés, symboles) : corrige-les mentalement.
- Réponds dans la même langue que le cours.
- Retourne UNIQUEMENT du JSON valide, sans texte autour, sans balises markdown.`;

const MODE_INSTRUCTIONS = {
  summary:
    'Fais un résumé clair du cours en 6 à 8 points. Format JSON : {"points": ["...", "..."]}',
  keywords:
    'Extrais les 12 à 18 notions et termes techniques les plus importants du cours. Format JSON : {"keywords": ["...", "..."]}',
  flashcards:
    'Crée 8 flashcards (question courte au recto, réponse claire au verso). Format JSON : {"cards": [{"front": "...", "back": "..."}]}',
  quiz:
    'Crée un quiz de 10 questions à choix multiple (4 options, une seule bonne réponse), couvrant tout le cours. Format JSON : {"questions": [{"question": "...", "options": ["A", "B", "C", "D"], "answerIndex": 0, "explanation": "..."}]} où answerIndex est l\'index (0 à 3) de la bonne option.'
};

function parseModelJson(text) {
  const clean = String(text || '').replace(/```json|```/g, '').trim();
  return JSON.parse(clean);
}

function validate(mode, data) {
  if (mode === 'summary') {
    return Array.isArray(data.points) && data.points.length > 0;
  }
  if (mode === 'keywords') {
    return Array.isArray(data.keywords) && data.keywords.length > 0;
  }
  if (mode === 'flashcards') {
    return (
      Array.isArray(data.cards) &&
      data.cards.length > 0 &&
      data.cards.every((c) => c && c.front && c.back)
    );
  }
  if (mode === 'quiz') {
    return (
      Array.isArray(data.questions) &&
      data.questions.length > 0 &&
      data.questions.every(
        (q) =>
          q &&
          q.question &&
          Array.isArray(q.options) &&
          q.options.length === 4 &&
          Number.isInteger(q.answerIndex) &&
          q.answerIndex >= 0 &&
          q.answerIndex <= 3
      )
    );
  }
  return false;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'method_not_allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json(500, { error: 'missing_api_key' });
  }
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';

  const ip =
    (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['client-ip'])) ||
    'unknown';
  if (isRateLimited(ip)) {
    return json(429, { error: 'rate_limited' });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (_) {
    return json(400, { error: 'bad_json' });
  }

  const mode = payload.mode;
  if (!MODE_INSTRUCTIONS[mode]) {
    return json(400, { error: 'bad_mode' });
  }

  const text = String(payload.text || '').trim().slice(0, MAX_CHARS);
  if (text.length < 80) {
    return json(400, { error: 'text_too_short' });
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `${MODE_INSTRUCTIONS[mode]}\n\n=== COURS ===\n${text}`
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json'
          }
        })
      }
    );

    if (res.status === 429) {
      return json(429, { error: 'quota' });
    }
    if (!res.ok) {
      return json(502, { error: 'upstream_error', status: res.status });
    }

    const data = await res.json();
    const raw =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts.map((p) => p.text || '').join('');

    const parsed = parseModelJson(raw);
    if (!validate(mode, parsed)) {
      return json(502, { error: 'bad_model_output' });
    }

    return json(200, { mode, data: parsed });
  } catch (err) {
    return json(502, { error: 'function_error' });
  }
};
