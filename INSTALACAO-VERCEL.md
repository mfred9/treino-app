# 🚀 GUIA DE INSTALAÇÃO — VERCEL

**Para usar em paralelo com o Netlify**

---

## 📋 PRÉ-REQUISITOS

- ✅ Já tens o projeto no GitHub (do Netlify)
- ✅ Já tens as chaves API (Intervals.icu, Google, MyWhoosh)
- ✅ Conta no Vercel (grátis) — https://vercel.com/signup

---

## 🔑 DIFERENÇAS VERCEL vs NETLIFY

| | Netlify | Vercel |
|---|---|---|
| Funções | `netlify/functions/` | `api/` |
| Config | `netlify.toml` | `vercel.json` |
| Timeout | 26s | 30s ✅ |
| Deploy | Automático via GitHub | Automático via GitHub |
| Domínio grátis | `xxx.netlify.app` | `xxx.vercel.app` |

---

## 🚀 PASSO A PASSO

### 1️⃣ CRIAR CONTA NO VERCEL

1. Vai a https://vercel.com/signup
2. Clica **"Continue with GitHub"**
3. Autoriza o acesso
4. ✅ Conta criada!

---

### 2️⃣ IMPORTAR O PROJECTO

1. No painel do Vercel, clica **"Add New Project"**
2. Clica **"Import Git Repository"**
3. Selecciona o repositório **"treino-app"**
4. Configuração:
   - **Framework Preset:** Other
   - **Root Directory:** `.` (ponto — deixar como está)
   - **Build Command:** (deixar vazio)
   - **Output Directory:** `.` (ponto)
5. **NÃO** cliques Deploy ainda — primeiro configura as variáveis!

---

### 3️⃣ CONFIGURAR VARIÁVEIS DE AMBIENTE

Ainda na página de configuração, clica em **"Environment Variables"** e adiciona:

| Name | Value |
|------|-------|
| `INTERVALS_API_KEY` | A tua chave do Intervals.icu |
| `GOOGLE_API_KEY` | A tua chave do Google Gemini |
| `MYWHOOSH_EMAIL` | O teu email do MyWhoosh |
| `MYWHOOSH_PASSWORD` | A tua password do MyWhoosh |
| `UPLOAD_SECRET` | `treino2026` (ou outra palavra-passe) |

⚠️ **IMPORTANTE:** O `UPLOAD_SECRET` tem de ser **igual** ao que tens no Netlify!

---

### 4️⃣ FAZER DEPLOY

1. Clica **"Deploy"**
2. Aguarda 1-2 minutos
3. ✅ Quando aparecer "Congratulations!" está online!
4. O teu link será: `https://treino-app-xxx.vercel.app`

---

### 5️⃣ TESTAR

1. Abre o link do Vercel
2. Introduz o FTP (ex: 240)
3. Selecciona duração
4. Clica **"Analisar e Sugerir Treinos"**
5. ✅ Deverás ver os 9 treinos!

---

## 🔄 ACTUALIZAÇÕES AUTOMÁTICAS

Sempre que fizeres push para o GitHub:
- ✅ Netlify faz redeploy automático
- ✅ Vercel faz redeploy automático

**Não precisas de fazer nada extra!**

---

## ⚙️ CONFIGURAR DOMÍNIO PERSONALIZADO (opcional)

Se tiveres um domínio próprio:

1. Vercel → Teu projecto → **Settings** → **Domains**
2. Clica **"Add Domain"**
3. Introduz o teu domínio (ex: `treino.frederico.pt`)
4. Segue as instruções para apontar o DNS

---

## 🆘 RESOLUÇÃO DE PROBLEMAS

### ❌ "Function timeout"
- Vercel gratuito tem 30s de timeout (mais que Netlify!)
- Se ainda assim falhar, verifica os logs em: Vercel → Projecto → Functions

### ❌ "Environment variable not found"
1. Vercel → Projecto → Settings → Environment Variables
2. Verifica se todas as 5 variáveis estão presentes
3. Faz novo deploy: Deployments → Redeploy

### ❌ Funções não encontradas (404)
1. Verifica se a pasta `api/` está no repositório GitHub
2. Verifica se o `vercel.json` está na raiz do projecto
3. Faz redeploy

### ❌ Erro de CORS
- Todas as funções já têm CORS configurado
- Se acontecer, verifica se estás a usar o URL correcto do Vercel

---

## 📊 COMO USAR OS DOIS EM PARALELO

Tanto o Netlify como o Vercel apontam para o **mesmo repositório GitHub**.

Quando fizeres alterações:
1. Fazes push para o GitHub (como sempre)
2. **Netlify** actualiza automaticamente
3. **Vercel** actualiza automaticamente

Podes usar qualquer um dos dois links — funcionam exactamente igual!

- Netlify: `https://treinofred2.netlify.app`
- Vercel: `https://treino-app-xxx.vercel.app`

---

## ✅ CHECKLIST FINAL

- [ ] Conta Vercel criada com GitHub
- [ ] Projecto importado
- [ ] 5 variáveis de ambiente configuradas
- [ ] Deploy feito com sucesso
- [ ] Testei a análise de treinos
- [ ] Testei o export .zwo
- [ ] Testei o upload para MyWhoosh

---

**Bons treinos! 🚴💪**
