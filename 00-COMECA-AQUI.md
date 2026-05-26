# 📚 ÍNDICE GERAL - Treino App v1.0

**Guia completo de todos os documentos do projeto**

---

## 🚀 POR ONDE COMEÇAR?

### Se tens 5 minutos:
👉 **[INICIO-RAPIDO.md](INICIO-RAPIDO.md)** - Deploy em 5 minutos

### Se queres instruções detalhadas:
👉 **[INSTALACAO.md](INSTALACAO.md)** - Guia completo passo-a-passo (30 min)

### Se preferes checklist visual:
👉 **[CHECKLIST-DEPLOY.md](CHECKLIST-DEPLOY.md)** - Marca cada passo concluído

---

## 📖 DOCUMENTAÇÃO PRINCIPAL

### 1. **README.md**
- Visão geral do projeto
- Funcionalidades
- Tecnologias usadas
- Estrutura do código
- Roadmap futuro

**Quando ler:** Sempre primeiro, para entender o que é a app

---

### 2. **INSTALACAO.md** ⭐ MAIS IMPORTANTE
- Pré-requisitos
- Como obter chaves API (Intervals.icu + Google)
- Criar repositório GitHub
- Deploy no Netlify
- Configurar variáveis de ambiente
- Testar a aplicação
- Troubleshooting básico

**Quando ler:** Quando fores fazer o deploy inicial

---

### 3. **INICIO-RAPIDO.md**
- Versão condensada do INSTALACAO.md
- Apenas os passos essenciais
- Para quem tem pressa

**Quando ler:** Se já tens experiência com Git/Netlify

---

### 4. **CHECKLIST-DEPLOY.md**
- Checklist interativa
- Marca cada passo concluído
- Dividido em fases
- Ideal para não perder o fio

**Quando ler:** Durante o processo de deploy (vai marcando)

---

## 🆘 SUPORTE E RESOLUÇÃO DE PROBLEMAS

### 5. **FAQ.md**
- Perguntas mais frequentes
- Custos (spoiler: é grátis!)
- Segurança das chaves
- Como funciona o agendamento
- Tipos de dados sincronizados
- Como funciona a IA
- Ficheiros .zwo
- Personalização

**Quando ler:** 
- Antes de começar (para esclarecer dúvidas)
- Quando tiveres dúvidas sobre funcionamento

---

### 6. **TROUBLESHOOTING.md** ⭐ IMPORTANTE
- Checklist rápida
- Erros comuns e soluções detalhadas
- Debugging avançado
- Como ver erros no Console
- Como ver chamadas API
- Validar configuração
- Pedir ajuda

**Quando ler:** 
- Quando algo não funciona
- Antes de pedir ajuda (para já teres tentado tudo)

---

## 💻 FICHEIROS DE CÓDIGO

### 7. **index.html**
- Interface principal
- HTML + CSS embutido
- Layout responsivo
- Baseado no mockup original

**Editar se:** Quiseres mudar cores, layout, texto

---

### 8. **app.js**
- Lógica JavaScript do frontend
- Comunicação com Netlify Functions
- Gestão de estado (localStorage)
- Agendamento automático
- Atualização da UI

**Editar se:** Quiseres mudar comportamento da app

**Linhas importantes:**
- Linha 2-4: Configuração (athleteId, hora automática)

---

### 9. **netlify.toml**
- Configuração do Netlify
- Define pasta de functions
- Redirects

**Editar se:** Raramente precisas (já está bem configurado)

---

### 10. **package.json**
- Dependências Node.js
- Apenas `node-fetch` para API calls

**Editar se:** Quiseres adicionar novas dependências

---

### 11. **.env.example**
- Modelo de variáveis de ambiente
- **NÃO** contém as tuas chaves reais
- Apenas exemplo

**Editar se:** Quiseres adicionar novas variáveis

---

### 12. **.gitignore**
- Ficheiros a ignorar no Git
- Protege .env local
- Ignora node_modules/

**Editar se:** Quiseres ignorar mais coisas

---

## 🔧 NETLIFY FUNCTIONS

### 13. **netlify/functions/intervals-data.js**
- Busca dados do Intervals.icu
- Informação do atleta (FTP, CTL, ATL)
- Últimos 30 dias de treinos
- Filtra apenas ciclismo

**Editar se:** Quiseres buscar dados diferentes

---

### 14. **netlify/functions/generate-recommendations.js**
- Chama Google Gemini AI
- Envia contexto do atleta
- Recebe 5 recomendações de treino
- Fallback se IA falhar

**Editar se:** 
- Quiseres mudar prompt da IA
- Mudar número de recomendações
- Ajustar tipos de treino

---

### 15. **netlify/functions/generate-zwo.js**
- Gera ficheiro XML .zwo
- Estrutura compatível MyWhoosh/Zwift
- Converte estrutura de treino em XML

