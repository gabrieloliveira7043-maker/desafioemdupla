// Servidor de lembretes: roda no GitHub Actions a cada ~10 min.
// Lê cada dupla no Firestore e manda push (água, refeições, preparo, compras) para os aparelhos cadastrados.
import { readFileSync } from "node:fs";
import { Firestore } from "@google-cloud/firestore";
import { GoogleAuth } from "google-auth-library";

// Credencial: login sem chave do GitHub (GOOGLE_APPLICATION_CREDENTIALS criado pelo google-github-actions/auth)
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) { console.log("Sem credencial do Google: nada a fazer."); process.exit(0); }
const PROJECT = "desafio-em-dupla";
const db = new Firestore({ projectId: PROJECT });
const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
let ACCESS = null;
async function sendPush(token, ev) {
  if (!ACCESS) ACCESS = await auth.getAccessToken();
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, {
    method: "POST", headers: { Authorization: "Bearer " + ACCESS, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token, notification: { title: ev.title, body: ev.body },
      webpush: { notification: { icon: SITE + "icon.svg", badge: SITE + "icon.svg", tag: ev.tag, renotify: true }, fcm_options: { link: SITE + "#hoje" } } } })
  });
  if (r.ok) return { ok: true };
  const t = await r.text(); return { ok: false, dead: r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(t), erro: r.status + " " + t.slice(0, 200) };
}
const SITE = process.env.SITE_URL || "https://crm.huven.com.br/desafioemdupla/";

// Cardápio e preparo lidos do próprio app (uma fonte só)
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
let D = [], PREP = [];
try {
  D = html.split("const D=`")[1].split("`.split")[0].split("\n").map(l => {
    const [a, b, c] = l.split(";"); return { ca: a.split("|"), b, t: c.split("|") };
  });
} catch (e) { console.warn("sem cardápio", e.message); }
try { PREP = JSON.parse(html.split("const PREP=")[1].split("];")[0] + "]"); } catch (e) { console.warn("sem preparo", e.message); }

