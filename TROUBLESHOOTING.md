# 🔧 TROUBLESHOOTING - Resolução Detalhada de Problemas

---

## 📋 CHECKLIST RÁPIDA

Antes de tudo, verifica:

- [ ] Tens ligação à internet?
- [ ] As chaves API estão corretas no Netlify?
- [ ] Fizeste redeploy depois de adicionar as chaves?
- [ ] O site do Netlify está online (não suspenso)?
- [ ] Abriste o Console do Browser (F12) para ver erros?

---

## 🚨 ERROS COMUNS

### 1. "Erro ao buscar dados do Intervals.icu"

**Sintomas:**
- Estatísticas ficam em `---`
- Mensagem de erro vermelha no topo
- Console mostra erro 401 ou 403

**Causas possíveis:**
1. API Key do Intervals.icu incorreta
2. API Key não configurada no Netlify
3. Athlete ID errado

**Soluções passo-a-passo:**

**A) Verificar API Key:**
```
1. Vai a: https://intervals.icu/settings
2. Menu lateral → Developer
3. Vê se a tua API Key está ativa
4. Se tiveres dúvidas, gera uma NOVA (Regenerate API Key)
5. Copia a nova chave
```

**B) Atualizar no Netlify:**
```
1. Painel Netlify → Teu site
2. Site settings → Environment variables
3. Procura INTERVALS_API_KEY
4. Clica em "Options" → "Edit"
5. Cola a nova chave
6. Salva
7. Deploys → Trigger deploy → Deploy site
8. Aguarda 1-2 minutos
9. Recarrega a aplicação (F5)
```

**C) Verificar Athlete ID:**
```
1. Vai a intervals.icu (logado)
2. Vê o URL: intervals.icu/athletes/i155206
3. O teu ID é i155206 (exemplo)
4. Edita o ficheiro app.js no GitHub:
   - athleteId: 'i155206'  ← Muda para o teu
5. Commit changes
6. Netlify faz redeploy automático
```

---

### 2. "Erro ao gerar recomendações"

**Sintomas:**
- Botão "Analisar" não funciona
- Loading infinito
- Erro no Console sobre Google API

**Causas:**
1. Google API Key incorreta
2. Limite de requests excedido
3. API Key sem permissões

**Soluções:**

**A) Verificar Google API Key:**
```
1. Vai a: https://makersuite.google.com/app/apikey
2. Vê se a tua chave está ativa
3. Se necessário, cria uma NOVA chave
4. Copia
```

**B) Atualizar no Netlify:**
```
1. Netlify → Site settings → Environment variables
2. Edita GOOGLE_API_KEY
3. Cola a nova chave
4. Redeploy
```

**C) Verificar limites:**
```
Google API gratuita: 60 requests/minuto

Se excedeste:
- Espera 1 minuto
- Tenta novamente
- Não faças spam no botão "Analisar"
```

---

### 3. Recomendações não aparecem / Estranhas

**Sintomas:**
- 5 cards vazios
- Treinos sem sentido
- Durações erradas

**Causa:**
IA pode ter dado resposta inesperada

**Solução:**

**A) Tenta novamente:**
```
1. Clica em "Analisar e Sugerir Treinos" outra vez
2. A IA pode dar resposta diferente
```

**B) Vê os logs:**
```
1. Netlify → Functions
2. Procura "generate-recommendations"
3. Vê os logs para erros
```

**C) Usa fallback:**
```
Se a IA falhar, o código tem treinos de backup
Estes aparecem automaticamente
```

---

### 4. Ficheiro .zwo não descarrega

**Sintomas:**
- Clicas em "Exportar para MyWhoosh"
- Nada acontece
- Erro no Console

**Soluções:**

**A) Verifica bloqueador de popups:**
```
1. Browser pode estar a bloquear downloads
2. Vê o ícone ao lado da barra de endereço
3. Permite popups/downloads para o teu site
```

**B) Tenta browser diferente:**
```
- Chrome
- Firefox
- Safari
Todos devem funcionar
```

**C) Download manual:**
```
1. Abre Console (F12)
2. Tab "Network"
3. Clica em "Exportar"
4. Procura chamada "generate-zwo"
5. Response → Copy
6. Cola num ficheiro .txt
7. Renomeia para .zwo
```

---

### 5. "Failed to fetch" / Erro de rede

**Sintomas:**
- Erro genérico de rede
- Funções não respondem

**Causas:**
1. Internet instável
2. Netlify Functions offline
3. CORS issues

**Soluções:**

**A) Verifica internet:**
```
- Recarrega outra página
- Testa velocidade
- Muda de rede Wi-Fi
```

**B) Verifica status Netlify:**
```
1. Vai a: https://www.netlifystatus.com/
2. Vê se há incidentes
3. Se sim, espera
```

