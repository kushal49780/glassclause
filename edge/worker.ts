/**
 * GlassClause — Module M1: Stateless Zero-KV Cloudflare Worker Edge Proxy
 * Owner: Kushal (Team Leader)
 * Guarantees: Zero KV/D1/R2 chat persistence; forwards only pre-masked text in RAM.
 */

export interface Env {
  GROQ_API_KEY: string;
  ALLOWED_ORIGIN?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsHeaders = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    try {
      const { sanitizedText } = (await request.json()) as { sanitizedText?: string };
      if (!sanitizedText || sanitizedText.trim().length < 4) {
        return new Response(JSON.stringify({ error: 'Empty sanitizedText' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Stateless pass-through to LLM JSON mode (zero storage on edge)
      const llmRes = await fetch('https://groq.com', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'llama-3.1-8b-instant',
          response_format: { type: 'json_object' },
          temperature: 0,
          messages: [
            {
              role: 'system',
              content:
                'Extract project scope strictly from verbatim quotes into JSON keys: confirmed, excluded, unclear, tbc. Never invent unstated numbers.',
            },
            { role: 'user', content: sanitizedText },
          ],
        }),
      });

      const data = await llmRes.json();
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch {
      return new Response(JSON.stringify({ error: 'Edge proxy processing failed' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },
};
