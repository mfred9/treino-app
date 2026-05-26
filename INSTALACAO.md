# 🚴 TREINO APP - GUIA COMPLETO DE INSTALAÇÃO

**Instruções detalhadas para iniciantes - Passo a Passo**

---

## 📋 ÍNDICE

1. [Pré-requisitos](#pré-requisitos)
2. [Obter as Chaves API](#obter-as-chaves-api)
3. [Preparar o Código](#preparar-o-código)
4. [Deploy no Netlify](#deploy-no-netlify)
5. [Configurar Variáveis de Ambiente](#configurar-variáveis-de-ambiente)
6. [Testar a Aplicação](#testar-a-aplicação)
7. [Resolução de Problemas](#resolução-de-problemas)

---

## 🔧 PRÉ-REQUISITOS

Vais precisar de:
- ✅ Conta no Intervals.icu (grátis)
- ✅ Conta no Google (para API Gemini - grátis)
- ✅ Conta no Netlify (grátis)
- ✅ Conta no GitHub (grátis)

**ATENÇÃO:** Todas as ferramentas são 100% gratuitas!

---

## 🔑 OBTER AS CHAVES API

### 1️⃣ INTERVALS.ICU API KEY

**Passo 1:** Vai a https://intervals.icu/login e faz login

**Passo 2:** Clica no teu nome (canto superior direito) → **Settings**

**Passo 3:** No menu lateral esquerdo, procura **"Developer"** (quase no fim)

**Passo 4:** Clica em **"Developer"**

**Passo 5:** Vais ver uma secção **"API Key"**. Se não tiveres nenhuma chave:
   - Clica em **"Generate API Key"**
   - Copia a chave que aparece (é tipo: `a1b2c3d4e5f6g7h8i9j0`)

**Passo 6:** Guarda esta chave num bloco de notas (vais precisar dela mais tarde)

⚠️ **IMPORTANTE:** Esta chave é PRIVADA. Nunca partilhes publicamente!

---

### 2️⃣ GOOGLE GEMINI API KEY

**Passo 1:** Vai a https://makersuite.google.com/app/apikey

**Passo 2:** Faz login com a tua conta Google

**Passo 3:** Clica no botão **"Create API Key"** (azul)

**Passo 4:** Escolhe **"Create API key in new project"**

**Passo 5:** Copia a chave que aparece (é tipo: `AIzaSy...`)

**Passo 6:** Guarda esta chave no mesmo bloco de notas

⚠️ **IMPORTANTE:** Esta chave é PRIVADA. Nunca partilhes publicamente!

---

## 📦 PREPARAR O CÓDIGO

### 1️⃣ CRIAR CONTA NO GITHUB

**Passo 1:** Vai a https://github.com/signup

**Passo 2:** Cria uma conta (é grátis)

**Passo 3:** Confirma o email

---

### 2️⃣ FAZER UPLOAD DO CÓDIGO

**Opção A: Interface Web (MAIS FÁCIL)**

**Passo 1:** Faz login no GitHub

**Passo 2:** Clica no "+" (canto superior direito) → **"New repository"**

**Passo 3:** Preenche:
   - **Repository name:** `treino-app`
   - **Description:** Dashboard de Treino
   - **Public** ou **Private** (escolhe Private)
   - ✅ Marca **"Add a README file"**

**Passo 4:** Clica **"Create repository"**

**Passo 5:** Agora vais fazer upload dos ficheiros:
   - Clica em **"uploading an existing file"** (ou "Add file" → "Upload files")
   - Arrasta TODOS os ficheiros que te enviei:
     * `index.html`
     * `app.js`
     * `netlify.toml`
     * `package.json`
     * `.gitignore`
     * `.env.example`
     * Pasta `netlify/` com tudo dentro

**Passo 6:** Clica em **"Commit changes"**

Pronto! O código está no GitHub!

---

## 🚀 DEPLOY NO NETLIFY

### 1️⃣ CRIAR CONTA NO NETLIFY

**Passo 1:** Vai a https://www.netlify.com

**Passo 2:** Clica em **"Sign up"**

**Passo 3:** Escolhe **"Sign up with GitHub"** (conecta com a tua conta GitHub)

**Passo 4:** Autoriza o Netlify a aceder ao GitHub

---

### 2️⃣ IMPORTAR O PROJETO

**Passo 1:** No painel do Netlify, clica em **"Add new site"** → **"Import an existing project"**

**Passo 2:** Escolhe **"Deploy with GitHub"**

**Passo 3:** Autoriza o acesso (se pedido)

**Passo 4:** Procura e seleciona o repositório **"treino-app"**

**Passo 5:** Configuração do deploy:
   - **Branch to deploy:** main (deixar)
   - **Build command:** (deixar vazio)
   - **Publish directory:** `.` (ponto)

**Passo 6:** Clica em **"Deploy site"**

**Aguarda 1-2 minutos...**

✅ Quando terminar, verás um link tipo: `https://random-name-123.netlify.app`

---

## ⚙️ CONFIGURAR VARIÁVEIS DE AMBIENTE

**Agora vem a parte IMPORTANTE - configurar as chaves API:**

**Passo 1:** No painel do Netlify, vai ao teu site

**Passo 2:** Clica em **"Site settings"** (ou "Site configuration")

**Passo 3:** No menu lateral, clica em **"Environment variables"**

**Passo 4:** Clica em **"Add a variable"** → **"Add a single variable"**

**Passo 5:** Adiciona a primeira variável:
   - **Key:** `INTERVALS_API_KEY`
   - **Value:** (cola a chave do Intervals.icu que guardaste)
   - Clica **"Create variable"**

**Passo 6:** Adiciona a segunda variável:
   - Clica em **"Add a variable"** novamente
   - **Key:** `GOOGLE_API_KEY`
   - **Value:** (cola a chave do Google que guardaste)
   - Clica **"Create variable"**

**Passo 7:** Agora tens 2 variáveis configuradas!

---

### 🔄 FAZER REDEPLOY

**Passo 1:** Volta ao painel principal do site

**Passo 2:** Clica em **"Deploys"** (menu superior)

**Passo 3:** Clica em **"Trigger deploy"** → **"Deploy site"**

**Aguarda 1-2 minutos...**

✅ Pronto! A aplicação está ONLINE e FUNCIONAL!

---

## 🎉 TESTAR A APLICAÇÃO

**Passo 1:** Abre o link do teu site (tipo: `https://random-name-123.netlify.app`)

**Passo 2:** Espera carregar

**Passo 3:** Verás as estatísticas (FTP, CTL, ATL, etc.) a serem carregadas automaticamente

**Passo 4:** Clica no botão **"🧠 Analisar e Sugerir Treinos"**

**Passo 5:** Aguarda 10-20 segundos enquanto a IA analisa os teus dados

**Passo 6:** Vais ver 5 recomendações de treino!

**Passo 7:** Clica em **"📥 Exportar para MyWhoosh (.zwo)"** para descarregar um treino

**Passo 8:** Importa o ficheiro `.zwo` no MyWhoosh!

---

## 🔧 COMO USAR NO DIA-A-DIA

### ✅ ANÁLISE AUTOMÁTICA

A aplicação funciona assim:

1. **Abre a página pela primeira vez hoje** → Análise automática corre
2. **Já correu hoje** → Não corre novamente (evita gastar API)
3. **Queres forçar nova análise** → Clica no botão "Analisar e Sugerir Treinos"

**IMPORTANTE:** A análise SÓ corre quando abres o browser! Se não abrires, não corre.

**Sugestão:** Adiciona o link aos favoritos e abre todos os dias de manhã!

---

### 📱 ADICIONAR AO SMARTPHONE

**iPhone:**
1. Abre o Safari
2. Vai ao link do teu site
3. Clica no ícone de partilha (quadrado com seta)
4. Escolhe **"Adicionar ao ecrã principal"**
5. Agora tens um ícone como uma app!

**Android:**
1. Abre o Chrome
2. Vai ao link do teu site
3. Menu (3 pontos) → **"Adicionar ao ecrã principal"**
4. Pronto!

---

## 🆘 RESOLUÇÃO DE PROBLEMAS

### ❌ "Erro ao buscar dados do Intervals.icu"

**Solução:**
1. Verifica se a chave API está correta nas variáveis de ambiente do Netlify
2. Vai a https://intervals.icu/settings → Developer
3. Gera uma NOVA chave API
4. Atualiza a variável `INTERVALS_API_KEY` no Netlify
5. Faz redeploy

---

### ❌ "Erro ao gerar recomendações"

**Solução:**
1. Verifica se a chave Google API está correta
2. Vai a https://makersuite.google.com/app/apikey
3. Verifica se a chave está ativa
4. Se não estiver, gera uma nova
5. Atualiza a variável `GOOGLE_API_KEY` no Netlify
6. Faz redeploy

---

### ❌ Estatísticas mostram "---"

**Solução:**
1. Abre o Console do Browser (F12)
2. Vai ao separador "Console"
3. Vê se há erros vermelhos
4. Se houver erro de CORS ou 401: problema com a API key
5. Se houver erro 404: verifica se as funções Netlify estão bem

---

### ❌ Treinos não aparecem

**Solução:**
1. Verifica se tens treinos de ciclismo no Intervals.icu nos últimos 30 dias
2. A aplicação filtra apenas treinos de tipo "Ride"
3. Se não tiveres treinos recentes, não vai aparecer nada

---

## 🎯 PERSONALIZAÇÕES FUTURAS

Se quiseres adicionar funcionalidades:

### 🔄 Mudar a hora automática de análise

Edita o ficheiro `app.js`, linha 3:
```javascript
autoAnalyzeHour: 9  // Muda 9 para a hora que quiseres (0-23)
```

### 🎨 Mudar cores

Edita o ficheiro `index.html`, secção `<style>`:
- Procura por `#3b82f6` (azul) e substitui pela cor que quiseres
- Procura por `#10b981` (verde) e substitui pela cor que quiseres

### 👤 Mudar nome/avatar

Edita o ficheiro `index.html`:
- Procura por `<div class="avatar">FM</div>` e muda "FM"
- Procura por `Frederico` e substitui pelo teu nome

---

## 📊 LIMITAÇÕES CONHECIDAS

1. **Sem dados de sono** (para já) - foco apenas em treinos
2. **Análise só quando abres browser** - não há servidor 24/7 gratuito
3. **5 treinos fixos por análise** - podes pedir nova análise a qualquer hora
4. **Export .zwo apenas** - integração direta MyWhoosh é complexa

---

## 🚀 PRÓXIMOS PASSOS

1. ✅ Deploy feito
2. ✅ Testa a aplicação
3. ✅ Usa diariamente
4. 📈 Melhora o teu treino!

---

## 💡 DICAS FINAIS

- **Abre a app todas as manhãs** para atualizar dados
- **Experimenta diferentes treinos** sugeridos
- **Guarda os ficheiros .zwo** numa pasta organizada
- **Se mudares o FTP no Intervals.icu**, a app atualiza automaticamente

---

## 📞 SUPORTE

Se tiveres problemas:

1. Verifica a secção "Resolução de Problemas"
2. Abre o Console do Browser (F12) e vê erros
3. Verifica se as chaves API estão corretas no Netlify

---

**Bons treinos! 🚴💪**

Frederico Martins • XCO MTB Racing
