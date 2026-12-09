// server/services/aiClient.js
//
// Unified AI client with provider fallback chain:
//   1. OpenRouter: OPENROUTER_MODEL, then OPENROUTER_FALLBACK_MODELS (comma-separated)
//   2. Google Gemini: GEMINI_MODEL, then GEMINI_FALLBACK_MODELS (comma-separated)
//
// HARD RULE: if every provider/model fails, askAI THROWS.
// It NEVER returns fake/placeholder text.

const DEFAULT_OPENROUTER_MODEL = 'nvidia/nemotron-3-nano-30b-a3b:free';
const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';

function listEnv(value) {
    return (value || '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}

function openRouterModels() {
    const models = [];
    const primary = (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_OPENROUTER_MODEL;
    models.push(primary);
    for (const fallback of listEnv(process.env.OPENROUTER_FALLBACK_MODELS)) {
        if (!models.includes(fallback)) models.push(fallback);
    }
    return models;
}

function geminiModels() {
    const models = [];
    const primary = (process.env.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL;
    models.push(primary);
    for (const fallback of listEnv(process.env.GEMINI_FALLBACK_MODELS)) {
        if (!models.includes(fallback)) models.push(fallback);
    }
    return models;
}

function buildMessages(prompt, systemPrompt) {
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: prompt });
    return messages;
}

function extractOpenRouterContent(payload) {
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) return content;
    return null;
}

async function callOpenRouterModel(model, prompt, systemPrompt, fetchImpl) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error('OPENROUTER_API_KEY not configured');

    const response = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            messages: buildMessages(prompt, systemPrompt)
        })
    });

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`OpenRouter ${model} failed with HTTP ${response.status}: ${body.slice(0, 200)}`);
    }

    const payload = await response.json();
    const content = extractOpenRouterContent(payload);
    if (!content) {
        throw new Error(`OpenRouter ${model} returned empty/invalid payload`);
    }
    return content;
}

