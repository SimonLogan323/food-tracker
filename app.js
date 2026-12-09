import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = (id) => document.getElementById(id);

let day = startOfDay(new Date());
let reviewItems = []; // [{ name, grams, matches: [...], choice: index }]

// ---------- helpers ----------
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function status(msg, isError = false) { const el = $("status"); el.textContent = msg; el.classList.toggle("error", isError); }

function scale(per100, grams) {
  const f = grams / 100;
  return {
    calories: per100.calories * f,
    protein_g: per100.protein_g * f,
    fat_g: per100.fat_g * f,
    carbs_g: per100.carbs_g * f,
  };
}

function guessMeal() {
  const h = new Date().getHours();
  if (h < 11) return "breakfast";
  if (h < 15) return "lunch";
  if (h >= 17 && h < 22) return "dinner";
  return "snack";
}

// ---------- auth ----------
async function showForSession(session) {
  $("auth").hidden = !!session;
  $("app").hidden = !session;
  if (session) await loadDay();
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("auth-msg").textContent = "Signing in…";
  const { error } = await sb.auth.signInWithPassword({ email: $("auth-email").value, password: $("auth-password").value });
  $("auth-msg").textContent = error ? error.message : "";
});

$("signup-btn").addEventListener("click", async () => {
  const email = $("auth-email").value, password = $("auth-password").value;
  if (!email || password.length < 8) { $("auth-msg").textContent = "Enter an email and a password of at least 8 characters."; return; }
  const { data, error } = await sb.auth.signUp({ email, password });
  $("auth-msg").textContent = error ? error.message
    : data.session ? "" : "Check your email to confirm, then come back and sign in.";
});

$("link-btn").addEventListener("click", async () => {
  const email = $("auth-email").value;
  if (!email) { $("auth-msg").textContent = "Type your email first."; return; }
  const { error } = await sb.auth.signInWithOtp({
    email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
  });
  $("auth-msg").textContent = error ? error.message
    : "Check your email and open the link on this device and in this browser.";
});

$("sign-out").addEventListener("click", () => sb.auth.signOut());

// Set or change the password (also shown after a password-reset link).
$("open-password").addEventListener("click", () => { $("password-box").hidden = false; $("new-password").focus(); });
$("password-cancel").addEventListener("click", () => { $("password-box").hidden = true; });
$("password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await sb.auth.updateUser({ password: $("new-password").value });
  if (error) return status(error.message, true);
  $("new-password").value = "";
  $("password-box").hidden = true;
  status("Password saved. Use it to sign in on your other devices.");
});

let shown = false;
sb.auth.onAuthStateChange((evt, session) => {
  if (evt === "PASSWORD_RECOVERY") $("password-box").hidden = false;
  // Only redraw when signed-in state changes, not on every token refresh.
  if (evt === "INITIAL_SESSION" || evt === "SIGNED_IN" || evt === "SIGNED_OUT") {
    if (evt === "SIGNED_IN" && shown) return;
    shown = !!session;
    // Don't await inside the callback: supabase-js warns against it.
    setTimeout(() => showForSession(session), 0);
  }
});

// ---------- day view ----------
$("prev-day").addEventListener("click", () => { day = addDays(day, -1); loadDay(); });
$("next-day").addEventListener("click", () => { if (day < startOfDay(new Date())) { day = addDays(day, 1); loadDay(); } });

async function loadDay() {
  const today = startOfDay(new Date());
  const diff = Math.round((today - day) / 86400000);
  $("day-label").textContent = diff === 0 ? "Today" : diff === 1 ? "Yesterday"
    : day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  $("next-day").disabled = diff === 0;

  const { data, error } = await sb.from("food_entries")
    .select("*")
    .gte("eaten_at", day.toISOString())
    .lt("eaten_at", addDays(day, 1).toISOString())
    .order("eaten_at");
  if (error) return status(error.message, true);
  renderDay(data);
}

function renderDay(rows) {
  const t = rows.reduce((a, r) => ({
    calories: a.calories + +r.calories, protein_g: a.protein_g + +r.protein_g,
    fat_g: a.fat_g + +r.fat_g, carbs_g: a.carbs_g + +r.carbs_g,
  }), { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 });
  $("t-cal").textContent = r0(t.calories);
  $("t-protein").textContent = r0(t.protein_g);
  $("t-fat").textContent = r0(t.fat_g);
  $("t-carbs").textContent = r0(t.carbs_g);

  const meals = ["breakfast", "lunch", "dinner", "snack"];
  $("entries").innerHTML = rows.length === 0
    ? `<p class="empty">Nothing logged yet. Tap “Snap food” to start.</p>`
    : meals.filter((m) => rows.some((r) => r.meal === m)).map((m) => `
      <div class="card meal">
        <h3>${m[0].toUpperCase() + m.slice(1)}</h3>
        ${rows.filter((r) => r.meal === m).map((r) => `
          <div class="entry">
            <div><b>${esc(r.name)}</b><small>${r0(r.grams)} g · P ${r0(r.protein_g)} · F ${r0(r.fat_g)} · C ${r0(r.carbs_g)}</small></div>
            <div class="right"><b>${r0(r.calories)}</b><small>kcal</small>
              <button class="icon del" data-id="${r.id}" aria-label="Delete">✕</button></div>
          </div>`).join("")}
      </div>`).join("");
}

$("entries").addEventListener("click", async (e) => {
  const btn = e.target.closest(".del");
  if (!btn) return;
  const { error } = await sb.from("food_entries").delete().eq("id", btn.dataset.id);
  if (error) return status(error.message, true);
  loadDay();
});

