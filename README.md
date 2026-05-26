# 🚴 Treino App v1.0

Dashboard inteligente de treino de ciclismo com IA

![Status](https://img.shields.io/badge/status-active-success.svg)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

---

## 📖 Sobre o Projeto

Aplicação web pessoal que:
- 📊 Sincroniza dados de treino do **Intervals.icu**
- 🤖 Usa **Google Gemini AI** para analisar e sugerir treinos personalizados
- 📥 Gera ficheiros **.zwo** para importar no **MyWhoosh**
- ⏰ Análise automática diária (quando abres o browser)
- 🎯 5 tipos de treino: Recovery, Endurance, Sweet Spot, Threshold, VO2max

---

## ✨ Funcionalidades

- ✅ Dashboard com estatísticas em tempo real (FTP, CTL, ATL, TSB)
- ✅ Histórico dos últimos 30 dias de treinos
- ✅ Sugestões inteligentes baseadas no teu estado de forma
- ✅ Botão "Analisar e Sugerir Treinos" (manual)
- ✅ Análise automática às 9h (se abrires o browser)
- ✅ Export de treinos para MyWhoosh (.zwo)
- ✅ Interface moderna e responsiva
- ✅ 100% gratuito

---

## 🚀 Deploy Rápido

1. **Fork/Clone este repositório**
2. **Cria conta no Netlify** (grátis)
3. **Importa o projeto** no Netlify
4. **Configura variáveis de ambiente:**
   - `INTERVALS_API_KEY` - da tua conta Intervals.icu
   - `GOOGLE_API_KEY` - da Google AI Studio
5. **Deploy!**

📖 **[Guia completo de instalação →](INSTALACAO.md)**

---

## 🔑 APIs Necessárias

### Intervals.icu
- Vai a: https://intervals.icu/settings
- Secção "Developer" → Gera API Key
- Guarda a chave

### Google Gemini
- Vai a: https://makersuite.google.com/app/apikey
- Cria API Key
- Guarda a chave

**⚠️ NUNCA partilhes estas chaves publicamente!**

---

## 📁 Estrutura do Projeto

```
treino-app/
├── index.html              # Interface principal
├── app.js                  # Lógica frontend
├── netlify.toml           # Configuração Netlify
├── package.json           # Dependências
├── .env.example           # Modelo de variáveis
├── INSTALACAO.md          # Guia detalhado
└── netlify/
    └── functions/
        ├── intervals-data.js           # Buscar dados Intervals.icu
        ├── generate-recommendations.js # Gerar sugestões (IA)
        └── generate-zwo.js             # Criar ficheiro .zwo
```

---

## 🛠️ Tecnologias

- **Frontend:** HTML, CSS, JavaScript (vanilla)
- **Backend:** Netlify Functions (Node.js)
- **APIs:** Intervals.icu, Google Gemini AI
- **Hosting:** Netlify (gratuito)
- **Storage:** LocalStorage (navegador)

---

## 📊 Como Funciona

```mermaid
graph TD
    A[Utilizador abre app] --> B{Já analisou hoje?}
    B -->|Não| C[Buscar dados Intervals.icu]
    B -->|Sim| D[Mostrar dados guardados]
    C --> E[Enviar para Google Gemini]
    E --> F[IA analisa e sugere 5 treinos]
    F --> G[Mostrar recomendações]
    G --> H[Utilizador escolhe treino]
    H --> I[Gerar ficheiro .zwo]
    I --> J[Download ficheiro]
    J --> K[Importar no MyWhoosh]
```

---

## 🎯 Tipos de Treino Gerados

| Tipo | Descrição | Intensidade | Duração Típica |
|------|-----------|-------------|----------------|
| 🔄 **Recovery** | Recuperação ativa | 46-55% FTP | 45-60min |
| 📊 **Endurance** | Resistência aeróbica (Z2) | 56-75% FTP | 60-120min |
| 🎯 **Sweet Spot** | Limiar doce | 88-93% FTP | 60-90min |
| 💪 **Threshold** | Limiar funcional | 95-105% FTP | 60-90min |
| ⚡ **VO2max** | Potência máxima | 106-120% FTP | 45-75min |

---

## 💡 Uso Diário

1. **Abre a aplicação de manhã**
2. Dados atualizam automaticamente
3. Se já são 9h e não analisou hoje → **análise automática**
4. Se quiseres forçar nova análise → **clica no botão**
5. **Escolhe um treino** das 5 sugestões
6. **Download do .zwo**
7. **Importa no MyWhoosh** e treina!

---

## ⚙️ Configuração

### Mudar hora de análise automática

Edita `app.js`, linha 3:

```javascript
const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9  // Muda para a hora que quiseres (0-23)
};
```

### Mudar athlete ID

Edita `app.js`, linha 2:

```javascript
athleteId: 'i155206',  // Substitui pelo teu ID
```

**Como encontrar o teu ID:**
- Vai a intervals.icu (logado)
- URL será tipo: `intervals.icu/athletes/i12345`
- O teu ID é `i12345`

---

## 🔒 Segurança

- ✅ Chaves API guardadas como variáveis de ambiente (não no código)
- ✅ Funções serverless protegem as chaves
- ✅ Frontend nunca expõe credenciais
- ✅ CORS configurado corretamente
- ✅ `.env` no `.gitignore`

---

## 🐛 Problemas Conhecidos

- **Limitação:** Análise automática só funciona quando abres o browser
  - **Porquê:** Netlify gratuito não tem cron jobs sempre ativos
  - **Solução:** Adiciona a app aos favoritos e abre diariamente

---

## 🚧 Roadmap Futuro

- [ ] Integração com dados de sono (Zepp/Garmin)
- [ ] Gráfico de evolução (TSS, CTL, ATL)
- [ ] Histórico de análises anteriores
- [ ] Personalização de zonas de treino
- [ ] Export para outros formatos (MRC, ERG)
- [ ] Integração direta MyWhoosh API
- [ ] Notificações push (PWA)

---

## 📝 Licença

MIT License - Usa livremente!

---

## 👨‍💻 Autor

**Frederico Martins**
- 🚴 XCO MTB Racing
- 📧 [Teu email aqui]
- 🌐 [Teu site aqui]

---

## 🙏 Agradecimentos

- **Intervals.icu** - Excelente plataforma de análise
- **Google Gemini** - IA poderosa e gratuita
- **Netlify** - Hosting simples e eficaz
- **MyWhoosh** - Plataforma de treino indoor

---

## ⭐ Apoio

Se este projeto te ajudou:
- ⭐ Dá uma estrela no GitHub
- 🐛 Reporta bugs nas Issues
- 💡 Sugere melhorias
- 🔄 Partilha com amigos ciclistas

---

**Bons treinos! 🚴💪**