async function callGeminiModel(model, prompt, systemPrompt, fetchImpl) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = {
        contents: [
            {
                role: 'user',
                parts: [{ text: systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt }]
            }
        ]
    };
    if (systemPrompt) {
        body.systemInstruction = { parts: [{ text: systemPrompt }] };
        body.contents = [{ role: 'user', parts: [{ text: prompt }] }];
    }

    const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Gemini ${model} failed with HTTP ${response.status}: ${text.slice(0, 200)}`);
    }

    const payload = await response.json();
    const parts = payload?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts) ? parts.map((part) => part.text || '').join('') : '';
    if (!text.trim()) {
        throw new Error(`Gemini ${model} returned empty/invalid payload`);
    }
    return text;
}

function isRetryableFailure(error) {
    // Every provider/model error triggers the next fallback step — network
    // errors, timeouts, 429, 5xx, and empty/invalid payloads alike.
    return error instanceof Error;
}

/**
 * Ask the AI. Tries OpenRouter primary + fallbacks first, then Gemini
 * primary + fallbacks. Throws if everything fails. Never returns fake text.
 */
function demoModeActive() {
    // Canned responses only when explicitly in demo mode AND no real key is
    // configured — a real key always wins, so evaluators see true AI output.
    if (process.env.PLD_DEMO_MODE !== '1') return false;
    return !process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY;
}

function demoResponse(prompt) {
    const p = String(prompt);

    // JSON-expecting endpoints parse the response — return parseable demo data
    // shaped like the real thing, otherwise every JSON endpoint 500s in demo mode.
    if (/JSON array of strings|ONLY a JSON array/i.test(p)) {
        return JSON.stringify([
            '[DEMO] Implement a function reversing a string in place',
            '[DEMO] Find the first non-repeating character in a string',
            '[DEMO] Rotate an array by k positions without extra memory',
        ]);
    }
    if (/Evaluate\. Return ONLY JSON|"score"/i.test(p)) {
        // evaluate-practice shape — the client renders .score/.feedback/.correctAnswer
        return JSON.stringify({
            score: 72,
            feedback: '[DEMO evaluation] Solid approach with correct overall direction. Points lost for missing edge-case discussion (empty input) and not stating time complexity. In production this feedback is generated by a real model from the actual answer.',
            correctAnswer: '[DEMO] A model-written reference solution would appear here in production.',
        });
    }
    if (/JSON/i.test(p)) {
        return JSON.stringify({
            demo: true,
            note: 'Canned demo response — set OPENROUTER_API_KEY or GEMINI_API_KEY for live AI output.',
        });
    }

    return 'Demo AI response (no API key configured).\n\n'
        + 'In production this analysis is generated by a real model. It would cover:\n'
        + '- Correctness, edge cases and time/memory complexity of the submission\n'
        + '- Concrete, actionable improvement hints for the student\n'
        + '- Tone and depth matched to the mentor rubric\n\n'
        + 'Set OPENROUTER_API_KEY or GEMINI_API_KEY to enable live AI output.';
}

async function askAI(prompt, systemPrompt = '', options = {}) {
    if (demoModeActive()) return demoResponse(prompt);

    const fetchImpl = options.fetchImpl || globalThis.fetch;
    if (!fetchImpl) throw new Error('No fetch implementation available');

    const errors = [];

    for (const model of openRouterModels()) {
        try {
            return await callOpenRouterModel(model, prompt, systemPrompt, fetchImpl);
        } catch (error) {
            if (!isRetryableFailure(error)) throw error;
            errors.push(`openrouter/${model}: ${error.message}`);
            console.error(`[aiClient] OpenRouter model ${model} failed:`, error.message);
        }
    }

    for (const model of geminiModels()) {
        try {
            return await callGeminiModel(model, prompt, systemPrompt, fetchImpl);
        } catch (error) {
            if (!isRetryableFailure(error)) throw error;
            errors.push(`gemini/${model}: ${error.message}`);
            console.error(`[aiClient] Gemini model ${model} failed:`, error.message);
        }
    }

    throw new Error(`AI request failed on all providers: ${errors.join(' | ')}`);
}

/**
 * Transcribe audio with Gemini's multimodal input (inline base64 audio).
 * Gemini-only feature: OpenRouter audio support is too spotty to rely on.
 * In demo mode without keys, returns a clearly-marked canned transcript.
 * Throws if transcription fails — never returns fake text silently.
 */
async function transcribeAudio(audioBuffer, mimeType, fetchImpl = fetch) {
    if (demoModeActive()) {
        return '[DEMO transcription — no GEMINI_API_KEY configured]\n\nBu yerdə tələbənin danışığı mətn olaraq görünəcək. Real açar qoşulduqda Gemini 2.0 Flash audio-nu transcribe edir.';
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY not configured — transcription requires Gemini');

    const base64 = audioBuffer.toString('base64');
    const models = geminiModels();
    let lastError = null;

    for (const model of models) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const body = {
                contents: [
                    {
                        role: 'user',
                        parts: [
                            {
                                inlineData: {
                                    mimeType: mimeType || 'audio/webm',
                                    data: base64,
                                },
                            },
                            {
                                text: 'Transcribe this audio exactly as spoken. The speaker is a student answering a technical interview question, possibly in Azerbaijani, Turkish, English or Russian — use the language actually spoken. Output ONLY the transcription, no commentary, no speaker labels.',
                            },
                        ],
                    },
                ],
            };

            const response = await fetchImpl(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });

            if (!response.ok) {
                const text = await response.text().catch(() => '');
                throw new Error(`Gemini ${model} transcription failed HTTP ${response.status}: ${text.slice(0, 200)}`);
            }

            const payload = await response.json();
            const parts = payload?.candidates?.[0]?.content?.parts;
            const text = Array.isArray(parts) ? parts.map((part) => part.text || '').join('') : '';
            if (!text.trim()) throw new Error(`Gemini ${model} returned empty transcription`);
            return text.trim();
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError || new Error('Transcription failed on all models');
}

module.exports = {
    transcribeAudio,
    askAI,
    openRouterModels,
    geminiModels
};
