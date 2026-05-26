# ❓ PERGUNTAS FREQUENTES (FAQ)

---

## 💰 CUSTOS

### Quanto custa usar esta aplicação?
**Totalmente GRATUITO!** Todas as ferramentas têm planos gratuitos:
- ✅ Netlify: Grátis para sempre
- ✅ Intervals.icu: Grátis (com upgrade opcional)
- ✅ Google Gemini API: Grátis (60 requests/minuto)
- ✅ GitHub: Grátis

---

## 🔐 SEGURANÇA

### As minhas chaves API estão seguras?
**SIM!** As chaves ficam apenas:
1. Nas variáveis de ambiente do Netlify (privadas)
2. Nunca no código público
3. Nunca enviadas ao frontend
4. Apenas as funções serverless têm acesso

### Alguém pode ver os meus dados de treino?
**NÃO!** A aplicação:
- É apenas tua (uso pessoal)
- Dados guardados no teu navegador (localStorage)
- API calls diretas do servidor Netlify
- Sem base de dados partilhada

---

## ⏰ AGENDAMENTO

### A análise automática às 9h funciona mesmo?
**SIM, MAS...** só quando abres o browser!

- ✅ Abres a app às 9h ou depois → Corre automaticamente
- ✅ Abres às 10h → Corre (ainda não correu hoje)
- ❌ Não abres o browser → Não corre

**Porquê?**
Netlify gratuito não tem servidores sempre ativos. A alternativa seria pagar por um servidor 24/7.

### Posso mudar a hora de 9h?
**SIM!** Edita o ficheiro `app.js`:
```javascript
autoAnalyzeHour: 9  // Muda para 7, 8, 10, etc.
```

---

## 📊 DADOS

### Que dados são sincronizados do Intervals.icu?
- FTP (Functional Threshold Power)
- CTL (Chronic Training Load - fitness a 30 dias)
- ATL (Acute Training Load - fadiga a 7 dias)
- TSB (Training Stress Balance - forma)
- Últimos 30 dias de treinos de ciclismo

### Porque não aparecem os meus treinos?
Verifica:
1. Tens treinos no Intervals.icu nos últimos 30 dias?
2. Os treinos são de tipo "Ride" (ciclismo)?
3. A API key está correta?

### A app funciona com corrida/natação?
**Não.** Atualmente apenas treinos de ciclismo (tipo "Ride").
Podes adaptar o código se quiseres!

---

## 🤖 INTELIGÊNCIA ARTIFICIAL

### Como funciona a sugestão de treinos?
1. Envia os teus dados para Google Gemini AI
2. IA analisa: FTP, CTL, ATL, TSB, últimos treinos
3. IA age como "treinador experiente"
4. Sugere 5 treinos adaptados à tua forma atual
5. Balanceia intensidade vs recuperação

### As sugestões são sempre boas?
**Maioria das vezes SIM**, mas:
- IA pode errar ocasionalmente
- Usa o teu bom senso
- Se estiveres muito cansado, escolhe Recovery
- Podes sempre pedir nova análise

### Posso gerar novos treinos sem limite?
**SIM**, mas:
- Google API gratuita: 60 requests/minuto
- Recomendo máximo 5-10 análises/dia
- Se ultrapassares, espera 1 minuto

---

## 📥 FICHEIROS ZWO

### O que é um ficheiro .zwo?
É o formato XML de treinos estruturados usado por:
- Zwift
- MyWhoosh
- TrainerRoad
- RGT Cycling
- E outros apps de treino indoor

### Como importo no MyWhoosh?
1. Descarrega o ficheiro .zwo
2. Abre MyWhoosh
3. Vai a "Workouts" → "Custom"
4. Clica em "Import" ou arrasta o ficheiro
5. Pronto!

### Posso editar o treino antes de importar?
**SIM!** Podes:
- Abrir o .zwo num editor de texto
- Editar durações e potências
- Ou usar ferramentas online como: https://www.whatsonzwift.com/workout-creator/

---

## 🔧 PROBLEMAS TÉCNICOS

### Erro: "Failed to fetch"
**Soluções:**
1. Verifica a tua ligação à internet
2. Vê se o Netlify está online
3. Abre o Console (F12) e procura erros

### Erro: "API Key inválida"
**Soluções:**
1. Gera uma NOVA chave no Intervals.icu
2. Atualiza a variável no Netlify
3. Faz redeploy do site

### Estatísticas ficam em "---"
**Soluções:**
1. Espera 5-10 segundos (pode demorar)
2. Recarrega a página (F5)
3. Verifica API key do Intervals.icu

### Recomendações não aparecem
**Soluções:**
1. Verifica API key do Google
2. Vê o Console (F12) para erros
3. Tenta clicar novamente no botão

---

## 🎨 PERSONALIZAÇÃO

### Posso mudar as cores?
**SIM!** Edita `index.html`, secção CSS:
- `#3b82f6` = Azul
- `#10b981` = Verde
- `#0f172a` = Fundo escuro

### Posso adicionar mais dados?
**SIM!** Se souberes JavaScript:
- Adiciona cards em `index.html`
- Atualiza lógica em `app.js`
- Usa dados do Intervals.icu API

### Posso mudar de 5 para 3 treinos?
**SIM!** Edita o prompt em `generate-recommendations.js`

---

## 📱 MOBILE

### Funciona no telemóvel?
**SIM!** É totalmente responsivo.

### Posso adicionar ao ecrã principal?
**SIM!**
- iPhone: Safari → Partilhar → Adicionar ao ecrã principal
- Android: Chrome → Menu → Adicionar ao ecrã principal

---

## 🔄 ATUALIZAÇÕES

### Como atualizo a aplicação?
1. Edita os ficheiros no GitHub
2. Netlify faz redeploy automático
3. Recarrega a página

### Perco os dados quando atualizo?
**NÃO!** Dados ficam no localStorage do browser.

---

## 🆘 AJUDA EXTRA

### Onde reporto bugs?
GitHub Issues do projeto

### Tenho ideias de melhorias!
Partilha nas GitHub Issues também!

### Posso contribuir com código?
**SIM!** Pull requests bem-vindos!

---

**Mais dúvidas?** Lê o [INSTALACAO.md](INSTALACAO.md) completo!
