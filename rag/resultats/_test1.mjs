import OpenAI from 'openai';
import fs from 'fs';
for (const nom of ['.env.local', '.env']) { if (!fs.existsSync(nom)) continue; for (const l of fs.readFileSync(nom,'utf-8').split('\n')) { const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]]=m[2].replace(/^["']|["']$/g,''); } }
const o = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
for (const model of ['gpt-5.6-terra','gpt-6.1-terra','gpt-6.2-sol']) {
  const d = Date.now();
  try { const r = await o.responses.create({ model, input: 'Dis bonjour.', reasoning: { effort: 'low' } }); console.log(model, 'OK', Date.now()-d, 'ms', JSON.stringify(r.usage)); }
  catch (e) { console.log(model, 'ERR', e.status, e.message.slice(0,200)); }
}
