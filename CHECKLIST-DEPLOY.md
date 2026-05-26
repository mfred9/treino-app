# ✅ CHECKLIST DE DEPLOY - Marca à medida que avanças

---

## 🎯 ANTES DE COMEÇAR

- [ ] Tenho conta no Intervals.icu com dados de treino
- [ ] Tenho conta Google
- [ ] Tenho conta GitHub (ou vou criar agora)
- [ ] Tenho conta Netlify (ou vou criar agora)
- [ ] Li pelo menos o INICIO-RAPIDO.md

---

## 🔑 FASE 1: OBTER CHAVES API (5 min)

### Intervals.icu
- [ ] Fui a https://intervals.icu/settings
- [ ] Cliquei em "Developer" no menu lateral
- [ ] Cliquei em "Generate API Key"
- [ ] Copiei a chave e guardei num bloco de notas
- [ ] ✅ **Chave Intervals.icu obtida!**

### Google Gemini
- [ ] Fui a https://makersuite.google.com/app/apikey
- [ ] Fiz login com Google
- [ ] Cliquei em "Create API Key"
- [ ] Escolhi "Create API key in new project"
- [ ] Copiei a chave e guardei no bloco de notas
- [ ] ✅ **Chave Google obtida!**

**PAUSA:** Tenho as 2 chaves guardadas? → Continua ✅

---

## 📦 FASE 2: PREPARAR GITHUB (3 min)

- [ ] Fui a https://github.com/signup (se ainda não tenho conta)
- [ ] Criei conta / Fiz login
- [ ] Cliquei em "+" → "New repository"
- [ ] Nome do repo: `treino-app`
- [ ] Escolhi "Private"
- [ ] Marquei "Add a README file"
- [ ] Cliquei em "Create repository"
- [ ] ✅ **Repositório criado!**

### Upload dos ficheiros
- [ ] Cliquei em "Add file" → "Upload files"
- [ ] Arrastei TODOS os ficheiros do projeto:
  - [ ] index.html
  - [ ] app.js
  - [ ] netlify.toml
  - [ ] package.json
  - [ ] .gitignore
  - [ ] .env.example
  - [ ] README.md
  - [ ] INSTALACAO.md
  - [ ] FAQ.md
  - [ ] Pasta netlify/ (com as 3 funções dentro)
- [ ] Cliquei em "Commit changes"
- [ ] ✅ **Código no GitHub!**

**PAUSA:** Vejo todos os ficheiros no GitHub? → Continua ✅

---

## 🚀 FASE 3: DEPLOY NO NETLIFY (5 min)

### Criar conta
- [ ] Fui a https://www.netlify.com
- [ ] Cliquei em "Sign up"
- [ ] Escolhi "Sign up with GitHub"
- [ ] Autorizei Netlify
- [ ] ✅ **Conta Netlify criada!**

### Importar projeto
- [ ] Cliquei em "Add new site" → "Import an existing project"
- [ ] Escolhi "Deploy with GitHub"
- [ ] Autorizei acesso (se pedido)
- [ ] Procurei e selecionei repositório "treino-app"
- [ ] Configuração:
  - [ ] Branch: main (deixei como está)
  - [ ] Build command: (deixei vazio)
  - [ ] Publish directory: `.` (ponto)
- [ ] Cliquei em "Deploy site"
- [ ] Aguardei 1-2 minutos
- [ ] ✅ **Site deployed!**

**PAUSA:** Vejo "Site is live" e um link? → Continua ✅

---

## ⚙️ FASE 4: CONFIGURAR VARIÁVEIS (3 min)

- [ ] No painel do Netlify, cliquei no meu site
- [ ] Cliquei em "Site settings"
- [ ] Menu lateral → "Environment variables"
- [ ] Cliquei em "Add a variable" → "Add a single variable"

### Variável 1: Intervals.icu
- [ ] Key: `INTERVALS_API_KEY`
- [ ] Value: (colei a chave do Intervals.icu)
- [ ] Cliquei em "Create variable"
- [ ] ✅ **Variável 1 criada!**