**Editar se:** Quiseres mudar formato do .zwo

---

## 📄 FICHEIROS EXEMPLO

### 16. **exemplo-treino.zwo**
- Exemplo de ficheiro .zwo
- Treino Threshold 4x8
- Para referência de formato

**Usar para:** Entender estrutura .zwo

---

## 🗂️ ESTRUTURA COMPLETA DO PROJETO

```
treino-app/
│
├── 📄 README.md                    → Visão geral
├── 📖 INSTALACAO.md                → Guia completo ⭐
├── ⚡ INICIO-RAPIDO.md             → Deploy rápido
├── ✅ CHECKLIST-DEPLOY.md          → Checklist interativa
├── ❓ FAQ.md                       → Perguntas frequentes
├── 🔧 TROUBLESHOOTING.md           → Resolução problemas ⭐
│
├── 🌐 index.html                   → Interface web
├── 💻 app.js                       → Lógica frontend
├── ⚙️ netlify.toml                 → Config Netlify
├── 📦 package.json                 → Dependências
├── 🔒 .env.example                 → Modelo variáveis
├── 🚫 .gitignore                   → Ignorar ficheiros
├── 📝 exemplo-treino.zwo           → Exemplo ZWO
│
└── 📁 netlify/
    └── functions/
        ├── intervals-data.js       → API Intervals.icu
        ├── generate-recommendations.js → IA Gemini
        └── generate-zwo.js         → Gerar ficheiro ZWO
```

---

## 🎯 WORKFLOWS RECOMENDADOS

### Workflow 1: Deploy Inicial
1. Lê **README.md** (visão geral)
2. Lê **FAQ.md** (esclarecer dúvidas)
3. Segue **CHECKLIST-DEPLOY.md** (passo-a-passo)
4. Se houver problemas → **TROUBLESHOOTING.md**
5. ✅ Done!

---

### Workflow 2: Personalização
1. Tens a app a funcionar
2. Lê **README.md** secção "Como Funciona"
3. Edita ficheiros conforme necessário:
   - Cores → `index.html` (CSS)
   - Comportamento → `app.js`
   - Prompt IA → `generate-recommendations.js`
4. Commit no GitHub
5. Netlify faz redeploy automático

---

### Workflow 3: Resolver Problema
1. Algo não funciona
2. Lê **TROUBLESHOOTING.md** 
3. Segue soluções específicas
4. Se não resolver → Lê **FAQ.md**
5. Ainda não resolve → Pede ajuda com informação completa

---

## 📞 OBTER AJUDA

Se precisares de ajuda:

1. ✅ Li todos os documentos relevantes?
2. ✅ Tentei soluções do TROUBLESHOOTING.md?
3. ✅ Li o FAQ.md?
4. ✅ Verifiquei erros no Console (F12)?

**Se sim a tudo**, pede ajuda fornecendo:
- Link do teu site
- Screenshot do erro
- Erro do Console (texto completo)
- O que estavas a fazer
- O que já tentaste

---

## 🎓 APRENDER MAIS

### Para entender o código:
1. Abre `index.html` - Vê a estrutura HTML
2. Vê o CSS embutido - Entende o styling
3. Abre `app.js` - Segue a lógica linha a linha
4. Lê as Netlify Functions - Entende backend

### Para modificar:
1. Faz sempre backup antes
2. Testa localmente se possível
3. Commit pequenas mudanças de cada vez
4. Usa Console para debug

### Recursos úteis:
- JavaScript básico: https://javascript.info
- Netlify Functions: https://docs.netlify.com/functions
- API Intervals.icu: https://intervals.icu/api/v1/docs
- Google Gemini: https://ai.google.dev/docs

---

## 📌 FICHEIROS POR PRIORIDADE

### Prioridade ALTA (ler primeiro):
1. **README.md** - O que é isto
2. **INSTALACAO.md** - Como instalar
3. **CHECKLIST-DEPLOY.md** - Guia passo-a-passo

### Prioridade MÉDIA (ler quando precisares):
4. **FAQ.md** - Dúvidas comuns
5. **TROUBLESHOOTING.md** - Resolver problemas

### Prioridade BAIXA (opcional):
6. **INICIO-RAPIDO.md** - Se tens pressa
7. **exemplo-treino.zwo** - Referência

---

## ✅ RESUMO

**Para começar:**
→ CHECKLIST-DEPLOY.md

**Se tiveres dúvidas:**
→ FAQ.md

**Se algo não funciona:**
→ TROUBLESHOOTING.md

**Para entender tudo:**
→ README.md

**Para personalizar:**
→ Edita ficheiros .html, .js

---

**Bom trabalho! 🚴💪**

Qualquer dúvida, consulta o documento apropriado acima!