const PH = [[1,7,"300 a 500 ml"],[8,14,"300 a 500 ml"],[15,21,"300 a 500 ml"],[22,35,"500 ml"],[36,49,"700 ml a 1 L"],[50,63,"700 ml a 1 L"]];
const phaseOf = d => PH.findIndex(p => d >= p[0] && d <= p[1]) + 1;
const SLOTN = { ritual: "Ao acordar", cafe: "Café da manhã", lmanha: "Lanche da manhã", almoco: "Almoço", ltarde: "Lanche da tarde", ltarde2: "Lanche da tarde 2", jantar: "Jantar", ceia: "Ceia" };
const ORDER = f => ["ritual", "cafe", "lmanha", "almoco", "ltarde"].concat(f === 5 ? ["ltarde2"] : []).concat(["jantar", "ceia"]);
const DEF = { ritual: "06:30", cafe: "07:30", lmanha: "10:00", almoco: "12:30", ltarde: "16:00", ltarde2: "17:30", jantar: "19:00", ceia: "21:30", aguaInicio: "08:00", aguaFim: "21:00", aguaCada: 60, preparo: "19:00", on: { agua: true, refeicoes: true, preparo: true } };
const hm = s => { const m = String(s || "").match(/^(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
function spNow() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, min: (+g("hour")) * 60 + (+g("minute")) };
}
function sug(d, s) {
  const x = D[d - 1]; if (!x) return null; const f = phaseOf(d);
  if (s === "cafe") return x.ca[0]; if (s === "lmanha") return x.ca[1]; if (s === "almoco") return x.b;
  const k = f === 5 ? ["ltarde", "ltarde2", "jantar", "ceia"] : ["ltarde", "jantar", "ceia"];
  const i = k.indexOf(s); return i >= 0 ? x.t[i] : null;
}
const L = n => (n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function events(cfg, d, doc, goal, from, to) {
  const f = phaseOf(d), m = doc.m || {}, w = doc.w || 0, out = [], inW = t => t != null && t > from && t <= to;
  if (cfg.on.refeicoes) for (const s of ORDER(f)) if (inW(hm(cfg[s])) && !m[s]) {
    out.push(s === "ritual"
      ? { tag: "ritual", title: "Bom dia! Água + shot", body: `Beba ${PH[f - 1][2]} de água e tome o shot. Dia ${d} · Fase ${f}.` }
      : { tag: "ref-" + s, title: `${SLOTN[s]} · dia ${d}`, body: sug(d, s) ? `Sugestão de hoje: ${sug(d, s)}. Toque para responder se fez.` : "Toque para responder se fez." });
  }
  if (cfg.on.agua && w < goal) {
    const a = hm(cfg.aguaInicio), b = hm(cfg.aguaFim), step = Math.max(15, +cfg.aguaCada || 60); let hit = null;
    for (let t = a; t != null && b != null && t <= b; t += step) if (inW(t)) hit = t;
    if (hit != null) {
      // Quanto beber agora: o que falta dividido pelos avisos que ainda restam hoje (contando este), em múltiplos de 50 ml
      const falta = goal - w, rest = Math.floor((b - hit) / step) + 1, ml = Math.min(falta, Math.max(50, Math.ceil(falta / rest / 50) * 50));
      out.push({ tag: "agua", ml, d, title: `Beba ${ml} ml de água agora`, body: `Faltam ${L(falta)} L para a meta de ${L(goal)} L. Você já tomou ${L(w)} L hoje.` });
    }
  }
  if (cfg.on.preparo && inW(hm(cfg.preparo))) {
    const wk = Math.ceil(d / 7), r = (d - 1) % 7;
    if (d === 1) out.push({ tag: "prep", title: "Preparo 1 da semana 1", body: "Separe e cozinhe as bases dos dias 1 a 3. A lista está em Lista → Por semana." });
    if (d % 7 === 0 && d < 63 && PREP[wk]) out.push({ tag: "prep", title: `Amanhã começa a semana ${wk + 1}`, body: `Faça o Preparo 1 hoje: ${PREP[wk][0]}.` });
    if (r === 2 && PREP[wk - 1]) out.push({ tag: "prep", title: `Preparo 2 da semana ${wk}`, body: `Prepare as bases dos dias ${d + 1} a ${d + 4}: ${PREP[wk - 1][1]}.` });
    if (d === 28 || d === 58) out.push({ tag: "compras", title: "Compra do mês chegando", body: `Daqui a 2 dias começa o ${d === 28 ? "mês 2" : "período final"}. Veja a lista em Lista → Compra do mês.` });
  }
  return out;
}

const now = spNow(), nowMs = Date.now();
// Correção única: religa aparelhos do espaço fixo que uma versão anterior desta junção desligou por engano
// (desligados sem motivo e cadastrados antes de 30/11/2026 05:00 UTC; quem desliga pelo app fica com "desligado")
{
  const fx = await db.collection("duplas").doc("dupla-qbrt-hjcf-89fy").collection("avisos").get();
  for (const d of fx.docs) {
    const x = d.data();
    if (x.token && x.ativo === false && !x.motivo && !x.desligado && (x.criado || 0) < Date.parse("2026-11-30T05:00:00Z")) {
      await d.ref.update({ ativo: true }); console.log("aparelho religado:", x.pessoa);
    }
  }
}

const avisos = await db.collectionGroup("avisos").get();
const duplas = new Map();
avisos.forEach(doc => {
  const code = doc.ref.parent.parent?.id; if (!code) return;
  if (!duplas.has(code)) duplas.set(code, { tokens: [], state: null });
  const x = doc.data();
  if (doc.id === "_servidor") duplas.get(code).state = x;
  else if (x.ativo && x.token && x.pessoa) duplas.get(code).tokens.push({ id: doc.id, ...x });
});

// Junta no espaço fixo da dupla os dados gravados por versões antigas do app (código aleatório).
// Copia só o que ainda não existe no espaço fixo e passa os aparelhos para lá.
const FIXA = "dupla-qbrt-hjcf-89fy";
for (const [code, info] of [...duplas]) {
  if (code === FIXA || code.startsWith("teste-")) continue;
  const de = db.collection("duplas").doc(code), para = db.collection("duplas").doc(FIXA);
  let copiados = 0;
  for (const col of ["dias", "perfil", "progresso", "compras", "fotos", "avisos"]) {
    const snap = await de.collection(col).get();
    for (const d of snap.docs) {
      if (d.id === "_servidor") continue;
      const alvo = para.collection(col).doc(d.id);
      if (col === "avisos") {
        // só aparelhos ainda ativos, e sem sobrescrever o que já está no espaço fixo
        if (!d.data().ativo) continue;
        if (!(await alvo.get()).exists) { await alvo.set(d.data()); copiados++; }
        await d.ref.update({ ativo: false, motivo: "movido" });
        continue;
      }
      if (!(await alvo.get()).exists) { await alvo.set(d.data()); copiados++; }
    }
  }
  if (copiados) console.log(`juntado ${code.slice(0, 10)}… → espaço fixo: ${copiados} documentos`);
  if (!duplas.has(FIXA)) duplas.set(FIXA, { tokens: [], state: null });
  duplas.get(FIXA).tokens.push(...info.tokens);
  duplas.delete(code);
}

let sent = 0;
// Modo teste (disparo manual): manda um aviso para todos os aparelhos ativos e termina
async function guardaEtapas(base, pessoa, d, evs) {
  const itens = {};
  for (const ev of evs) if (ev.tag !== "agua") itens[ev.tag] = { t: nowMs, d, title: ev.title, respondido: false };
  if (Object.keys(itens).length) await base.collection("avisos").doc("etapas-" + pessoa).set({ itens }, { merge: true });
}
const TIPO = process.env.TESTE || "";
if (TIPO.startsWith("refeicao")) {
  // Teste de refeição: manda o lembrete da próxima refeição ainda não marcada e deixa a pergunta pronta no app
  const so = TIPO.split(":")[1] || "";
  for (const [code, info] of duplas) {
    const base = db.collection("duplas").doc(code);
    const conc = ((await base.collection("progresso").doc("geral").get()).data() || {}).concluidos || {};
    let d = 1; while (d < 63 && conc[d]) d++;
    for (const pessoa of [...new Set(info.tokens.map(t => t.pessoa))].filter(p => !so || p === so)) {
      const m = ((await base.collection("dias").doc(`d${d}-${pessoa}`).get()).data() || {}).m || {};
      const s = ORDER(phaseOf(d)).find(x => x !== "ritual" && !m[x]) || "almoco";
      const ev = { tag: "ref-" + s, title: `${SLOTN[s]} · dia ${d}`, body: sug(d, s) ? `Sugestão de hoje: ${sug(d, s)}. Toque para responder se fez.` : "Toque para responder se fez." };
      await guardaEtapas(base, pessoa, d, [ev]);
      for (const t of info.tokens.filter(t => t.pessoa === pessoa)) { const r = await sendPush(t.token, ev); if (r.ok) sent++; else console.warn("falha no envio:", r.erro); }
      console.log(`TESTE REFEIÇÃO · ${pessoa} · dia ${d} · ${SLOTN[s]}`);
    }
  }
  console.log(`TESTE REFEIÇÃO · enviados: ${sent}`);
  process.exit(0);
}
if (TIPO.startsWith("agua")) {
  // Teste da água: manda um lembrete de água real (com a quantidade calculada) e deixa a pergunta pronta no app
  const so = TIPO.split(":")[1] || "";
  for (const [code, info] of duplas) {
    const base = db.collection("duplas").doc(code);
    const conc = ((await base.collection("progresso").doc("geral").get()).data() || {}).concluidos || {};
    let d = 1; while (d < 63 && conc[d]) d++;
    for (const pessoa of [...new Set(info.tokens.map(t => t.pessoa))].filter(p => !so || p === so)) {
      const prof = (await base.collection("perfil").doc(pessoa).get()).data() || {};
      const cfg = { ...DEF, ...(prof.lembretes || {}) }, goal = prof.aguaMeta || 4000;
      const w = ((await base.collection("dias").doc(`d${d}-${pessoa}`).get()).data() || {}).w || 0;
      const a = hm(cfg.aguaInicio), b = hm(cfg.aguaFim), step = Math.max(15, +cfg.aguaCada || 60);
      const rest = Math.max(1, Math.floor((b - Math.max(a, now.min)) / step) + 1), falta = Math.max(50, goal - w);
      const ml = Math.min(falta, Math.max(50, Math.ceil(falta / rest / 50) * 50));
      const ev = { tag: "agua", title: `Beba ${ml} ml de água agora`, body: `Faltam ${L(goal - w)} L para a meta de ${L(goal)} L. Você já tomou ${L(w)} L hoje.` };
      await base.collection("avisos").doc("agua-" + pessoa).set({ t: nowMs, ml, d, respondido: false, teste: true });
      for (const t of info.tokens.filter(t => t.pessoa === pessoa)) { const r = await sendPush(t.token, ev); if (r.ok) sent++; else console.warn("falha no envio:", r.erro); }
      console.log(`TESTE ÁGUA · ${pessoa} · dia ${d} · beba ${ml} ml`);
    }
  }
  console.log(`TESTE ÁGUA · enviados: ${sent}`);
  process.exit(0);
}
if (TIPO === "atrasados") {
  // Reenvia os avisos de hoje que deveriam ter saído até agora e que ainda não foram feitos (refeição desmarcada etc.).
  // Água vai uma vez só, com a quantidade do último horário que passou.
  for (const [code, info] of duplas) {
    const base = db.collection("duplas").doc(code);
    const [prog, perf] = await Promise.all([base.collection("progresso").doc("geral").get(), base.collection("perfil").get()]);
    const conc = (prog.data() || {}).concluidos || {}; let d = 1; while (d < 63 && conc[d]) d++;
    const perfil = {}; perf.forEach(p => { perfil[p.id] = p.data(); });
    for (const pessoa of [...new Set(info.tokens.map(t => t.pessoa))]) {
      const prof = perfil[pessoa] || {}, c = prof.lembretes || {};
      const cfg = { ...DEF, ...c, on: { ...DEF.on, ...(c.on || {}) } };
      const day = await base.collection("dias").doc(`d${d}-${pessoa}`).get();
      const evs = events(cfg, d, day.data() || {}, prof.aguaMeta || 4000, -1, now.min);
      const ag = evs.find(e => e.tag === "agua");
      if (ag) await base.collection("avisos").doc("agua-" + pessoa).set({ t: nowMs, ml: ag.ml, d: ag.d, respondido: false });
      await guardaEtapas(base, pessoa, d, evs);
      for (const ev of evs) for (const t of info.tokens.filter(t => t.pessoa === pessoa)) {
        const r = await sendPush(t.token, ev); if (r.ok) sent++; else console.warn("falha no envio:", r.erro);
      }
      console.log(`ATRASADOS · ${pessoa} · dia ${d} · ${evs.map(e => e.title).join(" | ") || "nada pendente"}`);
    }
  }
  console.log(`ATRASADOS · enviados: ${sent}`);
  process.exit(0);
}
if (TIPO === "true" || TIPO === "simples") {
  let n = 0;
  for (const [code, info] of duplas) {
    const b = db.collection("duplas").doc(code);
    const [dias, perf] = await Promise.all([b.collection("dias").get(), b.collection("perfil").get()]);
    console.log(`dupla ${code.slice(0, 10)}… · dias marcados: ${dias.size} · perfis: ${perf.docs.map(d => d.id).join(",") || "-"} · aparelhos: ${info.tokens.map(t => t.pessoa).join(",") || "-"}`);
  }
  for (const [code, info] of duplas) for (const t of info.tokens) {
    n++;
    const r = await sendPush(t.token, { tag: "teste", title: "Teste de notificação ✅", body: `Está funcionando! Os lembretes vão chegar aqui (${t.pessoa}).` });
    if (r.ok) sent++;
    else { console.warn("falha no envio:", r.erro); if (r.dead) await db.collection("duplas").doc(code).collection("avisos").doc(t.id).update({ ativo: false }).catch(() => {}); }
  }
  console.log(`TESTE · aparelhos ativos: ${n} · enviados: ${sent}`);
  process.exit(0);
}
for (const [code, info] of duplas) {
  const base = db.collection("duplas").doc(code);
  let from = now.min - 15;
  if (info.state?.ultimo && info.state.date === now.date) from = Math.max(info.state.min, now.min - 30);
  if (info.tokens.length && now.min > from) {
    const [prog, perf] = await Promise.all([base.collection("progresso").doc("geral").get(), base.collection("perfil").get()]);
    const conc = (prog.data() || {}).concluidos || {}; let d = 1; while (d < 63 && conc[d]) d++;
    const perfil = {}; perf.forEach(p => { perfil[p.id] = p.data(); });
    for (const pessoa of [...new Set(info.tokens.map(t => t.pessoa))]) {
      const prof = perfil[pessoa] || {}, c = prof.lembretes || {};
      const cfg = { ...DEF, ...c, on: { ...DEF.on, ...(c.on || {}) } };
      const day = await base.collection("dias").doc(`d${d}-${pessoa}`).get();
      const evs = events(cfg, d, day.data() || {}, prof.aguaMeta || 4000, from, now.min);
      const toks = info.tokens.filter(t => t.pessoa === pessoa);
      // Guarda o lembrete de água para o app perguntar "Você bebeu X ml?" quando a pessoa abrir
      const ag = evs.find(e => e.tag === "agua");
      if (ag) await base.collection("avisos").doc("agua-" + pessoa).set({ t: nowMs, ml: ag.ml, d: ag.d, respondido: false });
      // As outras etapas (refeições, shot, preparo, compras) viram perguntas de Sim/Não no app
      await guardaEtapas(base, pessoa, d, evs);
      for (const ev of evs) for (const t of toks) {
        const r = await sendPush(t.token, ev);
        if (r.ok) sent++;
        else { console.warn("falha no envio:", r.erro); if (r.dead) await base.collection("avisos").doc(t.id).update({ ativo: false, motivo: "morto" }).catch(() => {}); }
      }
    }
  }
  await base.collection("avisos").doc("_servidor").set({ ultimo: nowMs, date: now.date, min: now.min });
}
console.log(`Duplas: ${duplas.size} · avisos enviados: ${sent} · ${now.date} ${Math.floor(now.min / 60)}:${String(now.min % 60).padStart(2, "0")}`);
process.exit(0);