### Variável 2: Google
- [ ] Cliquei em "Add a variable" novamente
- [ ] Key: `GOOGLE_API_KEY`
- [ ] Value: (colei a chave do Google)
- [ ] Cliquei em "Create variable"
- [ ] ✅ **Variável 2 criada!**

**PAUSA:** Vejo 2 variáveis na lista? → Continua ✅

---

## 🔄 FASE 5: REDEPLOY (2 min)

- [ ] Voltei ao painel principal do site
- [ ] Cliquei em "Deploys" (menu superior)
- [ ] Cliquei em "Trigger deploy" → "Deploy site"
- [ ] Aguardei 1-2 minutos
- [ ] ✅ **Redeploy concluído!**

---

## 🎉 FASE 6: TESTAR (5 min)

- [ ] Abri o link do meu site (https://meu-site.netlify.app)
- [ ] Página carregou corretamente ✅
- [ ] Vejo o header com "Treino App v1.0" ✅
- [ ] Vejo as 6 cards de estatísticas ✅
- [ ] Aguardei 5-10 segundos
- [ ] Estatísticas carregaram (FTP, CTL, ATL, TSB) ✅
- [ ] Vejo histórico de treinos na tabela em baixo ✅
- [ ] ✅ **Dados do Intervals.icu a funcionar!**

### Testar IA
- [ ] Cliquei em "🧠 Analisar e Sugerir Treinos"
- [ ] Apareceu loading "A analisar dados..."
- [ ] Aguardei 10-20 segundos
- [ ] Apareceram 5 cards de recomendações ✅
- [ ] Cada card tem título, descrição, métricas ✅
- [ ] ✅ **IA a funcionar!**

### Testar download ZWO
- [ ] Escolhi um treino qualquer
- [ ] Cliquei em "📥 Exportar para MyWhoosh (.zwo)"
- [ ] Ficheiro .zwo foi descarregado ✅
- [ ] Abri o ficheiro num editor de texto
- [ ] Vejo XML válido ✅
- [ ] ✅ **Export ZWO a funcionar!**

---

## 🎊 CONCLUSÃO

### ✅ TUDO A FUNCIONAR SE:

- [x] Site carrega
- [x] Estatísticas aparecem
- [x] Histórico de treinos aparece
- [x] Botão "Analisar" gera 5 recomendações
- [x] Download .zwo funciona

### 🚀 PRÓXIMOS PASSOS:

- [ ] Adicionei site aos favoritos
- [ ] Testei no telemóvel
- [ ] Adicionei ao ecrã principal (mobile)
- [ ] Li o FAQ.md para dúvidas comuns
- [ ] Guardei bem as minhas chaves API
- [ ] Li o TROUBLESHOOTING.md (por precaução)

---

## 📱 BONUS: SETUP MOBILE

### iPhone
- [ ] Abri Safari
- [ ] Fui ao meu site
- [ ] Botão partilhar (quadrado com seta)
- [ ] "Adicionar ao ecrã principal"
- [ ] ✅ **App no iPhone!**

### Android
- [ ] Abri Chrome
- [ ] Fui ao meu site
- [ ] Menu (3 pontos)
- [ ] "Adicionar ao ecrã principal"
- [ ] ✅ **App no Android!**

---

## 🎯 USO DIÁRIO

- [ ] Abro a app todas as manhãs
- [ ] Deixo carregar (análise automática se ainda não correu)
- [ ] Escolho um treino
- [ ] Download .zwo
- [ ] Importo no MyWhoosh
- [ ] TREINO! 💪

---

## ❌ SE ALGO CORREU MAL

Vai ao ficheiro correspondente:

- **Não consigo obter chaves** → Lê INSTALACAO.md secção "Obter Chaves"
- **Erro no deploy** → Lê TROUBLESHOOTING.md
- **Estatísticas não aparecem** → Lê TROUBLESHOOTING.md secção 1
- **IA não funciona** → Lê TROUBLESHOOTING.md secção 2
- **Dúvidas gerais** → Lê FAQ.md

---

**PARABÉNS! 🎉**

Se chegaste aqui com tudo ✅, tens a tua aplicação de treino a funcionar!

**Bons treinos! 🚴💪**