// ---------- photo ----------
async function resizeToJpeg(file, max = 1024) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
}

$("photo").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  status("Looking at your food…");
  try {
    const image = await resizeToJpeg(file);
    const { data, error } = await sb.functions.invoke("analyze-food", { body: { image, mime: "image/jpeg" } });
    if (error) throw error;
    if (data.error) throw new Error(data.error);
    if (!data.items.length) return status("I couldn't spot any food in that photo. Try again or use Search.", true);
    status("");
    openReview(data.items.map((it) => ({ ...it, choice: 0 })));
  } catch (err) {
    status(`Couldn't analyze the photo: ${err.message}`, true);
  }
});

// ---------- review ----------
function openReview(items) {
  reviewItems = items;
  $("review-meal").value = guessMeal();
  renderReview();
  $("review").hidden = false;
  $("search-box").hidden = true;
  $("review").scrollIntoView({ behavior: "smooth" });
}

function renderReview() {
  $("review-items").innerHTML = reviewItems.map((it, i) => {
    const m = it.matches[it.choice];
    const n = m ? scale(m.per100g, it.grams) : null;
    return `
      <div class="review-item" data-i="${i}">
        <div class="row">
          <b class="grow">${esc(it.name)}</b>
          <button class="icon rm" aria-label="Remove">✕</button>
        </div>
        ${it.matches.length ? `
          <select class="match">
            ${it.matches.map((mm, j) => `<option value="${j}" ${j === it.choice ? "selected" : ""}>${esc(mm.description)}</option>`).join("")}
          </select>` : `<p class="error">No USDA match for “${esc(it.query ?? it.name)}”. Remove it or use Search.</p>`}
        <div class="row">
          <label class="grams">Grams <input type="number" inputmode="decimal" min="0" class="g" value="${it.grams}"></label>
          ${n ? `<span class="nums">${r0(n.calories)} kcal · P ${r1(n.protein_g)} · F ${r1(n.fat_g)} · C ${r1(n.carbs_g)}</span>` : ""}
        </div>
      </div>`;
  }).join("");
}

$("review-items").addEventListener("input", (e) => {
  const box = e.target.closest(".review-item"); if (!box) return;
  const it = reviewItems[+box.dataset.i];
  if (e.target.classList.contains("g")) it.grams = Math.max(0, +e.target.value || 0);
  if (e.target.classList.contains("match")) it.choice = +e.target.value;
  const m = it.matches[it.choice];
  const nums = box.querySelector(".nums");
  if (m && nums) { const n = scale(m.per100g, it.grams); nums.textContent = `${r0(n.calories)} kcal · P ${r1(n.protein_g)} · F ${r1(n.fat_g)} · C ${r1(n.carbs_g)}`; }
});
$("review-items").addEventListener("change", (e) => { if (e.target.classList.contains("match")) renderReview(); });
$("review-items").addEventListener("click", (e) => {
  if (!e.target.closest(".rm")) return;
  reviewItems.splice(+e.target.closest(".review-item").dataset.i, 1);
  if (!reviewItems.length) $("review").hidden = true; else renderReview();
});

$("review-cancel").addEventListener("click", () => { $("review").hidden = true; reviewItems = []; });

$("review-save").addEventListener("click", async () => {
  const meal = $("review-meal").value;
  // Log to the day being viewed; use the current time if it's today, noon otherwise.
  const isToday = +day === +startOfDay(new Date());
  const eatenAt = isToday ? new Date() : new Date(+day + 12 * 3600000);
  const rows = reviewItems.filter((it) => it.matches[it.choice] && it.grams > 0).map((it) => {
    const m = it.matches[it.choice];
    const n = scale(m.per100g, it.grams);
    return {
      eaten_at: eatenAt.toISOString(), meal, name: it.name, grams: it.grams, fdc_id: m.fdc_id,
      calories: r1(n.calories), protein_g: r1(n.protein_g), fat_g: r1(n.fat_g), carbs_g: r1(n.carbs_g),
    };
  });
  if (!rows.length) return status("Nothing to log.", true);
  const { error } = await sb.from("food_entries").insert(rows);
  if (error) return status(error.message, true);
  $("review").hidden = true; reviewItems = [];
  status(`Logged ${rows.length} item${rows.length > 1 ? "s" : ""}.`);
  loadDay();
});

// ---------- manual search ----------
$("open-search").addEventListener("click", () => { $("search-box").hidden = false; $("review").hidden = true; $("search-q").focus(); });
$("search-close").addEventListener("click", () => { $("search-box").hidden = true; });

let lastMatches = [];
$("search-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("search-results").innerHTML = `<p class="hint">Searching…</p>`;
  const { data, error } = await sb.functions.invoke("analyze-food", { body: { query: $("search-q").value } });
  if (error || data.error) { $("search-results").innerHTML = `<p class="error">${esc(error?.message ?? data.error)}</p>`; return; }
  lastMatches = data.matches;
  $("search-results").innerHTML = lastMatches.length
    ? lastMatches.map((m, i) => `<button class="result" data-i="${i}">${esc(m.description)}<small>${r0(m.per100g.calories)} kcal / 100 g</small></button>`).join("")
    : `<p class="hint">No matches. Try a simpler word.</p>`;
});

$("search-results").addEventListener("click", (e) => {
  const b = e.target.closest(".result"); if (!b) return;
  const m = lastMatches[+b.dataset.i];
  const name = m.description.split(",")[0];
  openReview([{ name, grams: 100, matches: [m, ...lastMatches.filter((x) => x !== m)], choice: 0 }]);
});

// ---------- start ----------
// onAuthStateChange above also fires once on load with the saved session.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
