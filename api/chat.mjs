// POST /api/chat — forwards the conversation to Gemini, keeping the API key on the server.
// Needs the GEMINI_API_KEY env var (Vercel → Settings → Environment Variables).

// Tried in order until one answers. Flash-Lite goes first because on the free tier the
// larger Flash models are usually overloaded and take 20 s or more just to fail.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'];
const COOLDOWN_MS = 5 * 60_000; // how long to skip a model after it fails
const MAX_MESSAGES = 20; // same window index.html keeps
const MAX_CHARS = 50_000;
const TIMEOUT_MS = 25_000; // per model

const coolingUntil = new Map(); // model -> timestamp, kept while the instance is warm

const fail = (status, error) => Response.json({ error }, { status });

// Rebuilds the history from scratch so only plain text turns ever reach Gemini.
function toContents(messages) {
    if (!Array.isArray(messages)) return null;

    const contents = [];
    for (const message of messages.slice(-MAX_MESSAGES)) {
        const text = message?.parts?.[0]?.text;
        if (!['user', 'model'].includes(message?.role) || typeof text !== 'string' || !text) return null;
        contents.push({ role: message.role, parts: [{ text }] });
    }

    // Trimming to the last 20 can leave a model turn first; Gemini expects a user turn.
    while (contents[0]?.role === 'model') contents.shift();
    return contents.at(-1)?.role === 'user' ? contents : null;
}

const isBadKey = ({ status, reason }) => reason === 'API_KEY_INVALID' || status === 401 || status === 403;

function toErrorResponse(failure) {
    if (isBadKey(failure)) return fail(500, 'GEMINI API KEY REJECTED. CHECK GEMINI_API_KEY.');
    if (failure.status === 429) return fail(429, 'GEMINI QUOTA EXCEEDED. TRY AGAIN LATER.');
    if (failure.status === 503) return fail(503, 'GEMINI IS OVERLOADED. TRY AGAIN IN A MOMENT.');
    if (failure.status === 504) return fail(504, 'GEMINI TOOK TOO LONG TO RESPOND.');
    return fail(502, 'GEMINI REQUEST FAILED.');
}

// Returns { data } on success or { status, reason, message } on failure.
async function askGemini(model, contents, apiKey) {
    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify({ contents }),
                signal: AbortSignal.timeout(TIMEOUT_MS)
            }
        );
        const data = await response.json();
        if (response.ok) return { data };

        return {
            status: response.status,
            reason: data.error?.details?.find((detail) => detail.reason)?.reason,
            message: data.error?.message
        };
    } catch (error) {
        return { status: error.name === 'TimeoutError' ? 504 : 502, message: String(error) };
    }
}

function toReply(model, data) {
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
        .filter((part) => part.text && !part.thought)
        .map((part) => part.text)
        .join('');

    if (text) return Response.json({ text, model });
    console.error(model, 'returned no text', candidate?.finishReason, data.promptFeedback?.blockReason);
    return fail(502, 'GEMINI RETURNED NO TEXT. TRY REPHRASING YOUR PROMPT.');
}

export async function POST(request) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return fail(500, 'GEMINI_API_KEY IS NOT CONFIGURED ON THE SERVER.');

    const body = await request.json().catch(() => null);
    const contents = toContents(body?.messages);
    if (!contents) return fail(400, 'INVALID MESSAGE FORMAT.');

    const chars = contents.reduce((total, { parts }) => total + parts[0].text.length, 0);
    if (chars > MAX_CHARS) return fail(413, 'CONVERSATION TOO LONG. PRESS CLEAR AND TRY AGAIN.');

    const ready = MODELS.filter((model) => Date.now() >= (coolingUntil.get(model) ?? 0));
    let failure;

    for (const model of ready.length ? ready : MODELS) {
        const started = Date.now();
        const result = await askGemini(model, contents, apiKey);
        if (result.data) return toReply(model, result.data);

        failure = result;
        console.error(model, 'failed in', Date.now() - started, 'ms:', failure.status, failure.reason ?? '', failure.message);
        // A rejected key or a malformed request fails the same way on every model.
        if (isBadKey(failure) || failure.status === 400) break;
        coolingUntil.set(model, Date.now() + COOLDOWN_MS);
    }

    return toErrorResponse(failure);
}
