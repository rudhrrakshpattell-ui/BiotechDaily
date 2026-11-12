// GET /api/drugs?q=<name> -> a plain-language explainer for one medicine (see server/drugs.js).
import { getDrug } from '../server/drugs.js';
import { json, params } from '../server/http.js';

export async function GET(request) {
  const q = (params(request).q ?? '').trim();
  if (q.length < 2 || q.length > 60) return json({ error: 'Type a medicine name (2 to 60 letters).' }, { status: 400, maxAge: 60 });
  try {
    // A day at the CDN: labels change rarely, and each new name may cost a Claude call.
    return json(await getDrug(q), { maxAge: 86400 });
  } catch (err) {
    console.error(err);
    return json({ error: 'The drug database didn’t answer. Try again in a minute.' }, { status: 502, maxAge: 0 });
  }
}
