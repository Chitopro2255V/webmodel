// POST /api/chat — forwards the conversation to Gemini, keeping the API key on the server.
// Env vars (Vercel → Settings → Environment Variables):
//   GEMINI_API_KEY  required
//   GEMINI_MODEL    optional, overrides the default model
const DEFAULT_MODEL = 'gemini-3.8-flash';
const MAX_MESSAGES = 20; // same window index.html keeps
const MAX_CHARS = 50_000;
const TIMEOUT_MS = 60_000;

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

function upstreamError(status, reason) {
    if (reason === 'API_KEY_INVALID' || status === 401 || status === 403) {
        return fail(500, 'GEMINI API KEY REJECTED. CHECK GEMINI_API_KEY.');
    }
    if (status === 429) return fail(429, 'GEMINI QUOTA EXCEEDED. TRY AGAIN LATER.');
    if (status === 503) return fail(503, 'GEMINI IS OVERLOADED. TRY AGAIN IN A MOMENT.');
    return fail(502, 'GEMINI REQUEST FAILED.');
}

export async function POST(request) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return fail(500, 'GEMINI_API_KEY IS NOT CONFIGURED ON THE SERVER.');

    const body = await request.json().catch(() => null);
    const contents = toContents(body?.messages);
    if (!contents) return fail(400, 'INVALID MESSAGE FORMAT.');

    const chars = contents.reduce((total, { parts }) => total + parts[0].text.length, 0);
    if (chars > MAX_CHARS) return fail(413, 'CONVERSATION TOO LONG. PRESS CLEAR AND TRY AGAIN.');

    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify({ contents }),
                signal: AbortSignal.timeout(TIMEOUT_MS)
            }
        );
        const data = await response.json().catch(() => null);

        if (!response.ok) {
            const reason = data?.error?.details?.find((detail) => detail.reason)?.reason;
            console.error('Gemini error', response.status, reason, data?.error?.message);
            return upstreamError(response.status, reason);
        }

        const candidate = data?.candidates?.[0];
        const text = (candidate?.content?.parts ?? [])
            .filter((part) => part.text && !part.thought)
            .map((part) => part.text)
            .join('');

        if (!text) {
            console.error('Gemini returned no text', candidate?.finishReason, data?.promptFeedback?.blockReason);
            return fail(502, 'GEMINI RETURNED NO TEXT. TRY REPHRASING YOUR PROMPT.');
        }
        return Response.json({ text });
    } catch (error) {
        console.error('Gemini request failed', error);
        return error.name === 'TimeoutError'
            ? fail(504, 'GEMINI TOOK TOO LONG TO RESPOND.')
            : fail(502, 'COULD NOT REACH GEMINI.');
    }
}
