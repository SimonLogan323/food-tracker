// Supabase Edge Function: analyze-food
//
// POST { image: "<base64 jpeg>", mime?: "image/jpeg" }
//   -> Gemini names each food and estimates grams, then each food is looked up
//      in USDA FoodData Central for calories, protein, fat and carbs per 100 g.
// POST { query: "banana" }
//   -> top USDA matches, for manual search and for fixing a wrong guess.
//
// Secrets (Supabase > Edge Functions > Secrets): GEMINI_API_KEY, USDA_API_KEY.
// Only signed-in users can call it.

import { withSupabase } from "jsr:@supabase/server@^1";

const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest";
const USDA_URL = "https://api.nal.usda.gov/fdc/v1/foods/search";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

type Per100 = { calories: number; protein_g: number; fat_g: number; carbs_g: number };
type UsdaMatch = { fdc_id: number; description: string; per100g: Per100 };

// USDA nutrient numbers: 208 energy kcal, 957/958 Atwater energy (Foundation foods),
// 203 protein, 204 total fat, 205 carbohydrate by difference.
function pick(nutrients: any[], numbers: string[]): number | null {
  for (const num of numbers) {
    const n = nutrients.find((x) => String(x.nutrientNumber) === num && (num !== "208" || x.unitName === "KCAL"));
    if (n && typeof n.value === "number") return n.value;
  }
  return null;
}

function toMatch(food: any): UsdaMatch | null {
  const ns = food.foodNutrients ?? [];
  const calories = pick(ns, ["208", "958", "957"]);
  if (calories === null) return null;
  return {
    fdc_id: food.fdcId,
    description: food.description,
    per100g: {
      calories,
      protein_g: pick(ns, ["203"]) ?? 0,
      fat_g: pick(ns, ["204"]) ?? 0,
      carbs_g: pick(ns, ["205"]) ?? 0,
    },
  };
}

async function usdaSearch(query: string, pageSize = 5): Promise<UsdaMatch[]> {
  const key = Deno.env.get("USDA_API_KEY");
  if (!key) throw new Error("USDA_API_KEY secret is not set");
  const url = new URL(USDA_URL);
  url.searchParams.set("query", query);
  url.searchParams.set("pageSize", String(pageSize));
  // Generic foods only: values are per 100 g. Branded foods use serving sizes.
  url.searchParams.set("dataType", "Foundation,SR Legacy,Survey (FNDDS)");
  url.searchParams.set("api_key", key);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`USDA search failed (${res.status})`);
  const data = await res.json();
  return (data.foods ?? []).map(toMatch).filter(Boolean) as UsdaMatch[];
}

const PROMPT = `Identify each distinct food or drink in this photo.
For each item give:
- name: a short friendly name (e.g. "grilled chicken breast")
- usda_query: a generic search phrase for the USDA FoodData Central database, like "chicken breast, grilled" or "rice, white, cooked"
- grams: your best estimate of the edible portion shown, in grams
List mixed dishes by their main components when they are clearly separable.
If nothing edible is visible, return an empty list.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    foods: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          usda_query: { type: "STRING" },
          grams: { type: "NUMBER" },
        },
        required: ["name", "usda_query", "grams"],
      },
    },
  },
  required: ["foods"],
};

async function identify(imageB64: string, mime: string) {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) throw new Error("GEMINI_API_KEY secret is not set");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mime, data: imageB64 } }, { text: PROMPT }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA },
      }),
    },
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message ?? `Gemini failed (${res.status})`);
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{"foods":[]}';
  return (JSON.parse(text).foods ?? []) as { name: string; usda_query: string; grams: number }[];
}

// Only signed-in users (a valid user JWT) get through.
const handler = withSupabase({ auth: "user" }, async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const body = await req.json();

    if (typeof body.query === "string") {
      const q = body.query.trim().slice(0, 100);
      if (!q) return json({ matches: [] });
      return json({ matches: await usdaSearch(q, 8) });
    }

    if (typeof body.image === "string") {
      if (body.image.length > 8_000_000) return json({ error: "Image too large" }, 413);
      const foods = await identify(body.image, body.mime ?? "image/jpeg");
      const items = await Promise.all(
        foods.slice(0, 10).map(async (f) => {
          const matches = await usdaSearch(f.usda_query, 5).catch(() => []);
          return { name: f.name, grams: Math.round(f.grams), query: f.usda_query, matches };
        }),
      );
      return json({ items });
    }

    return json({ error: "Send { image } or { query }" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

// Answer CORS preflight ourselves and add CORS headers to every response,
// including auth rejections, so the browser can read the error.
export default {
  fetch: async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    const res = await handler(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
};