**C) Vê logs Netlify:**
```
1. Netlify → Functions
2. Vê se há erros
3. Procura por "500" ou "error"
```

---

### 6. Dados desatualizados / Últimos treinos não aparecem

**Sintomas:**
- Treino que fizeste hoje não aparece
- Dados parecem antigos

**Causa:**
Cache do browser ou Intervals.icu ainda não processou

**Soluções:**

**A) Hard refresh:**
```
- Windows/Linux: Ctrl + F5
- Mac: Cmd + Shift + R
```

**B) Limpa localStorage:**
```
1. Console (F12)
2. Application → Storage → Local Storage
3. Apaga tudo
4. Recarrega página
```

**C) Espera processamento:**
```
Intervals.icu pode demorar alguns minutos
a processar treinos novos (TSS, NP, etc.)

Solução: Espera 5-10min e tenta novamente
```

---

### 7. Site não carrega / Página em branco

**Sintomas:**
- Tela branca
- Nada aparece
- Erro 404

**Soluções:**

**A) Verifica URL:**
```
URL correto:
https://teu-site.netlify.app

Não:
https://teu-site.netlify.app/index.html
```

**B) Verifica deploy:**
```
1. Netlify → Deploys
2. Vê se último deploy foi "Published"
3. Se "Failed", vê os logs
4. Faz novo deploy
```

**C) Vê ficheiros:**
```
1. GitHub → Teu repositório
2. Verifica se index.html está lá
3. Verifica se está na raiz (não numa pasta)
```

---

## 🔍 DEBUGGING AVANÇADO

### Como ver erros no Console

```
1. Abre a aplicação
2. Prime F12 (ou Ctrl+Shift+I)
3. Tab "Console"
4. Vês mensagens vermelhas? → Erros
5. Copia o erro completo
```

### Como ver chamadas API

```
1. F12 → Tab "Network"
2. Recarrega página
3. Vês todas as chamadas
4. Procura por:
   - intervals-data
   - generate-recommendations
   - generate-zwo
5. Clica na chamada
6. Tab "Response" → Vê a resposta
7. Se erro, vê "Headers" → Status code
```

### Status codes comuns

- **200** = OK ✅
- **401** = API Key inválida ❌
- **403** = Sem permissão ❌
- **404** = Não encontrado ❌
- **500** = Erro do servidor ❌

---

## 📊 VALIDAR CONFIGURAÇÃO

### Teste 1: Netlify Functions

```
1. Abre: https://teu-site.netlify.app/.netlify/functions/intervals-data
2. Se aparecer erro CORS = OK (esperado)
3. Se aparecer 404 = Problema nas functions
```

### Teste 2: Variáveis ambiente

```
1. Netlify → Site settings → Environment variables
2. Tens estas 2 variáveis?
   - INTERVALS_API_KEY
   - GOOGLE_API_KEY
3. Valores não estão vazios?
4. Se sim = OK
```

### Teste 3: GitHub

```
1. GitHub → Teu repo
2. Tens estes ficheiros na raiz?
   - index.html
   - app.js
   - netlify.toml
   - package.json
3. Tens pasta netlify/functions/ com 3 ficheiros?
4. Se sim = OK
```

---

## 🆘 ÚLTIMA OPÇÃO: RECRIAR TUDO

Se nada funcionar:

```
1. Apaga o site no Netlify (Site settings → Delete site)
2. Apaga o repo no GitHub
3. Recomeça do zero:
   - Cria novo repo
   - Upload dos ficheiros
   - Novo site no Netlify
   - Adiciona variáveis
   - Deploy
4. Testa novamente
```

---

## 📞 PEDIR AJUDA

Se precisares de ajuda:

**Informação a fornecer:**

1. **URL do teu site**
2. **Screenshot do erro** (se houver)
3. **Erro do Console** (F12 → Console → copia texto)
4. **O que estavas a fazer** quando deu erro
5. **Já tentaste** as soluções acima?

**Onde pedir:**
- GitHub Issues do projeto
- [Outro canal de suporte]

---

## ✅ CHECKLIST FINAL

Antes de desistir, confirma:

- [ ] Regenerei ambas as API Keys (nova e fresca)
- [ ] Atualizei as variáveis no Netlify
- [ ] Fiz redeploy depois de atualizar
- [ ] Esperei 2-3 minutos após deploy
- [ ] Fiz hard refresh (Ctrl+F5)
- [ ] Limpei localStorage
- [ ] Vi os erros no Console
- [ ] Testei noutro browser
- [ ] Verifiquei status do Netlify
- [ ] Li todo este guia

Se tudo isto falhar → Recria do zero!

---

**Boa sorte! 🍀**
